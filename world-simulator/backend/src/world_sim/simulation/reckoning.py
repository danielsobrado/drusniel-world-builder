"""
What follows from the people the player has slain. Nobody knows who did it unless somebody saw the
player and lived to tell, or the guards followed the traces. The family then may take revenge, as
their character has it, and the guards of a town may have had enough. Every choice is made here once
and goes into the journal as made.
"""

import random
from collections.abc import Iterable
from typing import Any

from .contracts import Evidence, ScenarioState, SettlementState
from .economy.bandits import CAMP, security_workers
from .history.chronicle import chronicle
from .history.contracts import AVENGER, HistoryEvent
from .meetings import player_events
from .outlaws import month_now, settled
from .people.contracts import Person
from .people.notes import note
from .people.regard import family_of
from .people.relationships import Ties

Case = dict[str, Any]
ABLE = ("worker", "unemployed")        # the old, the young and caravan masters stay at home


def _watchfulness(town: SettlementState, rules: dict[str, Any]) -> float:
    """How well a town is guarded, 0 to 1."""
    needed = town.population / 1000 * rules["society"]["needs"]["securityPerThousand"]
    return min(1.0, security_workers(town) / needed) if needed else 0.0


def find_blame(state: ScenarioState, evidence: Iterable[Evidence], met: set[str], rules: dict[str, Any]) -> list[Case]:
    """Who learns that the player slew these people, `{victim, how, guards, told}`; nothing for a killing nobody can lay to them."""
    cfg = rules["economy"]["reckoning"]
    people, ties = {p.id: p for p in state.cast.people}, Ties(state.cast.relationships, state.cast.relSeq)
    towns = {s.settlementId: s for s in state.settlements}
    known_in = {people[pid].settlementId for pid in met if pid in people}
    cases = []
    for item in evidence:
        victim = people[item.person]
        town = towns[victim.settlementId]
        rng = random.Random(f"{state.seed}:{victim.id}:blame")
        traced = rng.random() < (item.trace * _watchfulness(town, rules) * (1 if town.settlementId in known_in else cfg["stranger"]))
        saw = [people[pid] for pid in item.witnesses if pid in people and people[pid].alive and pid != victim.id]
        # Outlaws do not talk to guards; others do, the more honest the likelier.
        honest = [w for w in saw if w.role not in ("outlaw", "imprisoned") and w.settlementId == town.settlementId]
        reported = any(random.Random(f"{state.seed}:{victim.id}:{w.id}:report").random() < cfg["report"] + w.personality.honesty
                       for w in honest)
        if not saw and not traced:
            continue
        kin = [p.id for p, _ in family_of(victim.id, people, ties) if p.alive]
        cases.append({"victim": victim.id, "how": "seen" if saw else "traces", "guards": reported or traced,
                      "told": list(dict.fromkeys([*kin, *(w.id for w in saw)]))})
    return cases


def lay_blame(state: ScenarioState, cases: list[Case], rules: dict[str, Any]) -> tuple[ScenarioState, list[HistoryEvent]]:
    people = {p.id: p for p in state.cast.people}

    def incident(case: Case) -> dict[str, Any]:
        victim = people[case["victim"]]
        who = "The guards" if case["guards"] else "Some"
        return {"kind": "blamed", "message": f"{who} learned that a traveller slew {victim.name} {victim.family}",
                "settlementId": victim.settlementId, "participants": [{"personId": pid, "role": "told"} for pid in case["told"]],
                "relatedEntities": [victim.id], "facts": {"victim": victim.id, "how": case["how"], "guards": case["guards"]},
                "category": "crime", "importance": 4, "visibility": "participants"}

    return player_events(state, [incident(case) for case in cases], rules)


def revenge_chance(p: Person, relation: str, has_young: bool, cfg: dict[str, Any]) -> float:
    """How likely somebody is to avenge a relative: the bold and the lawless are, the careful and those with much to lose are not."""
    traits, values = p.personality, p.profile.values if p.profile else []
    chance = cfg["base"] * (1 - traits.caution) * (1.5 - traits.honesty)
    chance *= cfg["temperament"].get(p.profile.temperament, 1) if p.profile else 1
    for value in values:
        chance *= cfg["values"].get(value, 1)
    chance *= cfg["sibling"] if relation in ("brother", "sister") else 1
    chance *= (cfg["working"] if p.role == "worker" else 1) * (cfg["young"] if has_young else 1)
    return min(cfg["most"], chance)


def find_avengers(state: ScenarioState, blamed: list[HistoryEvent], decided: set[str], rules: dict[str, Any]) -> list[list[str]]:
    """Relatives whose mind is made up by now, `[person, victim]`. `decided`: who has taken revenge up before."""
    cfg = rules["economy"]["reckoning"]["revenge"]
    people, ties = {p.id: p for p in state.cast.people}, Ties(state.cast.relationships, state.cast.relSeq)
    camps = {r.settlementId for r in state.trade.routes if r.lair == CAMP}
    out: dict[str, str] = {}
    for event in blamed:
        victim = str(event.facts["victim"])
        relations = {p.id: relation for p, relation in family_of(victim, people, ties)}
        for part in event.participants:
            p = people[part.personId]
            if p.id not in relations or p.id in decided or p.id in out or not p.alive or p.role not in ABLE or p.journeyId \
                    or p.settlementId not in camps:
                continue
            rng = random.Random(f"{state.seed}:{victim}:{p.id}:revenge")
            if state.date.day - event.day < rng.randint(*cfg["days"]):
                continue
            has_young = any(people[x].alive and people[x].role == "child" for x in ties.children(p.id))
            if rng.random() < revenge_chance(p, relations[p.id], has_young, cfg):
                out[p.id] = victim
    return [[pid, victim] for pid, victim in out.items()]


def avenge(state: ScenarioState, sworn: list[list[str]], rules: dict[str, Any]) -> tuple[ScenarioState, list[HistoryEvent]]:
    """They leave home and work and join the outlaws of their town."""
    m = month_now(state, rules)
    camps = {r.settlementId: r for r in state.trade.routes if r.lair == CAMP}
    joined: dict[str, int] = {}
    for pid, victim in sworn:
        p, slain = m.people[pid], m.people[victim]
        route = camps[p.settlementId]
        m.ties.end(pid, m.day, {"employer"})
        m.people[pid] = note(p, m, AVENGER, f"Took to the road to avenge {slain.name} {slain.family}",
                             message=f"{p.name} {p.family} took to the road to avenge {slain.name} {slain.family}",
                             related={"routeId": route.id, "relatedEntities": [victim], "category": "crime", "importance": 5,
                                      "visibility": "household"},
                             role="outlaw", routeId=route.id, businessId=None, profession=None, idleMonths=0)
        joined[route.id] = joined.get(route.id, 0) + 1
    cast = state.cast.model_copy(update={"people": list(m.people.values()), "relationships": m.ties.items, "relSeq": m.ties.seq})
    routes = [r.model_copy(update={"bandits": r.bandits + joined[r.id]}) if r.id in joined else r for r in state.trade.routes]
    cast, trade, events = chronicle(m.incidents, cast, state.trade.model_copy(update={"routes": routes}), state.historySeq, m.day, rules,
                                    precision="day")
    return settled(state.model_copy(update={"cast": cast, "trade": trade, "historySeq": state.historySeq + len(events)}), rules,
                   "an oath of revenge"), events


def is_avenger(p: Person) -> bool:
    return p.role == "outlaw" and any(e.kind == AVENGER for e in p.events)


def watch(town: SettlementState, state: ScenarioState, blamed: Iterable[HistoryEvent], rules: dict[str, Any]) -> dict[str, Any] | None:
    """How a town's guards stand to the player. Honest guards bear the death of outlaws longer, careful ones less long; they let
    it rest in time. None: they know of nothing."""
    cfg = rules["economy"]["reckoning"]["guards"]
    known = sum(1 for e in blamed if e.facts.get("guards") and e.settlementId == town.settlementId
                and state.date.day - e.day < cfg["forget"])
    if not known:
        return None
    posts = {b.id for b in town.society.businesses if b.sector == "security"}
    guards = [p.personality for p in state.cast.people if p.alive and p.role == "worker" and p.businessId in posts]
    temper = 1 + sum(g.honesty - g.caution for g in guards) / len(guards) if guards else 1
    return {"known": known, "turnAway": security_workers(town) > 0 and known >= max(1, round(cfg["patience"] * temper))}
