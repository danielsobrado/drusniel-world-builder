# New assets: before and after (2026-12-20)

Visual evidence for the third-party GLBs registered on 2026-12-20 (see [asset registry](../../guides/assets/asset-registry-2026-12-20.md)):
where each now stands in the game, and how it looks beside what was there before.

**Status: wired, not yet captured.** The captures are headed, hardware-WebGPU runs, so they wait in the
[long-run queue](../../queue/long-run-queue-2026-12-22.md), item 73, until the user says the PC is free. No screenshot
below has been taken yet, and no verdict has been given. Fill each one in from the images, not from the code.

## What is wired

| Assets | Where | Commit | Rule it asks |
| --- | --- | --- | --- |
| 24 interior props, treasure chests (Sketchfab, CC BY) | rooms of every interior type, open doorways | `fa6cd863`, `9b70dfdc` | the room plan (`RoomFurnishingPlan`), each furnishing in place of its share of plan pieces |
| haystacks, cart, chopped logs | farmyards, firewood against gable walls | `03f9fccc` | `SettlementOccupancy` |
| the wharf | harbour towns, from the shore out over water | `03f9fccc`, `385aef2f` | `SettlementOccupancy`, plus the ground falling into water |
| low-poly and desert rocks | cold open ground (2, 10, 11), hot desert and savanna (1, 3) | `fa6cd863` | `rockVariants` with `tileIds`, keep-clear field |
| the dead tree | deserts, savanna, tundra (1, 2, 3, 10) | `fa6cd863` | `groundDetailVariants` with `tileIds` |
| three grass packs (CC BY) | grassland and deciduous clearings (4, 6), wet ground (8, 12), dry ground (2, 3), wetland reeds (12), drought (2, 3, 10) | `d73e4cda` | `groundDetailVariants` with `tileIds` |
| Fantasy Props MegaKit (Quaternius, CC0): 9 small pieces | tableware on home and tavern tables, potions, bottles and coin on shop counters, bottles on the tavern bar, a chalice by the chapel Book, a book stack in studies | `30e48cfb`, `0dabc01c` | the room plan (`RoomFurnishingPlan`), worktop-bound pieces |
| Fantasy Props MegaKit: cask, anvil, stool, bucket | casks in cellar rows and store goods, the smithy's anvil on its stump, stools at tables, the hearth's bucket, each for its share | `c77211e1` | the room plan (`RoomPlan`), inside each piece's own solid or loose floor |

Lamps, braziers and torches are virtual fire lights, never scene lights. Placement is checked with
`npm run audit:placement`.

## Scenes

The before for rooms and towns is `682b98f9`; for biomes it is `9681d91d`, because `682b98f9` already
holds the rocks and the dead tree. Same seed, poses, hour (12 h, plus dusk for rooms) and warmup on both.

| Scene | Before | After | Verdict |
| --- | --- | --- | --- |
| Home | [before](../../qa/screenshots/new-assets-2026-12-20/before/home.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/home.jpg) | pending |
| Tavern | [before](../../qa/screenshots/new-assets-2026-12-20/before/tavern.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/tavern.jpg) | pending |
| Kitchen / bakery | [before](../../qa/screenshots/new-assets-2026-12-20/before/kitchen.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/kitchen.jpg) | pending |
| Library / study | [before](../../qa/screenshots/new-assets-2026-12-20/before/study.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/study.jpg) | pending |
| Shop (MegaKit goods) | [before](../../qa/screenshots/new-assets-2026-12-20/before/shop.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/shop.jpg) | pending |
| Chapel | [before](../../qa/screenshots/new-assets-2026-12-20/before/chapel.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/chapel.jpg) | pending |
| Smithy | [before](../../qa/screenshots/new-assets-2026-12-20/before/smithy.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/smithy.jpg) | pending |
| Town street (woodpiles) | [before](../../qa/screenshots/new-assets-2026-12-20/before/street.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/street.jpg) | pending |
| Farmyard | [before](../../qa/screenshots/new-assets-2026-12-20/before/farm.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/farm.jpg) | pending |
| Harbour wharf | [before](../../qa/screenshots/new-assets-2026-12-20/before/harbour.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/harbour.jpg) | pending |
| Hot desert (rocks, dead tree) | [before](../../qa/screenshots/new-assets-2026-12-20/before/desert.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/desert.jpg) | pending |
| Cold desert (rocks, dry grass) | [before](../../qa/screenshots/new-assets-2026-12-20/before/cold-desert.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/cold-desert.jpg) | pending |
| Savanna (dry grass, weeds, dead tree) | [before](../../qa/screenshots/new-assets-2026-12-20/before/savanna.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/savanna.jpg) | pending |
| Tundra (rocks, dead grass) | [before](../../qa/screenshots/new-assets-2026-12-20/before/tundra.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/tundra.jpg) | pending |
| Glacier (rocks) | [before](../../qa/screenshots/new-assets-2026-12-20/before/glacier.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/glacier.jpg) | pending |
| Grassland (tufts) | [before](../../qa/screenshots/new-assets-2026-12-20/before/grassland.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/grassland.jpg) | pending |
| Wetland (fresh tufts, reeds) | [before](../../qa/screenshots/new-assets-2026-12-20/before/wetland.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/wetland.jpg) | pending |
| Deciduous clearing | [before](../../qa/screenshots/new-assets-2026-12-20/before/deciduous.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/deciduous.jpg) | pending |
| Temperate rainforest | [before](../../qa/screenshots/new-assets-2026-12-20/before/temperate-rainforest.jpg) | [after](../../qa/screenshots/new-assets-2026-12-20/after/temperate-rainforest.jpg) | pending |

Judge each scene on colour (no bright or saturated outlier next to the realistic pieces), lighting (cutouts
take the foliage calibration, no flat or glowing tufts), PBR coherence, scale (tufts below the knee, the dead
tree about 2.6 m) and whether the placement makes sense (nothing on streets or in doorways, nothing floating).

## Known risks to look for

- The free stylized and lowpoly grass packs are painted and fairly saturated. If they stand out against the
  procedural blade carpet, tune them through the foliage calibration, not with per-material constants.
- The source packs shipped `BLEND` alpha; the rows give them the `foliage` role, so they should draw as
  cutouts. A soft or sorted edge means the role did not take.
- The fall-foliage cards are 4–6 triangles each and may read as flat from the side.
