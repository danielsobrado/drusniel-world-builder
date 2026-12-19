import json

from world_sim.config import SIMULATOR_ROOT
from world_sim.export.needs import SCHEMA, town_needs, underground_towns, write_underground_towns
from world_sim.simulation.engine import advance, baseline_state


def test_every_town_in_the_rock_states_what_it_has_to_hold(ilondar, tmp_path):
    document = underground_towns(ilondar, seed=1212, start_year=1212)
    umbra = [s for s in ilondar.audit["settlements"] if s["stateName"] == "Umbra'kor"]
    towns = document["towns"]
    def region(name):
        return {key for key, town in towns.items() if town["region"] == name}

    assert document["schema"] == SCHEMA and region("umbrakor") == {str(s["sourceId"]) for s in umbra}
    # The dwarves of Stonehold keep a hold behind each town (the map calls the state Ironpeak); its orcs and its drow do not.
    holds = {str(s["sourceId"]) for s in ilondar.audit["settlements"]
             if s["stateName"] == "Ironpeak" and s["cultureId"] == "culture:azgaar:10"}
    assert holds and region("stonehold") == holds and len(towns) == len(umbra) + len(holds)
    for record in umbra:
        town = document["towns"][str(record["sourceId"])]
        assert town["population"] == record["population"] and town["households"] > 0 and sum(town["dwellings"].values()) > 0
        assert ("fishery" in town["businesses"]) == bool(record["port"])
    path = write_underground_towns(document, tmp_path)
    assert json.loads(path.read_text(encoding="utf-8")) == document


def test_the_committed_file_is_what_the_simulator_says_today(ilondar):
    committed = json.loads((SIMULATOR_ROOT.parent / "public/world-sim/underground-towns.json").read_text(encoding="utf-8"))
    assert committed == underground_towns(ilondar, seed=1212, start_year=1212), "run: uv run python -m world_sim.cli.town_needs"


def test_needs_follow_the_simulation(ilondar):
    sid = "settlement:azgaar-burg:113"
    state = baseline_state(ilondar, scenario_id="needs", settlement_ids=[sid], seed=5, start_year=1212)
    later, _ = advance(state, 720, ilondar.config.rules)
    assert town_needs(later.settlements[0])["population"] == later.settlements[0].population != state.settlements[0].population
