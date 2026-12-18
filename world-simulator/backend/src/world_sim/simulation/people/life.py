"""
A month in the lives of the named people, in order: deaths drawn from the town's actual
deaths; ageing, work, outlawry and prison; marriages; births drawn from the town's
actual births; moves with the migration flows; friendships at work; caravan posts; and
vacancies filled by inhabitants coming into focus.
"""

import random
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from typing import Any

from ...peoples.decisions import Opportunity, preferences, rank
from ...peoples.physiology import person_rules
from ..contracts import Business, SettlementState
from ..economy.bandits import CAMP
from ..economy.contracts import Route, Trade, Trader
from .contracts import Cast, Person
from .family import births, bury, deaths, marriages
from .focus import promote
from .generate import age_years
from .homes import leave
from .notes import note
from .relationships import Ties
from .replace import promote_traders


@dataclass
class Town:
    """What a person's life this month depends on in their settlement."""
    settlement: SettlementState
    businesses: dict[str, Business]
    named: Counter
    routes: dict[str, Route]       # every road or sea lane out of the town, by id
    outlaws: Counter               # named outlaws per route
    unemployment: float


@dataclass
class Month:
    day: int
    seed: int
    cfg: dict[str, Any]
    cfg_economy: dict[str, Any]
    traders: dict[str, Trader]
    recent: int
    ties: Ties
    seq: dict[str, int]
    people: dict[str, Person] = field(default_factory=dict)
    incidents: list[dict[str, Any]] = field(default_factory=list)
    counter: int = 0

    def alive(self, pid: str | None) -> bool:
        p = self.people.get(pid or "")
        return bool(p and p.alive)

    def next_id(self, s: SettlementState) -> str:
        self.seq[s.settlementId] = self.seq.get(s.settlementId, 0) + 1
        return f"npc:{s.sourceId}:{self.seq[s.settlementId]}"


def _towns(people: dict[str, Person], settlements: list[SettlementState], routes: list[Route]) -> dict[str, Town]:
    towns = {}
    workers = defaultdict(Counter)
    outlaw_counts = Counter()
    routes_by_town = defaultdict(dict)
    for p in people.values():
        if p.alive and p.role == "worker":
            workers[p.settlementId][p.businessId] += 1
        elif p.alive and p.role == "outlaw":
            outlaw_counts[p.routeId] += 1
    for r in routes:
        routes_by_town[r.settlementId][r.id] = r
    for s in settlements:
        e = s.society.employment
        named = workers[s.settlementId]
        own = routes_by_town[s.settlementId]
        outlaws = Counter({rid: outlaw_counts[rid] for rid in own if outlaw_counts[rid]})
        towns[s.settlementId] = Town(s, {b.id: b for b in s.society.businesses}, named, own, outlaws,
                                     e.unemployed / e.labourSupply if e.labourSupply else 0.0)
    return towns


def _hire(p: Person, b: Business, town: Town, m: Month) -> Person:
    town.named[b.id] += 1
    rel = m.ties.add("employer", b.id, p.id, m.day)
    p = note(p, m, "hired", f"Hired as {b.profession} at {b.name}", related={"businessId": b.id, "ties": [rel.id],
             "facts": {"profession": b.profession, "monthsIdle": p.idleMonths}}, role="worker", businessId=b.id, profession=b.profession,
             idleMonths=0)
    if age_years(p, m.day, m.cfg) <= m.cfg["apprenticeUntilAge"]:
        mentor = min((x for x in m.people.values() if x.alive and x.businessId == b.id
                      and x.profession == b.profession and age_years(x, m.day, m.cfg) >= 30),
                     key=lambda x: x.birthDay, default=None)
        if mentor:
            tie = m.ties.add("mentor", mentor.id, p.id, m.day, businessId=b.id)
            m.incidents.append({"kind": "apprenticeship-started", "message": f"{p.name} {p.family} began learning the {b.profession}'s "
                                f"trade under {mentor.name} {mentor.family}", "settlementId": p.settlementId, "businessId": b.id,
                                "participants": [{"personId": p.id, "role": "apprentice"}, {"personId": mentor.id, "role": "mentor"}],
                                "ties": [tie.id]})
    return p


def _lose(p: Person, m: Month, text: str, related: dict[str, Any]) -> Person:
    m.ties.end(p.id, m.day, {"employer"}, entity=p.businessId)
    return note(p, m, "lost-work", text, related=related, role="unemployed", businessId=None, profession=None, idleMonths=0)


def _take_to_the_road(p: Person, route: Route, town: SettlementState, m: Month) -> Person:
    way = "sea lane" if route.mode == "sea" else "road"
    band = "pirates" if way == "sea lane" else "bandits"
    return note(p, m, "outlaw", f"Took to the {way} with the {band}",
                message=f"{p.name} {p.family} of {town.name} took to the {way} to {route.centerName} after "
                        f"{p.idleMonths} months without work",
                related={"routeId": route.id, "facts": {"monthsIdle": p.idleMonths}}, role="outlaw", routeId=route.id)


def unseat(m: Month, towns: list[SettlementState]) -> None:
    """Named workers whose post went when their town was left with fewer hands lose it, the last to come first."""
    for s in towns:
        filled = {b.id: b for b in s.society.businesses}
        named = Counter(p.businessId for p in m.people.values() if p.alive and p.role == "worker" and p.settlementId == s.settlementId)
        for p in [p for p in reversed(m.people.values()) if p.alive and p.role == "worker" and p.settlementId == s.settlementId]:
            if named[p.businessId] > filled[p.businessId].filled:
                named[p.businessId] -= 1
                m.people[p.id] = _lose(p, m, f"Let go by {filled[p.businessId].name}", {"businessId": p.businessId})


def muster(people: dict[str, Person], settlements: list[SettlementState], trade: Trade, cast: Cast, m: Month, households: list,
           dwellings: list, reserved: Counter) -> int:
    """Names whoever has joined a camp whose men are known by name: the least honest of those without work, and then others, as
    far as their town has room for another. The fewest a camp keeps are found all the same: the town's `budget` grows by them."""
    cfg = m.cfg_economy["camps"]
    _, most = cfg["band"]
    camps = {r.settlementId: r for r in trade.routes if r.lair == CAMP}
    alive = Counter(p.settlementId for p in people.values() if p.alive)
    named = Counter(p.routeId for p in people.values() if p.alive and p.role == "outlaw")
    joined = 0
    for s in settlements:
        if route := camps.get(s.settlementId):
            room = int(cast.budget.get(s.settlementId, 0) * (1 + m.cfg["maxOverBudget"])) - alive[s.settlementId] - reserved[s.settlementId]
            wanted = min(route.bandits, most) - named[route.id]
            idle = sorted((p for p in people.values() if p.alive and p.role == "unemployed" and p.settlementId == s.settlementId
                           and not p.journeyId and p.personality.honesty <= cfg["honesty"]
                           and not (p.events and p.events[-1].day == m.day)),
                          key=lambda p: (p.personality.honesty, p.id))
            for p in idle[:max(0, wanted)]:
                people[p.id] = _take_to_the_road(p, route, s, m)
                wanted -= 1
            short = max(0, min(route.floor, route.bandits) - (min(route.bandits, most) - wanted) - max(0, room))
            cast.budget[s.settlementId] = cast.budget.get(s.settlementId, 0) + short
            for _ in range(min(max(0, room) + short, wanted)):
                promote(people, s, cast, m, households, dwellings, {}, route=route)
                joined += 1
    return joined


def _work(p: Person, town: Town, m: Month, rng: random.Random) -> Person:
    c = m.cfg
    if p.role == "worker":
        business = town.businesses.get(p.businessId or "")
        if business is None or town.named[p.businessId] > business.filled:
            town.named[p.businessId] -= 1
            what = f"{business.name} let workers go" if business else "their workplace closed"
            return _lose(p, m, f"Lost work: {what}", {"businessId": p.businessId, "facts": {"closed": business is None}})
        if rng.random() < c["loseWorkPerMonth"] * town.unemployment:
            town.named[p.businessId] -= 1
            return _lose(p, m, f"Let go by {business.name}", {"businessId": p.businessId})
        return p
    if p.role != "unemployed":
        return p
    p = p.model_copy(update={"idleMonths": p.idleMonths + 1})
    if rng.random() < c["findWorkPerMonth"] * (1 - town.unemployment) * (0.75 + 0.5 * p.personality.caution):
        posts = [b for b in town.businesses.values() if b.filled > town.named[b.id]]
        if posts:
            weights = preferences(p.identity, p.upbringing, town.settlement.identity, c.get("cultureProfiles", {}))
            if not weights:
                job = rng.choices(posts, weights=[x.filled - town.named[x.id] for x in posts])[0]
            else:
                by_kind = {}
                for business in posts:
                    by_kind.setdefault(business.kind, business)
                best_wage = max(1, max(b.wage for b in by_kind.values()))
                prior = {r.a: r.trust for r in m.ties.of(p.id, "employer", active=False) if r.b == p.id}
                options = [Opportunity(b.id, b.wage / best_wage, 0.45 if b.sector == "security" else 0.15,
                                       {"apprenticeship": float(b.sector == "crafts"), "durability": float(b.sector == "crafts"),
                                        "stewardship": float(b.kind in {"farm", "woodcutter"}),
                                        "discretion": float(b.kind in {"temple", "garrison"}),
                                        "autonomy": float(b.kind == "market-stall")},
                                       relationship=prior.get(b.id, 0.0)) for b in by_kind.values()]
                scores = rank(options, weights, greed=p.personality.greed, caution=p.personality.caution,
                              urgency=max(0.0, 1 - town.settlement.economy.food.security),
                              variation=0.5 + rng.random())
                job = town.businesses[scores[0]["id"]]
            return _hire(p, job, town, m)
    o, t = c["outlaw"], p.personality
    if (town.routes and p.idleMonths >= o["idleMonths"] and t.honesty <= o["maxHonesty"] and t.greed >= o["minGreed"]
            and rng.random() < o["chance"]):
        # The band with the most room for another named member draws them.
        route = max(town.routes.values(), key=lambda r: (r.bandits - town.outlaws[r.id], r.id))
        town.outlaws[route.id] += 1
        return _take_to_the_road(p, route, town.settlement, m)
    return p


def _outlaw(p: Person, town: Town, m: Month, rng: random.Random) -> Person:
    c, route = m.cfg, town.routes.get(p.routeId or "")
    if route is None or route.bandits < town.outlaws[p.routeId]:
        town.outlaws[p.routeId] -= 1
        return note(p, m, "came-home", "Came home when the band broke up", related={"routeId": p.routeId}, role="unemployed",
                    routeId=None, idleMonths=0)
    if rng.random() < route.removed / max(1, route.bandits + route.removed):
        town.outlaws[route.id] -= 1
        return note(p, m, "caught", "Caught by a patrol and imprisoned",
                    message=f"{p.name} {p.family}, outlaw on the {town.settlement.name} road, was caught and imprisoned",
                    related={"routeId": route.id, "facts": {"prisonDays": c["prisonDays"]}}, role="imprisoned", routeId=None,
                    releaseDay=m.day + c["prisonDays"])
    if rng.random() < c["outlaw"]["giveUpPerMonth"]:
        town.outlaws[route.id] -= 1
        return note(p, m, "came-home", "Gave up the outlaw's life and came home", related={"routeId": p.routeId}, role="unemployed",
                    routeId=None, idleMonths=0)
    return p


def _live(p: Person, town: Town, m: Month) -> Person:
    c = person_rules(m.cfg, p.identity.ancestryId)
    rng = random.Random(f"{m.seed}:{m.day}:{p.id}")
    age = age_years(p, m.day, m.cfg)
    if p.role == "imprisoned" and m.day >= (p.releaseDay or 0):
        return note(p, m, "released", "Released from prison", role="unemployed", releaseDay=None, idleMonths=0)
    if p.role == "child" and age >= c["ages"]["adult"][0]:
        return note(p, m, "came-of-age", f"Came of age at {age}", role="unemployed", idleMonths=0)
    if p.role == "worker" and age >= c["retireFrom"] and not p.retired:
        if rng.random() < c["retireChance"] * (1 - 0.5 * p.personality.greed):
            town.named[p.businessId] -= 1
            m.ties.end(p.id, m.day, {"employer"}, entity=p.businessId)
            return note(p, m, "retired", f"Retired from {p.profession} work at {age}", related={"businessId": p.businessId},
                        role="retired", retired=True, businessId=None, profession=None)
        p = p.model_copy(update={"retired": True})
    if p.role == "trader" and p.traderId and not m.traders[p.traderId].active:
        # The economy already recorded the dismissal as an event; the person's cache just notes it.
        return note(p, m, "dismissed", "Let go as caravan master", emit=False, role="unemployed", traderId=None, profession=None,
                    idleMonths=0)
    if p.role == "outlaw":
        return _outlaw(p, town, m, rng)
    return _work(p, town, m, rng)


def _friendships(m: Month) -> None:
    by_business: dict[str, list[Person]] = {}
    for p in m.people.values():
        if p.alive and p.role == "worker" and p.businessId:
            by_business.setdefault(p.businessId, []).append(p)
    for business, staff in sorted(by_business.items()):
        staff.sort(key=lambda p: p.id)
        friends = {p.id: len(m.ties.of(p.id, "friend")) for p in staff}
        tenure = {p.id: [r.since for r in m.ties.of(p.id, "employer") if r.b == p.id] for p in staff}
        for i, a in enumerate(staff):
            if friends[a.id] >= 3:
                continue
            for j in range(i + 1, len(staff)):
                if friends[a.id] >= 3:
                    break
                b = staff[j]
                if friends[b.id] >= 3 or m.ties.linked(a.id, b.id, "friend"):
                    continue
                since = tenure[a.id] + tenure[b.id]
                if len(since) < 2 or m.day - max(since) < m.cfg["daysPerYear"]:
                    continue
                if random.Random(f"{m.seed}:{m.day}:{a.id}:{b.id}:friend").random() < m.cfg["friendshipPerMonth"]:
                    rel = m.ties.add("friend", a.id, b.id, m.day, businessId=business)
                    friends[a.id] += 1
                    friends[b.id] += 1
                    m.incidents.append({"kind": "friendship",
                                        "message": f"{a.name} {a.family} and {b.name} {b.family} became friends at work",
                                        "settlementId": a.settlementId, "businessId": business, "ties": [rel.id],
                                        "participants": [{"personId": a.id, "role": "friend"}, {"personId": b.id, "role": "friend"}]})


def people_month(cast: Cast, settlements: list[SettlementState], trade: Trade, *, day: int, seed: int,
                 rules: dict[str, Any], reservations: Counter | None = None) -> tuple[Cast, Trade, list[dict[str, Any]]]:
    c = rules["simulation"]["people"]
    m = Month(day, seed, c, rules["economy"], {t.id: t for t in trade.traders}, rules["simulation"]["history"]["recentEvents"],
              Ties(cast.relationships, cast.relSeq), dict(cast.seq))
    people = m.people = {p.id: p for p in cast.people}
    households, dwellings = list(cast.households), list(cast.dwellings)
    residents = defaultdict(dict)
    for person in people.values():
        residents[person.settlementId][person.id] = person
    died = 0
    for s in settlements:
        shortage = s.economy.food.security < 1
        for pid in sorted(deaths(residents[s.settlementId], s, m)):
            people[pid] = bury(people[pid], m, shortage)
            died += 1
    towns = _towns(people, settlements, trade.routes)
    for pid in [p.id for p in people.values() if p.alive and not p.journeyId and p.settlementId in towns]:
        people[pid] = _live(people[pid], towns[people[pid].settlementId], m)
    cast = cast.model_copy(update={"budget": dict(cast.budget)})
    focused = muster(people, settlements, trade, cast, m, households, dwellings, reservations or Counter())
    born = 0
    residents = defaultdict(list)
    alive_counts = Counter()
    for person in people.values():
        residents[person.settlementId].append(person.id)
        if person.alive:
            alive_counts[person.settlementId] += 1
    for s in settlements:
        resident_ids = residents[s.settlementId]
        marriages(people, s, m, households, dwellings, resident_ids=resident_ids)
        alive = alive_counts[s.settlementId]
        room = int(cast.budget.get(s.settlementId, 0) * (1 + c["maxOverBudget"])) - alive
        room -= (reservations or {}).get(s.settlementId, 0)
        born += births(people, s, m, cast, room, households, resident_ids=resident_ids)
    _friendships(m)
    trade = promote_traders(people, trade, settlements, m)
    named = Counter(p.businessId for p in people.values() if p.alive and p.role == "worker")
    alive_counts = Counter(p.settlementId for p in people.values() if p.alive)
    for s in settlements:
        for _ in range(max(0, cast.budget.get(s.settlementId, 0) - alive_counts[s.settlementId])):
            promote(people, s, cast, m, households, dwellings, named)
            focused += 1
    occupied = {p.householdId for p in people.values() if p.alive}
    for h in households:
        if h.homeId and h.id not in occupied:
            leave(dwellings, h)
    households = [h.model_copy(update={"homeId": None}) if h.homeId and h.id not in occupied else h for h in households]
    cast = cast.model_copy(update={
        "people": list(people.values()), "households": households, "dwellings": dwellings, "seq": m.seq,
        "relationships": m.ties.items, "relSeq": m.ties.seq, "deaths": cast.deaths + died, "births": cast.births + born,
        "arrivals": cast.arrivals + focused})
    return cast, trade, m.incidents
