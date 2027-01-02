# Lab integration: Houses

Part of the [lab integration plan](lab-integration-plan-2027-01-01.md). PRs 9 to 13, 24 and 27. Library head `53d4007`, version 0.3.0-beta.1. Not a dependency yet.

## Two trees from one root

The library's kernel started from this repository at `2d200660` (25 Dec 2026). Since then both sides changed.

| | `src/editor/workshop` | `src/editor/construction` |
|---|---|---|
| Files here | 308, of them 291 JavaScript with 47,634 lines | 139, of them 127 JavaScript with 23,922 lines |
| Also in the library | 209: 122 equal, 87 different | 77: 63 equal, 14 different |
| Only here | 99 | 62 |
| Only in the library | 45 | 2 |

**In the workshop,** of the shared files 76 changed only in the library, 5 only here, and 6 on both sides: `ProceduralAssetStore.js`, `ProceduralMedievalGenerator.js`, `HouseOpenings.js`, `HouseRoof.js`,
`HouseStoreys.js` and `GeneratedHouseGrammar.js`. Four files are new here and missing there: `ProceduralWorkshopDressings.js`, `ProceduralWorkshopHewnStone.js`, `village/HouseDressing.js` and
`village/HouseStoneTrim.js`. They make the hewn corner stones and the three house dressings (`timber`, `quoined`, `stone`) that every town mixes by region.

**The danger is silent.** The library's recipe normaliser does not know the field `dressing`. It leaves it out without an error, so every town would turn into the plain style.

**In construction,** ten of the 14 differences are headers of generated files or number formatting. `ConstructionGroundPatch.js` is an adaptation: the library reads heights with z positive, we store rows
with z negated. Three are real fixes: `masonry/CourseLattice.js`, `masonry/CurvedCoursePacker.js` and `masonry/WallTopEdit.js`.

## What is worth knowing about the library

- **Entries:** `.`, `./three`, `./presets`, `./collision`, `./walls`, `./worker`, `./walls-worker`. three.js is a peer from 0.185. 509 presets.
- **Generator version:** a hash of the generating sources, already part of every key it stores. Neither `houseKey` nor the version is exported.
- **Its triangle levels are not ours:**

| Cottage, seed 7 (the library's own figures) | Triangles | Bytes |
|---|---|---|
| `near` | 251,901 | 19,497,246 |
| `middle` | 33,992 | 2,814,084 |
| `far` | 15,400 | 1,122,036 |
| A pooled house here, near ([guide](../../guides/settlements/settlement-rendering-2027-01-01.md)) | 15,000 to 48,000 | To measure |

  **So our near tier takes the library's `middle`,** and `near` is for a house the player stands in front of, if at all.
- **New in 0.3:** `createHouseCrowd` with GPU culling and `createSettlement` with merged stand-ins for far districts. We have both: `SettlementDrawGroups.js` and the district skylines. Two systems would fight over the same
  indirect draws, so leave theirs out. Its idea of choosing by pixel error (1.5 to 1.65 pixels) is worth comparing with our fixed 84 m.

## PR 9: three wall fixes back (world builder)

**Done on 2026-12-30.**

**Goal.** Raising a wall moves no stone far away, and steep tops climb in whole blocks. [status.md](../../status.md) lists both as only in the library.

**Files.** `src/editor/construction/masonry/CourseLattice.js`, `CurvedCoursePacker.js`, `WallTopEdit.js`. Copy them from `houses:src/kernel/construction/masonry/` and keep our import paths.

**Out of scope.** The 87 workshop differences. The first plan wanted them too; PR 13 deletes those files.

**Saves.** Records do not change (`CONSTRUCTION_RECORD_VERSION` 1). **But walls with steep or flat tops are laid differently,** so stones a player broke or marked by number may not match. Check `ConstructionCutFeatures.js` and the
ruin edits against a saved world before and after.

**Tests.** `tests/ConstructionCourseLattice.test.js`, `tests/ConstructionPlannerSeedStability.test.js`, `tests/ConstructionMerlonOrnament.test.js`, `tests/ConstructionSaveIdentity.test.js`,
`tests/ConstructionLod.test.js`; bring the library's tests for the three files along. Then `npm run qa:construction:joints`, `npm run qa:construction:lod` and `npm run qa:construction:editing`.

**Accept when** all pass, walls with level tops are laid exactly as before, and `npm run qa:construction:perf` is within noise. **Size** S. **Risk** medium: walls in saved worlds. **Depends on** nothing. **Rollback:** revert.

## PR 10: a door into the kernel (Houses)

**Goal.** The world builder imports what it needs without reaching into the package's folders.

```ts
// houses:package.json → "./kernel". Pure code only; materials stay out
export { createRandom, mixSeed } from '../kernel/workshop/ProceduralRandom.js';
export { WORKSHOP_UV_DENSITY, projectedUvAt } from '../kernel/workshop/WorkshopProjectedUv.js';
// houses:src/library/index.ts
export { houseKey } from './houseStore';
export { GENERATOR_VERSION } from './generatorVersion.generated';
// houses:src/library/walls/index.ts: the wall's key, too. GENERATOR_VERSION leaves walls out today
export { WALL_GENERATOR_VERSION };
```

**Which symbols.** Outside the two folders, 45 files here import 21 workshop modules, first of all `ProceduralRandom.js` (18 files), `ProceduralWorkshopMaterials.js` (8), `ProceduralWorkshopGeometry.js` (6) and `WorkshopProjectedUv.js`
(5); ten files import 28 construction modules. **Do not export all of them.** Small pure helpers that are not about houses, like `ProceduralRandom.js`, should move to a neutral folder here and stay. Export only what must be the
same on both sides: UV density, projection, opening rules.

**Dropped from the first plan.** `cacheBytes` in place of `memory`, and one ground sampler for walls: we use neither builder. `WallGround` is already a grid that crosses to a worker. Only document its z direction.

**Size** S. **Risk** low. **Depends on** nothing.

## PR 24: our dressings into the library (Houses)

**Goal.** The library can build every house our towns show today.

**Files.** The four new files listed above, ported to `houses:src/kernel/workshop/`, and the six files both sides changed, merged by hand from the common root. `GeneratedHouse.js`, `HouseTimberFrame.js`, `RowHouse.js`, `Shop.js` and
`TownHouse.js` changed only here and can be copied.

```ts
// Recipe: a new optional field, kept when a recipe is normalised or saved
interface HouseRecipe { /* … */ readonly dressing?: 'timber' | 'quoined' | 'stone' }
// Unknown fields: say so instead of dropping them
normalizeHouseRecipe(input, { strict: true })          // throws on a field it does not know
```

**Relation to the library's `context`.** Since the fork it has its own `context: { region, use }` for furniture and looks. Keep the two apart: `dressing` is structure, `context` is what stands inside.

**Recipe version.** Both sides write version 7, with different fields. Raise it to 8 in the library and accept 7 from both. **Cache:** the generator hash changes by itself.

**Tests.** `test/house-dressings.test.js` copied into the lab; for each of the three dressings and each house kind, equal stone and beam counts here and there.

**Accept when** recipes from `src/editor/world/settlements/SettlementBuildingCatalog.js` for every culture survive the library's normaliser with nothing lost. **Size** M. **Risk** medium: a three-way merge. **Depends on** nothing. **From here on,
change generators in the library first.**

## PR 11: library houses in towns (world builder)

The follow-up [visual phase](lab-integration-visual-cohesion-2026-12-31.md) covers the workmanship, relief, windows, planting and
distance comparisons. Keep the PR 11 generator comparison separate from the finish comparison.

**Done on 2026-12-30,** except the acceptance on the PC (item 95 of the [queue](../../queue/long-run-queue-2027-01-02.md)). It differs from the text below: the switch is `townHouses: library` in `config/labs.yaml`, on, with `?townHouses=workshop` for a comparison;
near is the library's `street` and far its `middle`, since its `far` lost the shape of a house at 84 m; the houses are routed in `SettlementMeshWorkerClient.js`, not in `SettlementMeshData.js`. Against ours, over 154 houses:
near triangles 1.03 at the median and 1.89 at most, footprint within 8 cm, roof top within 0.71 m.

**Goal.** Houses in towns come from the library, behind a switch, looking at least as good and costing no more.

**Files.**

| File | Change |
|---|---|
| `package.json`, `scripts/lib/lab-entries.mjs` *(new in PR 1)* | Dependency by full hash; entries for Vite |
| `src/labs/houses.js` *(new)* | The adapter; see the [sketch](lab-integration-plumbing-2026-12-31.md#adapter-sketches) |
| `src/editor/world/settlements/view/SettlementMeshData.js` | `archetype: 'house'` goes to the library when the switch is on |
| `src/editor/world/settlements/view/SettlementPrototypePool.js` | `install` takes both |
| `src/editor/world/settlements/view/SettlementHouseLod.js` | Not used for library houses: their levels come from one build |
| `config/labs.yaml` | `houses: { towns: false }`, tiers |
| `THIRD_PARTY_NOTICES.md` | The House Lab |

```js
// Before
const nearParts = createProceduralWorkshopComponentParts(recipe);            // then packed, AO baked, coarse version built and checked
// After
const [near, far] = generateHouseLevels(toHouseRecipe(recipe), ['middle', 'far']);
return { data: { archetype: 'house', near: parts(near), far: parts(far), houseLod: null }, transfer };
```

**Attributes.**

| Library | Ours | Note |
|---|---|---|
| `positions`, `normals`, `uvs`, `colors` | `position`, `normal`, `uv`, `color` | Same arrays |
| `occlusion`, 8-bit | `bakedAo`, float | Keep 8-bit, normalised: a quarter of the size. The shader reads it the same way, but the vertex layout differs, so all members of a draw group must switch together |
| `indices`, 16 or 32-bit | `index` | |
| `relief`, `preset`, `region`, `stones` | Not used | Leave out before the transfer |

**Materials stay ours:** `createWorkshopMaterials`, the town's surfaces, dusk, grade, snow. The library also has the slots `water` and `room`, which we lack; an unknown slot falls back to stone today, so give each a material or leave it out.

**Textures.** With our materials the library's own are never loaded, so `setHouseTextureBase` is not needed. `stone-grain.webp` is already in `public/assets/textures/construction/`.

**Data flow, cache and budget** as in [PR 23](lab-integration-plumbing-2026-12-31.md#pr-23-lab-work-queue-and-mesh-cache). A pair of `middle` and `far` is 3.9 MB, against a 16 MiB limit for a record.

**What hangs on a house besides its mesh.** Doors and their openings, light in windows, collision, rooms behind doors, chimney smoke, doorsteps. Each reads the old recipe or its parts. `./collision` gives colliders and walk maps, but switching to them moves where a player can
stand. **In this PR, only the picture changes:** openings, storeys and footprint must be equal, and a test compares them.

**Saves.** None hold a mesh. The town plan and building ids do not change.

**Switch and fallback.** `?houseLab=1` for A/B. If the library fails for a recipe, that variant falls back to our generator with one warning. **Rollback:** the switch; our generator stays until PR 13.

**Tests.** `test/settlement-rendering.test.js`, `test/house-dressings.test.js`, `test/settlement-storeys.test.js`, `test/settlement-entrances.test.js`, `test/settlement-collision.test.js`, `test/settlement-draw-groups.test.js`,
`test/settlement-tier-publication.test.js`. New: triangle and byte budgets for each house kind; door and window positions equal in both.

**Accept when**

1. In Hatleham and Hatham, square and main street, order A B B A: GPU and frame time at the median are no worse than the noise between two A runs.
2. Draw calls do not rise. Near triangles for each house stay at or below today's.
3. No new pipeline compiles while walking; `settlementShaderCompileMs` stays level.
4. Memory after leaving the town is no higher than today.
5. The look is accepted by eye at noon, in rain and at dusk.

Baselines: town GPU p50 20.4 ms on that laptop since 25 Dec 2026 ([performance plan](../performance/performance-plan-2026-12-25.md)); Hatham's longest frame 142 to 283 ms ([status.md](../../status.md)); the rest to measure in the same run.

**Out of scope.** Towers, gates, castles and props (27), walls (12), interiors. **Size** L. **Risk** high. **Depends on** 2, 10, 23, 24, and on street occlusion being finished.

## The House Lab of 31 December (world builder)

**Done on 2026-12-31:** the pin moved from `d621c03` to `ebabb91`, 25 commits. The look on the PC is item 106 of the [queue](../../queue/long-run-queue-2027-01-02.md).

- **Houses:** all 154 designs change a little. Stone ground floors lose the diagonal braces under the beam, fewer X-braces stand beside windows, the bars of arched windows follow the arch, and the eaves boards sit closer to the
  roof. Recipes and dressings read the same. No door or window is lost, none moves more than 3.5 cm, and no footprint more than 3 cm, so `SettlementDoors.generated.js` and its neighbours still fit.
- **Triangles, all designs together:** near 9,521,551 to 9,465,939, far 3,921,096 to 3,890,876.
- **Drawn walls** are equal to the last bit, also where openings overlap: the library pushes openings aside only in its own editing functions, which we do not call.
- **A fault mended in the library first (`ebabb91`):** its headroom rule lifted doors as well, which left a sill of stones across the open doorway of every cottage. `test/town-houses.test.js` now looks through the door of each.
- **Cache:** the mesh key holds the generator version, so houses are built anew once.

**Moved again on 2027-01-01,** to `436d1d4`: a wall's mortar ends a joint's depth short of its openings and free ends, and a gable's infill stands 6 mm behind the wall it laps. Mortar and stones no longer share a plane in the sides of a
doorway, which show their stones instead of a slab. Measured over the designs of the towns, stone surfaces that share a plane near doors fell from 52 to 13 m². Recipes, doors and windows are as they were. The look is item 113.

## PR 27: the other buildings, and on by default (world builder)

**Measured on 2026-12-30: nothing to gain yet.** The library's castles and walls are the same near by as ours, and far away its towers and keeps have 32 to 97 times the triangles of our far shells. They stay ours until the library has shells like them.

**Ready since 2026-12-31:** the pinned library has the level `shell` for castles: 346 triangles for a tower, 316 for a keep and 760 for a gate, against our 404, 240 and about 48,000 (we have no light gate). The adapter has to ask for

- **near:** level `street` with `stonework: 'hewn'` in the recipe. The library's `near` castles have about three times our triangles; `street` and hewn have the same number.
- **far:** level `shell`. It puts the walls in the slot `stone`, where our shells use `mortar`; look at its stone on a GPU, since the stone set once looked like grey swirls on our own far shells.

**Castles done on 2026-12-31, off by default:** `townCastles: workshop` in `config/labs.yaml`, `?townCastles=library` for a comparison. The adapter is `src/labs/castles.js`, with the two levels above. Town walls, towers, gates,
keeps and halls go through it; a recipe the library refuses is built by ours, with one warning. Measured in Node over all 42 designs (six in seven styles):

- **Near:** the same number of triangles in every material and the same outline within 2 cm. Single stones differ, by 8 mm at the mean, and the baked shade in gates and halls is a little darker (0.39 to 0.35 and 0.76 to 0.71).
- **Far:** gate 760 triangles against about 48,000, wall 122 against about 9,600, hall 457 against 2,652, tower 346 against 404, keep 316 against 240. Towers and keeps gain their battlements, doors and windows; gates lose their flags,
  arch stones and portcullis. In Pewald, the capital with the longest walls, all castles in their far tier are 51,549 triangles instead of 2,298,824.
- **Gates:** the way through is as wide as in ours near by, within 10 cm at any height, and nothing stands in it at either level. Far away its arch is 0.6 m higher.
- **Collision** is boxes from the catalogue (`SettlementCollisionProvider.js`) and does not follow the switch.
- **Threads:** as for houses, a far castle is built without its near mesh. A shell takes 2 to 51 ms, against 0.14 to 1.4 s for both of our tiers.
- **Skylines need no new key.** The district boxes come from the catalogue and our own tower sizes (`SettlementSkylineFortifications.js`), not from a mesh of the library, so the library's version would only throw good records away.

**Left:** the look and cost of a capital (item 107 of the [queue](../../queue/long-run-queue-2027-01-02.md)), then `townCastles: library` and a week of ordinary play; props; dwarven holds (`dwarvenMasonry.js`).

**Goal.** Everything `SettlementBuildingCatalog.js` names comes from the library, except the grown and formed buildings, which are ours alone (`src/editor/world/settlements/formed/`).

**Order.** Props, towers and gates, then keeps and halls. Castle stone and the hewn dressings from PR 24 matter most here.

**Files.** As PR 11, plus `src/editor/locations/gen/dwarvenMasonry.js`, which builds holds from construction code. `test/settlement-gate-post.test.js`, `test/settlement-gate-approach.test.js` and
`test/settlement-skyline-architecture.test.js` cover gates and skylines.

**Skylines.** `src/cache/SettlementSkylineRecipe.js` keys the district boxes by an architecture hash. Put the library's generator version into that hash, or old skylines stay behind new towns.

**Accept when** the PR 11 list passes in a capital with a castle, and the switch has been on for a week of ordinary play. Then `houses.towns: true`. **Size** M. **Risk** high. **Depends on** 11.

## PR 12: walls (world builder)

**Done on 2026-12-30,** except the look at them on the PC (item 98 of the [queue](../../queue/long-run-queue-2027-01-02.md)). `walls: library` in `config/labs.yaml` is on; `?walls=workshop` compares.

- **Where it joins:** the library offers the two halves of `generateWall`, `planWall` and `buildWallPiece`. Our two construction workers call them through `src/labs/walls.js`, so records, edits, collision, levels and streaming are untouched, and `known` was not needed.
- **The same walls:** after PR 9 both copies hold the same code. `test/lab-walls.test.js` compares all seven styles, with an arch, on uneven ground: equal plans, and vertices within 0.1 mm at every level. A new version of the library that builds another wall fails there.
- **Towns** still take their walls from our generators; that belongs to PR 13.

The rest of this section is the plan as it was.

**Goal.** Drawn walls use the library's planner and mesher; records, tools and edits stay ours.

**Where the seam is.** Two workers: `constructionCompiler.worker.js` makes the plan, `constructionGeometry.worker.js` the mesh. Both already have revisions, stale checks and a fallback. The library's `generateWall` does both at once and returns pieces of
six metres with keys, and skips pieces the caller already has.

```js
// src/labs/walls.js (new)
export function wallOfRecord(record);                              // our record, version 1 → the library's Wall
export function groundOfPatch(patch);                              // rows reversed and z negated
generateWall(wall, { level: 'near', ground, known: keysOnScreen });
```

**Keep** `ConstructionStore.js`, `ConstructionSchema.js`, collision from the plan (`ConstructionCollisionCompiler.js`), and the locality of edits: today an edit rebuilds only what changed. `known` gives the same by piece; check that a small edit
rebuilds no more metres than before.

**Saves.** No change and no migration: the record stays the truth, the wall is derived. **Switch:** `walls: false` in `config/labs.yaml`. **Fallback and rollback:** the present compiler.

**Tests.** The `Construction*` suites in `tests/`, `test/construction-compiler-worker-rejection.test.js`, `test/construction-geometry-worker-client.test.js`, then `npm run qa:construction:appearance`, `npm run qa:construction:ruin`,
`npm run qa:construction:rounded`, `npm run qa:construction:perf`.

**Accept when** every wall in a set of saved records builds, openings and collision match within a centimetre, and an edit is as quick as before in `npm run qa:construction:perf`. **Size** M. **Risk** medium. **Depends on** 9, 11.
**Out of scope.** Removing anything.

## PR 13: remove the copies (both repositories)

**Goal.** One generator.

**What goes and what stays.** Not the folders: the generators in them. Interaction, history, locality, relationships, UI, gestures, radial menus, stores, schemas and the construction render path stay.

**Order.** One commit for each group: walls, houses, towers and castles, props, shared masonry. For each: list importers in `src/`, `scripts/`, `tools/`, `test/` and `tests/`; move tests that only cover generation into the lab; delete; run everything.

**The size of it.** 126 test and script files use 149 workshop modules, 140 use 101 construction modules. That is most of the work, and the reason for the L.

**Configuration.** The library compiles its YAML in at build time. `config/craftsmanship.yaml` differs between the two today; the opening rules and the wall kernel settings are equal. Decide for each file who owns it, pass ours in as options, and delete the
other copy.

**No way back but Git.** So: tag `main` before, and start only after PRs 12 and 27 have been on by default for two weeks.

**Accept when** `npm run verify`, `npm run qa:workshop` and `npm run qa:workshop:compat` pass, no import of a removed file is left, and saved workshop assets of every version from 1 to 7 still open. **Size** L. **Risk** high. **Depends on** 12, 27.
