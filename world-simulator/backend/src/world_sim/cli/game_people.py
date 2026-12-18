"""Writes the people of the game's own scenario, as it begins, into the game's World Simulator export."""

import dataclasses
import tempfile

import yaml

from ..config import load_config
from ..export.game import GameExport
from ..narration.service import Narrator
from ..simulation.contracts import CreateScenario
from ..simulation.manager import ScenarioManager
from ..world.model import build_world_model


def main() -> None:
    config = load_config()
    scenario = yaml.safe_load((config.root.parent / "config/sleep.yaml").read_text(encoding="utf-8"))["simulator"]["scenario"]
    with tempfile.TemporaryDirectory() as storage:        # saved scenarios are left alone
        model = build_world_model(dataclasses.replace(config, simulation={**config.simulation, "storage": storage}))
        manager = ScenarioManager(model)
        manager.create(CreateScenario(name=scenario["name"], seed=scenario["seed"], scope=scenario["scope"]), scenario_id=scenario["id"])
        manager.outlaws(scenario["id"], [])
        export = GameExport(manager, Narrator(manager, config.llm))
        written = export.write(scenario["id"], (config.root / config.simulator["gameExport"]["directory"]).resolve())
    towns = written["settlements"]
    print(f"{sum(town['residents'] for town in towns)} people of {len(towns)} towns written to {written['directory']}")


if __name__ == "__main__":
    main()
