# Placement rules

What may stand where, and who is asked. Everything solid asks a rule for its place before it is put down. If there is
no room, it takes the nearest free spot or is left out. Nothing is cleaned up afterwards.

`npm run audit:placement` builds the Ilondar map without a browser and counts what breaks a rule, over every town and
a sample of country. It takes about five minutes and fails if anything of a town but a wharf stands in water, on a road or
past the town's own ground, or a tree in a building or a field. `-- --list` adds places to go and look at, `-- --towns-only`
skips the country, and `-- --part=1/3` looks at a third of the towns, so that three runs can share the work.

Doors and windows have [rules of their own](opening-rules-2026-12-17.md), and the same command checks them.

## Who is asked

| Placing | Asks | Keeps off |
| --- | --- | --- |
| Houses, walls, farms, fields and furniture of a town | [`SettlementOccupancy`](../../../src/editor/world/settlements/SettlementOccupancy.js) | the map's roads, streets, squares, doorways, water, steep ground, one another |
| Bushes and vines against walls | their [spawn rules](town-plants-2026-12-31.md), then the same | doors, windows and the ways to them, streets, water, other biomes |
| Gates of underground towns, with their rock | the same | the same |
| Ruins and towers above underground regions | `placeOutposts`, then the same | Dry, level, on a rise, clear of roads, towns and one another |
| Trees, bushes, boulders, beach stones, undergrowth | the keep-clear field (`createPathClearanceField`) | roads and natural trails, and what a town has standing or sown, with a margin |
| Plants against trees and rocks | [`UnderstoryClearance`](../../../src/editor/stylized/UnderstoryClearance.js), scatter blockers | trunks, boulders, fallen logs |
| Everything in the streets of a Stonehold hold | the same `CavernFloor` | the avenue, the street past the doors, the step to each door, flights and bridge |
| Everything in a cavern city | [`CavernFloor`](../../../src/editor/locations/generators/cavern/CavernFloor.js) | walkways set aside first, ledges' edges, one another |

## The rules

- **The map's roads come first.** `TrailGrading.tracksNear` gives a town the roads as they are laid and painted. Those
  that serve it are its main streets (`SettlementRoads`). A gate stands wherever a road crosses the wall.
- **Land is what the finished map calls land.** `isDryLand` asks the same map cell that draws the sea, and the same
  lakes that are filled. A town whose point is in the water moves to the nearest land.
  One that has to go farther than about 1 km also needs dry, fairly level room for itself and keeps clear of every other town
  ([`SettlementLand`](../../../src/editor/world/settlements/SettlementLand.js)).
- **A river is as wide as it is drawn.** `isDryLand` asks the channel that is cut and filled (`runsRiver`, from `learnValleys`),
  not only the thinner line on the map.
- **All the ground under a thing is asked about**, every 2 m, not just its corners: a stream can cross between two dry
  corners. A length of town wall is asked about whole.
- **What a town has lies in the ground it keeps.** Nothing is put in the last 12 m of its reach, where its drained ground gives
  way to the country (`within`). A field is asked for together with its fence.
- **A town is planned on the ground the rivers leave.** Rivers cut their valleys, and lakes their shores, into ground that
  already carries the towns. So a town asks `sampleTownGround`, which has both already
  ([`learnValleys`](../../../src/editor/water/GeneratorValleys.js)). Before 25 December 2026 it did not, and 2,357 houses
  stood more than 5 m, at worst 549 m, off their ground. Now none does, and 79 are off by more than 1 m.
- **A town's centre is ground one can build on.** A burg whose point lies on a cliff or a valley wall moves to the nearest
  place that is not steep there.
- **Towns drain their ground.** Bog pools fade out across a town's edge (`settledShare`), so a bog town has dry streets
  with pools round it.
- **A town's land is not wild.** `SettlementField.occupied` reports fields, fences, wells, stalls and large stones. The
  terrain worker writes them into the keep-clear field, so every kind of plant respects them through one rule.
- **One place decides where towns stand.** An import and the running world both go through `learnLakes` before they
  look for land, so the town positions saved with a map are the ones the game would find
  ([`SourceSettlementRegistry`](../../../src/editor/world/settlements/SourceSettlementRegistry.js)).
- **Stored ground follows the rules.** Terrain pages and placement kept on the player's disk are keyed by the town plan
  version. Raise it in [`SettlementPlanVersion`](../../../src/editor/world/settlements/SettlementPlanVersion.js) when the
  same world would be given other towns.

## What it changed

Counts over all of Ilondar's towns, 453 before and 466 after, 16 December 2026.

| Fault | Before | After |
| --- | --- | --- |
| Houses on a road of the map | 3,389 | 0 |
| Wall pieces blocking a road | 78 | 0 |
| Fields across a road | 81 | 0 |
| Buildings in a bog pool | 7,981 | 1 |
| Buildings in the sea | 1,171 | 0 |
| Buildings in a lake | 568 | 1 |
| Trees in farm fields (sample of 235 chunks) | 252 | 0 |
| Bushes in farm fields (same sample) | 564 | 0 |
| Trees and bushes in fences and furniture (same sample) | 135 | 0 |

These counts are from after Umbra'kor's towns became gates, and before the rules for doors and windows. The map now has 224,589 buildings and 527 gatehouses; it
had 221,890 buildings before. Towns that had to leave the sea or a lake are smaller or a little further inland.

Of the map's 502 burgs, 36 had no town, because no dry land lies within about 1 km of them. Since 25 December 2026 such a burg
is looked for out to 5 km, and 34 of them stand again, 1.2 to 4.9 km from their map points. Khuzd (6.8 km from land) and
Ellenemyuet (none within 9 km) stay without a town.

Keeping centres off steep ground moved 27 other towns the same day: 22 by less than 180 m, the others Himlari (256 m), Nealean
(370 m), Rymamargor (781 m), Klear (896 m) and Ormelve (1,220 m). 2 towers, 21 dens and 12 camps near valleys moved with them.

On 26 December 2026 the audit began to look under the whole of each footprint. It found 14 houses and 12 lengths of wall partly in water,
11 fields in bog pools and 24 past their town's ground, with their fences. The rules above, added that day, leave none, and no town moved.

## Left as it is

- Boulders in shallows and rivers are placed there on purpose, by their own rules.
- About one bush in 200 has its stem inside a trunk. Its leaves hide it, and asking would make bushes wait for trees
  while streaming.
- Wharves stand in water by design.
- A town by a river may have a gap of a wall length more where the bank begins, and 1 farm field in 20 is no longer sown.

None of this has been seen on a real GPU yet (queue item 60).
