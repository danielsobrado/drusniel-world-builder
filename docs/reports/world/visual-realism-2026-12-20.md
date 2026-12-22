# Visual realism ledger

20 December 2026 · Evidence ledger of the [visual realism programme](../../plans/visual-realism/00-start-2026-12-20.md)

One row per phase. Statuses are per backend and fixture: PLANNED, IMPLEMENTED, CPU_PASS, SOFTWARE_PASS, NATIVE_PASS,
INCONCLUSIVE, FAIL or BLOCKED. CPU tests are not native acceptance. The native campaign runs once, with approval,
under the [long-run queue](../../queue/long-run-queue-2026-12-23.md) rules.

## Status

| Phase | Status | Implementation |
|---|---|---|
| P0 contract and control | CPU_PASS. WebGPU and WebGL: PLANNED (no consumer yet) | `6ee91796` |
| P1 recipes | CPU_PASS (offline bake, 16 families, 18 variants). Runtime use: PLANNED with P2 | see P1 |
| P2 surface sampling | Town kit: CPU_PASS, shader generation WebGPU and WebGL. Off parity: byte-identical. Runtime: IMPLEMENTED (town set served; native look and cost not yet run). Terrain receiver: PLANNED | see P2 |
| P3 surface conditions | CPU_PASS (references, 14 tests). Runtime: BLOCKED (no semantic roof, awning or aperture source) | `d724d6b2` |
| P4 indirect lighting | CPU_PASS (references, TSL mirror numerically matched, 10 tests). Runtime: BLOCKED (depends on P3's barrier data) | `eb8fe4d1` |
| P5 atmosphere | CPU_PASS (tables within the reference gate on both tiers, 12 tests). Sky owner binding: PLANNED | `a0577a91` |
| P6 relief | CPU_PASS (reference and sweep); shader generation WebGPU and WebGL. Host binding: PLANNED | `c591c4f9` |
| P7 reflections | CPU_PASS (oracle and capture lifecycle, 9 tests). Room material binding and bakes: PLANNED | `c591c4f9` |
| P8 material response | CPU_PASS except white furnace r=.3, m=0, nv=.5: FAIL (1.0254 > 1.02, spec contract). Manual path: unbound | `51bbcf43` |
| P9 foliage | CPU_PASS (inputs, 7 tests); validate-only preflights pass. Captures and publication: queued in their own ledgers | `51bbcf43` |
| P10 effects | CPU_PASS (8 tests, `qa:spells` 34/34). Runtime: BLOCKED (no owner publishes anchors) | `334794dd` |
| P11 performance and stability | CPU_PASS (13 tests). Owner integration: PLANNED with each receiver | `7b4705c3` |
| P12 acceptance and rollback | Verdict code CPU_PASS. Integrated CPU preflight: see P12. Native campaign: BLOCKED until P3–P10 bind receivers; P2 alone is queued (long-run queue item 75) | `edae7440` |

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
    `qa:perf` GPU time and pipeline misses. It was not added to `docs/queue/long-run-queue-2026-12-23.md` because another
    session has uncommitted edits in that file.
  - **Swapping live towns' materials.** A town built before the planes were resident keeps its host material until
    the kit's idle eviction. Swapping it live goes through `StreamedDrawPreparation`.
  - **Not built yet.** The terrain receiver (bake into `TerrainMaterialBake` layers, never the megashader), the
    screen-height modulation S(24,48,h), and the HLOD dry-average bake.
  - **Kept as is.** Paving keeps its own two-copy untiler, as the spec requires.
- **next action:** P3 surface conditions (`resolveSurfaceConditions`), and the user's decision on publishing the
  town bakes.

## P3–P11 · References landed on 2026-12-21

**Common to all of these phases:**
- **baseSHA:** `13e77d42`.
- **configDigest:** taken over the validated configs at `edae7440`.
  - `config/visual-realism.yaml`: `6676f70e`. It gains `parameters.P5`, `P8` and `P9`.
  - `config/visual-effect-profiles.yaml`: `24dfbb2f`.
- **What was built:** each chapter's formulas as pure modules under `src/render/realism/` (P10 under
  `src/editor/vfx/ambient/`), plus the chapter's test file in `test/visual-realism/`. Every test file carries its
  worked vectors from 12-examples and a failure fixture.
- **Commands:** `node --test test/visual-realism/` passes 127/127 at `edae7440`. Per-phase counts are below.
- **Runtime:** no receiver changes. Each phase's runtime status is the reason given below, and its fallback is today's
  path.

### P3 · Shelter, drainage and local history (`d724d6b2`)

- **Modules:** `conditions/shelterIndex`, `roofRunoff`, `surfaceConditions` and `resolveSurfaceConditions`, tested in
  `conditions.test.js` (14 tests).
- **Rain access:** the five-ray DDA gives 1 in the open and .20 in the worked vector.
- **Runoff:** each eave of the 6×4 m roof gets 12 m², as 24 segments of .5 m². Drip is .776869840.
- **Conservation:** distributed + rejected + off-page area equals the roof area within 1e-5, including when the roof
  moves across a negative page boundary.
- **Masks:** M = .405, age .588887709, and the moss product as given.
- **Covered and dry cases:** rain, film, puddle and snow access are all 0 at access = drip = 0.
- **Conditions plane:** a WSC-aligned 65,536-byte plane. A rebuild only rewrites the invalidated rectangle. With zero
  confidence or unknown shelter, every texel is kept byte for byte.
- **Isolation:** the conditions code never references navigation, collision or gameplay water.
- **Blocker:** the resolved settlement plans export no semantic roof, awning or aperture faces, and the spec forbids
  inferring them from triangles. A workshop or settlement export of weather-barrier polygons (with structure id and
  revision) unblocks the WSC companion. It would follow the `WscCanopyCompanion` pattern.

### P4 · Directional sky visibility and indirect lighting (`eb8fe4d1`)

- **Modules:** `light/skyVisibility`, `ambientTransfer`, `ambientTransferNodes` (TSL) and `interiorBounceOracle`,
  tested in `ambient.test.js` (10 tests).
- **Vectors:** open = .5 gives V = .59, a sky gain of .59 and a ground gain of .775. At v = 0 the output is identical to
  the control. Confidence .75 gives open 2/3.
- **Hue transfer:** keeps luminance within 1e-5.
- **TSL against CPU:** the TSL mirror, evaluated with `evaluateShaderNode`, matches the CPU equation within 2e-5 after
  the RGBA8 round trip. The decode is within 2/255.
- **Interior oracle:** .5/π (.159154943) in a closed lit room. About half that, .0796 ± .003, with the hemisphere half
  open. Exactly 0 through a sealed partition, and nonzero through a door.
- **Index fix:** `ShelterIndex.firstHit` is order-correct across bins. A hit counts only once the bin holding the hit
  point has been visited.
- **Blocker:** the same semantic occluder data as P3. The settlement `spatialGroundBounce` control stays `false`.

### P5 · Atmosphere (`a0577a91`)

- **Modules:** `atmosphere/medium`, `intersect`, `integrate`, `tables`, `sampling`, `regional` and
  `atmosphereGenerations`, tested in `atmosphere.test.js` (12 tests).
- **Slab vectors:** T .670320046, L .049451993, composite .384612016.
- **Budgets:** 567,296, 109,056 and 1,142,784 bytes.
- **Phase functions:** normalized to 1e-3.
- **Reversal:** transmittance along a reversed segment is symmetric within 2e-4.
- **Reference gate:** compared with the 256-segment reference on the 243-point grid (heights, sun, view, azimuth,
  distance) using the same two diffuse iterations.

  | Tier | max \|ΔT\| | mean \|ΔL\| |
  |---|---|---|
  | desktop | .0027 | .0002 |
  | reduced | .0118 | .0006 |

  The gate is .04 and .03.
- **Aerial lookup:** T is monotone with distance, the identity at 0, continuous across 90 km, and 0 at 120 km.
- **Generations:** quantization, coalescing, the .5 s rate limit, stale rejection and the crossfade are tested.
- **Fixed during the work:** a near-surface ray–sphere root lost precision to cancellation. It now uses the stable
  pair, and the 1e-6 km altitude test passes.
- **Next:** a worker build and the sky-owner binding (RGBA16F tables). WebGL2 keeps analytic haze.

### P6 · Relief (`c591c4f9`)

- **Modules:** `relief/reliefReference` and `reliefNode`, tested in `relief.test.js` (7 tests).
- **Worked vector:** offset .01125, px 18, 14 layers, t = .75 within 1/224, and UV error at most .000050224.
- **Limit cases:** z = 1 gives no shift. At d = 20 there are no taps at all.
- **Sweep:** from 0 to 65 m in .05 m steps, at z ∈ {.1, .2, .4, .8, 1}. The weights stay ordered and never increase
  with distance, and the flat-height shift stays inside its bound.
- **Generated shaders:** WGSL and GLSL contain a real `for` loop with `break`, nested inside branches. Relief adds
  exactly one binding. The disabled material has no loop.
- **Next:** bind into the paving and kit hosts with the two-frame caps (10 layers and 2 refinements).

### P7 · Reflections (`c591c4f9`)

- **Modules:** `reflections/roomProjection` and `roomCaptures`, tested in `reflections.test.js` (9 tests).
- **Slab oracle:** the [1,0,3]/√10 vector, +Z for C = [1,0,0], and rejection outside the box.
- **Portal weight:** 2/3 at .1 m and 0 at 1.5 m. A closed aperture gives 0.
- **Raw cube size:** 786,432 bytes.
- **Live-capture lifecycle:** the area threshold scales with the viewport. Capture holds .5 s and releases after 2 s
  below half. Faces are captured one per frame and published atomically. A stale sixth face is discarded, and only
  structural or emitter changes invalidate. Reduced profiles use archetypes only. Device loss and ten unload cycles are
  covered, with one dispose each.
- **Next:** an offline archetype bake and the `InteriorMeshes.litMaterial` binding.

### P8 · Material response (`51bbcf43`)

- **Module:** `optics/opticsReference`, tested in `optics.test.js` (6 tests). Its rows are `parameters.P8`.
- **Vectors:** Fresnel .04 and .07, metallic diffuse 0, and e^-1 transmission.
- **Robustness:** values stay finite at opposite and grazing vectors for r ∈ {.045, .2, .6, 1} and m ∈ {0, .5, 1}.
- **FAIL, recorded as a contract conflict:** the white furnace exceeds the gate in one cell.
  - **Method:** 65,536 P4-sequence samples, confirmed on a 2048² grid (`tmp/visual-realism/p8-furnace.mjs`).
  - **Result:** reflectance is at most 1.02 for 17 of the 18 cells. r = .3, m = 0, nv = .5 reaches 1.02535.
  - **Cause:** the specified diffuse factor `(1-F(vh))` does not remove the energy the dielectric lobe takes at grazing
    view.
  - **Handling:** the test pins this value. The manual path stays unbound until the spec owner picks an
    energy-conserving diffuse term, for example `(1-E_spec(nv))`.

### P9 · Foliage (`51bbcf43`)

- **Module:** `vegetation/plantResponse`, tested in `plant-response.test.js` (7 tests). Its rows are
  `parameters.P9`.
- **Vectors:** gain 1 for a .25 mm leaf, curl 0 at the root, and succession .444693627 and .997211783.
- **Determinism:** seeds give the same result in any order, and there is no camera argument.
- **Preflights:**
  - `node scripts/run-close-foliage-qa.mjs --validate-only` exits 0 (17 cases, 13 poses).
  - `node scripts/run-vegetation-response-qa.mjs --validate-only` reports VALID (9 manifest jobs, 780 synthetic
    reports, 3,120 negative controls).
- **Not done here:** paired captures, rebakes and publication stay in their own ledgers (close-foliage item 71,
  vegetation response item 70).

### P10 · Effects (`334794dd`)

- **Files:** `config/visual-effect-profiles.yaml` (16 rows, 11 styles, strict validation) and
  `src/editor/vfx/ambient/` (`ambientEmission`, `ambientBudget`, `AmbientAnchorAdapter`), tested in
  `effects.test.js` (8 tests). `npm run qa:spells` passes 34/34.
- **Demand vectors:** 120 and 8 requests over 300 ticks. The spawn ordinals are identical at 30, 60 and 120 Hz. A
  12-tick frame processes 4 ticks and skips 8. A reload repays no backlog.
- **Budget vectors:** coverage 294,912 px, 288 bounds of 32², and 256 upload rows.
- **Lights:** the adapter creates no scene light.
- **Blocker:** no owner (hearth, flue, lantern, shoreline, fixture) publishes anchors yet. The atlas tiles map to
  existing spark, puff, soft dot and ring entries by style.

### P11 · Performance and stability (`7b4705c3`)

- **Modules:** `runtime/realismTickets`, `realismStorage`, `visualWorkQueue` and `stability`, tested in
  `lifecycle.test.js` and `stability.test.js` (13 tests).
- **Tickets:** an abort at every state releases exactly once.
  - Duplicates coalesce, and late completions are refused.
  - After A → B → A, a set never mixes epochs.
  - Device loss keeps the CPU products, and ten unload cycles retain nothing.
- **Storage keys:** stable through the existing derived-data cache. Transient and NaN inputs are refused.
  - Corrupt entries are evicted and rebuilt once, then fall back.
- **Queue:** the order is tested, including UTF-8 byte order, predicted frames, coalescing, one GPU preparation,
  skipping an oversized head, and 256-row chunks.
- **History vectors:** .9, .863270511 and .225.
  - The 10.11 m history against a 10 m prediction rejects.
  - The neighbourhood clamp and re-exposure are tested.
- **Other checks:** complementary LOD handoff, and the 3.50 ms ceiling, which leaves 2.4666667 ms at a 14.20 ms
  control. The pressure ladder recovers after 120 frames.
- **Next:** each receiver registers through these when it is bound.

## P12 · Integrated CPU preflight (2026-12-21)

- **Tested SHA:** `7b4705c3`. That is P0–P11. The verdict code `edae7440` was committed during the run and adds only
  `acceptance/verdict.js` and its test.
- **Evidence:** logs and exit codes are in `tmp/visual-realism/preflight-7b4705c3/`.
- **Results:**

  | Command | Exit | Result |
  |---|---|---|
  | `node --test test/visual-realism/` | 0 | 127 pass at `edae7440` |
  | `node --test tests/surfaceCoatings.test.js tests/settlementAaaVisualQuality.test.js` | 0 | pass |
  | `node scripts/sync-craftsmanship.mjs --check` | 0 | pass |
  | `run-close-foliage-qa.mjs --validate-only` | 0 | pass |
  | `run-vegetation-response-qa.mjs --validate-only` | 0 | VALID |
  | `npm run qa:environment:cpu` | 0 | pass |
  | `npm run qa:spells` | 0 | 34/34 |
  | `npm run qa:weather` | 0 | pass |
  | `npm run qa:interiors:check -- --candidate` | 0 | candidate only |
  | `npm run build` | 0 | built |
  | `npm run lint` | 1 | not this programme, see below |
  | `npm test` | 1 | 7,677 of 7,679 pass, see below |

- **`npm run lint`:** all 30 errors are unused imports in `tests/Construction*.test.js` and `tests/helpers/construction*`.
  They come from another session's construction test split, `27fb7ff4`. Every path of this programme lints clean.
- **`npm test`:** the 2 failures are the baseline failures recorded at P0. One is the underground GLB triangle budget.
  The other is the GPU-readback guard in the existing native probes.
- **Native campaign:** BLOCKED for the integrated candidate. Only P2 changes pixels; P3–P10 have no runtime receiver,
  so an A/B of the candidate would measure P2 alone. P2's own look and perf A/B is long-run queue item 75. It waits for
  the user to free the PC.
- **Order to unblock:**
  1. A semantic weather-barrier export from settlements. This unblocks P3 and then P4.
  2. The P5 worker build and sky binding.
  3. The P6 host binding and the P7 archetype bakes.
  4. P10 anchor owners.
  5. A decision on P8's energy-conserving diffuse term.

  Each binding lands with its own off-parity test. Then rerun this preflight and the 11-acceptance campaign once.
