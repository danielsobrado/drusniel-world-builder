"""Who learns whom the player has slain, and what they do about it (simulation/reckoning.py)."""

import pytest
from fastapi.testclient import TestClient

from world_sim.api.app import create_app
from world_sim.narration.draft import DraftWriter
from world_sim.simulation.lab import Lab
from world_sim.simulation.people.relationships import Ties
from world_sim.simulation.reckoning import revenge_chance

GAME = {"name": "World below", "seed": 1212, "scope": {"type": "delved"}}


class Game:
    def __init__(self, client):
        self.client, self.manager = client, client.app.state.scenarios
        self.sid = client.post("/api/scenarios", json=GAME).json()["data"]["id"]
        self.base = f"/api/scenarios/{self.sid}"
        self.night([], days=0)

    @property
    def people(self):
        return {p.id: p for p in self.manager.session(self.sid).state.cast.people}

    def night(self, slain, *, days=1, **evidence):
        body = {"slain": slain, "evidence": [{"person": pid, **evidence} for pid in slain]}
        assert self.client.post(f"{self.base}/outlaws", json=body).status_code == 200
        if days:
            assert self.client.post(f"{self.base}/step", json={"days": days}).status_code == 200

    def towns(self):
        return list(self.client.get(f"{self.base}/export/game").json()["data"]["files"].values())

    def band_with_kin(self, role="worker"):
        """An outlaw with a relative at home, that relative, and the rest of the band."""
        cast, people = self.manager.session(self.sid).state.cast, self.people
        ties = Ties(cast.relationships, cast.relSeq)
        for p in people.values():
            for kind in ("parent", "sibling"):
                for r in ties.of(p.id, kind):
                    other = people[ties.other(r, p.id)]
                    if p.role == "outlaw" and p.alive and other.role == role:
                        return p, other, [x for x in people.values() if x.routeId == p.routeId and x.id != p.id]
        raise AssertionError("no such family")

    def regard(self, pid):
        return next((r.get("regard") for t in self.towns() for r in t["residents"] if r["id"] == pid), None)


@pytest.fixture
def game(fresh_model):
    with TestClient(create_app(fresh_model, provider=DraftWriter())) as client:
        yield Game(client)


def test_nobody_knows_where_nobody_saw_it_or_lived_to_tell(game):
    outlaw, relative, band = game.band_with_kin()
    game.night([outlaw.id, band[0].id], witnesses=[band[0].id], trace=0)
    assert game.regard(relative.id) is None and not any("guards" in town for town in game.towns())
    assert not game.people[outlaw.id].alive


def test_a_comrade_tells_the_family_and_not_the_guards(game):
    outlaw, relative, band = game.band_with_kin()
    game.night([outlaw.id], witnesses=[band[0].id], trace=0)
    assert game.regard(relative.id) == "grudge" and not any("guards" in town for town in game.towns())


def test_the_bold_take_revenge_once_and_the_careful_never(game, monkeypatch):
    revenge = game.manager.rules(game.manager.session(game.sid))["economy"]["reckoning"]["revenge"]
    outlaw, relative, band = game.band_with_kin()
    def as_if(**traits):
        return relative.model_copy(update={"personality": relative.personality.model_copy(update=traits)})

    bold, careful = as_if(caution=0.1, honesty=0.1), as_if(caution=1.0)
    assert revenge_chance(bold, "son", False, revenge) > revenge_chance(bold, "son", True, revenge) > 0
    assert revenge_chance(bold, "brother", False, revenge) < revenge_chance(bold, "son", False, revenge) <= revenge["most"]
    assert revenge_chance(careful, "son", False, revenge) == 0

    monkeypatch.setattr("world_sim.simulation.reckoning.revenge_chance", lambda *_: 1.0)
    game.night([outlaw.id], witnesses=[band[0].id], days=revenge["days"][1])
    game.night([])
    sworn = game.people[relative.id]
    assert sworn.role == "outlaw" and sworn.businessId is None and sworn.routeId == outlaw.routeId
    rows = [r for town in game.towns() for r in town["outlaws"] or [] if r.get("avenger")]
    assert [(r["id"], r["regard"]) for r in rows] == [(relative.id, "grudge")]
    checksum = game.manager.session(game.sid).checksum
    game.night([], days=0)
    assert game.manager.session(game.sid).checksum == checksum, "sworn once"
    game.night([relative.id], trace=0, days=40)
    assert not game.people[relative.id].alive
    assert Lab(game.manager).validate(game.sid)["passed"]
    assert game.client.post(f"{game.base}/replay", json={}).json()["data"]["matches"]


def test_guards_follow_traces_lose_patience_and_let_it_rest(game):
    guards = game.manager.rules(game.manager.session(game.sid))["economy"]["reckoning"]["guards"]
    outlaw, _, band = game.band_with_kin()
    sid = outlaw.settlementId
    neighbour = next(p.id for p in game.people.values() if p.settlementId == sid and p.role == "worker")
    game.client.post(f"{game.base}/meetings", json={"people": [neighbour]})
    town = lambda: next(t for t in game.towns() if t["settlementId"] == sid)  # noqa: E731
    game.night([outlaw.id], trace=1)
    assert town()["guards"] == {"known": 1, "turnAway": False}
    for _ in range(4):
        alive = [p.id for p in game.people.values() if p.alive and p.routeId == outlaw.routeId]
        game.night(alive, trace=1, days=30)
    assert town()["guards"]["turnAway"]
    game.night([], days=guards["forget"])
    assert "guards" not in town()
