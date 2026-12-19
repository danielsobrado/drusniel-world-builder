import copy

import pytest
import yaml

from world_sim.cli.peoples import region_totals
from world_sim.config import SIMULATOR_ROOT
from world_sim.peoples.catalog import settlement_identity
from world_sim.peoples.regions import normalize_regions, region_of
from world_sim.simulation.engine import advance, baseline_state

CONFIG = SIMULATOR_ROOT.parent / "config"
REGIONS = yaml.safe_load((CONFIG / "region-peoples.yaml").read_text(encoding="utf-8"))["regions"]
REALMS = yaml.safe_load((CONFIG / "visual-identity.yaml").read_text(encoding="utf-8"))["loreRealms"]


def weights(model, record):
    return settlement_identity(record, model.audit["identity"], model.config.rules)


def test_every_town_on_the_map_has_a_row_for_its_region_and_people(ilondar):
    peoples = ilondar.config.peoples
    for record in ilondar.audit["settlements"]:
        civic, mix = weights(ilondar, record)
        people = civic.cultureId or civic.cultureSeedId
        region = region_of(peoples, record["stateName"], people)
        assert mix == peoples["regions"]["towns"][region][people], record["name"]
        assert sum(mix.values()) == pytest.approx(1)


def test_the_same_people_differ_by_region(ilondar):
    umbra = {record["stateName"]: weights(ilondar, record)[1] for record in ilondar.audit["settlements"]
             if record["cultureId"] == "culture:azgaar:8"}
    assert umbra["Umbra'kor"]["darkElf"] > umbra["Grukmar"]["darkElf"]
    assert umbra["Grukmar"]["goblin"] == pytest.approx(0.18)
    # One state, two regions, told apart by people.
    peoples = ilondar.config.peoples
    assert region_of(peoples, "Lumeshire", "zuraldarr") == "zuraldi"
    assert region_of(peoples, "Lumeshire", "lumish") == region_of(peoples, "lumeshire", None) == "lumeshire"
    assert region_of(peoples, "Neutral lands", "lumish") is None


def test_elenoria_is_elven_and_umbrakor_dark_elven_underground(ilondar):
    totals = region_totals(ilondar)
    share = {region: {race: count / sum(races.values()) for race, count in races.items()} for region, races in totals.items()}
    assert share["elenoria"]["elf"] > 0.9 and share["umbrakor"]["darkElf"] > 0.9
    settings = ilondar.config.peoples["regions"]["settings"]
    assert settings["elenoria"] == "canopy" and settings["umbrakor"] == "underground"
    assert set(share) == set(REALMS)


def test_a_simulated_town_starts_with_its_region_mix_and_people_follow_it(ilondar):
    sid = next(s["id"] for s in ilondar.audit["settlements"]
               if s["stateName"] == "Grukmar" and s["cultureId"] == "culture:azgaar:13" and s["population"] > 5000)
    state = baseline_state(ilondar, scenario_id="grukmar", settlement_ids=[sid], seed=3, start_year=1212)
    town = state.settlements[0]
    for race, percent in REGIONS["grukmar"]["towns"]["goblin-peoples"].items():
        assert town.ancestries[race].total / town.population == pytest.approx(percent / 100, abs=0.002)
    assert {p.identity.ancestryId for p in state.cast.people if p.settlementId == sid} <= set(town.ancestries)
    after, _ = advance(state, 60, ilondar.config.rules)
    assert sum(c.total for c in after.settlements[0].ancestries.values()) == after.settlements[0].population


def test_a_scenario_saved_without_regions_keeps_its_culture_mix(ilondar):
    rules = copy.deepcopy(ilondar.config.rules)
    del rules["peoples"]["regions"]
    record = next(s for s in ilondar.audit["settlements"] if s["cultureId"] == "culture:azgaar:1")
    _, mix = settlement_identity(record, ilondar.audit["identity"], rules)
    assert mix == rules["peoples"]["cultures"]["elenori"]["ancestryWeights"]


@pytest.mark.parametrize(("change", "message"), [
    (lambda r: r["elenoria"]["towns"]["elenori"].update(elf=90), "adds up to 94 percent"),
    (lambda r: r["elenoria"]["towns"]["elenori"].update(elves=1), "known races"),
    (lambda r: r["elenoria"]["towns"].update(elves={"elf": 100}), "not a known culture"),
    (lambda r: r["umbrakor"].update(setting="cellar"), "setting must be one of"),
    (lambda r: r.pop("contia"), "every lore realm once"),
    (lambda r: r["zuraldi"]["towns"].update(lumish={"human": 100}), "which both list lumish"),
])
def test_mistakes_in_the_file_are_named(ilondar, change, message):
    regions = copy.deepcopy(REGIONS)
    change(regions)
    with pytest.raises(ValueError, match=message):
        normalize_regions(regions, REALMS, ilondar.config.peoples["cultures"], ilondar.config.peoples["ancestries"])
