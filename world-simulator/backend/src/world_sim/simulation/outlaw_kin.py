"""
Outlaws of the camps come into focus alone, but they are people of the town. One who shares a
surname, a people and a fitting age with somebody at home turns out to be their brother, sister,
parent or child. Nobody is renamed, and nobody has more than one outlaw in the family this way.
"""

from collections import defaultdict
from typing import Any

from ..peoples.physiology import person_rules
from .contracts import ScenarioState
from .economy.bandits import CAMP
from .people.contracts import Person
from .people.relationships import Ties

AWAY = ("outlaw", "imprisoned", "child")
Link = list[str]          # [kind, a, b], as in Relationship


def _relation(outlaw: Person, other: Person, rules: dict[str, Any], orphans: set[tuple[str, str]]) -> Link | None:
    people = rules["simulation"]["people"]
    elder, younger = sorted((outlaw, other), key=lambda p: (p.birthDay, p.id))
    gap = (younger.birthDay - elder.birthDay) / people["daysPerYear"]
    if gap <= rules["economy"]["outlawKin"]["siblingGap"]:
        return ["sibling", elder.id, younger.id]
    oldest = person_rules(people, elder.identity.ancestryId).get("fertilityAges", [0, people["marryUntilAge"]])[1]
    buried = (younger.id, "mother" if elder.sex == "female" else "father") in orphans
    return ["parent", elder.id, younger.id] if people["parentMinAge"] <= gap <= oldest and not buried else None


def find_kin(state: ScenarioState, rules: dict[str, Any], orphans: set[tuple[str, str]]) -> list[Link]:
    """New family ties between camp outlaws without any and people at home. `orphans`: (person, "mother" or "father") whom
    history says they have lost."""
    cast, ties = state.cast, Ties(state.cast.relationships, state.cast.relSeq)
    camps = {r.id for r in state.trade.routes if r.lair == CAMP}
    people = {p.id: p for p in cast.people}
    home: dict[tuple[str, str, str], list[Person]] = defaultdict(list)

    def key(p: Person) -> tuple[str, str, str]:
        return p.settlementId, p.identity.ancestryId, p.family

    def family(pid: str) -> list[str]:
        return [ties.other(r, pid) for kind in ("parent", "spouse", "sibling") for r in ties.of(pid, kind, active=False)]

    for p in cast.people:
        if p.alive and p.role not in AWAY and not ties.parents(p.id) and not any(people[x].role == "outlaw" for x in family(p.id)):
            home[key(p)].append(p)
    links = []
    for outlaw in cast.people:
        if not outlaw.alive or outlaw.routeId not in camps or family(outlaw.id):
            continue
        near = sorted(home[key(outlaw)], key=lambda p: (abs(p.birthDay - outlaw.birthDay), p.id))
        found = next(((p, link) for p in near if (link := _relation(outlaw, p, rules, orphans))), None)
        if found:
            home[key(outlaw)].remove(found[0])
            links.append(found[1])
    return links


def tie_kin(state: ScenarioState, links: list[Link]) -> ScenarioState:
    ties = Ties(state.cast.relationships, state.cast.relSeq)
    born = {p.id: p.birthDay for p in state.cast.people}
    for kind, a, b in links:
        ties.add(kind, a, b, born[b], "generated")
    return state.model_copy(update={"cast": state.cast.model_copy(update={"relationships": ties.items, "relSeq": ties.seq})})
