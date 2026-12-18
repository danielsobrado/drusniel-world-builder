"""Whom the player has met in the game, and how they remember it (simulation/meetings.py)."""

import pytest
from fastapi.testclient import TestClient

from world_sim.api.app import create_app
from world_sim.narration.draft import DraftWriter
from world_sim.simulation.calendar import ago
from world_sim.simulation.lab import Lab

BASE = "/api/scenarios/baseline-pilot"


def _greetings(client, *regards):
    files = client.get(f"{BASE}/export/game").json()["data"]["files"].values()
    return {row["id"]: row["greeting"] for document in files for row in [*document["residents"], *(document["outlaws"] or [])]
            if row.get("regard") in regards}


def _meet(client, *people):
    return client.post(f"{BASE}/meetings", json={"people": people}).status_code


def test_whom_the_player_has_met_knows_them_the_next_day(fresh_model):
    with TestClient(create_app(fresh_model, provider=DraftWriter())) as client:
        manager = client.app.state.scenarios
        client.post(f"{BASE}/outlaws", json={})
        cast = manager.session("baseline-pilot").state.cast.people
        worker, outlaw = (next(p.id for p in cast if p.role == role) for role in ("worker", "outlaw"))
        assert _greetings(client, "met", "heard", "grudge") == {}
        assert _meet(client, worker, worker, outlaw, "npc:0:0") == 200
        checksum = manager.session("baseline-pilot").checksum
        assert _meet(client, worker) == 200 and manager.session("baseline-pilot").checksum == checksum, "only a first meeting counts"

        client.post(f"{BASE}/step", json={"days": 1})
        told = _greetings(client, "met")
        assert set(told) == {worker, outlaw} and told[outlaw] == "You again. We met yesterday."
        events = manager.archive("baseline-pilot").query(person=worker, kinds=["met-player"])
        assert [(e.source, e.day) for e in events] == [("player", 0)]
        client.post(f"{BASE}/step", json={"days": 64})
        assert _greetings(client, "met")[worker].endswith("We first met 2 months ago.")
        assert Lab(manager).validate("baseline-pilot")["passed"]
        assert client.post(f"{BASE}/replay", json={}).json()["data"]["matches"]


def test_the_dead_meet_nobody_and_talk_after_a_meeting_is_no_first_one(fresh_model):
    with TestClient(create_app(fresh_model, provider=DraftWriter())) as client:
        manager = client.app.state.scenarios
        client.post(f"{BASE}/outlaws", json={})
        cast = manager.session("baseline-pilot").state.cast.people
        worker, outlaw = (next(p.id for p in cast if p.role == role) for role in ("worker", "outlaw"))
        client.post(f"{BASE}/outlaws", json={"slain": [outlaw]})
        _meet(client, worker, outlaw)
        assert manager.met("baseline-pilot") == {worker}
        talk = client.post(f"{BASE}/people/{worker}/conversations", json={}).json()["data"]
        client.post(f"{BASE.rsplit('/', 1)[0]}/baseline-pilot/conversations/{talk['id']}/messages", json={"text": "Hello"})
        assert len(manager.archive("baseline-pilot").query(person=worker, kinds=["met-player"])) == 1


@pytest.mark.parametrize(("days", "said"), [(0, "today"), (1, "yesterday"), (2, "2 days ago"), (30, "1 month ago"), (359, "11 months ago"),
                                            (720, "2 years ago")])
def test_how_long_ago(days, said):
    assert ago(days, {"daysPerMonth": 30, "monthsPerYear": 12}) == said
