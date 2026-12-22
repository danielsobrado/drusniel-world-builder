# Rules for doors and windows

Every building the game generates follows the same rules for where a door or a window may be, whatever its seed. The
numbers are in [`config/opening-rules.yaml`](../../../config/opening-rules.yaml). After changing them, run
`npm run generate:opening-rules`, then `npm run generate:settlement-doors`.

## The rules

| Rule | Door | Window |
| --- | --- | --- |
| Large enough to use | 0.85 × 1.85 m clear | 0.3 × 0.35 m |
| Open room before it | 1.2 m | 0.8 m |
| Height | At most 0.45 m over the ground, or a balcony or walk before it | At least 0.3 m over its own floor |
| Wall around it | 0.12 m to the next opening, 0.1 m to the end of the wall | the same |
| Nothing over it | No rib, leg, balcony, chimney or wing | the same; bars are there on purpose |

Two more follow from these: a balcony always has a door behind it, and a carved home always has at least one window.

An opening that breaks a rule moves to the nearest place that does not: a little smaller, a little up or down, or along
the wall. If there is none, it is left out. Nothing is corrected afterwards.

## Who asks

| Building | Where the rules are asked |
| --- | --- |
| One wall of anything | [`FaceLedger`](../../../src/editor/architecture/FaceLedger.js): doors first, then what the wall carries, then each window asks for its place |
| Carved homes of Umbra'kor | [`facePlan`](../../../src/editor/locations/generators/cavern/carved/facePlan.js). Ornaments are lists of parts, so what is drawn is what the ledger was asked about |
| Village and town houses | `design()` in [`HouseDesign`](../../../src/editor/workshop/village/HouseDesign.js) clears windows of other wings and of the `masses` a design names, such as its chimney |
| Buildings beside one another | [`SettlementOccupancy.opens`](../../../src/editor/world/settlements/SettlementOccupancy.js): a plot is refused if it would shut a door or window, its own or a neighbour's |
| Grown buildings | [`grownOpenings`](../../../src/editor/world/settlements/grown/grownOpenings.js): each bay between two ribs is a wall |
| Ruins and towers | [`ruinWall`](../../../src/editor/world/settlements/ruins/ruinWall.js): a window needs a course of standing wall over it |
| Carved homes of Stonehold, in its holds and its Mountain Hall | the same `facePlan` ([skylit holds](skylit-holds-2026-12-17.md)) |
| Hand-made fronts of Frostgard | `gableFront` in `frostgardKit` |
| Furniture in squares | `clearOfDoors`: it may stand on the way to a door, never before the door itself |

A new kind of building asks `FaceLedger` for its walls and gives its openings to `openingZones` for its place in a town.

## What it changed

| Fault | Before | After |
| --- | --- | --- |
| Town windows within 0.8 m of another building, of 1,026,588 | 167 | 0, counting town walls by their real thickness |
| Town doors with something within 1.2 m, of 195,792 | 3 | 0 |
| House windows behind their own chimney or deep under the eaves, of 1,905 in the 140 designs | 24 | 7, all only shaded by eaves |
| Town furniture on a road | 67 | 1 |
| Carved doors narrower than 0.85 m, of 1,560 | 400, the worst 0.38 m | 0 |
| Carved doors lower than 1.85 m | 109 | 0 |
| Carved balconies without a door | All of about 350 | 0 |

Windows of all floors are checked against neighbours since the same day. That found 311 upper windows on 211 houses that
faced a wall; now there are none among 2,222,051 windows and 195,699 doors.

The 466 towns have 224,455 buildings, 136 fewer than before the rules. Towns whose plans changed are planned again on the next visit.

`npm run audit:placement` counts shut doors and windows in every town and fails if there is one.
`test/opening-rules.test.js` checks every home of the 62 cavern cities and 240 generated houses.

## Not covered

- Hatches of barns and warehouses open high in the wall on purpose.
- A balcony of a house is 0.95 m deep, less than a street door gets.
- Seen in software renders only: the carved cities and the ruins. The fronts of Frostgard and the moved workshop door have not been rendered since they changed.
