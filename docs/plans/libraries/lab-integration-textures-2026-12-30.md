# Lab integration: Textures

Part of the [lab integration plan](lab-integration-plan-2027-01-01.md). PRs 3, 4, 18 and 28. Version 0.4.0, pinned here at its head `44fbb2b`
since PR 4.

## What we use, and what the check showed

| Use | Where | Runs |
|---|---|---|
| Surface presets baked for towns | `src/editor/world/settlements/surfaces/SettlementSurfaceBaker.js` | GPU, when a town first wants the set |
| One layered recipe, `plaster-aged` | `SettlementProceduralBaker.js`, `public/assets/materials/settlement/plaster-aged.ptl.json` | GPU, a layer a pass |
| Lazy loading and reference counts for both | `SettlementSurfaceLibrary.js` | |
| Terrain textures | `scripts/bake-terrain-surfaces.mjs`, `config/terrain-surface-bake.yaml` | By hand; the pictures are committed |

- **98 presets** at the head, 41 at the pin. **14 layers** in `./layers`, an entry the pin does not have.
- **The eight presets our towns use** (`brick-english`, `brick-flemish`, `cobble-setts`, `elven-ashlar`, `umbral-basalt`, `ground-gravel`, `roof-clay`,
  `roof-shingle`) keep their seeds, tile sizes and existing values. New parameters default to off.
- **Masonry and roof code is unchanged.** The soil, rock, snow, plant and wood code changed, and so did the shared `cellHash`. So only `ground-gravel` can look
  different, and terrain pictures only when somebody bakes them again.
- **Every set is fixed.** `SettlementDressing.js` names preset, size, shape and weather as constants, so each bake gives the same picture on every PC, every visit.

## PR 3: three.js as a peer (Textures)

**Done** 30 December, `44fbb2b`. `yaml` is a build tool only: the built files do not hold it.

**Goal.** A three.js update in the world builder cannot bring in a second copy.

**Files.** `textures:package.json`. The staged package `@drusniel/ptl-runtime` already does it right (`>=0.187.0 <0.188.0`).

```jsonc
// Before
"dependencies": { "three": "0.187.0", "yaml": "2.9.0" }
// After
"peerDependencies": { "three": ">=0.187.0 <1" }, "devDependencies": { "three": "0.187.0" }, "dependencies": { "yaml": "2.9.0" },
"license": "CC-BY-NC-ND-4.0"
```

Check whether the built files need `yaml` at all; the staged package does not list it. `package.json` has no `license` field today.

**Accept when** `npm run ci` in the lab passes and the world builder's smoke test finds one three.js. **Size** S. **Risk** low. **Depends on** nothing.

## PR 4: bump and loose ends (world builder)

**Done** 30 December. The town surfaces were baked again: seven sets of eight are the same to the byte, and gravel looks the same side by side.

**Goal.** Current library, no path into its folders.

| File | Change |
|---|---|
| `package.json`, `package-lock.json` | Full hash of the head with PR 3 |
| `scripts/lib/surface-bake-browser.mjs` | Finds the module through the package's own exports |
| `scripts/export-ptl-settlement-recipes.mjs` | Default folder `../drusniel-procedural-textures`; `$PTL_ROOT` and `--ptl` stay |
| `vite.config.js` | Comment on the library's own three.js corrected |
| `THIRD_PARTY_NOTICES.md` | Apache-2.0 becomes CC BY-NC-ND 4.0 |

```js
// Before: a fixed path in the page's import map
'/node_modules/procedural-texture-lab/dist-runtime/surface.js'
// After: ask the package. Newer builds also load files from chunks/, so serve the folder, not one file
const entry = fileURLToPath(import.meta.resolve('procedural-texture-lab/surface'));
```

**Data, saves, cache.** No save holds a texture. The terrain bakes record their inputs; do not bake them again in this PR, or the ground changes with the bump.

**Fallback and rollback.** The old pin. **Out of scope:** new presets, layers.

**Tests.** `test/settlement-rendering.test.js`, `test/settlement-surface-baker.test.js`, `test/settlement-surface-lifetime.test.js`,
`test/settlement-surface-lease.test.js`, `test/settlement-bake-lifecycle.test.js`, `test/terrain-surface-bake.test.js`.
Then `npm run qa:settlement:lab` for one gravel street, old and new.

**Accept when** the tests pass, `npm run bake:terrain-surfaces` starts from a clean checkout, and gravel is either unchanged or accepted by eye.
**Size** S. **Risk** low. **Depends on** 2, 3. With PR 3 late it still works, since both sides name exactly 0.187.0.

## PR 28: ship the fixed town surfaces (world builder)

**Goal.** A town loads its surfaces like any other texture instead of baking them.

**Why.** The comment in `SettlementDressing.js` gives 2 to 4 s for a procedural set baked in stages on a desktop GPU, and 45 s as one shader. Towns wait for their dressing.
That figure is for layered recipes like `plaster-aged`. The eight surface presets share small passes, so they should cost less; `SettlementSurfaceBaker.js` already returns `generatedMs` for each, but no
document records it. **Measure that first: if all eight take under half a second together, drop this PR.** The terrain already does it this way: bake by hand, commit the pictures, check them in a test.

**Files.**

| File | Change |
|---|---|
| `config/settlement-surface-bake.yaml` *(new)* | The eight surface sets and `plaster-aged`, with preset, size, shape and weather |
| `scripts/bake-settlement-surfaces.mjs` *(new)* | Uses `scripts/lib/surface-bake-browser.mjs`, like the terrain script |
| `public/assets/textures/settlement/` | Colour, normal and packed roughness for each set |
| `SettlementDressing.js` | A set names its files; `surface` stays as the source for baking |
| `SettlementSurfaceLibrary.js` | Loads files first; bakes only when one is missing |

```js
// Before
'brick-english': wallSurface('brick-english', 1.35, { ownColour: true }),
// After: same constants, now also the bake's input
'brick-english': wallSurface('brick-english', 1.35, { ownColour: true, baked: 'brick-english' }),
```

**Data flow.** Before: import the library, compile shaders, render, read into render targets. After: fetch, decode off the thread, upload. The library leaves the town path
altogether and loads only for sets without files. Mind compression: normal maps show blocks at 1024 pixels, so compare KTX2 with WebP before choosing.

**Cache key.** A manifest with a hash of preset, values, library commit and size. A test compares it with the config, so a changed value without a new bake fails.

**Switch.** `bakedSurfaces: true` in `config/labs.yaml`. **Fallback:** today's bake. **Rollback:** the switch, then remove the files.

**Accept when** no bake runs on the way into a town with default dressings, the picture difference to the runtime bake stays under that of two identical runs in
`npm run qa:look`, and the added download is known and accepted. Baselines to measure: `settlementTextureLoadMs` and `settlementShaderCompileMs` on a first town visit,
per set, before the change.

**Size** M. **Risk** low. **Depends on** 4. **Cost:** nine sets of three pictures, up to 1024 pixels. The 20 sets in `public/assets/textures/settlement/` take
8.8 MB, so expect about 4 MB (estimate).

## PR 18: layers for coats (world builder, optional)

**Goal.** Dirt, streaks, soot, wear, rust and litter from the library's layers where our coats are weakest, driven by our own masks.

**The limit.** `CLAUDE.md` says never to add a second snow or moss coverage system, and wetness has its own field. So `moss`, `snow`, `frost`, `wet`, `damp` and `sand` from the
library stay unused. `lichen` belongs with our moss coat and stays there too.

```ts
// Library: amount may be a node, so our mask decides where a layer lies
dressSurface(base, { layers: { soot: { amount: ourSootMask } }, textures, position, normal, up, height })
```

**Files.** `src/editor/stylized/surfaceCoatings/` and `src/labs/textures.js`. Read the [coats guide](../../guides/rendering/surface-coatings-2027-01-02.md) first.

**Cost.** About 8 MB for the layer textures, and texture reads for each layer even where its amount is 0. Each set of layers is another shader, so it multiplies pipelines: allow one fixed
combination for town walls.

**Switch.** Off by default. **Tests.** `tests/worldSurfaceContextPr8.test.js`, `test/settlement-material-claims.test.js`, then `npm run qa:look`.

**Accept when** a wall is judged better by eye, GPU time in the town route rises by less than 0.2 ms at the median, and no new pipeline compiles during play.

**Size** M. **Risk** medium. **Depends on** 4. **Recommendation:** try one material by hand first; drop the PR if it is not clearly better. Status item 77 is paused on trunk moss, which
this PR may not touch, so it does not unblock that item.
