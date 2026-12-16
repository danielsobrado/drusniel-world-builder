"""Writes what every underground town has to hold into the game's World Simulator export."""

from ..config import load_config
from ..export.needs import underground_towns, write_underground_towns
from ..simulation.calendar import resolve_start_year
from ..world.model import build_world_model


def main() -> None:
    config = load_config()
    model = build_world_model(config)
    start_year = resolve_start_year(config.simulation["calendar"], model.audit["sourceSettings"]["year"])
    document = underground_towns(model, seed=config.simulation["baseline"]["seed"], start_year=start_year)
    path = write_underground_towns(document, (config.root / config.simulator["gameExport"]["directory"]).resolve())
    print(f"{len(document['towns'])} towns written to {path}")


if __name__ == "__main__":
    main()
