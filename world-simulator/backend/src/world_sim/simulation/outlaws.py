"""
Outlaws with a camp of their own, as the game meets them: a named band on every road out of a
town, drawn from that town's people. A camp is founded once; from then on the ordinary month
decides who is caught, gives up or joins, and `muster` names those who fill the gaps. Whoever the
player slays dies here too: the town has one person fewer and the band one man fewer, until the
next month closes.
"""

import random
from collections import Counter
from typing import Any

from ..peoples.physiology import person_rules
from ..peoples.population import combined
from .contracts import ScenarioState, SettlementState
from .economy.bandits import CAMP
from .economy.contracts import Route
from .economy.step import with_food_need
from .engine import assert_consistent
from .history.chronicle import chronicle
from .history.contracts import HistoryEvent
from .people.backstory import with_backstory
from .people.contracts import Person
from .people.family import BANDS, bury
from .people.focus import promote
from .people.generate import age_years, band_of
from .people.life import Month, unseat
from .people.relationships import Ties
from .society import update_society
from .travel_news import remember

FIRST = 10_000          # people who come into focus between two months are counted apart from the month's own


def month_now(state: ScenarioState, rules: dict[str, Any]) -> Month:
    cast = state.cast
    return Month(state.date.day, state.seed, rules["simulation"]["people"], rules["economy"], {t.id: t for t in state.trade.traders},
                 rules["simulation"]["history"]["recentEvents"], Ties(cast.relationships, cast.relSeq), dict(cast.seq),
                 {p.id: p for p in cast.people}, counter=FIRST)


def settled(state: ScenarioState, rules: dict[str, Any], what: str) -> ScenarioState:
    assert_consistent(state.settlements, state.cast, state.trade, rules, f"after {what}", month_close=False)
    return state


def found_camps(state: ScenarioState, rules: dict[str, Any]) -> tuple[ScenarioState, list[HistoryEvent]]:
    """Gives every road on land a camp, unless it has a lair. The same state where there is nothing to do."""
    least, most = rules["economy"]["camps"]["band"]
    open_roads = {r.id for r in state.trade.routes if r.mode == "land" and r.lair is None}
    if not open_roads:
        return state, []
    m, towns, cast = month_now(state, rules), {s.settlementId: s for s in state.settlements}, state.cast
    households, dwellings, budget, routes = list(cast.households), list(cast.dwellings), dict(cast.budget), []
    named = Counter(p.routeId for p in cast.people if p.alive and p.role == "outlaw")
    for route in state.trade.routes:
        if route.id in open_roads:
            band = max(route.bandits, random.Random(f"{state.seed}:{route.id}:camp").randint(least, most))
            route = route.model_copy(update={"bandits": band, "floor": least, "lair": CAMP})
            joining = max(0, min(band, most) - named[route.id])
            for _ in range(joining):
                promote(m.people, towns[route.settlementId], cast, m, households, dwellings, {}, route=route)
            budget[route.settlementId] = budget.get(route.settlementId, 0) + joining
        routes.append(route)
    cast = cast.model_copy(update={"people": list(m.people.values()), "households": households, "dwellings": dwellings, "seq": m.seq,
                                   "relationships": m.ties.items, "relSeq": m.ties.seq, "budget": budget,
                                   "arrivals": cast.arrivals + len(m.incidents)})
    trade, seq, day = state.trade.model_copy(update={"routes": routes}), state.historySeq, state.date.day
    cast, trade, events = chronicle(m.incidents, cast, trade, seq, day, rules, precision="day")
    cast, past = with_backstory(cast, seq + len(events), day, state.settlements, rules, state.seed)
    events += past
    return settled(state.model_copy(update={"cast": cast, "trade": trade, "historySeq": seq + len(events)}), rules, "camps"), events


def _without(town: SettlementState, p: Person, day: int, rules: dict[str, Any]) -> SettlementState:
    """The town with one person fewer, of their people and age."""
    cfg = rules["simulation"]["people"]
    band = BANDS[band_of(age_years(p, day, cfg), person_rules(cfg, p.identity.ancestryId))]
    groups = town.ancestries or {None: town.cohorts}
    key = p.identity.ancestryId if p.identity.ancestryId in groups else next(iter(groups))
    # The aggregate ages people on its own: where it has none of that age, one is taken from the fullest band.
    if not getattr(groups[key], band):
        band = max(("adults", "elders", "children"), key=lambda b: getattr(groups[key], b))
    groups = {**groups, key: groups[key].model_copy(update={band: max(0, getattr(groups[key], band) - 1)})}
    cohorts = combined(groups)
    society = update_society(town.society, cohorts, rules["society"], rules["simulation"]["calendar"]["daysPerMonth"])
    return town.model_copy(update={"ancestries": groups if town.ancestries else {}, "cohorts": cohorts, "population": cohorts.total,
                                   "deaths": town.deaths + town.population - cohorts.total,
                                   "society": with_food_need(society, town.economy, rules)})


def _fewer(route: Route, slain: Counter) -> Route:
    return route.model_copy(update={"bandits": max(0, route.bandits - slain[route.id])}) if slain[route.id] else route


def slay(state: ScenarioState, ids: list[str], rules: dict[str, Any]) -> tuple[ScenarioState, list[HistoryEvent]]:
    """Outlaws the player has slain. Anybody else, and whoever is dead already, is left as they are."""
    m, towns = month_now(state, rules), {s.settlementId: s for s in state.settlements}
    roads, slain = {r.id: r for r in state.trade.routes}, Counter()
    for pid in dict.fromkeys(ids):
        p = m.people.get(pid)
        if p is None or not p.alive or p.role != "outlaw":
            continue
        road = roads[p.routeId]
        m.people[pid] = bury(p, m, False, slain=f"{p.name} {p.family}, outlaw on the {road.settlementName} road, was slain by a traveller")
        slain[road.id] += 1
        towns[p.settlementId] = _without(towns[p.settlementId], p, m.day, rules)
    if not slain:
        return state, []
    settlements = [towns[s.settlementId] for s in state.settlements]
    unseat(m, [towns[sid] for sid in {roads[rid].settlementId for rid in slain}])
    cast = state.cast.model_copy(update={"people": list(m.people.values()), "relationships": m.ties.items, "relSeq": m.ties.seq,
                                         "deaths": state.cast.deaths + slain.total()})
    trade = state.trade.model_copy(update={"routes": [_fewer(r, slain) for r in state.trade.routes]})
    cast, trade, events = chronicle(m.incidents, cast, trade, state.historySeq, m.day, rules, source="player", precision="day")
    sim = rules["simulation"]
    knowledge = sim["people"]["knowledge"]
    travel = remember(state.travel, events, knowledge.get("rumourMinImportance", knowledge["minImportance"]),
                      sim["travel"]["newsPerSettlement"])
    return settled(state.model_copy(update={"settlements": settlements, "cast": cast, "trade": trade, "travel": travel,
                                             "historySeq": state.historySeq + len(events)}), rules, "a fight"), events
