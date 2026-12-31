# Plants against walls

Bushes stand at the foot of walls and vines climb them, in towns, at outposts and on ruins, on any map. No place is
named anywhere. `config/town-planting.yaml` holds the spawn rules, and `SettlementPlanting` asks them of every building a plan has.

`townPlants: false` in `config/labs.yaml` draws none, as does `?townPlants=0`. The plan holds them either way, so nothing else moves.

## A rule

| Key | Decides |
|---|---|
| `form` | `bush` or `vine`, the shape the mesh takes |
| `buildings` | Which kinds of building it grows against |
| `biomes`, `lands` | Where: a standard biome by its terrain id, one that a map brings of its own by its class of land |
| `share`, `most` | How many buildings have any, and how many at most |
| `sizes` | Width and height of each variant |

A new plant of either form is a new row. A new form is a function in `view/SettlementPlantingMesh.js`.

## How a place is found

1. **The wall.** Stairs, chimneys and jetties stand out of walls, so a footprint says little. `npm run generate:settlement-wall-spots`
   measures the finished meshes: stretches that are flat and clear from the ground up, in every architecture
   a building may take, as the House Lab builds it and as our own generator does.
   A vine takes the highest variant that fits under what juts out above it.
2. **The room.** `SettlementOccupancy` keeps plants off doors, windows, the ways to them, streets, roads, water and other things.
   A bush may stand below a sill, and nothing that reaches higher than the sill may.
3. **The biome.** It is asked at the plant's own spot, so a town on a border has plants on its green side only.

They are planned last, from a random stream of their own. The town plan's version covers the rules.

## After a change

| Changed | Run |
|---|---|
| Any rule | `npm run generate:town-planting` |
| `buildings` or `spots`, or how buildings are made, the pin of the House Lab included | `npm run generate:settlement-wall-spots` too, a few minutes |
| Either | `node --test test/settlement-planting.test.js` and `npm run audit:placement` |

The audit counts `wall plant` in water, on a road, past a town's ground and before a door or window. All are 0 on Ilondar, for 330,440 plants.
A few vines stand partly over a corner where two designs of a house differ, about 1 in 50.
