"""What config/region-peoples.yaml adds up to: the races of each region's named towns."""

from collections import defaultdict

from ..config import load_config
from ..peoples.catalog import settlement_identity
from ..peoples.regions import region_of
from ..world.model import build_world_model


def region_totals(model) -> dict[str, dict[str, float]]:
    """Expected inhabitants of named towns, by region and race."""
    rules, identity = model.config.rules, model.audit["identity"]
    totals: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    for record in model.audit["settlements"]:
        civic, weights = settlement_identity(record, identity, rules)
        region = region_of(rules["peoples"], record["stateName"], civic.cultureId or civic.cultureSeedId)
        for race, weight in weights.items():
            totals[region or "none"][race] += record["population"] * weight
    return {region: dict(races) for region, races in totals.items()}


def main() -> None:
    model = build_world_model(load_config())
    settings = model.config.peoples["regions"]["settings"]
    for region, races in sorted(region_totals(model).items()):
        people = sum(races.values())
        shares = ", ".join(f"{race} {100 * count / people:.1f} %" for race, count in sorted(races.items(), key=lambda row: -row[1]))
        print(f"{region} ({settings.get(region, 'unassigned')}, {people:,.0f} in towns): {shares}")


if __name__ == "__main__":
    main()
