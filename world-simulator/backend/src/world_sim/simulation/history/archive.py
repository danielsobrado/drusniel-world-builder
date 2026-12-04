"""
The append-only event archive of one scenario, in SQLite beside its scenario bundle.
Events are numbered by the scenario's counter (`seq`), which the canonical state
carries: restoring a snapshot cuts the archive back to the snapshot's counter, a branch
copies the events up to its snapshot, and a crash between appending and saving heals
on load by the same cut. A branch can therefore never see a sibling's future.
"""

import json
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Any

from .contracts import HistoryEvent

SCHEMA = """
CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, id TEXT UNIQUE, day INTEGER, kind TEXT, category TEXT,
    importance INTEGER, source TEXT, settlement TEXT, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS participants (seq INTEGER, person TEXT, role TEXT);
CREATE TABLE IF NOT EXISTS entities (seq INTEGER, entity TEXT);
CREATE INDEX IF NOT EXISTS participants_person ON participants (person, seq);
CREATE INDEX IF NOT EXISTS entities_entity ON entities (entity, seq);
CREATE INDEX IF NOT EXISTS events_day ON events (day, seq);
CREATE TABLE IF NOT EXISTS causes (seq INTEGER, cause TEXT);
CREATE INDEX IF NOT EXISTS causes_cause ON causes (cause, seq);
"""
CAUSES_VERSION = 1      # PRAGMA user_version once the causes table is filled for an archive made before it
LINK_TABLES = ("participants", "entities", "causes")


class HistoryArchive:
    def __init__(self, path: Path):
        self.path = path
        self.visible_before: int | None = None
        path.parent.mkdir(parents=True, exist_ok=True)
        with closing(self._db()) as db, db:
            db.executescript(SCHEMA)
            if db.execute("PRAGMA user_version").fetchone()[0] < CAUSES_VERSION:      # an archive from before the index
                rows = db.execute("SELECT seq, body FROM events").fetchall()
                links = [(seq, c) for seq, body in rows for c in json.loads(body).get("causedBy", [])]
                db.executemany("INSERT INTO causes VALUES (?, ?)", links)
                db.execute(f"PRAGMA user_version = {CAUSES_VERSION}")

    def _db(self) -> sqlite3.Connection:
        return sqlite3.connect(self.path)

    def append(self, events: list[HistoryEvent], *, replace_history: bool = False) -> None:
        if not events and not replace_history:
            return
        by_seq = {event.seq: event for event in events}
        events = list(by_seq.values())
        with closing(self._db()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            if replace_history:
                for table in ("events", *LINK_TABLES):
                    db.execute(f"DELETE FROM {table}")  # noqa: S608 - fixed table names
            else:
                last_seq = db.execute("SELECT MAX(seq) FROM events").fetchone()[0]
                if last_seq is not None:
                    replaced = [seq for seq in by_seq if seq <= last_seq]
                    for start in range(0, len(replaced), 500):
                        batch = replaced[start:start + 500]
                        slots = ",".join("?" * len(batch))
                        for table in LINK_TABLES:
                            db.execute(f"DELETE FROM {table} WHERE seq IN ({slots})", batch)  # noqa: S608
            db.executemany("INSERT OR REPLACE INTO events VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                           [(e.seq, e.id, e.day, e.kind, e.category, e.importance, e.source, e.settlementId, e.model_dump_json())
                            for e in events])
            people = [(e.seq, p.personId, p.role) for e in events for p in e.participants]
            db.executemany("INSERT INTO participants VALUES (?, ?, ?)", people)
            entities = [(e.seq, x) for e in events for x in {e.settlementId, e.routeId, e.businessId, e.caravanId, e.householdId,
                                                              e.locationId, *e.relatedEntities} if x]
            db.executemany("INSERT INTO entities VALUES (?, ?)", entities)
            db.executemany("INSERT INTO causes VALUES (?, ?)", [(e.seq, c) for e in events for c in e.causedBy])

    def cut(self, seq: int) -> None:
        """Forgets every event numbered `seq` or later."""
        with closing(self._db()) as db, db:
            for table in ("events", *LINK_TABLES):
                db.execute(f"DELETE FROM {table} WHERE seq >= ?", (seq,))  # noqa: S608 - fixed table names

    def _read_limit(self) -> int:
        return self.visible_before if self.visible_before is not None else 2**63 - 1

    def count(self) -> int:
        with closing(self._db()) as db:
            return db.execute("SELECT COUNT(*) FROM events WHERE seq < ?", (self._read_limit(),)).fetchone()[0]

    def get(self, event_id: str) -> HistoryEvent | None:
        with closing(self._db()) as db:
            row = db.execute("SELECT body FROM events WHERE id = ? AND seq < ?", (event_id, self._read_limit())).fetchone()
        return HistoryEvent(**json.loads(row[0])) if row else None

    def many(self, ids: list[str]) -> list[HistoryEvent]:
        if not ids:
            return []
        placeholders = ",".join("?" * len(ids))
        with closing(self._db()) as db:
            rows = db.execute(
                f"SELECT body FROM events WHERE id IN ({placeholders}) AND seq < ? ORDER BY seq",  # noqa: S608
                [*ids, self._read_limit()],
            ).fetchall()
        return [HistoryEvent(**json.loads(r[0])) for r in rows]

    def consequences(self, event: HistoryEvent, limit: int = 20) -> list[HistoryEvent]:
        """Later events that name this one as a cause."""
        with closing(self._db()) as db:
            rows = db.execute(
                "SELECT DISTINCT e.seq, e.body FROM causes c JOIN events e ON e.seq = c.seq "
                "WHERE c.cause = ? AND e.seq < ? ORDER BY c.seq LIMIT ?",
                (event.id, self._read_limit(), limit),
            ).fetchall()
        return [HistoryEvent(**json.loads(r[1])) for r in rows]

    def query(self, *, person: str | None = None, entity: str | None = None, kinds: list[str] | None = None,
              categories: list[str] | None = None, sources: list[str] | None = None, min_importance: int = 1,
              from_day: int | None = None, to_day: int | None = None, before: int | None = None, newest_first: bool = False,
              limit: int | None = 200, offset: int = 0) -> list[HistoryEvent]:
        where, args = ["e.importance >= ?", "e.seq < ?"], [min_importance, self._read_limit()]
        joins = ""
        if person:
            joins += " JOIN participants p ON p.seq = e.seq AND p.person = ?"
            args.insert(0, person)
        if entity:
            joins += " JOIN entities x ON x.seq = e.seq AND x.entity = ?"
            args.insert(1 if person else 0, entity)
        for column, values in (("kind", kinds), ("category", categories), ("source", sources)):
            if values:
                where.append(f"e.{column} IN ({','.join('?' * len(values))})")
                args += values
        for clause, value in (("e.day >= ?", from_day), ("e.day <= ?", to_day), ("e.seq < ?", before)):
            if value is not None:
                where.append(clause)
                args.append(value)
        sql = (f"SELECT DISTINCT e.seq, e.body FROM events e{joins} WHERE {' AND '.join(where)} "  # noqa: S608 - built from fixed fragments
               f"ORDER BY e.day {'DESC' if newest_first else 'ASC'}, e.seq {'DESC' if newest_first else 'ASC'}")
        if limit is not None:
            sql += " LIMIT ? OFFSET ?"
            args += [limit, offset]
        with closing(self._db()) as db:
            rows = db.execute(sql, args).fetchall()
        return [HistoryEvent(**json.loads(r[1])) for r in rows]

    def summary(self, person: str | None = None) -> dict[str, Any]:
        with closing(self._db()) as db:
            if person:
                rows = db.execute("SELECT e.category, COUNT(DISTINCT e.seq) FROM events e "
                                  "JOIN participants p ON p.seq = e.seq AND p.person = ? "
                                  "WHERE e.seq < ? GROUP BY e.category", (person, self._read_limit())).fetchall()
            else:
                rows = db.execute("SELECT category, COUNT(*) FROM events WHERE seq < ? GROUP BY category", (self._read_limit(),)).fetchall()
        return dict(rows)
