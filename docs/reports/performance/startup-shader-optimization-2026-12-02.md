# Startup Shader & Terrain Pipeline Optimization (2026-12-02)

## Summary of Changes on `main`

Building on `cb5e911c`, `9668d424`, `d37b3279`, and `f868da65`, this pass completes the missing high-priority startup shader roadmap items:

- **P0 — WebGPU Shader & Pipeline Complexity Profiler**: Added [ShaderComplexityProfiler.js](../../../src/render/diagnostics/ShaderComplexityProfiler.js), attached automatically on WebGPU when `?shaderProfile=1` or `?profile=1` is present (`window.__shaderProfiler.getReport()`), plus the repeatable QA runner [run-shader-profile-qa.mjs](../../../scripts/run-shader-profile-qa.mjs). Tracks WGSL bytes, function count, texture sample count, variable count, shader source hashes, pipeline descriptor hashes, duplicate shaders/pipelines, and async completion times.
- **P1 — Regional Terrain Profiles Enabled by Default**: Benchmarked `?regionalTerrainProfiles=1` on headed RTX 4080 WebGPU and enabled `regionalTerrainProfiles: true` in [render-enhancements.yaml](../../../config/render-enhancements.yaml) and [RenderEnhancements.js](../../../src/config/RenderEnhancements.js) (opt-out via `?regionalTerrainProfiles=0`).
- **P2 — WGSL Deduplication & Regression Fix**:
  - Reverted the broken `bilinearLoadWgsl` `wgslFn` call in [TerrainSlotBindings.js](../../../src/editor/materials/TerrainSlotBindings.js) (introduced in `f868da65`, which emitted 5 `THREE.TSL: The number of provided parameters is less than the expected number of inputs in 'Fn()'` errors per terrain compile).
  - Shared `powder` and `snowWeight` intermediate variables in [terrainMaterial.js](../../../src/editor/terrainMaterial.js) across coat coverage, snow lighting, and frost shading.
- **P3 — Terrain Shadow & Reflection Simplification**: Added `'terrain'` to [OpaqueShadowColor.js](../../../src/render/shadows/OpaqueShadowColor.js) and marked Near, Medium, and Far terrain materials with `markOpaqueShadowColor(material, 'terrain')` so any shadow pass strips the terrain color graph while preserving `positionNode` displacement. Reflection passes already use [TerrainReflectionMaterial.js](../../../src/editor/materials/TerrainReflectionMaterial.js).
- **P4 — 3-Tier Near / Medium / Far Terrain Shaders**: Added [TerrainMediumMaterial.js](../../../src/editor/materials/TerrainMediumMaterial.js) (baked macro color, decoded `farNormal`, baked snow/wetness grading, forest floor fill, valley fog, cloud shadows, jungle mist — omitting near-only footprints, puddles, snow deformation, micro-grain, coast swash, and glacier detail) and wired Chebyshev chunk distance selection in [InfiniteTerrainView.js](../../../src/editor/InfiniteTerrainView.js): Near (`<= 1`), Medium (`=== 2`), Far (`>= 3`).

## RTX 4080 Headed WebGPU Measurements

Captured with `node scripts/run-shader-profile-qa.mjs --headed --url http://127.0.0.1:4189` (fresh browser context, network cache disabled, native WebGPU, zero browser errors):

| Metric | `regionalTerrainProfiles=0` | `regionalTerrainProfiles=1` (now default) | Delta |
| --- | ---: | ---: | ---: |
| **Navigation to first frame** | **21,295.8 ms** (21.30 s) | **16,747.1 ms** (16.75 s) | **-4.55 s (-21.4%)** |
| Navigation to assets ready | 7,427.2 ms | 7,617.5 ms | +0.19 s |
| `terrain.uploads` (spawn ring) | 914.3 ms | 992.7 ms | +0.08 s |
| `warmup.postCompile` | 0 ms (merged into parallel warmup) | 0 ms | — |
| `warmup.parallelPipelines` | 11,756.8 ms | 7,179.7 ms | **-4.58 s (-39.0%)** |
| Slowest async pipeline (`maxAsync`) | 11,152.0 ms | 6,961.9 ms | **-4.19 s (-37.6%)** |
| Largest terrain fragment WGSL | 566.7 KB (4,142 vars, 160 samples) | 341.8 KB (2,391 vars, 130 samples) | **-224.9 KB (-39.7%)** |
| Total WGSL across boot | 8,903.6 KB (433 modules, 3 dup) | 8,366.4 KB (429 modules, 3 dup) | -537.2 KB |
| Total pipelines | 243 (233 unique, 10 dup) | 241 (231 unique, 10 dup) | -2 |

### Reproducing

```powershell
npm run build
npx vite preview --port 4189 --host 127.0.0.1
node scripts/run-shader-profile-qa.mjs --headed --url http://127.0.0.1:4189 --out tmp/shader-profile-default.json
```

### Pass 2: Progressive Startup Terrain Shader (P8, with `regionalTerrainProfiles=1`)

`progressiveStartupTerrain` (default on WebGPU when `StreamedDrawPreparation` is enabled; opt-out via `?progressiveStartupTerrain=0`) renders initial boot slots with `TerrainMediumMaterial` / `TerrainFarMaterial` during `warmup.parallelPipelines`, then queues the full near-terrain shader asynchronously via `finishProgressiveStartupTerrain()` once `drawPreparation` is attached.

| Metric | `progressiveStartupTerrain=0` | `progressiveStartupTerrain=1` (default) | Delta |
| --- | ---: | ---: | ---: |
| **Navigation to first frame** | 14,478.4 ms (14.48 s) | **10,378.5 ms** (10.38 s) | **-4.10 s (-28.3%)** |
| Navigation to assets ready | 6,750.8 ms | 6,873.0 ms | +0.12 s |
| `terrain.uploads` (spawn ring) | 849.1 ms | **786.5 ms** | -0.06 s |
| `warmup.parallelPipelines` | 5,178.0 ms | **1,770.4 ms** | **-3.41 s (-65.8%)** |
| `warmup.actualPass` | 1,525.8 ms | **1,047.3 ms** | -0.48 s |
| Slowest async pipeline (`maxAsync`) | 4,550.7 ms | **1,559.3 ms** | **-2.99 s (-65.7%)** |
| Largest boot shader WGSL | 341.8 KB (near terrain fragment) | **79.3 KB** (`vertex_meadow-grass-blades`) | **-262.5 KB (-76.8%)** |
| Total WGSL across boot | 8,452.7 KB (433 modules) | **7,755.9 KB** (429 modules) | -696.8 KB |

### Pass 3: P8 repeated, with time to full-quality terrain (2026-12-02, `84ceb6fc`)

Pass 2 was one run per arm, and the unchanged arm moved by ~2 s between passes, so it was
repeated with two new telemetry fields: `navigationToFullTerrainMs` (every visible terrain
slot on its final material) and `postFirstFrame` (frames, p95, max and hitches over 50 ms in
the 10 s after the first frame). Three alternating pairs; run 1 of each arm hit a cold driver
shader cache and is left out (raw files in `tmp/p8-ab/`, gitignored):

| Metric | `progressiveStartupTerrain=0` | P8 on (default) |
| --- | ---: | ---: |
| Navigation to first frame | 9.81 / 9.78 s | **6.90 / 6.87 s** |
| Navigation to full-quality terrain | 25.4 / 25.5 s | **14.7 / 14.2 s** |
| Frames in the 10 s after first frame | 4 / 3 | 226 / 213 |
| Longest frame after first frame | 13.5 / 13.3 s | 5.5 / 5.0 s |
| `warmup.parallelPipelines` | 2.49 / 2.51 s | 0.81 / 0.86 s |

P8 is kept: about 2.9 s earlier first frame and 11 s earlier full terrain. Pass 2's claim of
"no popping" does not hold: near ground draws with the medium material until the full one is
ready (~7 s here), then swaps.

**Open: the frame after the first one stalls for seconds in both arms** (13 s without P8,
~5 s with it). The first frame is reported while the screen then freezes, so first-frame time
overstates how soon the game is usable. Next: trace that frame (likely a pipeline built
synchronously on first draw that warmup did not cover) and warm or defer it.

### Pass 4: the stall after the first frame was the tree impostors (2026-12-02)

Traced with a CPU profile, long-animation-frame entries and per-pipeline creation times
(`createdAtMs`, added to `ShaderComplexityProfiler`). During the 5.2 s frame the main thread
was idle (160 ms of script); the frame waited on the GPU process, which was compiling 40
pipelines created **synchronously** in one frame: `stylized-pine-impostor-0…39`, one
`MeshStandardNodeMaterial` per tree prototype, 42 KB fragment shader each. Their atlases
load after the boot warmup (`initializeImpostors` is not awaited), and nothing registered the
batches with `StreamedDrawPreparation`, so their first draw built every pipeline on the spot.

Fix: `StylizedTreeView.prepareImpostorBatch` registers each batch's meshes with draw
preparation; batches that arrive before it exists are flagged `deferInitialPreparation` and
registered right after `markInitialScene()`. Prepared meshes stay hidden until compiled.

| P8 on, after first frame | Before | After |
| --- | ---: | ---: |
| Longest frame | 5.2 s | **0.42–0.49 s** |
| Frames in the next 10 s | ~195–226 | **519–650** |
| Synchronous pipelines built | 64 | 6 |
| First frame / full terrain (runner, 2 runs) | 6.9 s / 14.2–14.7 s | 7.1–7.3 s / 11.2–17.9 s |

**Left:** the remaining ~480 ms and ~310 ms frames are `meadow-grass-blades` (108 KB) and
`meadow-grass-cards` (76 KB) built synchronously at +2.1 s and +2.6 s, although
`MeadowBandBatch` registers with draw preparation, so a pass that preparation does not
cover still draws them. The 40 impostor shaders differ only per prototype; one shared
material would compile once instead of 40 times.

### Pass 3: Async Parallel `warmup.actualPass` + Granular `boot.terrain` Spans + `regionalLazyTrees` A/B

Switching `warmup.actualPass` in [main.js](../../../src/main.js) to collect second-pass pipelines asynchronously via `collectRenderPipelines` eliminated 129 synchronous `createRenderPipeline` stalls during boot (`render-sync`: **133 → 4**) and cut `warmup.actualPass` from **1,047 ms → 149–162 ms**, bringing cold boot below **10 seconds** (**9.49 s**).

Granular spans also isolated the remaining uninstrumented time inside `boot.terrain` (3.26 s): `boot.postProcessing` is 3 ms while `new StylizedSurfaceView(...)` (`boot.stylizedSurface`) accounts for **1,909 ms** synchronously on the main thread.

| Metric | Default (async `actualPass`) | `regionalLazyTrees=1` (reverse A/B) | Notes |
| --- | ---: | ---: | --- |
| **Navigation to first frame** | **9,485.1 ms** (9.49 s) | 14,728.8 ms (14.73 s) | `regionalLazyTrees` kept `false` by default due to +5.2 s cold-boot regression |
| `warmup.actualPass` | **148.5 ms** | 338.3 ms | Down from 1,047.3 ms (-85.8%) |
| `render-sync` pipelines | **4** | **4** | Down from 133 (-97.0%) |
| Total shaders (boot + 10 s) | 837 (16.8 MB WGSL) | **367 (4.4 MB WGSL)** | -56% shaders / -74% WGSL with lazy trees |
| Post-first-frame 10 s frame p95 | 90.7 ms (76 hitches > 50 ms) | **20.9 ms (7 hitches > 50 ms)** | 4.3× smoother post-boot streaming with lazy trees |

### Pass 5: the remaining meadow hitches (2026-12-02) — explained, not removed

The ~0.3–0.5 s frames at +1.6 s and +2.4 s are `meadow-grass-cards` and `meadow-grass-blades`
built synchronously. Recording every pipeline's stack, colour targets and WGSL showed why:
the warmed meadow variants differ from the drawn ones only in `positionViewDirection`,
which three.js emits as the constant `(0,0,1)` for an **orthographic** camera. The world
opens in the editor view; the boot warmup prepares the editor camera without
`withSceneWarmup`, so meadow pages, which have no instances at boot, get no editor
variant, yet `markInitialScene()` marks them prepared.

Two fixes were measured and rejected (prod build, headed, 3 runs per arm):

- **Warm both god-ray and post-processing paths in `prewarmPostProcessing`.** Adds ~80
  MRT pipelines to boot: first frame 7.6–7.7 → 8.3–9.2 s, `warmup.parallelPipelines`
  0.83–0.86 → 1.6–2.4 s, hitches in the 10 s after first frame 33–40 → 70–73, full terrain
  18.5–19.1 → 21.9–25.3 s. (The editor full-scene warmup variant cost about the same.)
- **Let `markInitialScene()` skip meshes hidden at boot.** No synchronous builds remain,
  but meadow then waits in draw preparation behind its budgeted instance upload
  (768 KB/frame): grass still missing 10 s after the first frame and only partly back at
  25 s, instead of appearing at +2 s with one hitch.

Kept: impostor batches that arrive before draw preparation exists also set `skipWarmup`,
so a batch landing mid-warmup is not built synchronously by the final warm pass (seen in
dev builds, where the atlases load sooner: 40–160 synchronous pipelines in that pass).

Next, if the meadow hitch matters: compile only the editor-camera pipeline for meadow
(no upload, no hiding) after the first frame, e.g. by requesting its material through
draw preparation without the initial-upload attributes.

**Fixed (same day):** the editor-camera warm pass now reveals only the meadow meshes
(`withSceneWarmup(..., { only })`), compiling their orthographic variants during warmup
(2 extra pipelines instead of ~150). On the dev build, no meadow pipeline is built
synchronously after the first frame any more, and the grass is visible from the start.

### Pass 4: Time-Sliced Procedural Debris & Biome Understory Prototypes

Granular `surface.*` spans inside `StylizedSurfaceViewBase` revealed that **96%** of the synchronous `boot.stylizedSurface` cost (1,847 ms) came from two calls: `createForestDebrisPrototypes` (691 ms) and `createBiomeUnderstoryPrototypes` (1,080 ms, building 80 biome-wide flora prototypes synchronously before frame 0).

Adding `createForestDebrisPrototypeStepper` in [forestDebrisPrototypes.js](../../../src/editor/stylized/forest/forestDebrisPrototypes.js) and `createBiomeUnderstoryPrototypeStepper` in [biomeUnderstoryPrototypes.js](../../../src/editor/stylized/flora/biomeUnderstoryPrototypes.js), and time-slicing them in [StylizedSurfaceViewBase.js](../../../src/editor/stylized/StylizedSurfaceViewBase.js) (~4 ms/frame starting after frame 0, tracked in `getPreparationStatus()` for settle gates), dropped `boot.stylizedSurface` from **1,847 ms → ~115 ms** and eliminated the 1.68 s unsliced post-boot frame spike:

| Metric | Pass 3 (before slicing) | Pass 4 (time-sliced) | Delta |
| --- | ---: | ---: | ---: |
| **Navigation to first frame** | 9,609.5 ms (9.61 s) | **8,241.2 ms** (8.24 s) | **-1.37 s (-14.2%)** |
| **Full terrain ready** | 28,649.1 ms (28.65 s) | **13,956.3 ms** (13.96 s) | **-14.69 s (-51.3%)** |
| `warmup.parallelPipelines` | 2,050.1 ms | **1,359.3 ms** | **-0.69 s (-33.7%)** |
| Post-boot 10 s frame p95 | 84.7 ms (74 hitches > 50 ms) | **46.7 ms (20 hitches > 50 ms)** | **-44.9% p95 / -73.0% hitches** |
| Post-boot 10 s `max` frame | 274.7 ms (1,678.9 ms unsliced) | **287.8 ms** | No post-boot stall |
| Total shaders (boot + 10 s) | 564 (10.94 MB WGSL) | **218 (3.03 MB WGSL)** | **-61.3% shaders / -72.3% WGSL** |
| Total pipelines (boot + 10 s) | 322 | **136** | **-57.8% pipelines** |

### Pass 5 (2026-12-03): WGSL `Fn().setLayout()` Deduplication, Bake-Load Dedup, Shared Tree Impostor Materials, and Near-Terrain Priority (`177620d9`, `55fffcc2`)

Re-baselining `HEAD` (`acd8a015`) after the settlement, mountain-morphology, and forest-floor changes showed first frame remained fast (**6.72–7.59 s**), but full-quality terrain readiness had regressed to **26.59–26.83 s** with **550–564 shaders (11.1 MB WGSL)**, **309–322 pipelines**, a **361.2 KB** Near terrain fragment shader (`maxAsync` 6.43 s), and **67–69 hitches > 50 ms** during the 10 s post-boot window.

Four targeted changes landed and were verified on headed RTX 4080 WebGPU (`vite preview` on 4189, cache disabled, zero browser errors):

1. **P2 Pass 2 — Lossless WGSL Deduplication (`177620d9`)**: Wrapped inlined TSL helpers in `Fn().setLayout(...)` ([windNoise.js](../../../src/editor/weather/wind/windNoise.js), [PeriodicNoiseNodes.js](../../../src/editor/stylized/PeriodicNoiseNodes.js), [TerrainMaterialStochasticNodes.js](../../../src/editor/materials/TerrainMaterialStochasticNodes.js), [meadowNoise.js](../../../src/editor/stylized/meadow/meadowNoise.js), [TerrainMicrogeometryNodes.js](../../../src/editor/materials/TerrainMicrogeometryNodes.js)) and replaced branching `select(bakeReady, ...)` outputs in [TerrainMaterialBakedNodes.js](../../../src/editor/materials/TerrainMaterialBakedNodes.js) with a branchless `0/1` factor so TSL emits each 4-tap bilinear bake load once instead of twice. Near terrain fragment WGSL dropped **361.2 KB → 233.5 KB (-35.4%)**, vars **2,551 → 1,425 (-44.1%)**, texture loads **128 → 110 (-18 per pixel)**, and `vertex_meadow-grass-blades` **79.7 KB → 55.7 KB (-30.1%)**.
2. **Shared Tree Impostor Materials (`55fffcc2`)**: Added per-object atlas textures, atlas metrics uniforms, and GPU storage-buffer bindings in [TreeImpostorMaterial.js](../../../src/editor/stylized/impostor/TreeImpostorMaterial.js), [GpuTreeImpostorBatch.js](../../../src/editor/stylized/impostor/GpuTreeImpostorBatch.js), [CpuTreeImpostorBatch.js](../../../src/editor/stylized/impostor/CpuTreeImpostorBatch.js), [TreeImpostorBatch.js](../../../src/editor/stylized/impostor/TreeImpostorBatch.js), and [StylizedTreeView.js](../../../src/editor/stylized/StylizedTreeView.js) so all 40 tree prototypes share one GPU and one CPU impostor material instead of compiling 80 separate 43 KB materials.
3. **Near-Terrain Draw-Prep Priority**: In [main.js](../../../src/main.js), queued `terrainView.finishProgressiveStartupTerrain()` ahead of `stylizedSurface.treeView?.registerImpostorPreparation()` so Near terrain starts compiling immediately instead of waiting ~7 s behind impostor meshes.
4. **P5 / P9 / P10 Assessment**:
   - **P5**: Kept `snow` and `rain` universal in [TerrainRegionalFeatures.js](../../../src/editor/materials/TerrainRegionalFeatures.js) to avoid mid-gameplay shader stalls during weather transitions.
   - **P9**: Persistent content-addressed terrain bake caching already exists in [TerrainBakeLabCache.js](../../../src/editor/materials/TerrainBakeLabCache.js); `terrain.uploads` is already ~0.81 s and WebGPU does not expose portable compiled pipeline binaries.
   - **P10**: Deferred — terrain already uses 7 baked channels and all 16 fragment samplers; adding more baked textures would increase VRAM and upload cost without improving the 6.57–6.80 s first-frame path.

| Metric (headed RTX 4080, 2 warm-cache runs) | `acd8a015` Baseline | Pass 5 Final | Delta |
| --- | ---: | ---: | ---: |
| **Navigation to first frame** | 7.59 / 6.72 s | **6.57 / 6.80 s** | Within ~6.6–6.8 s |
| **Full-quality terrain ready** | 26.59 / 26.83 s | **15.94 / 15.65 s** | **-10.9 s (-40.6%)** |
| Slowest async pipeline (`maxAsync`) | 6,094 / 6,426 ms | **2,331 / 2,070 ms** | **-65.0%** |
| Near terrain fragment WGSL | 361.2 KB (128 samples, 2,551 vars) | **233.5 KB (110 samples, 1,425 vars)** | **-127.7 KB (-35.4%)** |
| Total shaders (boot + 10 s) | 564 / 550 (11.1 MB WGSL) | **232 (3.00 MB WGSL)** | **-58% shaders / -73% WGSL** |
| Total pipelines (boot + 10 s) | 322 / 309 | **146** | **-53% pipelines** |
| Post-first-frame 10 s frames | 291 / 296 | **545 / 599** | **+95% frames** |
| Post-first-frame 10 s p95 / hitches > 50 ms | 83.6 / 82.5 ms (69 / 67) | **37.3 / 36.3 ms (18 / 17)** | **-56% p95 / -74% hitches** |
