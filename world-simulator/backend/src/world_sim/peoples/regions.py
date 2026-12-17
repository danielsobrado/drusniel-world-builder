"""Race mix of a town by its region and its people, from the parent repository's region-peoples.yaml."""

from collections import Counter

SETTINGS = ("surface", "canopy", "underground")


def normalize_regions(regions: dict, realms: dict, definitions: dict, ancestries: dict) -> dict:
    """Percentages become weights. A state can hold two regions, told apart by their peoples."""
    if set(regions) != set(realms):
        raise ValueError(f"region-peoples must list every lore realm once: {sorted(set(regions) ^ set(realms))}")
    states: dict[str, list[str]] = {}
    for region, realm in realms.items():
        for name in realm["azgaarStateNames"]:
            states.setdefault(name.casefold(), []).append(region)
    for region, row in regions.items():
        if row.get("setting") not in SETTINGS:
            raise ValueError(f"{region} setting must be one of {', '.join(SETTINGS)}")
        if not row.get("towns"):
            raise ValueError(f"{region} needs the races of at least one people")
        if strangers := set(row.get("delved", [])) - set(row["towns"]):
            raise ValueError(f"{region}.delved names peoples without a town there: {sorted(strangers)}")
        for people, races in row["towns"].items():
            label = f"{region}.{people}"
            if people not in definitions:
                raise ValueError(f"{label} is not a known culture or seed")
            if not races or any(race not in ancestries or type(share) not in (int, float) or not 0 < share <= 100
                                for race, share in races.items()):
                raise ValueError(f"{label} must give known races a percentage above zero")
            if abs(sum(races.values()) - 100) > 1e-6:
                raise ValueError(f"{label} adds up to {sum(races.values()):g} percent, not 100")
    for name, claimed in states.items():
        peoples = Counter(people for region in claimed for people in regions[region]["towns"])
        if shared := [people for people, count in peoples.items() if count > 1]:
            raise ValueError(f"{name} belongs to {' and '.join(claimed)}, which both list {', '.join(shared)}")
    return {"states": states,
            "settings": {region: row["setting"] for region, row in regions.items()},
            "delved": {region: row["delved"] for region, row in regions.items() if row.get("delved")},
            "towns": {region: {people: {race: share / 100 for race, share in races.items()}
                               for people, races in row["towns"].items()} for region, row in regions.items()}}


def region_of(peoples: dict, state_name: str | None, people: str | None) -> str | None:
    """The region that has towns of this people in this state, or the state's first region."""
    table = peoples.get("regions", {})
    claimed = table.get("states", {}).get((state_name or "").casefold(), [])
    return next((region for region in claimed if people in table["towns"][region]), next(iter(claimed), None))


def delved_region(peoples: dict, state_name: str | None, people: str | None) -> str | None:
    """The region of a town that has a city or a hold in the rock, or None for any other town."""
    region = region_of(peoples, state_name, people)
    regions = peoples["regions"]
    return region if region and (regions["settings"][region] == "underground" or people in regions["delved"].get(region, [])) else None


def region_weights(peoples: dict, state_name: str | None, people: str | None) -> dict[str, float] | None:
    region = region_of(peoples, state_name, people)
    return peoples["regions"]["towns"][region].get(people) if region else None
