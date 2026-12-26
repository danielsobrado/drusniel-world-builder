# Peoples by region

Who lives in each region is defined in [config/region-peoples.yaml](../../../config/region-peoples.yaml): one block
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

`cd world-simulator/backend && uv run python -m world_sim.cli.peoples`, over the 502 named towns of Ilondar.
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
[map's populations](../../reference/ilondar-local-cultures-populations-2026-10-05.md), with neighbours added where that
reference describes mixed towns.

## Outlaws and beasts

`lairs`, above the regions, says how many caves of beasts and camps of bandits stand round the towns of every region, and how
far from everything: see [wildlife, dens and bandit camps](../gameplay/wildlife-and-bandits-2026-12-18.md). Bandits are of the races of the
region they camp in.

## What reads it

- **World Simulator.** A town starts with its row. Births, households, migration and the named people follow
  from there, because they already worked by race. Saved scenarios keep the mix they were created with, and an
  explicit mix on a scenario still wins.
- **Game.** Town plans use `buildings`, and `setting` decides which towns count as underground or wooded.
  `npm run generate:region-peoples` compiles both into a module terrain workers can import, and a test fails when
  it is stale. Stored plans made from other shares are not reused.

## Buildings above ground

Owner decisions, 16 December 2026.

| Region | Decision | Today |
| --- | --- | --- |
| Umbra'kor | Each town shows only a guarded gate in the rock. The city is below, entered through a loading screen. Since 17 December: homes below are carved, each city follows one of four factions, and a few lone ruins and towers may stand above ([carved city](../../plans/settlements/umbrakor-carved-city-2026-12-17.md)). | Built: a gate, its court and the rock round it, and the carved cities. Nothing lone above ground yet |
| Elenoria | Homes grown into large trees, with workshops, markets and halls among the roots. | Ordinary surface houses, and the first grown home and workshop in Sellean |
| Stonehold | Surface towns as before. Since 17 December each dwarven one has a hold in the mountain, open to the sky. | Built, waiting for a native look ([skylit holds](../settlements/skylit-holds-2026-12-17.md)) |

Order of work:

1. **Building shares to YAML.** Done. `buildings` in each region block. All 453 town plans of Ilondar are
   byte-identical to before.
2. **Entrances in the world.** Built, waiting for a native run. Standing under the depth-warden gate of an
   Umbra'kor town offers `Enter <town> below`. `E` opens the town's own city through the loading screen, and its
   tunnel leads back to the same spot. Every one of the 58 towns the game places has that gate. The rule is
   `settlementEntrances` in `config/instanced-locations.yaml`, so another underground region needs a row and no
   code ([SettlementEntrances](../../../src/editor/locations/SettlementEntrances.js)). A session saved in a city
   resumes in it.
3. **A city for each town.** Built, waiting for the same native run. See [below](#cities-below-the-towns).
4. **Umbra'kor gates.** Built, waiting for the same native run. `gate` in the region's row names the landmark, and
   the row has no `buildings`. The 55 towns placed then held 31,391 buildings. The 58 placed now are one gate each, on
   dry land with a clear way in. See
   [towns below the ground](../settlements/settlement-rendering-2026-12-26.md#towns-below-the-ground).
5. **Elenoria.** Started: a canopy home and a root workshop stand in Sellean, waiting for a native look. See
   [grown buildings](../settlements/grown-buildings-2026-12-17.md). Next from the [asset bible](../../asset-bible/regions/elenoria.md):
   the grove council court, the market kiosk and branch bridges, then all of Elenoria's towns.

Steps that change town plans or streaming follow the [performance guide](../qa/perf-qa-2026-12-22.md), and the result needs a
native review.

## Cities below the towns

The World Simulator decides what a city holds, and the town's seed decides how it is arranged.

- **Contents.** `uv run python -m world_sim.cli.town_needs` in `world-simulator/backend` writes the population,
  dwellings and businesses of all 62 underground towns, and of the 17 dwarven ones with a
  [hold](../settlements/skylit-holds-2026-12-17.md), to `public/world-sim/underground-towns.json`. A simulator
  test fails when that file is stale. The game loads it the first time someone goes below.
- **What each number does.** One house stands for many dwellings: 10 to 48 of them, taller where more people live
  in tenements. Stalls follow the market stalls, fungus beds the farms, and boats the fishery. A walled compound
  needs a garrison or a merchant house, and an obelisk a temple. The rules are `settlementEntrances.umbrakor.params`
  in `config/instanced-locations.yaml`, with a typical town for any the file does not cover.
- **Arrangement.** Four shapes of cavern: a market island with districts around it, a canyon with homes on both
  walls, terraces stepping down to the water, and a market round a pillar of rock. Sizes, heights, sides and
  bridges vary within each. A plan with overlapping places, or a road that is too steep or runs through something,
  is thrown away and drawn again ([cavern](../../../src/editor/locations/generators/cavern/)).
- **Standing room.** Before anything is placed, the walkways are set aside: the tunnel's mouth, the bridges, the
  street round the market, the street along each district and the steps between them. Every house, stall, lamp and
  plant then asks the floor for its place (`CavernFloor`). It takes the nearest free spot to where it would like to
  be, or is left out.
- **Faction.** A town belongs to the temple, the web, the wardens or the great houses, by what the map says it has. That
  decides how its homes are carved, what glows and in which colour, and what stands by its gate. See
  [four factions](../../plans/settlements/umbrakor-carved-city-2026-12-17.md#four-factions).
- **Checked.** In all 62 cities every district can be walked to from the gate, and no two share a layout. Meshes
  run from 292,000 to 682,000 triangles, against 591,000 in the showcase city of the great houses. The look was
  judged from software renders, and frame times have not been measured.

## Ruins and towers

![The kept tower, two broken towers, a fallen hall, a buried arch and a sealed stair](../../images/umbrakor-ruins-2026-12-17.jpg)

Nobody lives above ground in Umbra'kor, but something of the old days is left there: 17 ruins and 6 kept towers on
Ilondar. `outposts` in the region's row sets how many, how far from towns, roads and one another, and what share is kept.

- **Where.** [`SettlementOutposts`](../../../src/editor/world/settlements/SettlementOutposts.js) looks round each town for a dry
  rise with level ground. The seed picks, so every player finds them in the same places.
- **What.** One to three pieces ([`SettlementOutpostPlan`](../../../src/editor/world/settlements/SettlementOutpostPlan.js)): a
  watchtower, a broken tower, a fallen hall, a buried arch, a sealed stair. Each is a
  [formed building](../settlements/grown-buildings-2026-12-17.md#formed-buildings): one description of its walls gives its stones and its
  solids. Every open door can be walked through.
- **Wear.** Walls have settled out of true, stones have lost corners or whole faces, no joint is regular, the foot is
  damp and sills have stained the wall below ([`weathering`](../../../src/editor/world/settlements/ruins/weathering.js)).
- **Not towns.** They have no name, map marker, title on arrival, town sounds, farms or residents. Two wardens stand at
  a kept tower and nobody at a ruin.
- **Cost.** 3,300 to 17,900 triangles near and 400 to 2,300 past 84 m. Placing them all takes about 0.1 s at load.

## Not yet

- In the showcase city, the far edge of the fungus beds lets a walker step a few metres into the cavern wall.
  The towns' cities do not have this.
- The cities use the numbers of the simulator's first day. A scenario that has moved on does not change the cities
  until the file is written again from it.
- The people of a city are not shown in it yet. Sshanderi has 27 named people, and only its watchman is seen, at
  the gate.
- The gates above ground are the same for all four factions.
- The gate still uses the general gatehouse model. The depth-warden gate of the
  [asset bible](../../asset-bible/regions/umbrakor.md) has not been made.
- A game saved inside one of the old surface towns resumes on open ground, or beside the rock if it was near the
  middle. This has not been tried in a running game.
- Residents walking the game's streets carry a culture but no race.
- The three pilot towns in `public/world-sim/` were exported before this file existed.
- Races differ in name only in the simulator: lifespans, births and food are the same until
  `world-simulator/config/ancestries.yaml` gives them values.
