# Visual realism ledger

20 December 2026 · Evidence ledger of the [visual realism programme](../plans/visual-realism/00-start-2026-12-20.md)

One row per phase. Statuses are per backend and fixture: PLANNED, IMPLEMENTED, CPU_PASS, SOFTWARE_PASS, NATIVE_PASS,
INCONCLUSIVE, FAIL or BLOCKED. CPU tests are not native acceptance. The native campaign runs once, with approval,
under the [long-run queue](../long-run-queue-2026-12-20.md) rules.

## Status

| Phase | Status | Implementation |
|---|---|---|
| P0 contract and control | CPU_PASS. WebGPU and WebGL: PLANNED (no consumer yet) | `6ee91796` |
| P1 recipes | CPU_PASS (offline bake, 16 families, 18 variants). Runtime use: PLANNED with P2 | see P1 |
| P2 surface sampling | PLANNED | — |
| P3 surface conditions | PLANNED | — |
| P4 indirect lighting | PLANNED | — |
| P5 atmosphere | PLANNED | — |
| P6 relief | PLANNED | — |
| P7 reflections | PLANNED | — |
| P8 material response | PLANNED | — |
| P9 foliage | PLANNED | — |
| P10 effects | PLANNED | — |
| P11 performance and stability | PLANNED | — |
| P12 acceptance and rollback | PLANNED | — |

## P0 · Contract and control

- **baseSHA:** `43435e1a` (control). **implementationSHA:** `6ee91796`.
- **configDigest** (shipped `config/visual-realism.yaml`, resolved): WebGPU high `ab4cab64` (desktop), WebGPU medium
  `2f379d9e` (reduced), WebGL `9936cad6` (fallback), `?realism=0` `801a1ef4` (off).
- **changedOwners:** `src/config/loadEditorConfig.js` validates the YAML and parses overrides into
  `stylizedSurface.visualRealism`. `src/editor/InfiniteTerrainView.js` resolves `visualProfile` after
  `inspectRendererCapabilities`. `PerfQaHarness` reports it as `meta.visualProfile`. The new helpers are in
  `src/render/realism/`: `validateVisualRealismConfig`, `parseVisualOverrides`, `resolveVisualProfile`,
  `describeVisualCapabilities`, `resolveTerrainVisualProfile`, `realismHash`/`realismHashGpu`/`digestCanonical` and
  `realismMath`.
- **commands:** `node --test test/visual-realism/contracts.test.js` gave 11/11 passing.
  `npm run qa:visual-realism:inventory` wrote the inventory. `npm test` (full, on the P0 working tree) gave 7,519/7,526
  passing. All 7 failures were unrelated to P0:
  - `ConstructionDraftContinuity` and `movementPrepared` failed under full-suite load and pass when run alone.
  - The missing GLB `assets/runtime-sources/underground/mine/mine_ore_hopper_chute.glb`
    (`location-extra-props`).
  - The impostor `prototype-16-albedo-mips` mip 5 coverage (`exploration-runtime`).
  - The settlement plan-version format (`settlementAaaVisualQuality`), with another session's settlement work
    uncommitted in the tree.
  - Readback APIs in the existing `InstanceStagingNativeProbe`/`TerrainArrayNativeProbe` (`webGpuRuntimeContract`).
- **results:**
  - The resolver works as follows. WebGL or an unknown backend gives fallback. WebGPU gives desktop on water quality
    high/ultra or with `?realismQa=desktop`, and reduced otherwise. Mobile is capped at reduced.
  - The config and `?realismProfile`/`?realismOff`/`?realism=0` only lower the profile. A raise or an unknown name is
    recorded as a reason rather than an error.
  - Atmosphere needs proof of filterable half-float, which both r187 backends guarantee. An unknown backend has no
    proof, so atmosphere is turned off there.
  - The P0 vectors from 12-examples are covered: wrap −0.25 → 0.75, phase 4.5 m surviving a 4096 m rebase, and
    10⁷ m. The hash matches an independent reference implementation.
- **off parity:** P0 adds no render consumer. A source scan in the contract test allows only the two wiring files to
  import `src/render/realism/`. Draw order, material keys, bindings, decoded assets, collision and placement are
  therefore unchanged by construction. Each later feature lands with its own shader-string and binding parity test
  against this control.
- **evidencePaths:** `tmp/visual-realism/43435e1a3605e17107aa8afb5ff5c7b2dac0f622/inventory/`. It holds
  `control.json` (versions, Three 0.187.0, lockfile, asset registry and per-YAML SHA-256, profile digests),
  `searches/*.txt` (the four owner searches) and `owners.json` (integration-map owners, all present).
- **fallback:** `?realism=0`, or `enabled: false` in the YAML, gives the canonical off profile.
- **blockers:**
  - The per-material runtime columns of `owners.json` (stage, passes, variant key, bindings, load/dispose owners) are
    marked `pending-runtime-capture`. They need a software or native WebGPU capture, which goes to the integrated
    campaign.
  - Prepared-pass validation of binding, attribute and pipeline budgets, and the per-device-generation memory of
    reasons, belong to P11.
  - The contract-test cases for missing channels and late jobs apply once P1/P2 data and workers exist.
- **next action:** P1 recipe compiler (`bakeSurfaceRecipe`), with its parameter rows under `parameters.P1`.

## P1 · Deterministic material recipes

- **baseSHA:** `1050f8d8`. **implementationSHA:** the commit that records this section.
- **changedOwners:**
  - The chapter tables are in `config/visual-realism.yaml` under `parameters.P1`: bake settings, the eight signals,
    shaping, derived channels, 16 family rows and the aliases.
  - New code is in `src/render/realism/recipes/`:
    - `resolveRecipeTable` validates the rows, derives the variants and works out which sources each family reads.
    - `recipeSignals` does the wrapped bilinear N(), the shaped patterns, staggered joints and end grain.
    - `bakeSurfaceRecipe` builds level 0, the derived channels and the digests.
    - `surfaceMips` builds the mips (normals renormalized with a +Z fallback, roughness averaged by its fourth power)
      and packs the planes, A mips then B mips.
    - `bakeNoiseMask` builds the shared perlin/cracks/streak tile.
    - `resolveRecipeFamily` picks an exact family first, then an alias, otherwise null so the host keeps its material.
  - The baker is `scripts/bake-visual-surfaces.mjs` (`npm run bake:visual-surfaces`), with sources decoded by
    `scripts/lib/visual-surface-sources.mjs` (sharp). The existing PTL recipes and the staged baker are unchanged.
- **commands:**
  - `npm run bake:visual-surfaces` baked 18 variants totalling 50,331,600 bytes, as the 12-examples vector predicts,
    plus the mask, into `tmp/visual-realism/bakes`.
  - `npm run bake:visual-surfaces -- --check` regenerated in memory and found all 39 files byte-identical.
  - `node --test test/visual-realism/` gave 27/27 passing (16 recipe tests plus the P0 contract tests).
- **results:** every family repeats exactly at u+1 and v+1. The six-row half-stone stagger repeats over the tile.
  Modelled cobble and roof carry no joints. The flat synthetic tile has no relief, and its normal decodes within .006.
  The worked vectors hold: du .4096, B bytes [204,201,0,255], and the mip sizes 349,525 texels, 2,796,200 bytes and
  11,184,800 bytes. Changing one source changes the recipe digest of exactly the families that read it. A missing
  source blocks its recipe, keeps the old files and fails `--check`.
- **deviation (data conflict):** `cracks-01.png`, the first sorted cracks texture, draws dark cracks on white
  (mean 0.94). With the spec's `fracture = S(.65,.90,k)` the fracture mask covered 97% of every surface, and the
  cracks baked as raised ridges.
  - `signals.k.invert: true` makes the cracks the high values.
  - The spec's `[.65,.90]` then caught the crack cores on under 1% of texels, so `fractureRange` is `[0.12, 0.35]`.
    It ramps over the brightest ~13% of the inverted texture and is full on the top 3%.
  - Both changes are commented in the YAML. The cracks now bake as grooves (contact sheet:
    `tmp/visual-realism/bakes-plane-a-sheet.png`).
- **observation:** the 8× `grainy` pore signal (N(grainy,8,8)) shows as a visible 64-texel repeat in limestone.
  P2's repetition control covers this; the P1 row is left as specified.
- **evidencePaths:** `tmp/visual-realism/bakes/` holds `manifest.json`, one `.bin` and `.json` sidecar per variant,
  and `noise-mask.*`. The contact sheets are `tmp/visual-realism/bakes-height-sheet.png` and
  `bakes-plane-a-sheet.png`.
- **fallback:** nothing loads these at runtime yet; every material keeps its host textures.
- **blockers / handed to P2:**
  - Runtime loading through the existing residency and manifest handling, the DDC integrity check, and "evict once
    and fall back" on a mismatch all land with P2's sampler, which is their first consumer.
  - So do selecting the end-grain cap by `usesEndGrain`, keeping authored scan channels and PTL ARM, and the
    `hasHeight` gate.
  - The wear geometry (chips, knots, hammer marks) is untouched.
- **next action:** P2 surface sampling (`sampleRealismSurface`): load the baked planes on approach, decorrelate
  repeats with hex tiling, and match the town and terrain paths.
