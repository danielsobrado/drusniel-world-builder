"""
What somebody thinks of the player: a grudge for a relative they are known to have slain, else that the two have met,
else that a relative who met them has told of it. Derived from the record, never stored.
"""

from typing import Any

from .contracts import Person
from .relationships import Ties

SLAIN = "slain"                        # the cause of death of whom the player has killed
APART = ("outlaw", "imprisoned")       # they bring no news home, and get none
RELATION = {"parent": {"male": "father", "female": "mother"}, "child": {"male": "son", "female": "daughter"},
            "sibling": {"male": "brother", "female": "sister"}, "spouse": {"male": "husband", "female": "wife"}}


def family_of(pid: str, people: dict[str, Person], ties: Ties) -> list[tuple[Person, str]]:
    """Relatives, living and dead, and what each is to the person."""
    found = [(x, "parent") for x in ties.parents(pid)] + [(x, "child") for x in ties.children(pid)]
    found += [(ties.other(r, pid), kind) for kind in ("spouse", "sibling") for r in ties.of(pid, kind, active=False)]
    return [(people[x], RELATION[kind][people[x].sex]) for x, kind in found if x in people]


def regard(p: Person, people: dict[str, Person], ties: Ties, met: dict[str, int],
           blame: dict[str, set[str]], today: int) -> dict[str, Any] | None:
    """`met`: the day each person met the player; `blame`: who knows that the player slew a person.
    None: the player is a stranger to them."""
    family = family_of(p.id, people, ties)

    def of(kind: str, relative: Person, relation: str) -> dict[str, Any]:
        return {"kind": kind, "relative": f"{relative.name} {relative.family}", "relation": relation}

    slain = [(x, relation) for x, relation in family if p.id in blame.get(x.id, ())]
    if slain:
        return of("grudge", *max(slain, key=lambda row: (row[0].deathDay, row[0].id)))
    if p.id in met:
        return {"kind": "met"}
    if p.role in APART:
        return None
    told = [(x, relation) for x, relation in family if x.alive and x.role not in APART and x.settlementId == p.settlementId
            and met.get(x.id, today) < today]
    return of("heard", *min(told, key=lambda row: (met[row[0].id], row[0].id))) if told else None
