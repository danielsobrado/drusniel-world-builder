"""Only a few scenarios keep their state in memory; parking one must never lose or change anything."""

import asyncio
import dataclasses
import json
import threading

import pytest
from fastapi.testclient import TestClient

from world_sim.api.app import create_app
from world_sim.api.errors import ApiError
from world_sim.simulation.contracts import CreateScenario
from world_sim.simulation.engine import advance, state_checksum
from world_sim.simulation.manager import ScenarioManager
from world_sim.simulation.rules import fingerprint, freeze


@pytest.fixture
def model(fresh_model):
    """Two scenarios may stay resident."""
    simulation = {**fresh_model.config.simulation, "sessions": {"maxResident": 2}}
    return dataclasses.replace(fresh_model, config=dataclasses.replace(fresh_model.config, simulation=simulation))


@pytest.fixture
def manager(model):
    """baseline-pilot, one, two and three, in that order of use: the last two are resident."""
    manager = ScenarioManager(model)
    for name in ("One", "Two", "Three"):
        manager.create(CreateScenario(name=name))
    assert sorted(manager.sessions) == ["three", "two"] and sorted(manager._parked) == ["baseline-pilot", "one"]
    return manager


def test_listing_shows_every_scenario_without_loading_the_parked_ones(manager, monkeypatch):
    monkeypatch.setattr(manager, "_load", lambda _: pytest.fail("listing loaded a scenario"))
    assert {row["id"] for row in manager.statuses()} == {"baseline-pilot", "one", "two", "three"}


def test_a_restart_keeps_the_limit_and_lists_the_same_rows(manager, model):
    reloaded = ScenarioManager(model)
    assert len(reloaded.sessions) == 2 and len(reloaded._parked) == 2
    for old, new in zip(manager.statuses(), reloaded.statuses(), strict=True):
        assert {**new, "revisions": None} == {**old, "revisions": None}


def test_the_least_recently_used_scenario_is_parked(manager):
    manager.session("two")
    manager.session("one")
    assert sorted(manager.sessions) == ["one", "two"]


def test_parking_keeps_state_events_timings_and_the_future(manager, model):
    manager.step("one", 60)
    before = manager.session("one")
    expected = (before.checksum, before.meta.model_dump(), [e.model_dump() for e in before.events], list(before.perf))
    manager.session("two")
    manager.session("three")
    assert "one" not in manager.sessions

    after = manager.session("one")
    assert after is not before
    assert (after.checksum, after.meta.model_dump(), [e.model_dump() for e in after.events], list(after.perf)) == expected
    assert asyncio.run(manager.replay("one"))["matches"]


def test_a_parked_scenario_has_the_same_future_as_one_that_stayed_loaded(manager, model):
    manager.step("one", 60)
    stayed = ScenarioManager(model)
    assert manager.session("one").checksum == stayed.session("one").checksum
    unbroken = manager.session("one").state
    manager.session("two")
    manager.session("three")
    assert "one" not in manager.sessions

    again = manager.session("one")
    assert again.state is not unbroken
    # The checksum sorts keys, so it cannot see an order change; the engine's results depend on that order.
    assert json.dumps(again.state.model_dump()) == json.dumps(unbroken.model_dump())
    rules = manager.rules(again)
    expected, _ = advance(unbroken, 720, rules)
    manager.step("one", 720)
    assert manager.session("one").checksum == state_checksum(expected)


def test_revisions_never_repeat_after_a_reload(manager):
    seen = manager.status(manager.session("one"))["revisions"]
    manager.session("two")
    manager.session("three")
    manager.step("one", 30)
    after = manager.status(manager.session("one"))["revisions"]
    assert all(after[domain] > seen[domain] for domain in seen), "a client would keep showing old data"


@pytest.mark.parametrize("use", [{"dirty": True}, {"busy": True}, {"stopping": True}, {"readers": 1}, {"error": "failed"}])
def test_scenarios_in_use_or_unsaved_stay_resident(manager, use):
    held = manager.session("two")
    for name, value in use.items():
        setattr(held, name, value)
    for other in ("three", "one", "baseline-pilot", "three"):
        manager.session(other)
    assert manager.session("two") is held


def test_a_running_scenario_stays_resident(manager):
    async def scenario():
        held = manager.run("two", 1)
        held.dirty = False
        for other in ("three", "one", "baseline-pilot"):
            manager.session(other)
        assert manager.session("two") is held
        await manager.pause("two")

    asyncio.run(scenario())


def test_a_failed_save_keeps_the_change_in_memory(manager, monkeypatch):
    def full(*_):
        raise OSError("disk full")

    with monkeypatch.context() as patch:
        patch.setattr(manager.store, "save", full)
        with pytest.raises(OSError, match="disk full"):
            manager.step("two", 30)
    for other in ("three", "one", "baseline-pilot"):
        manager.session(other)
    assert manager.session("two").state.date.day == 30


def test_an_export_thread_holds_its_scenario_even_when_the_request_is_cancelled(manager):
    async def scenario():
        started, finish = threading.Event(), threading.Event()

        def work(scenario_id):
            started.set()
            finish.wait(5)
            return scenario_id

        held = manager.session("two")
        request = asyncio.create_task(manager.in_thread(work, "two"))
        await asyncio.to_thread(started.wait, 5)
        request.cancel()
        with pytest.raises(asyncio.CancelledError):
            await request
        assert held.readers == 1
        for other in ("three", "one", "baseline-pilot"):
            manager.session(other)
        assert manager.session("two") is held
        finish.set()
        while held.readers:
            await asyncio.sleep(0.01)

    asyncio.run(asyncio.wait_for(scenario(), 10))


def test_parked_scenarios_still_count_and_keep_their_ids(manager):
    assert manager.create(CreateScenario(name="One")).meta.id == "one-2"
    manager.limits = {**manager.limits, "maxScenarios": 5}
    with pytest.raises(ApiError, match="At most 5"):
        manager.create(CreateScenario(name="Six"))


def test_a_label_uses_the_frozen_calendar_of_a_parked_scenario(manager):
    state = manager.session("one").state
    expected = manager.labeller(state)(400)
    manager.session("two")
    manager.session("three")
    manager.config = {**manager.config, "calendar": {**manager.config["calendar"], "daysPerMonth": 10}}
    assert manager.labeller(state)(400) == expected


def test_a_parked_file_that_breaks_is_reported_and_one_that_cannot_be_read_is_retried(manager, monkeypatch):
    def locked(_):
        raise PermissionError("locked")

    with monkeypatch.context() as patch:
        patch.setattr(manager.store, "load", locked)
        with pytest.raises(PermissionError):
            manager.session("one")
    assert manager.session("one").meta.id == "one"

    path = manager.store._dir("baseline-pilot") / "scenario.json"
    path.write_text("{", encoding="utf-8")
    with pytest.raises(ApiError) as err:
        manager.session("baseline-pilot")
    assert err.value.code == "unloadable" and "baseline-pilot" in manager.unloadable
    assert path.read_text(encoding="utf-8") == "{", "the file is left untouched"


def test_branching_from_and_comparing_parked_scenarios(manager):
    snap = manager.snapshot("one", "start")
    manager.session("two")
    manager.session("three")
    branch = manager.create(CreateScenario(name="Branch", fromScenarioId="one", fromSnapshotId=snap.id))
    assert branch.meta.parent.scenarioId == "one" and len(manager.sessions) == 2


def test_parked_scenarios_answer_over_the_api(manager, model):
    client = TestClient(create_app(model))
    ids = [row["id"] for row in client.get("/api/scenarios").json()["data"]]
    assert len(ids) == 4
    for scenario_id in ids:
        for path in ("", "/summary", "/travel", "/export/game"):
            assert client.get(f"/api/scenarios/{scenario_id}{path}").status_code == 200


def test_the_limit_is_not_a_frozen_rule(fresh_model, model):
    assert fingerprint(freeze(fresh_model.config.rules)) == fingerprint(freeze(model.config.rules))
