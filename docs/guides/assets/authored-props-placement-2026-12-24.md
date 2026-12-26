# Authored props: where each stands (2026-12-20)

Which CC BY 4.0 Sketchfab models from `assets/props/` the game places, and the rule that decides
where each one goes. The numbers are in `config/authored-props.yaml`. After you edit that file, run
`node scripts/sync-authored-props.mjs`; tests run it with `--check`. Credits are in
`THIRD_PARTY_NOTICES.md`, built from `config/asset-provenance.yaml`.

Every placement is deterministic. A piece's spot, a building's position or the town's own random
stream picks it, so the same world always looks the same. Props are added after everything a room or
town already held, and they draw from their own hash, so adding them moved nothing that was already
placed.

## Pipeline

1. `scripts/authored-asset-extraction.config.mjs` splits, grounds and sizes each source and gives it
   a triangle budget. Run `npm run extract:authored-assets` with `BLENDER_EXECUTABLE`.
2. Room furnishings are baked into one atlas pack, `public/assets/settlement-props/interior-furnishings.glb`
   (`npm run build:interior-furnishings`, `tools/blender/interior_props/build_interior_furnishings.py`).
   The bake gives the pack a neutral albedo: saturation is capped, luma is lifted to a floor, roughness
   is 0.8 and metalness 0.
3. Town props, rocks and the dead tree are published under `public/assets/` by
   `npm run optimize:runtime-assets` (texture tier `scatter`).
4. After any GLB change, run `npm run assets:registry`. GLBs are staged only with `npm run assets:stage`.

## Rooms (`interior` in the config)

The room plan (`RoomPlan.planRoom`) is still the only list of what stands in a room.
`RoomFurnishings` draws a furnishing in place of a plan piece. It is tried before the Poly Haven scans
and the craft pieces, and it takes only its `share` of those pieces, chosen by spot. The other pieces
stay craft or procedural, so the P0–P9 craft work still shows.

| Plan piece | Furnishing | Where it ends up |
|---|---|---|
| `bed` | bed | homes: against a side wall, head to the back |
| `chest` | chest-01/02 | homes: at the foot of the bed |
| `table` | table-old; table-long for tables 1.6 m or longer | homes and taverns, turned to the table's long side |
| `bench` (`back`) | church-bench | chapel pews, facing the altar |
| `bench` | bench | tavern benches |
| `counter` | bar | the tavern bar along its side wall, and a shop's counter across the room |
| `pot` | cauldron | in the hearth, standing in the fire |
| `candle` | candles, lantern | on tables, counters and the altar; the flame sits on the highest wick |
| `sconce` | wall-candle | either side of the chimney breast and the tavern windows |
| `rug` | carpet (+ cushions) | homes of `prosperous` and `noble` wealth only; a fur rug stays a fur |
| `tableware` | plate and mug (MegaKit) | the place laid at home and tavern tables; share 0.6 |

`RoomFurnishingPlan` adds these pieces. Each one has a solid, so `withoutOverlaps` drops it if it
would stand in anything. Each also has a plain fallback (`FurnishingFallbacks`) for bakes without the
pack.

| Piece | Furnishing | Rule (`interior.rooms`) |
|---|---|---|
| `wardrobe` | closet, drawer (+ mirror), cabinet | homes at least 4.2 × 4.4 m, beyond the bed's chest on the bed's wall; share 0.7 |
| `bookcase` + `writing` | bookcase-tall/low, library-shelf (stocked with books); open book, scroll and a book or book stack (MegaKit) on the table | prosperous and noble homes: the bookcase takes the banner's wall; share 0.6 |
| `wares` | vessel-01…04, bottle, bottles | along the tavern bar; share 0.8 |
| `wares` (`goods: 'shop'`) | potions, bottles, coin pile (MegaKit), one jar | on a shop's counter; share 0.8 |
| `book` | open book, chalice (MegaKit) beside it | on every chapel altar |
| `brazier` | brazier | either side of the altar in chapels at least 5.4 m wide |
| `torch` | torch-stand | beside a smithy's anvil; share 0.8 |

Lamps, braziers and torches light the room only through the plan's virtual baked lights
(`RoomPlan.lightsOf`: `CANDLE` and `FIRE`). They are never scene lights. Their flames are the hearth's
flame cards (`candleFlame`, `bowlFlame`).

The door (`interior.door`): half of the enterable houses, chosen by position, show the authored door
leaf swung open at the opening FaceLedger gave their design (`SettlementExteriorDoor`). It is drawn in
the `exteriorFurnishings` slot and graded as town timber.

Not furnished: Elenoria's grown homes, Umbra'kor's carved homes and the skylit holds. They do not use
`planRoom`, so they are left out by construction. A realm's style reaches these props only through the
town's own grade, snow and baked light, never through realm branches.

## Towns (`settlement` in the config)

The four kinds (`haystack`, `woodpile`, `farmCart`, `wharf`) are catalog entries with archetype
`authored` (`SettlementAuthoredKinds`). `SettlementYardProps` plans them last in `planSettlement`,
from their own random stream (`yards`). It asks `SettlementOccupancy` about each one and claims the
spot before it tries the next.

- **Farms.** Each barn and farmhouse gets up to two haystacks (each with chance 0.85) and a cart
  (chance 0.45). They stand behind or beside the building, 2.2–5.5 m beyond its footprint, and never
  before its front.
- **Woodpiles.** 30% of houses, townhouses, farmhouses, smithies and bakeries stack logs against a
  gable wall, toward the back.
- **Wharves.** A port (`quayBearing`) gets one wharf, or two from rank 2. Each runs from the last dry
  ground along the quay bearing (or ±0.32 rad off it), 2.5 m on land and the rest over the water.
  Past the shore, the ground under it must stay unbuildable and fall at least `drop` (1 m) below the
  shore before its far end. Dry ground that is only too steep to build on does not count. `sink` sets
  its deck 0.25 m above the shore, wherever the seabed lies.
  A shore that falls more than `cliff` metres in its first 4 m gets none: the piles would hang in the air.

The view loads each variant's scene on first request (`SettlementAuthoredLoads`, at most two at a
time). It installs one variant per `advance` as a single tier, and grades and snows it as its
`family` (roof for hay, wood for the rest). Haystacks, woodpiles and carts are drawn only from close by
(`isSmallKind`). The wharf is drawn as far as its town. Nothing is loaded at startup.

`SETTLEMENT_PLAN_VERSION` was raised to 32, so stored plans are rebuilt.

## Biomes (`editor.config.yaml`)

- **Rocks.** `sketchfab-low-poly-rocks` are rock variants for cold desert, tundra and glacier
  (`tileIds [2, 10, 11]`), and `sketchfab-desert-rocks` for hot desert and savanna (`[1, 3]`). Both
  stream through `StylizedVariantResidency` and take the rock view's own placement field.
- **Dead tree.** `dead-tree-01` is a rigid ground detail with weight 0.12 for hot desert, cold
  desert, savanna and tundra (`[1, 2, 3, 10]`). It goes through the keep-clear field like all
  undergrowth. It is a ground detail rather than a tree variant because the tree contract needs a leaf
  material.

## Fantasy Props MegaKit (Quaternius, CC0)

Nine of its 94 models are small clutter in the same furnishings pack: mug, plate, chalice, bottle,
bottles, two potions, a coin pile and a book stack. They are extracted and sized by
`scripts/authored-asset-extraction.config.mjs` (`interior-megakit-*`) and baked as quarter cells of a
fourth atlas row. Their painted trim sheets are bright and warm, so the bake tones them by
`[0.82, 0.78, 0.74]`, caps saturation at 0.3 (0.4 for potions, 0.45 for the coin) and never lifts
them. Six of them (bottles, potions, coin, book stack) are coloured per vertex (`*_Vertex` trims):
the bake keeps their colour attribute (`import_scan_parts(..., keep_colors=True)`) and lays their
face colours, graded, as up to 16 swatches in their cell, each face's UVs on its swatch
(`vertex_palette`). The pack itself carries no vertex colours. The rest of the
kit stays unplaced. Its furniture, barrels and crates would compete with the Sketchfab pieces and
the craft work, and the CandleStick was dropped because it is 0.44 m wide.

## Not placed yet

The rest of the vessel pack beyond four vessels, and the Mega Lights pack's other lamps. The pack
keeps one lantern, a brazier and a torch stand.

## Checks

- `test/room-furnishings.test.js`: stand-in shares, wealth, fallbacks, plan pieces, overlaps, lights,
  the door, and the sync check.
- `test/settlement-yard-props.test.js`: yards, overlaps, wharves over water, draw ranges, the pool's
  load-and-install path, and the capture poses.
- `npm run audit:placement`, which counts yard props and wharves apart from other furniture. In
  Ilondar on 2026-12-20 it found 76,721 yard props, one of them touching a river; the other town
  furniture held its own counts. It found 14 wharves (12 since the `cliff` rule), 10 of them reaching the sea at the audit's
  sample points. The other 4 reach water only past the shrunken corners the audit samples. Before the
  `drop` rule there were 112 wharves, 43 of them on dry, unbuildable ground.
- Screenshots: `scripts/capture-authored-props.mjs`, which runs from the
  [long-run queue](../../queue/long-run-queue-2026-12-26.md), item 73.
