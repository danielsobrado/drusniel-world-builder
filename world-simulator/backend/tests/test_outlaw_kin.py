"""Outlaws' families at home, and how word of the player goes round a family (simulation/outlaw_kin.py, people/regard.py)."""

from fastapi.testclient import TestClient

from world_sim.api.app import create_app
from world_sim.narration.draft import DraftWriter
from world_sim.simulation.economy.bandits import CAMP
from world_sim.simulation.lab import Lab
from world_sim.simulation.people.relationships import Ties

GAME = {"name": "World below", "seed": 1212, "scope": {"type": "delved"}}      # as in the game's config/sleep.yaml
KIN = ("parent", "sibling", "spouse")


def _rows(client, base):
    files = client.get(f"{base}/export/game").json()["data"]["files"].values()
    return {row["id"]: row for document in files for row in [*document["residents"], *(document["outlaws"] or [])]}


def test_families_hear_of_the_player_and_hold_the_slain_against_them(fresh_model):
    with TestClient(create_app(fresh_model, provider=DraftWriter())) as client:
        manager = client.app.state.scenarios
        sid = client.post("/api/scenarios", json=GAME).json()["data"]["id"]
        base = f"/api/scenarios/{sid}"
        client.post(f"{base}/outlaws", json={})
        session = manager.session(sid)
        state, checksum = session.state, session.checksum
        people, ties = {p.id: p for p in state.cast.people}, Ties(state.cast.relationships, state.cast.relSeq)
        camps = {r.id for r in state.trade.routes if r.lair == CAMP}
        kin = {p.id: ties.other(r, p.id) for p in people.values() if p.routeId in camps for kind in KIN for r in ties.of(p.id, kind)}
        assert len(kin) > 50 and len(set(kin.values())) == len(kin)
        for outlaw, relative in kin.items():
            a, b = people[outlaw], people[relative]
            assert (a.family, a.settlementId, a.identity.ancestryId) == (b.family, b.settlementId, b.identity.ancestryId)
            assert b.role not in ("outlaw", "imprisoned", "child")
        client.post(f"{base}/outlaws", json={})
        assert manager.session(sid).checksum == checksum, "asked again, nothing changes"

        outlaw, bereaved = next((o, k) for o, k in kin.items() if people[k].role == "retired")       # too old to take revenge
        comrade = next(p.id for p in people.values() if p.routeId == people[outlaw].routeId and p.id != outlaw)
        met, spouse = next((r.a, r.b) for r in state.cast.relationships if r.kind == "spouse" and r.active
                           and not {r.a, r.b} & set(kin.values()) and people[r.a].role not in ("outlaw", "imprisoned")
                           and people[r.b].role not in ("outlaw", "imprisoned"))
        client.post(f"{base}/outlaws", json={"slain": [outlaw], "evidence": [{"person": outlaw, "witnesses": [comrade]}]})
        client.post(f"{base}/meetings", json={"people": [met, bereaved]})
        assert "regard" not in _rows(client, base)[spouse], "word goes round overnight"
        client.post(f"{base}/step", json={"days": 1})
        rows = _rows(client, base)
        slain = f"{people[outlaw].name} {people[outlaw].family}"
        assert rows[bereaved]["regard"] == "grudge" and slain in rows[bereaved]["greeting"], "though they have met"
        assert rows[spouse]["regard"] == "heard" and f"{people[met].name} {people[met].family} spoke of" in rows[spouse]["greeting"]
        assert rows[met]["regard"] == "met"
        client.post(f"{base}/step", json={"days": 60})
        assert _rows(client, base).get(bereaved, {"regard": "grudge"})["regard"] == "grudge"
        assert Lab(manager).validate(sid)["passed"]
        assert client.post(f"{base}/replay", json={}).json()["data"]["matches"]
