# Lab integration: Stones

Part of the [lab integration plan](lab-integration-plan-2027-01-01.md). PRs 5, 6 and 17. Library head `696a4f0`, version 0.1.0-beta.2; pinned
here at `94a51a3`, version 0.1.0-beta.1, 411 commits behind.

## What we use, and what the check showed

`generateStone({ archetype, seed })` makes the loose stones of towns: seven kinds, 23 variants, in `src/editor/world/settlements/SettlementStones.js`.
`SettlementStoneMesh.js` turns each into vertex colours in the town's stone palette.

- **The bump changes nothing we draw.** All 23 stones have the same positions, normals, tones, cavities, mosses and indices at the pin and at the head.
- **They are small:** 136 to 250 triangles, so one level serves every distance.
- **They are slow for what they are:** 14 to 58 ms each, about 0.5 s for all 23 (measured here).
- **They are made in the frame.** `SettlementPrototypePool.dispatch` skips crafted kinds, and `installCrafted` builds them on the main thread. Each style and
  each set of surfaces makes the same shape again.

What the library offers besides: `./three` with `RockBuilder` and rock scenes for WebGL, `./webgpu` with a node material for packs, `./pack` with levels,
collision and errors in metres, `./collision`, `./mining`, `./splats`.

**`RockBuilder` is not for these stones.** It takes rock recipes and levels like `{ detail, reach }`, returns scenes, lives in `./three`, and its materials need
`WebGLRenderer`. Our stones need only `generateStone`, which is plain arithmetic and runs in any worker.

## PR 5: generator version and safe pack keys (Stones)

**Goal.** A cached rock is never shown after the generator has changed.

**Files.** `stones:src/library/index.ts`, `stones:src/pack/` (the code behind `rockPackKey`), a version script modelled on `houses:scripts/generate-version.mjs`,
`stones:docs/packs.md`.

```ts
// New
export const GENERATOR_VERSION: string;                       // hash of the generating sources
// Before: SHA-256 of [PACK_CONFIG.version, recipe, options]. A new generator keeps the old key
rockPackKey(recipe, options)
// After: SHA-256 of [PACK_CONFIG.version, GENERATOR_VERSION, recipe, options]
requestRockPack(recipe, { store, worker, signal })            // signal is new
```

**Out of scope.** A builder factory, named levels and a change to `RockBuilder`. The first plan had them; nothing here would call them.

**Cache.** Every stored pack misses once. `browserPackStore()` never deletes anything, so old packs stay in Cache Storage: add a limit there or document it.

**Tests.** The library's own suite, plus: the key changes with the version, and an aborted request rejects with `AbortError`.
**Size** S. **Risk** low. **Depends on** nothing. **Needed by** 17. PR 6 can use the pinned commit as its version until then.

## PR 6: bump, and stones off the main thread (world builder)

**Goal.** No stone is generated inside a frame, and each shape is made once.

**Files.**

| File | Change |
|---|---|
| `package.json`, `package-lock.json` | Full hash of the new head |
| `src/labs/stones.js` *(new in PR 2)* | Runs in the settlement worker |
| `src/editor/world/settlements/view/SettlementMeshData.js` | `buildSettlementMeshData` gets a stone branch |
| `src/editor/world/settlements/view/SettlementPrototypePool.js` | Stone kinds go to `dispatch`; trims stay in `installCrafted` |
| `src/editor/world/settlements/view/SettlementStoneMesh.js` | Splits: shape, cached by kind and variant; dressing, by style |
| `THIRD_PARTY_NOTICES.md` | Stones: MIT becomes CC BY-NC-ND 4.0 |

```js
// Before: main thread, once per style and variant
const { mesh } = generateStone({ archetype, seed: stoneSeed(entry.kind, entry.variant) });
geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(mesh.positions), 3));   // copies

// After, in the worker: shape once, then colours for the palette
const shape = shapes.get(id) ?? keep(id, stones.generate(stones.normalize({ archetype, seed })));
return pack({ ...shape, color: stoneColors(shape, palette), uv: stoneUvs(shape, uvDensity) });
```

**Data flow.** The worker keeps the shapes, about 23 small meshes, and copies them into each reply, because a transferred buffer would be gone for the next style.
The main thread makes geometry from the transferred arrays without copying and builds the material, as `install` does for houses. Indices are 16-bit; today's
code widens them to 32 for nothing.

**Collision.** `src/editor/collision/providers/SettlementCollisionProvider.js` must keep the shapes it has: compare its output before and after.

**Saves and cache.** None change. Placements store kind and variant, and shapes are identical. Stones may enter the PR 23 cache later; at this size a read may
cost as much as a build, so measure first.

**Fallback.** Without a worker, `buildSettlementMeshData` runs on the main thread, as for houses. **Rollback:** revert, or go back to the old pin alone.

**Tests.** `test/settlement-rendering.test.js`, `test/settlement-collision.test.js`, `test/settlement-pool-queue.test.js`,
`test/world-identity-registry.test.js`. New: a fingerprint of all 23 shapes, so the next bump tells us by itself.

**Accept when** the fingerprints match, no `generateStone` runs on the main thread in a town visit, `settlementGeometryPrepMs` falls, and the longest frame on the
approach to a town is no longer than before. Today's share of stones in that counter: to measure, with one more counter around `installCrafted`.

**Out of scope.** Packs, field rocks. **Size** S. **Risk** low. **Depends on** 2. Do it before 23, since both edit the pool.

## PR 17: rock packs for large stones (world builder)

**Done on 2026-12-30 for the kind `outcrop`,** except the acceptance on the PC (item 96 of the [queue](../../queue/long-run-queue-2027-01-02.md)). Baked on a lab thread and kept with the other town meshes, so no file is committed; `rockPacks` in `config/labs.yaml` is on, and `?rockPacks=0` compares.
Near has about 2,700 triangles and past 70 to 84 m about 750, where the enlarged boulder had 170 at every distance. A bake takes 0.25 to 0.6 s. The collision box stays, and `test/settlement-rock-packs.test.js` holds the rocks to it.
`crag` and `spur` stay as they are: gates are set into their shape. Field rocks came next: see "Wild rocks" below.

**Goal.** Outcrops and boulders near towns get levels and collision from one source. Small stones stay as they are: at 250 triangles a pack only adds draw calls.

**Where.** The `outcrop` archetype of `SettlementStones.js` first; `test/settlement-outcrops.test.js` covers its placement. Field rocks
(`src/editor/stylized/StylizedRockView.js`, `RockManifestStore.js`, `src/editor/stylized/hlod/RockClusterHlodBuilder.js`) were a later step with a decision of their own.

**How.**

1. Bake packs offline with the `stone-pack` command, or in the lab worker through `stones:src/pack/`. Offline is better for a fixed set: no wait and no cache.
2. Feed the pack's levels to our renderers. Choose by its error in metres and the pixel test in `src/editor/stylized/lod/`, not by the pack's own distances.
3. Take collision from the pack.
4. Use our rock material. The pack's node material would bring its own snow and moss, which `CLAUDE.md` rules out.

```ts
// src/labs/stones.js
export function rockTiers(pack: RockPack): { meshes: LabMesh[]; errors: readonly number[]; collision: StoneCollision };
```

**Cache.** If baked at run time: our domain `drusniel.lab-mesh`, never the library's Cache Storage. **Switch:** `rockPacks` in `config/labs.yaml`, off at first.
**Rollback:** the switch.

**Tests.** `test/settlement-outcrops.test.js`, `test/settlement-collision.test.js`, `test/derived-cache-hlod.test.js`; `npm run qa:look` before and after.

**Accept when** draw calls in a town view do not rise, triangles fall beyond the first level change, no pop is seen on a walking clip, and the player's
collision matches what is drawn. Baselines: to measure with `npm run qa:perf`.

**Size** M. **Risk** medium: new look, needs a native run. **Depends on** 5, 6, 23. **Drop it** if outcrops turn out not to matter in the frame.

## Wild rocks: a kind to each sort of land (world builder)

**Done on 2026-12-31,** except looks and cost on the PC (item 101 of the [queue](../../queue/long-run-queue-2027-01-02.md)). The user chose different
rocks in different areas, in place of the painted ones, and never both in one view.

| Kind | Stands in | Its four shapes |
|---|---|---|
| Granite | Taiga, tundra, glacier | Split block, small pile, low erratic, shard |
| Sandstone | Hot and cold desert, badlands | Terraced block, ledge pile, slab, cobble |
| Limestone | Savanna, grassland, farmland | Kopje pile, boulder, hump, cobble |
| Basalt, mossy where the biome is | Woods, rainforests, wetland, sea bed, and any land no other kind names | Two boulders, hump, cobble |

- **Files.** `config/stone-lab-rocks.yaml` holds the recipes, `npm run bake:stone-lab-rocks` bakes them, and the `set: lab` rows of `assets.rockVariants` in
  `editor.config.yaml` place them. Four files, 135 KiB, no textures.
- **Shapes.** The lab's carved shapes. Its fractured ones (`alpine-granite-block`, `mossy-basalt`) were tried first: under our material, without the lab's scans,
  they look like soft lumps at the 800 triangles we can spend.
- **Triangles** of a rock near the player, on average: granite 735, sandstone 768, limestone 596, basalt 483. The painted and fractured mix had about 690, 660, 600 and 280.
- **Colour** comes from the rock's geological family and the biome's `rock` look; the file carries only lighter and darker places. Snow, moss, wetness and soil are the game's own coats.
- **Shader limit.** The rock shader sends 16 values from vertex to pixel, which is all that WebGPU promises. The shade shares one with the height above the ground; do not add another.
- **Volcanic land** has no terrain id in Azgaar's format, so it has no rows. A volcanic biome of one's own gets basalt by itself.
- **Comparison and rollback:** `?wildRocks=authored`, or `wildRocks: authored` in `config/labs.yaml`.

## Watch for

- The library is developed against three.js 0.185 and accepts any later version below 1; we run 0.187. The root entry does not use three.js at all.
- `@dimforge/rapier3d-compat` is an optional peer, only for `./mining/physics`.
- The licence of any stone texture from the Lab's `public/` folder is separate; the package contains no pictures.
