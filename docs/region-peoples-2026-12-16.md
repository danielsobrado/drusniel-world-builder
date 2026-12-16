# Peoples by region

Who lives in each region is defined in [config/region-peoples.yaml](../config/region-peoples.yaml): one block
for each of the nine lore realms.

```yaml
elenoria:
  setting: canopy                          # surface, canopy or underground
  towns:
    elenori: { elf: 96, human: 2, other: 2 }   # percent, adding up to 100
```

A region holds towns of several peoples, so each people found there has a row. The same people can differ by
region: an Umbra'kori town is 92 % dark elven at home and 72 % as an enclave in Grukmar. A people without a
row keeps the mix of its culture in `config/cultures.yaml`. A mistake in the file stops the simulator with
the name of the row.

## What it adds up to

`cd world-simulator/backend && uv run python -m world_sim.cli.peoples`, over the 502 named towns of Astalor.
Rural people are not counted.

| Region | Setting | Races in its towns |
| --- | --- | --- |
| Lumeshire | surface | human 87 %, orc 6 %, goblin 3 %, dwarf 2 % |
| Zuraldi | surface | human 97 % |
| Stonehold | surface | dwarf 66 %, gnome 15 %, orc 12 %, dark elf 3 % |
| Contia | surface | human 94 %, elf 2 % |
| Frostgard | surface | human 83 %, giant 14 %, dwarf 2 % |
| Elenoria | canopy | elf 96 %, human 2 % |
| Umbra'kor | underground | dark elf 92 %, goblin 3 %, rakhnid 2 % |
| Grukmar | surface | goblin 48 %, orc 33 %, rakhnid 10 %, giant 4 %, dark elf 3 % |
| Wyrmreach | surface | orc 57 %, goblin 17 %, giant 15 %, rakhnid 5 %, human 3 % |

The owner accepted these shares as a start on 16 December. They come from each culture's weights and the
[map's populations](reference/astalor-local-cultures-populations.md), with neighbours added where that
reference describes mixed towns.

## What reads it

- **World Simulator.** A town starts with its row. Births, households, migration and the named people follow
  from there, because they already worked by race. Saved scenarios keep the mix they were created with, and an
  explicit mix on a scenario still wins.
- **Game.** Town plans use `buildings`, and `setting` decides which towns count as underground or wooded.
  `npm run generate:region-peoples` compiles both into a module terrain workers can import, and a test fails when
  it is stale. Stored plans made from other shares are not reused.

## Buildings: decided, not built

Owner decisions, 16 December 2026.

| Region | Decision | Today |
| --- | --- | --- |
| Umbra'kor | Only a guarded gate in the rock above ground. The city is below, entered through a loading screen. | 62 towns of ordinary surface houses |
| Elenoria | Homes grown into large trees, with workshops, markets and halls among the roots. | 66 towns of ordinary surface houses |

Order of work:

1. **Building shares to YAML.** Done. `buildings` in each region block. All 453 town plans of Astalor are
   byte-identical to before.
2. **Entrances in the world.** Locations are reachable only as showcases. `config/instanced-locations.yaml`
   reserves `source` and `entrances` for sites on the map, and nothing reads them yet. A gate needs a place, an
   interaction, a site of its own seed and the way back, through `PlayerEntryTransition`.
3. **Umbra'kor gates.** Only once a gate leads somewhere, plan its towns as a gate with no houses, streets or
   farms. Check residents, the skyline, map markers, teleports and saves made inside a town.
4. **Elenoria.** Follow the [asset bible](asset-bible/regions/elenoria.md): canopy family home, grove council
   court, understory workshop, living market kiosk. Start with one home and one workshop in one town.

Steps 1 to 3 change town plans or streaming, so they follow the [performance guide](perf-qa.md), and the result
needs a native review.

## Not yet

- Residents walking the game's streets carry a culture but no race.
- The three pilot towns in `public/world-sim/` were exported before this file existed.
- Races differ in name only in the simulator: lifespans, births and food are the same until
  `world-simulator/config/ancestries.yaml` gives them values.
