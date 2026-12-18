"""PR9: the versioned game export of a scenario's named people."""

import json

import yaml
from fastapi.testclient import TestClient

from world_sim.api.app import create_app
from world_sim.narration.draft import DraftWriter
from world_sim.narration.service import Narrator
from world_sim.simulation.scope import delved_towns

BASE = "/api/scenarios/baseline-pilot"


def test_the_export_lists_each_town_and_its_people_with_stable_ids(fresh_model, tmp_path, monkeypatch):
    monkeypatch.setitem(fresh_model.config.simulator["gameExport"], "directory", str(tmp_path / "world-sim"))
    with TestClient(create_app(fresh_model, provider=DraftWriter())) as client:
        client.post(f"{BASE}/step", json={"days": 90})
        preview = client.get(f"{BASE}/export/game").json()["data"]
        index, files = preview["index"], preview["files"]
        assert index["schema"] == "drusniel-world-sim-game-export" and index["version"] == 1
        assert {s["sourceId"] for s in index["settlements"]} == {60, 113, 238}
        state = client.app.state.scenarios.session("baseline-pilot").state
        for entry in index["settlements"]:
            doc = files[entry["file"]]
            assert doc["settlementId"] == f"settlement:azgaar-burg:{entry['sourceId']}"
            expected = {p.id for p in state.cast.people if p.alive and p.settlementId == doc["settlementId"]
                        and p.role not in ("outlaw", "imprisoned")}
            assert {r["id"] for r in doc["residents"]} == expected, "everyone in the streets, nobody on the road or in prison"
            assert all(r["introduction"]["text"] and r["name"] and r["mood"] for r in doc["residents"])
            tiers = [r["tier"] for r in doc["residents"]]
            assert tiers == sorted(tiers, key=["major", "standard", "basic"].index), "the most prominent first"

        written = client.post(f"{BASE}/export/game", json={}).json()["data"]
        on_disk = json.loads((tmp_path / "world-sim" / "index.json").read_text(encoding="utf-8"))
        assert on_disk["stateChecksum"] == written["stateChecksum"] == index["stateChecksum"]
        first = index["settlements"][0]["file"]
        assert json.loads((tmp_path / "world-sim" / first).read_text(encoding="utf-8")) == files[first]
        assert client.get(f"{BASE}/export/game").json()["data"] == preview, "the same state exports the same documents"


def test_the_games_own_scenario_names_the_people_of_every_town_in_the_rock(fresh_model):
    """What the game asks for (config/sleep.yaml): one scenario, small enough to live through a night in."""
    scenario = yaml.safe_load((fresh_model.config.root.parent / "config/sleep.yaml").read_text(encoding="utf-8"))["simulator"]["scenario"]
    with TestClient(create_app(fresh_model, provider=DraftWriter())) as client:
        body = {key: scenario[key] for key in ("name", "seed", "scope")}
        assert client.post("/api/scenarios", json=body).json()["data"]["id"] == scenario["id"]
        base = f"/api/scenarios/{scenario['id']}"
        assert client.post(f"{base}/step", json={"days": 1}).status_code == 200
        listed = client.get(f"{base}/export/game").json()["data"]["index"]["settlements"]
    regions = delved_towns(fresh_model)
    assert {row["settlementId"] for row in listed} == set(regions) and set(regions.values()) == {"umbrakor", "stonehold"}
    assert all(row["residents"] for row in listed)


def test_one_context_builder_tells_the_same_of_everybody_as_one_for_each(fresh_model):
    with TestClient(create_app(fresh_model, provider=DraftWriter())) as client:
        client.post(f"{BASE}/step", json={"days": 90})
        narrator = Narrator(client.app.state.scenarios, fresh_model.config.llm, DraftWriter())
        shared = narrator.contexts("baseline-pilot")
        for person in client.app.state.scenarios.session("baseline-pilot").state.cast.people:
            assert shared.build(person.id) == narrator.context("baseline-pilot", person.id)
