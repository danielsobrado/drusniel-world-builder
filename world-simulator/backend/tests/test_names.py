"""People's names by ancestry and sex: the Katz back-off chain, the per-ancestry styles and the cast that uses them."""

import random

import pytest

from world_sim.simulation.engine import baseline_state
from world_sim.simulation.people.contracts import NamePool
from world_sim.simulation.people.naming import MarkovNames, NameBook, family_name, given_name, style_of
from world_sim.simulation.people.naming.styles import SEXES

ANCESTRIES = ["human", "dwarf", "gnome", "elf", "darkElf", "goblin", "orc", "giant", "serpent", "draconic", "rakhnid"]


@pytest.fixture(scope="module")
def naming(config):
    return config.simulation["people"]["naming"]


def test_the_chain_makes_new_names_in_its_examples_style():
    chain = MarkovNames(["Aldwen", "Berrin", "Cathra", "Delia", "Elsbet", "Maren", "Merra", "Nella"], length=(3, 8),
                        reject=["(.)\\1\\1"])
    rng = random.Random(7)
    names = [n for _ in range(200) if (n := chain.name(rng))]
    assert len(names) > 100
    assert all(3 <= len(n) <= 8 and n.isalpha() and n[0].isupper() for n in names)
    assert not {n.lower() for n in names} & chain.examples
    assert all(n.lower()[:2] in chain.openings and n.lower()[-2:] in chain.closings for n in names)


def test_the_chain_is_deterministic_and_backs_off_to_shorter_contexts():
    chain = MarkovNames(["Torvin", "Torgek", "Varrin"], orders=(3, 2, 1), prior=0.01, length=(3, 10))
    assert [chain.name(random.Random(3)) for _ in range(3)] == [chain.name(random.Random(3))] * 3
    # A prior lets the third-order chain reach contexts it never saw; lower orders must then supply the next letter.
    rng = random.Random(11)
    assert all(chain._raw(rng) is not None for _ in range(500))


def test_a_chain_without_examples_is_refused():
    with pytest.raises(ValueError):
        MarkovNames([])


def test_every_ancestry_names_both_sexes_and_families(naming):
    book = NameBook(naming)
    for ancestry in ANCESTRIES:
        style = style_of(naming, ancestry)
        rng = random.Random(ancestry)
        for sex in SEXES:
            names = {book.given(ancestry, sex, rng) for _ in range(40)}
            assert None not in names and len(names) >= 10, (ancestry, sex)
            low, high = style.get("length", [3, 9])
            assert all(low <= len(n) <= high for n in names), (ancestry, sex, names)
            assert not {n.lower() for n in names} & {x.lower() for x in style[sex]}, (ancestry, sex)
        if style["family"]["kind"] != "culture":
            assert len({book.family(ancestry, rng) for _ in range(40)}) >= 15, ancestry


def test_unknown_and_unspecified_ancestries_are_named_as_humans(naming):
    assert style_of(naming, "unspecified") is style_of(naming, "human")
    assert style_of(naming, "no-such-people") is style_of(naming, "human")


def test_the_example_names_are_unique_within_each_style(naming):
    for key, style in naming["styles"].items():
        for part in ("female", "male"):
            if part in style:
                assert len(style[part]) == len({x.lower() for x in style[part]}), (key, part)


def test_the_pool_falls_back_to_shared_names_under_rules_frozen_before_naming():
    pool = NamePool(given=["Old"], family=["Shared"])
    rng = random.Random(1)
    assert given_name(pool, "dwarf", "male", rng, None) == "Old"
    assert family_name(pool, "dwarf", rng) == "Shared"


def test_a_newcomer_ancestry_is_named_on_the_spot(naming):
    pool = NamePool(given=["Old"], family=["Shared"], styles={})
    assert given_name(pool, "orc", "female", random.Random(2), naming) != "Old"


def test_the_cast_names_each_person_by_their_own_ancestry(ilondar):
    ids = [r["settlementId"] for r in ilondar.pilot["roles"]]
    state = baseline_state(ilondar, scenario_id="t", settlement_ids=ids, seed=1212, start_year=1212)
    households = {h.id: h for h in state.cast.households}
    traders = {t.name for t in state.trade.traders}
    for p in state.cast.people:
        pool = state.cast.names[p.settlementId]
        names = pool.styles[p.identity.ancestryId]
        assert p.role == "trader" and p.name in traders or p.name in getattr(names, p.sex), p
        assert p.family == households[p.householdId].family and p.family
    again = baseline_state(ilondar, scenario_id="t", settlement_ids=ids, seed=1212, start_year=1212)
    assert [(p.name, p.family) for p in again.cast.people] == [(p.name, p.family) for p in state.cast.people]
