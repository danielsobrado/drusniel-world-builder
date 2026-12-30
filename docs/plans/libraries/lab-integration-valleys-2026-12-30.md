# Lab integration: Valleys

Part of the [lab integration plan](lab-integration-plan-2026-12-30.md). PRs 19, 20 and 21. Library `d13698f`, pinned as a tool of the build: the game itself does not import it.

## What it would replace

| Here today | Size | Comes from |
|---|---|---|
| Trees: 23 models in `public/assets/trees/`, listed in `editor.config.yaml` | Our boreal and rainforest trees have 340 to 5,154 triangles | Blender scripts and bought packs |
| Tree code: `src/editor/stylized/forest/` | 97 files | |
| Impostors: `src/editor/stylized/impostor/` | 21 files | Baked from the models, committed |
| Meadow grass: `src/editor/stylized/meadow/` | 70 files | Code |
| Understory: `src/editor/stylized/flora/` | 11 files | Code |
| Levels and pools: `src/editor/stylized/lod/` | 42 files | Code |

All of `src/editor/stylized/` is 561 JavaScript files with 83,328 lines, but that includes water, snow, sky and terrain, which Valleys does not touch.

**EZ-Tree is not on this list.** Its plan says "Upstream is not imported by the production renderer", its output goes to `tmp/`, and none of its candidates is in the game.

## What the check showed

- **Entries:** `.`, `./three`, `./worker`. There is no `./presets`; species and plants come from the root: 40 tree species, 115 plants, 18 grasses.
- **Levels are numbers from 0 to 3** for trees and plants. Every mesh carries `motion`, four numbers a vertex for the wind.
- **The builder throws without workers,** and its cache is on disk only. We need neither (see the [contract](lab-integration-plumbing-2026-12-30.md)).
- **Growing is fast enough for a worker** (measured here, one tree of seed 3, each level by itself):

| Species | Level 0 | Level 1 | Level 2 | Level 3 |
|---|---|---|---|---|
| Oak | 46,370 triangles, 141 ms, 3.4 MB | 5,920, 58 ms | 1,710, 40 ms | 588, 33 ms |
| Birch | 89,170, 170 ms, 6.4 MB | 7,008, 84 ms | 1,996, 56 ms | 784, 58 ms |
| Spruce | 102,966, 148 ms, 7.2 MB | 10,040, 83 ms | 2,304, 55 ms | 758, 50 ms |
| Pine | 19,908, 27 ms, 1.5 MB | 2,758, 15 ms | 856, 11 ms | 288, 12 ms |

**So our near tier takes level 1 or lower.** Our spruces have 4,802 and 5,117 triangles, and the forest already takes 13.6 ms of GPU time at the median
([performance plan](../performance/performance-plan-2026-12-25.md)). Level 0 is for one tree beside the camera, if at all; growing all levels together shares the skeleton and costs less than their sum.

## PR 19: version and budgets (Valleys)

**Goal.** Our cache can tell one generator from another, and a species cannot grow heavier unnoticed.

```ts
// valleys:src/library/index.ts
export { growthKey } from './GrowthCache';
export const GROWTH_VERSION: string;                    // __GROWTH_VERSION__, set by the build today
// new test: triangles of each species and level within a recorded budget
```

**Dropped from the first plan.** Building without workers and named levels in the builder. We call `generateTree` and `generatePlant` in our own worker.

**Size** S. **Risk** low. **Depends on** nothing.

## PR 20: one biome (world builder)

**Built on 2026-12-30, not accepted yet:** item 97 of the [queue](../../queue/long-run-queue-2026-12-30.md) decides. Two oaks, two beeches and two maples stand among the meadow trees of the temperate deciduous forest (tile 6).

**The way taken is shorter than the one below.** `npm run bake:valleys-trees` grows the trees of `config/valleys-trees.yaml` into GLBs laid out like our own trees. Leaf colours, wind, canopy light, middle and far levels and impostors
then work without a change, nothing is grown on the player's PC, and there is no adapter, worker job or cache. So `src/labs/valleys.js`, `TreeLodAssembler.js` and the `grown: { species, seed, age }` rows below were not needed.

- **Cost:** 3,900 to 6,500 triangles near by, where a meadow tree has about 4,700. The three files add 1.2 MB.
- **Where they stand:** variants marked `grown: true` in `editor.config.yaml` stand only in the biomes of `valleysBiomes` in `config/labs.yaml`. `?valleys=0` compares. The impostors cover both, so the switch needs no bake.
- **Placement:** species ids and spacing are the old ones, so no tree moves.
- **After changing a tree:** `npm run bake:valleys-trees`, `npm run optimize:runtime-assets -- --available-only`, `npm run generate:tree-atlas-colors`, `npm run bake:tree-impostors`, `npm run assets:registry`, `npm run assets:stage`.

The rest of this section is the plan as it was.

**Goal.** Find out, for one biome, whether these trees look and run as well as ours. A spike with an end: it may end in "no".

**Biome.** Temperate deciduous forest. It is one of the standard poses of `npm run qa:look` (`core-deciduous-off-12`), and the library has oak, beech, birch, maple and ash.

**Files.**

| File | Change |
|---|---|
| `package.json`, `scripts/lib/lab-entries.mjs` *(new in PR 1)*, `THIRD_PARTY_NOTICES.md` | The dependency |
| `src/labs/valleys.js` *(new)* | See the [sketch](lab-integration-plumbing-2026-12-30.md#adapter-sketches) |
| `src/editor/stylized/TreeLodAssembler.js` | Takes levels from the adapter in place of a loaded model |
| `src/editor/stylized/StylizedVariantResidency.js` | A variant may be grown as well as fetched |
| `src/editor/stylized/impostor/TreeImpostorBaker.js` | Bakes from the same meshes |
| `editor.config.yaml` | Variants with `grown: { species, seed, age }` in place of `scene` |

```yaml
# Before
- scene: /assets/trees/meadow/tree7.glb
# After, behind the switch
- grown: { species: oak, seed: 7, age: 1 }
```

**Attributes.**

| Library | Ours | Note |
|---|---|---|
| `colors.x`, `.y`, `.z` on leaves: sky light, hue, order of falling | Crown shade and tint | Not colours. Read as colours they would paint leaves red and green |
| `colors` on understory plants | Vertex colour | Here they are colours |
| `motion`: bend, swing, phase, flutter | `src/editor/stylized/PlantMotionNodes.js` | Map into our wind, never use theirs: grass, trees and rain must move together |
| `uvs` for leaf cards | A leaf atlas | From `createLeafPixels` in the library, baked once to a file |

**Data flow.** As for houses: worker, cache, transfer, upload. A tree of levels 1 to 3 is about 1 to 1.5 MB. A variant installs in one frame today (`appliesPerFrame: 1`); keep that.

**Do not use** `ValleyWorld`, `ValleyScene`, the library's sky, sun, seasons, billboards or grass. Each has a counterpart here that weather and time of day depend on.

**Impostors.** Bake them for the chosen seeds and commit them, as now. If a generator changes, the atlas is stale: put `GROWTH_VERSION` into the impostor manifest and let `npm run validate:impostors` check it.

**Saves and placement.** Trees are placed by species id and tile. Keep the species ids of `src/editor/stylized/forest/ForestSpeciesRegistry.js`, their spacing and their footprint, so that no tree moves and edits in saved worlds hold. Only the mesh behind an id changes. Collision comes from
`src/editor/collision/providers/TreeCollisionProfiles.js`: compare trunk widths, or the player walks into air.

**Switch.** `?valleys=1` and `labs.valleys.biomes: []`. **Fallback:** a tree that fails to grow uses its old model. **Rollback:** the empty list.

**Tests.** `test/stylized-variant-residency-cache.test.js`, `test/regional-variant-residency.test.js`, `test/pipeline-miss-duration.test.js`, `npm run audit:placement` with no difference, `npm run validate:impostors`,
`npm run qa:vegetation:lod`, `npm run qa:vegetation:lab`.

**Accept when,** in the forest route, order A B B A:

1. GPU p50 is not above today's 13.6 ms by more than the noise of two equal runs.
2. The longest frame and the number of pipeline compiles on the way do not rise.
3. No pop shows between level 1, level 2 and impostor on a walking clip.
4. The pictures at noon, dusk and in rain are preferred, by eye, to today's.

If 1 or 4 fails after one round of tuning, stop and write the report.

**Size** L. **Risk** high. **Depends on** 2, 19, 23. **Out of scope:** other biomes, understory, grass.

## PR 21: more biomes, and what can go (world builder)

**Goal.** Replace authored trees where PR 20's answer was yes.

1. **Map the biomes.** Six species ids serve all palettes in `ForestSpeciesRegistry.js`: two broadleaf, two conifer, one tropical, one wetland. The library's 40 species allow more, but a new id moves placements, so add species as looks under an existing id first.
2. **One biome a commit,** each with its impostors, pictures and timing.
3. **Keep** the swamp giants, the snags and any tree that a place's look depends on until a grown one is accepted in its place.
4. **Remove the EZ-Tree tools** in a commit of their own. It needs no QA, because nothing in the game uses them: `config/ez-tree-candidates.yaml`, `config/ez-tree-world-preview.yaml`, `config/qa/ez-tree-ab.yaml`, `scripts/generate-ez-tree-candidates.mjs`,
   `scripts/validate-ez-tree-candidates.mjs`, `scripts/run-ez-tree-ab.mjs`, `scripts/run-ez-tree-asset-qa.mjs`, `scripts/lib/ez-tree/`, `tools/ez-tree-preview/`, eight tests named `test/ez-tree-*.test.js` and their `npm` scripts. This could happen today if you no longer want the experiment.
5. **Understory** (`src/editor/stylized/flora/`) only after its simpler versions by pixel error are done, the current work of the [performance plan](../performance/performance-plan-2026-12-25.md). Swapping it now would undo that.

**Accept when** each biome passes PR 20's list, and `npm run validate:assets:production` passes. The impostors were baked anew with PR 20.

**Size** L. **Risk** high. **Depends on** 20.

## Why it goes last

- Forest and coast are the scenes with the least room, and this changes their largest cost.
- Every accepted vegetation row in [status.md](../../status.md) that shows a tree would have to be looked at again.
- Nothing waits for it. Houses remove 71,600 duplicate lines and the Simulator brings a feature to players; Valleys brings variety.
