# Visual realism ledger

20 December 2026 · Evidence ledger of the [visual realism programme](../plans/visual-realism/00-start-2026-12-20.md)

One row per phase. Statuses are per backend and fixture: PLANNED, IMPLEMENTED, CPU_PASS, SOFTWARE_PASS, NATIVE_PASS,
INCONCLUSIVE, FAIL or BLOCKED. CPU tests are not native acceptance. The native campaign runs once, with approval,
under the [long-run queue](../long-run-queue-2026-12-21.md) rules.

## Status

| Phase | Status | Implementation |
|---|---|---|
| P0 contract and control | CPU_PASS. WebGPU and WebGL: PLANNED (no consumer yet) | `6ee91796` |
| P1 recipes | CPU_PASS (offline bake, 16 families, 18 variants). Runtime use: PLANNED with P2 | see P1 |
| P2 surface sampling | Town kit: CPU_PASS, shader generation WebGPU and WebGL. Off parity: byte-identical. Runtime: IMPLEMENTED (town set served; native look and cost not yet run). Terrain receiver: PLANNED | see P2 |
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

## P2 · Surface evaluation and repetition control

- **baseSHA:** `2295053e`. **implementationSHA:** the commit that records this section.
- **changedOwners:**
  - The chapter constants and the town kit's material-to-variant rows are in `config/visual-realism.yaml` under
    `parameters.P2`.
  - New code is in `src/render/realism/surface/`:
    - `surfaceSampling` is the CPU reference: mip LOD, footprint and fine-detail weights, macro pigment, albedo,
      roughness and occlusion composition, two-copy frames and the height-aware weight, projection bases, the
      triplanar blend, the reoriented detail normal, attenuation, the roughness filter mirror and the screen-height
      weight.
    - `realismSurfaceNodes` is the TSL mirror: a dominant-axis projection of a stable local frame, two-copy sampling
      of planes A and B with one set of base gradients, and the textured-host terms.
    - `resolveSurfaceTable` validates the P2 rows.
    - `RealismSurfaceLibrary` loads on approach: it verifies each payload digest, fetches a bad copy again once, then
      drops it and falls back. It honours `limits.surfaces` and reports resident bytes.
  - The town kit wiring is `src/editor/towns/TownKitRealism.js` and `TownRealismSource.js`. `TownKitMaterial` gains
    a `realism` option, `TownMaterialPalette` keys its cache by realism revision, and `TownRuntime` requests the
    planes when a town is pending or resident and releases them with the kit on idle eviction.
  - `scripts/bake-visual-surfaces.mjs` gains `--only`.
- **behaviour:**
  - Only near tiers with resident planes build the realism terms. Isotropic kit rows (stone, granite, plaster,
    flagstone, cobble) take the textured share `w = .28` of the recipe's gain, roughness and relief, plus macro
    pigment in 24 m and 7 m frames.
  - Timber, roof, thatch and cloth keep their host look, because the kit has no stable board or course frame for
    them.
  - The recipe normal's perturbation is added to the view-space host normal once, before the moss and snow coats.
    Its xy joins the existing `filterSpecularRoughness` input, so the filter is still applied once.
  - Occlusion goes to `aoNode`, which applies to indirect diffuse only.
  - Albedo is capped at 1 except where the host was already brighter. The kit's look lift can exceed 1 and is left
    as it was.
- **commands:**
  - `node --test test/visual-realism/` gave 37/37 passing, including 11 in `surface.test.js`.
  - `tmp/visual-realism/p2-parity.mjs` compares against the committed `TownKitMaterial`. Without realism, the
    WebGPU and WebGL fragment and vertex shaders are byte-identical for near and far tiers.
  - `tmp/visual-realism/p2-mip-drift.mjs` measures the mip drift described below.
- **results:**
  - The height blend endpoints and the .72 worked vector hold, and the frame hand-over at an integer index is
    seamless.
  - All six projection sides are right-handed and unflipped, and there is no seam across 0.
  - Neutral detail is the identity, three flat charts return Ng, the footprint and mip limits hold, and the
    roughness filter matches the .260429069 vector.
  - Packed planes are within 2/255 of the float reference, with normals at dot ≥ .9999.
  - Generated WGSL uses `textureSampleGrad` and GLSL uses `textureGrad`, with no derivatives in the vertex stage.
    Far tiers compile identically with or without realism. The library's verify, refetch-once, drop and
    missing-file fallback paths are tested.
- **deviation (r187 limitation):** Three r187 uploads custom mips only for 2D data textures. A `DataArrayTexture`
  takes level 0 and lets the GPU build the box-filtered mips; the compressed-array path rejects RGBA8. The planes
  therefore use GPU mips, and the baked chain stays the CPU reference and integrity payload.
  - Measured on the four town variants, roughness drifts by at most .012 (mean ≤ .0024).
  - Normals drift ≤ 2° at the first mip on granite, cobble and plaster, and up to 7.8° on limestone's crack edges.
    Every variant is under 1.5° from the third mip on.
  - The mask tile keeps its baked mips.
- **evidencePaths:** `tmp/visual-realism/p2-parity.mjs` and `tmp/visual-realism/p2-mip-drift.mjs` (rerunnable).
  `tmp/visual-realism/town-bakes/` holds the four town variants and the mask, 11,184,800 + 1,398,100 bytes.
- **fallback:** with `?realismOff=surfaceDetail`, a profile without it, or missing or bad files, kit materials keep
  their host graph. `townRuntime.realismStatus` gives the reasons.
- **blockers:**
  - **Bakes served (user decision, 2026-12-20).** `public/assets/textures/visual-realism/` holds the town set:
    cobble.modelled, granite, limestone, plaster and the mask, 12,582,900 bytes. It was baked with
    `node scripts/bake-visual-surfaces.mjs --out public/assets/textures/visual-realism --only cobble.modelled,granite,limestone,plaster`,
    and `--check` passes. Each `.bin` is byte-identical to the full bake. Loaded through `RealismSurfaceLibrary`
    (`tmp/visual-realism/p2-load-public.mjs`), all four are resident with no fallback reasons, at 12.00 MiB on the
    GPU including generated mips. After changing `parameters.P1`, rebake this set and commit it with the config.
  - **Native look and cost need an approved run.** Queue item to add: serve the published set, visit a heartland
    town and an imperial one, compare `?realismOff=surfaceDetail` against on at the 4 key poses, and record
    `qa:perf` GPU time and pipeline misses. It was not added to `docs/long-run-queue-2026-12-21.md` because another
    session has uncommitted edits in that file.
  - **Swapping live towns' materials.** A town built before the planes were resident keeps its host material until
    the kit's idle eviction. Swapping it live goes through `StreamedDrawPreparation`.
  - **Not built yet.** The terrain receiver (bake into `TerrainMaterialBake` layers, never the megashader), the
    screen-height modulation S(24,48,h), and the HLOD dry-average bake.
  - **Kept as is.** Paving keeps its own two-copy untiler, as the spec requires.
- **next action:** P3 surface conditions (`resolveSurfaceConditions`), and the user's decision on publishing the
  town bakes.
