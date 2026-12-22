# Grown buildings

Elenoria's people grow their homes instead of building them. Two kinds exist: a canopy home and a root workshop. Both
stand in one town, Sellean, until their look has been judged on a real GPU.

![The canopy home, its door and room, and the root workshop](../../images/grown-buildings-2026-12-17.jpg)

## What they are

- **Canopy home** (`canopyHome`). One living tree. A railed stair winds up from the street to a round deck 4.4 m up.
  The trunk rises through the room on the deck, with a bed, a chest and a table round it, and carries the crown.
- **Root workshop** (`rootWorkshop`). Five grown arches over a stone floor, woven walls on three sides and the front
  open to the street. It has a bench, a shaving horse, baskets, and a clay hearth on its own stones with a flue.

A player can walk into both without a loading screen.

## How they are made

- **One form each.** [`canopyHomeForm`](../../../src/editor/world/settlements/grown/canopyHomeForm.js) and
  [`rootWorkshopForm`](../../../src/editor/world/settlements/grown/rootWorkshopForm.js) hold the measurements. The mesh and
  the solids are both worked out from them, so what blocks a player is what is drawn.
- **Mesh.** [`GrownMesh`](../../../src/editor/world/settlements/grown/GrownMesh.js) draws limbs, curved sheets, boards and
  leaves as plain arrays in the settlement mesh worker. The town's pool, batching, baked shading, snow and dusk then
  treat them like any house.
- **Surfaces.** The town's own sets, plus bark and daub, which are loaded only for a town with grown buildings.
- **Placement.** They ask `SettlementOccupancy` for a plot like every building.

| | Near | Far (past 84 m) | Ordinary houses, near |
| --- | --- | --- | --- |
| Canopy home | 54,000 triangles | 12,500 | 30,000 to 107,000, with no far version |
| Root workshop | 35,000 | 5,400 | |

## Where they stand

`trial` in Elenoria's row of [`config/region-peoples.yaml`](../../../config/region-peoples.yaml) names the towns that get one
of each. To give them to every town, remove `trial` and put `canopyHome` and `rootWorkshop` in `zones` with their
shares, then run `npm run generate:region-peoples`.

## To add another

1. Write its form: footprint, height, `entrance`, and a function returning its solids.
2. Write its mesh from that form, with a reduced version for the far tier.
3. Add it to [`GrownKinds`](../../../src/editor/world/settlements/grown/GrownKinds.js),
   [`formBuilding`](../../../src/editor/world/settlements/formed/formBuilding.js) and, for its distant outline,
   [`SettlementSkylineGrown`](../../../src/editor/world/settlements/view/SettlementSkylineGrown.js).

## Formed buildings

Grown buildings are one family of *formed* buildings
([`FormedKinds`](../../../src/editor/world/settlements/formed/FormedKinds.js)): whatever has one form for its mesh and its
solids. The other is the [ruins and towers](../world/region-peoples-2026-12-17.md#ruins-and-towers) of Umbra'kor
([`RuinKinds`](../../../src/editor/world/settlements/ruins/RuinKinds.js)). Both share the mesh worker, collisions, the far tier
and the foundations.

`test/grown-buildings.test.js` walks the game's own character controller through each.

## Indoor culling

`InteriorRenderBudget` hides the outdoors when the camera is inside a house and its door is out of view. A grown
building has no house shell, so it never counts as a closed room and the outdoors stays drawn. That is intended: its
windows and deck look out.

## Not yet

- Not seen on a real GPU or in the running world. The pictures are software renders of the buildings alone
  (queue item 61).
- The crown does not move in the wind.
- Windows look glazed from outside and open from inside.
- Two copies in one town look the same, because there is one variant of each.
- Nobody lives in the home or works at the bench. Residents may gather at the workshop's front.
- The [asset bible](../../asset-bible/regions/elenoria.md) also asks for a grove council court, a market kiosk and branch
  bridges between homes.
