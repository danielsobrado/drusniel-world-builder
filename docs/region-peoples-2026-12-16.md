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

The shares are proposals. They start from each culture's weights and the
[map's populations](reference/astalor-local-cultures-populations.md), with neighbours added where that
reference describes mixed towns.

## What reads it

- **World Simulator.** A town starts with its row. Births, households, migration and the named people follow
  from there, because they already worked by race. Saved scenarios keep the mix they were created with, and an
  explicit mix on a scenario still wins.
- **Game.** Nothing yet. A test keeps `setting` and the game's own idea of which realms are underground or
  wooded in step.

## Not yet

- Buildings. Towns in Elenoria and Umbra'kor are still drawn as ordinary surface houses. Building shares are
  in code (`SceneRecipeResolver`), not in YAML.
- Residents walking the game's streets carry a culture but no race.
- The three pilot towns in `public/world-sim/` were exported before this file existed.
- Races differ in name only in the simulator: lifespans, births and food are the same until
  `world-simulator/config/ancestries.yaml` gives them values.
