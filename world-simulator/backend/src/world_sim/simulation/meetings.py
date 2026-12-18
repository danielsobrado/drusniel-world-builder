"""
Whom the player has met. A first meeting is canonical history: it stays on the person's
timeline, so they know the traveller again in the game, in dialogue and in later prose.
"""

from collections.abc import Iterable
from typing import Any

from .contracts import ScenarioState
from .history.contracts import MET, HistoryEvent
from .history.recorder import on_timelines, record
from .people.contracts import Person
from .travel_news import remember


def meeting(person: Person) -> dict[str, Any]:
    return {"kind": MET, "person": person.id, "role": "met", "message": f"{person.name} {person.family} met a traveller",
            "settlementId": person.settlementId}


def player_events(state: ScenarioState, incidents: list[dict[str, Any]], rules: dict[str, Any]) -> tuple[ScenarioState, list[HistoryEvent]]:
    """What the player did with people, as canonical history."""
    if not incidents:
        return state, []
    history, knowledge = rules["simulation"]["history"], rules["simulation"]["people"]["knowledge"]
    events = [record(incident, state.historySeq + i, state.date.day, history, source="player", precision="day")
              for i, incident in enumerate(incidents)]
    cast = on_timelines(state.cast, events, history["timelineMinImportance"])
    travel = remember(state.travel, events, knowledge.get("rumourMinImportance", knowledge["minImportance"]),
                      rules["simulation"]["travel"]["newsPerSettlement"])
    return state.model_copy(update={"cast": cast, "travel": travel, "historySeq": state.historySeq + len(events)}), events


def meet(state: ScenarioState, ids: Iterable[str], rules: dict[str, Any]) -> tuple[ScenarioState, list[HistoryEvent]]:
    """First meetings with these people. The dead and the unknown are passed over."""
    people = {p.id: p for p in state.cast.people if p.alive}
    return player_events(state, [meeting(people[pid]) for pid in dict.fromkeys(ids) if pid in people], rules)
