"""
What a town has to hold, for the game to build it: people, dwellings by type and businesses
by kind. The simulator decides these and never where anything stands.
"""

import json
from collections import Counter
from pathlib import Path
from typing import Any

from ..peoples.regions import delved_region
from ..simulation.contracts import SettlementState
from ..simulation.engine import baseline_state

SCHEMA = "drusniel-world-sim-town-needs"
VERSION = 1
FILE = "underground-towns.json"


def town_needs(settlement: SettlementState) -> dict[str, Any]:
    society = settlement.society
    return {
        "population": settlement.population,
        "households": sum(group.households for group in society.households),
        "dwellings": {stock.type: stock.buildings for stock in society.housing if stock.buildings},
        "businesses": dict(sorted(Counter(business.kind for business in society.businesses).items())),
    }


def underground_towns(model: Any, *, seed: int, start_year: int) -> dict[str, Any]:
    """The baseline needs of every town that lives in the rock or keeps a hold there, keyed by Azgaar burg."""
    peoples = model.config.peoples
    cultures = peoples["sourceMappings"]
    regions = {record["id"]: region for record in model.audit["settlements"]
               if (region := delved_region(peoples, record["stateName"], cultures.get(
                   (record.get("cultureId") or "").removeprefix("culture:azgaar:"))))}
    ids = list(regions)
    state = baseline_state(model, scenario_id="town-needs", settlement_ids=ids, seed=seed, start_year=start_year)
    return {"schema": SCHEMA, "version": VERSION, "mapId": state.world.mapId,
            "sourceFingerprint": state.world.sourceFingerprint, "date": state.date.label,
            "towns": {str(s.sourceId): {"name": s.name, "region": regions[s.settlementId], **town_needs(s)}
                      for s in sorted(state.settlements, key=lambda s: s.sourceId)}}


def write_underground_towns(document: dict[str, Any], directory: Path) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / FILE
    rows = ",\n".join(f"  {json.dumps(key)}: {json.dumps(row, ensure_ascii=False)}" for key, row in document["towns"].items())
    head = json.dumps({key: value for key, value in document.items() if key != "towns"}, ensure_ascii=False, indent=1)
    path.write_text(f'{head[:-2]},\n "towns": {{\n{rows}\n }}\n}}\n', encoding="utf-8")
    return path
