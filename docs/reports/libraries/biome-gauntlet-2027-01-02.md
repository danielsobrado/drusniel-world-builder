# Biome scenes before blind critics, 2 January 2027

Our biome scenes were set beside the Valley Lab's best views, the largest gap was mended and fresh critics judged again, by the
[protocol](../../plans/libraries/lab-integration-visual-gauntlet-2026-12-30.md). Three new critics in every round, sides shuffled, a hidden identical pair and a hidden
swapped repeat in every ballot, votes recorded before the key was opened. All identical pairs were called ties and all repeats agreed. Our new pictures are from
the RTX 5050 laptop at `3f106903b` with these changes. Ballots, votes and keys stay in `tmp/biome-gauntlet/` on that laptop, which git ignores.

**Result:** better than before in every scene that was changed, but still behind the labs. No scene reached the 8 of 10 the protocol asks for.

## Against the labs, at the start

The lab view won all 27 votes, about 7.8 to 4.4 on average, in deciduous wood, rainforest, temperate rainforest, taiga, grassland, savanna, wetland, tundra and storm coast.
All three critics put bare ground first, then little depth and no focal point, crude foliage, dark water without a surface, and flat light.

## What changed

| Change | Judged | Votes | Scores, new against old |
|---|---|---|---|
| Denser and taller grass in biomes 3 to 9 (`meadow.growth.byTileId`) | Five scenes against the original | 15 of 15 | 5.5–6.5 against 3.5–6 |
| More grass kept under trees and larger broad plants in it, biomes 5, 6, 8, 9 (`forest` `byTileId`, `accents`) | Deciduous and temperate wood against the row above | 6 of 6 | 4.7–6.5 against 4–5.5 |
| The same, at a second place in both woods | Against the original | 6 of 6 | 6–6.5 against 4.5–5.2 |
| The same, in the taiga | Against the original | 2 of 3, one tie | 4.5–5 against 4–4.5 |
| A storm's snow lies on shrubs, plants and logs (`biomeUnderstoryColor`) | Taiga against the original | 3 of 3 | 6 against 4.5–5 |

Shrubs, plants and logs had read only their biome's own snow, so a storm left them bare, near black in the taiga, while ground, rocks, trunks, crowns and grass turned
white. The first form of that snow was too white and the second a grey film; the third lies in lumps with leaf between them and beat the first in the taiga and the second in a leafy wood, 3 to 0 each.

Tried and taken back: 2.5 times the ground plants and twice the forest debris. It hardly showed, and moved deadwood into poor places.

## Against the labs, afterwards

| Scene | Ours | Lab | Votes for ours |
|---|---|---|---|
| Deciduous wood | 5.5–6 | 7–7.5 | 0 of 3 |
| Temperate rainforest | 4.5–5.5 | 7.5 | 0 of 3 |
| Taiga in snow (first form of the snow) | 5 | 7.5–8 | 0 of 3 |
| Grassland | 4.5–5 | 7.5–8 | 0 of 3 |
| Savanna | 4.5–5 | 7–7.5 | 0 of 3 |

## Against top games

Ten landscape pictures from official Steam store pages against our scenes as they are now. The game won all 30 votes, 8.7 to 4.4 on average.

| Scene | Against | Ours | Theirs |
|---|---|---|---|
| Deciduous wood | Kingdom Come: Deliverance II | 5–6 | 9.5 |
| Deciduous wood | Valheim | 5–6 | 7–8 |
| Grassland | The Witcher 3 | 4.5–5 | 8.5–9.5 |
| Rainforest | Avatar: Frontiers of Pandora | 5 | 9–9.5 |
| Temperate rainforest | Skyrim Special Edition | 4–4.5 | 8.5–9 |
| Taiga in snow | Red Dead Redemption 2 | 3.5–4.5 | 9–9.5 |
| Wetland | Valheim | 4 | 7.5–8 |
| Tundra | Skyrim Special Edition | 3.5–4 | 8.5 |
| Desert | Assassin's Creed Origins | 3–4 | 9 |
| Storm coast | The Witcher 3 | 3–3.5 | 8.5–9 |

This round was not blind: all three critics recognised the games, and two guessed that the other side was ours. Store pictures are also chosen and composed. Read the
gaps, not the distance. Savanna had no counterpart among the 111 pictures. They stay outside the repository.

Faults they name that the lab rounds did not: the far desert mountain is a flat pale shape; the desert has no dunes and a thin bent line stands in its sand; the
rainforest has open sky, a wide band of bare soil and a tree at the left edge that breaks into specks; the wetland's main tree has leaves far too large for it; the
coast has no line between water and land, and flat white patches on the ground.

## What the critics name next

1. Too few trees and no depth: woods read as open hills.
2. Snow on crowns: whole trees white beside whole trees green, and a hard line between a white cap and green below.
3. Still water without a surface, reflection or shoreline: the savanna pool reads as a stain.
4. Ferns, moss and needle litter missing under conifers.
5. Flat light in the grassland morning; large flat leaves and single stalks on its shrubs.
6. A stump in the temperate wood that seems to float; a dotted pattern on near lake water.

## Limits

- In the first round against the original, two critics compared file checksums, which told them only which pairs were identical. Later critics were told not to.
- Places, hours and weather differ between our views and the lab's, and the critics share one model.
- Rainforest, wetland, tundra and coast were not set against the lab again.
- Frame times were not measured. Triangles rose by up to 17 % in the five views counted, draw calls by at most 4. [Item 119](../../queue/long-run-queue-2027-01-02.md#119-denser-woodland-floors--frame-time) times it.
