"""Outlaws with camps of their own, and those the player slays (simulation/outlaws.py)."""

from collections import Counter

from fastapi.testclient import TestClient

from world_sim.api.app import create_app
from world_sim.narration.draft import DraftWriter
from world_sim.simulation.economy.bandits import CAMP
from world_sim.simulation.lab import Lab

BASE = "/api/scenarios/baseline-pilot"


def _bands(state):
    return Counter(p.routeId for p in state.cast.people if p.alive and p.role == "outlaw")


def test_every_road_on_land_gets_a_camp_of_named_outlaws_once(fresh_model):
    least, most = fresh_model.config.rules["economy"]["camps"]["band"]
    with TestClient(create_app(fresh_model, provider=DraftWriter())) as client:
        manager = client.app.state.scenarios
        before = manager.session("baseline-pilot").state
        assert client.get(f"{BASE}/export/game").json()["data"]["index"]
        assert client.post(f"{BASE}/outlaws", json={}).status_code == 200
        state, checksum = manager.session("baseline-pilot").state, manager.session("baseline-pilot").checksum
        bands, roads = _bands(state), [r for r in state.trade.routes if r.mode == "land"]
        assert roads and all(r.lair == CAMP and least <= bands[r.id] == r.bandits <= most for r in roads)
        assert [s.population for s in state.settlements] == [s.population for s in before.settlements], "they are people of the towns"
        client.post(f"{BASE}/outlaws", json={})
        assert manager.session("baseline-pilot").checksum == checksum, "asked again, nothing changes"

        files = client.get(f"{BASE}/export/game").json()["data"]["files"].values()
        camped = {r.settlementId for r in roads}
        for document in files:
            assert (document["outlaws"] is not None) == (document["settlementId"] in camped)
            assert not any(row["role"] == "outlaw" for row in document["residents"])


def test_whom_the_player_slays_is_dead_and_the_camp_finds_others_by_the_next_month(fresh_model):
    with TestClient(create_app(fresh_model, provider=DraftWriter())) as client:
        manager = client.app.state.scenarios
        client.post(f"{BASE}/outlaws", json={})
        state = manager.session("baseline-pilot").state
        road = next(r for r in state.trade.routes if r.lair == CAMP)
        band = [p.id for p in state.cast.people if p.routeId == road.id]
        worker = next(p.id for p in state.cast.people if p.role == "worker")
        population = {s.settlementId: s.population for s in state.settlements}
        assert client.post(f"{BASE}/outlaws", json={"slain": [*band, band[0], worker, "npc:0:0"]}).status_code == 200

        state = manager.session("baseline-pilot").state
        people = {p.id: p for p in state.cast.people}
        assert all(not people[pid].alive and people[pid].cause == "slain" for pid in band) and people[worker].alive
        assert next(r for r in state.trade.routes if r.id == road.id).bandits == 0
        lost = {s.settlementId: population[s.settlementId] - s.population for s in state.settlements}
        assert {sid: n for sid, n in lost.items() if n} == {road.settlementId: len(band)}
        event = next(e for e in manager.archive("baseline-pilot").query(person=band[0], limit=None) if e.kind == "died")
        assert event.source == "player" and "was slain by a traveller" in event.summary

        assert client.post(f"{BASE}/step", json={"days": 29}).status_code == 200
        assert _bands(manager.session("baseline-pilot").state)[road.id] == 0, "nobody comes before the month is over"
        client.post(f"{BASE}/step", json={"days": 1})
        state = manager.session("baseline-pilot").state
        assert _bands(state)[road.id] >= road.floor and not {p.id for p in state.cast.people if p.alive} & set(band)
        assert Lab(manager).validate("baseline-pilot")["passed"]
        assert client.post(f"{BASE}/replay", json={}).json()["data"]["matches"]


def test_camps_last(fresh_model):
    with TestClient(create_app(fresh_model, provider=DraftWriter())) as client:
        manager = client.app.state.scenarios
        client.post(f"{BASE}/outlaws", json={})
        client.post(f"{BASE}/step", json={"days": 360})
        client.post(f"{BASE}/step", json={"days": 360})
        state = manager.session("baseline-pilot").state
        least, most = fresh_model.config.rules["economy"]["camps"]["band"]
        bands = _bands(state)
        assert all(least <= bands[r.id] and r.bandits <= most for r in state.trade.routes if r.lair == CAMP)
        assert Lab(manager).validate("baseline-pilot")["passed"]
