# Skylit holds of Stonehold

Built 17 December 2026, at the owner's request: carved homes like Umbra'kor's, but dwarven, and with more natural light.
Seen in software renders only. The native look and frame times wait in the
[long-run queue](../../queue/long-run-queue-2026-12-22.md), item 66.

![Crown, forge and mine holds, a terrace of homes, a council hall and the Mountain Hall](../../images/skylit-holds-2026-12-17.jpg)

## What a hold is

The drow hid under the rock. The dwarves cut the mountain open: one great cut with the sky over it, its long walls
stepped back in terraces so that the sun reaches every street.

- **Streets.** An avenue from the gate hall to the council hall, two or three terraces of homes, flights of steps
  between them, and in long cuts a bridge across.
- **Homes** are carved side by side into each step. One on every floor stands open, with a furnished room.
- **Forges** open onto the avenue, each with a hearth, an anvil, a trough and tools.
- **Council hall.** Columns left standing, a long table, the high seat, and three wells up through the mountain.
- **In the streets.** Stalls, pines in tubs, herbs along the parapets, carts, benches, and bronze mirrors on the top
  terrace that send the sun down. Everything new is worn, chipped and stained by seed.
- **People.** Up to 52 [stand-ins](../gameplay/mock-people-2026-12-18.md): smiths at the forges, councillors in the hall, wardens at
  the gate, and others who walk the streets by day and go home in the evening.
- **The hour** is the one outside. The sun crosses the cut, its shadows with it, and at night the lamps are left. The
  light is baked for eight places of the sun and mixed as it moves ([`LocationDaylight`](../../../src/editor/locations/LocationDaylight.js)).

The surface towns are unchanged. One enters at the mountain gate that 14 of the dwarven towns already have. The towns of
orcs and drow in Stonehold have no hold.

## Three clans

| Clan | Towns | Takes | Carving | Light at noon | On the floor |
| --- | --- | --- | --- | --- | --- |
| Crown | 7 | Capitals and citadels | Stepped doorways, piers, high cornices, chevrons, bronze | Clear noon | A cistern |
| Forge | 3 | Towns with a square or walls that are left | Keyed doorways in leaning walls, heavy bands | Late and warm | The great anvil |
| Mine | 7 | All others | Plain squared work, broad bands | Under cloud | The ore crane |

The count is of towns on the map; three of the 17 stand where the game places no gate.

## Where it is decided

| What | Where |
| --- | --- |
| Which peoples keep a hold | `delved` in `config/region-peoples.yaml` and `peoples` in `settlementEntrances.stonehold`; a test keeps them equal |
| What each town's hold contains | The World Simulator, in `public/world-sim/underground-towns.json` |
| How that becomes homes, terraces, forges and stalls | `hold` in the entrance's params, read by [`holdProgramme`](../../../src/editor/locations/generators/hold/holdProgramme.js) |
| Where everything stands | [`planHold`](../../../src/editor/locations/generators/hold/planHold.js), from the town's seed: an avenue, a court or a fan |
| What may stand in a street | `CavernFloor`, as in Umbra'kor |
| How a clan carves | `carving` of its archetype in `config/instanced-locations.yaml`; `manners` for the halls and forges |
| What is in a room | Rows in [`roomPlan`](../../../src/editor/locations/generators/cavern/carved/roomPlan.js), drawn by [`roomContents`](../../../src/editor/locations/generators/cavern/carved/roomContents.js) |

Doors and windows follow the [opening rules](opening-rules-2026-12-17.md), because homes are planned by the same `facePlan`.

To see one without a town: `?location=showcase-stonehold-crown`, `-forge` or `-mine`.

## The Mountain Hall

The showcase hall was almost black. Wells now come down between the ribs of its vault and over both galleries, and the
galleries have carved homes instead of plain walls. Its stairs could be entered from the side, under the steps; they are
solid now (`shutFlight`). The wells end in a bright pane, because the hall is a closed volume and not under the sky.

## Checked

- `test/skylit-holds.test.js` walks all 17 holds and 40 made-up ones from the gate to every door on every floor, and
  checks that homes lie in their walls, that nothing stands in a way, and that wells and doors see the sky.
- The 17 holds have 17 to 45 homes and 349,000 to 549,000 triangles, under the 741,000 a cavern city may have. Each takes 1.3 to
  2.7 s to generate in Node. Frame times have not been measured.

## Not yet

- The people are stand-ins, and one cannot speak to them.
- The weather outside does not reach a hold.
- The mountain gate above is still the general gatehouse model in stone, not the fortress gate of the
  [asset bible](../../asset-bible/regions/stonehold.md).
