# Shared GPU environmental optimization — native acceptance TODO

Status: IN PROGRESS — P0/P1 CPU preflight PASSED (`ac4488ac`/`ab440d24`); P2 isolated impostor compaction PASSED correctness after fixing 2 GPU bugs (`ab440d24`) and REJECTED for promotion on RTX 5050 (~15–25% slower); P3+ OPEN. Updated 2026-12-25. See
[roadmap](../plans/rendering/shared-gpu-environment-optimization-2026-12-13.md),
[general long-run queue](long-run-queue-2026-12-26.md) and
[performance QA guide](../guides/qa/perf-qa-2026-12-22.md). This is separate from the
[ocean GPU TODO](ocean-gpu-acceptance-todo-2026-12-25.md).

**Default state (2026-12-19, user decision):** every candidate below is on in `main` ahead of its native
gate; the gates now decide whether each stays on. Still off: `detailVisibility`, `r187.depthOnlyOcclusion`
and `spatialPerformanceOverlay` (reasons in `config/render-enhancements.yaml`). The all-off control arm is `refs/qa/candidates-off`.
The whole set was timed on against off on 2026-12-25: a third faster in a town, equal at the coast
([table](long-run-queue-2026-12-26.md)). The gates below stay open for correctness and for snow, sand and storm.


Implementation reference: `1d16fd3f8b2c8fa033c33a71751434dc1db10906`; test the current clean main including
the commit adding this fixture. Do not mix snapshots. No new hardware run
has been executed. Six focused dependency-free Node tests passed on isolated
copies; the full repo suite and TSL/GPU tests remain pending.

## P0 / P1 — Source and compile adapter

- [x] Pull main, review candidate and run `npm run qa:environment:cpu` (`384/384` pass after fixing `test/gpu-compute-budget.test.js` in `ac4488ac`), `npm run lint` (exit 0), `npm run build` (exit 0).
- [x] Run focused tests (`18/18` pass including new WGSL ping-pong scan check and `test/tsl-conditional-bodies.test.js` after `ab440d24`):

```sh
node --test test/async-compute-pipelines.test.js test/impostor-workgroup-compaction.test.js test/tree-impostor-empty-batch.test.js test/tree-impostor-preparation.test.js
```

- [x] Check the existing ocean async compile and shared-evolution gates from
  its TODO: Ocean P0, P1, and P2 all PASSED on RTX 5050 (`ac4488ac`, 2026-12-18).
  The shared adapter coalesces overlapping requests and serializes
  compile-only requests; it does not yet coordinate with render compilation
  or integrate into normal vegetation/snow warmup. Never dispose requested
  resources before every requested job settles.

## P2 — Isolated native vegetation compaction

Only run after explicit user permission, quiet GPU/CPU, no other checkout
edits, clean source and compatible native WebGPU. RTX 4080 reference hardware.
Start `npm run dev -- --host 127.0.0.1 --port 5174 --strictPort` in a separate
terminal. Use distinct output directories per run, retain failed reports.

- [x] Correctness first, no timing (`QA_BROWSER_CHANNEL=chrome`, RTX 5050 Laptop `nvidia blackwell`, driver `621.47`, Three r187):
  - Initial run on `ac4488ac` (`tmp/impostor-compaction-qa/ac4488ac-rtx5050/correctness.json`) **FAILED** and exposed two genuine GPU bugs:
    1. `ImpostorCullNodes.js`: JS loop-closure bug where `let from = 0` outside the `for` loop caused every lazy TSL `If(lane >= stride)` callback to read `scan[0]`, turning 64 visible items into 27; also had concise arrow bodies in `If()`.
    2. `GpuTreeImpostorBatch.js`: `countUniform` and `originUniform` used `frameUniform()` (`frameGroup`), which only uploads once per `frameId`, stranding back-to-back updates in the same frame on the previous `recordCount`.
  - Both fixed in `ab440d24` with a WGSL regression test. Re-run (`tmp/impostor-compaction-qa/ab440d24-rtx5050/correctness.json`) **PASSED** 100% (control & candidate, 0 errors).

```sh
node scripts/run-impostor-compaction-qa.mjs --url http://127.0.0.1:5174 --out tmp/impostor-compaction-qa/ab440d24-rtx5050/correctness.json
```

- [x] Require both control and candidate actually active as requested, exact
  visible IDs/indirect count, zero duplicate/out-of-range IDs, zero shader
  errors, partial/empty/full groups and empty reset (`ab440d24`, PASS).
- [x] After correctness passed, ran three isolated ABBA timing sessions (`ab440d24`,
  `tmp/impostor-compaction-qa/ab440d24-rtx5050/timing-{01,02,03}.json`, all exit 0, `PASS`):

```sh
node scripts/run-impostor-compaction-qa.mjs --url http://127.0.0.1:5174 --timing --out tmp/impostor-compaction-qa/ab440d24-rtx5050/timing-01.json
```

- [x] Compared 65,536-record culls at 0/1/50/100% visibility in ABBA order across 3 sessions (`nvidia blackwell`):
  - Control GPU compute median: `0.0063–0.0089 ms` (queue drain `0.075–0.350 ms`).
  - Workgroup compaction GPU compute median: `0.0084–0.0118 ms` (queue drain `0.080–0.218 ms`).
  - **Decision (2026-12-18): REJECT `impostorWorkgroupCompaction` for default promotion (keep disabled).** On RTX 5050 Blackwell, the 6 shared-memory barriers make workgroup compaction ~15–25% slower than global atomics at 65,536 records (control is already `< 0.009 ms`). Full-world A/B is unnecessary unless re-evaluated on hardware with higher atomic contention.
- [x] World opt-in plumbing: `?impostorWorkgroupCompaction=1` (WebGPU only, remains disabled by default).
- [x] Recorded tested SHA (`ac4488ac` fail, `ab440d24` pass/reject), adapter (`nvidia blackwell`, driver `621.47`), browser (installed Chrome), commands, outputs and rollback/keep-off decision. Dev server stopped afterwards.

Later phases must add their own exact test commands and gates as implemented.
No GitHub Actions. Keep all unaccepted candidates disabled.

## P3 — Wind reuse and publication correctness

- [ ] Run dependency-free policy and Three.js CPU wind tests:

```sh
node --test test/wind-refresh-policy.test.js test/world-wind-field.test.js test/snowfall-field.test.js
```

- [ ] Confirm ordinary live time remains cadence-limited, equivalent directions near ±180° do not force refresh, and gust-shape changes plus fixed-clock entry/seek/exit publish promptly. Compare last published centre and shape after scheduler deferral, rebase and teleport. Verify control and candidate under calm/storm/return-to-calm; record wind render/defer counts, CPU submission, GPU cost and frame tails using the existing perf QA route.
- [ ] Compare grass, tree/impostor, rain, snow, sand and water motion at matched world pose/time. Check material samples against CPU oracle at known texels, negative/planet-scale positions and long times; record tolerances before GPU comparison. Actual multiscale candidate, additional consumer integration and dedicated native wind readback fixture are TODO. No new wind field enabled.

### Meadow biome geometry and seasons

- [ ] On native WebGPU, compare the same world seed and route against `81932c6`. Record adapter, settings, draw calls, submitted triangles, GPU time and p95/p99 frame times. Include dense grassland, mixed rainforest edges and wetlands.
- [ ] Walk the 6, 14, 30, 50, 90 and 180 m handoffs in both directions. Check for silhouette pops, holes, seams at tile edges, and any delayed page swaps after a floating origin change.
- [ ] Check terrain and plant colour together on days 0, 42 and 71. Cross a bank and a shaded slope, then verify that flattened stems stay in place as the player moves and recover after departure.
- [ ] Compare against [isolated biome samples](../../artifacts/qa/foliage-lighting/comparisons/meadow-biomes-2026-12-15.jpg) for shape only. The samples use software WebGL, flat ground and a camera scaled to each stand.

## P4.1 — Snow deformation copy-back removal

- [ ] Run CPU/TSL construction and mocked dispatch tests:

```sh
node --test test/snow-deform-dispatch.test.js test/snow-deform-texture-binding.test.js tests/snowIceUpgrade.test.js
```

- [ ] Add isolated native fixture with actual GpuSnowDeformSim and deterministic
  brushes, control and constructor-only `pingPong: true` in separate runs (shared
  module textures/uniforms; never run two owners concurrently). Read back the
  published node's value, not always physical A. Compare complete RGBA16F fields
  after every odd/even step, empty idle, refill, window shifts, seam crossing,
  rebase, teleport and new owner. Confirm zero out-of-range/NaN values and no
  unexpected validation errors; record numerical tolerance before comparison.
- [x] World opt-in plumbing: `?snowDeformationPingPong=1` (WebGPU only).
- [ ] Verify
  both vertex displacement and fragment colour/roughness/normal/AO read the
  same latest field in main, shadow and reflection passes, including already
  compiled materials. Confirm no sampler increase, stale binding, missing
  draw or new visible shader compilation. Inspect actual binding/cache behaviour
  in r187 and device recovery, including asynchronous errors and reset.
- [ ] Run matching control/candidate native A/B only after correctness. Require
  actual one-versus-two dispatch counts, exact credit accounting, GPU duration
  and frame-tail measurements, same texture memory and no visual regression.
  Capture snow contact sequences and report the exact SHA/adapter/config/commands
  in the dated QA record. Native fixture and its exact invocation remain TODO.

## P4.2 — Tiled snow stencil

- [ ] Run `node --test test/snow-stencil-plan.test.js test/snow-deform-dispatch.test.js test/snow-deform-texture-binding.test.js`.
- [ ] Extend the pending P4.1 native fixture to all four arms: direct/copy,
  direct/ping-pong, tiled/copy, tiled/ping-pong. Require explicit evidence
  of actual tiled relaxation dispatch (not just requested flag), correct group
  count, unsupported-limit and out-of-halo fallback, direct brush-only steps,
  exact or predeclared format-derived RGBA tolerance on impulse/flat/edge fields,
  seam shifts, all wind directions, first publication, teleport and long decay.
  Verify shader uniformity and no out-of-bounds workgroup access. Measure
  complete step cost and native frame tails; the 62.5% source-load reduction
  is theoretical, not DRAM bandwidth. Fixture/commands still TODO; do not
  enable before native acceptance.

## P4.3a — Spatial brush binning

- [ ] Run `node --test test/snow-brush-bins.test.js test/snow-deform-texture-binding.test.js`.
- [ ] Extend the native snow fixture to compare binned/direct separately and
  with tiled/ping-pong; include zero/one/sixteen overlapping brushes, seam and
  bin boundaries, tiny/elongated/rotated brushes, queue order, wide/invalid
  fallback, planet-scale relative coordinates, shifts and empty relaxation.
  Verify packed uint indices, dynamic uniform updates, exact/predeclared
  RGBA16F tolerance and no shader or binding errors. Measure CPU bin building,
  uniform upload, logical iteration counts, GPU duration and frame tails.
- [ ] Keep all sparse variants disabled until native dirty-region parity passes.
  No arbitrary decay cutoff or dropped dirty cells. No default promotion.

## P4.3b — Stationary sparse brush dispatch

- [ ] Run `node --test test/snow-sparse-plan.test.js test/snow-brush-bins.test.js test/snow-deform-texture-binding.test.js test/snow-deform-dispatch.test.js`.
- [ ] Add sparse/copy candidate to native fixture against binned/copy and
  original control. Read back both A and B in the fixture after each step;
  require equality between buffers and parity against control after repeated
  odd/even localized, overlapping, disjoint, seam-crossing and large brushes,
  movement, rebase, relaxation, teleport, disable/re-enable and failure/retry.
  Verify actual group counts and identical dirty lists for step/copy. Confirm
  nonfinite/oversized fallback and no sparse ping-pong. Check asynchronous
  validation/device loss explicitly; synchronous exceptions are not sufficient.
- [ ] Measure matched stationary and moving brush workloads, CPU bin/list
  building, uploads, native GPU duration, memory and frame tails. Two passes
  remain; do not infer FPS from invocation counts. Native fixture and
  invocation still TODO. No sparse decay/relaxation or production promotion.

## P4.4a — Spindrift draw budget and wake correctness

- [ ] Run `node --test test/snow-wake-velocity.test.js test/snow-compute-field-budget.test.js`.
- [x] World opt-in plumbing: `?snowSpindriftBudget=1` (WebGPU only).
- [ ] Test `budgetedDraw: true` without
  promoting the default. Compare full/unbudgeted and factors 0, 0.25, 0.5, 1,
  budget pressure and recovery, cold snow arrival, calm/storm/clear transitions,
  ground preparation deferrals, player enter/exit, teleport and rebase.
  Verify count/visibility, finite positions and velocities, no stale wake,
  stable species/near-contact coverage, no objectionable popping. Include
  gpuSnow.simulatedParticles and gpuSnow.drawInstances, GPU step/render
  duration, overdraw and frame p95/p99. Full simulation remains unchanged;
  count reduction is render-only and may trade visible density for performance.
- [ ] Async compile pilot implemented; validate the P4.4b acceptance gates below.
  No native run without explicit permission; record tested SHA, settings,
  adapter, commands and evidence. Adaptive simulation count remains separate.

## P4.4b — Spindrift asynchronous compute preparation

- [ ] Run `node --test test/compute-preparation.test.js test/local-ground-texture-retention.test.js test/snow-compute-field-budget.test.js`
  and existing AsyncComputePipelines tests.
- [x] World opt-in plumbing: `?snowSpindriftAsyncPrepare=1` (WebGPU only).
- [ ] Test `asyncPrepare: true` with control, cold entry
  and explicit precompileCompute after ground readiness; verify no dispatch
  or draw while pending, exact first initialized particle state, no catch-up
  spike, no synchronous compile on first step, correct rejection behavior,
  and no repeated compilation or stale publication after device replacement.
- [ ] Exercise world replacement/disposal before and during pending compile,
  concurrent shared adapter users, ground patch publication while pending,
  resource/lease release, renderer teardown and device loss. Validate actual
  shader/pipeline errors, GPU memory, compilation latency and frame p95/p99;
  async completion is not proof of a hitch-free frame. Render pipeline
  warmup and predictive integration are still separate TODOs.

## P4.4c — Adaptive spindrift simulation prefix

- [ ] Run `node --test test/snow-particle-population.test.js test/snow-compute-field-budget.test.js test/compute-preparation.test.js`.
- [ ] Native fixture: control, render-only budget and adaptiveSimulation
  separately, then adaptive+async. Verify actual dynamic count and guard
  for partial groups, zero/one/nonmultiple/maximum counts, zero dispatch
  under zero budget, full demand recovery, repeated shrink/grow before
  next step, finite fresh particle state and no stale suffix after budget
  deferral, focus shift, terrain changes, rebase or biome reentry.
  Inspect first-step ground collisions and no draw before live publication.
  Include synchronous failure and async validation/device loss.
- [ ] Compare near-player wake coverage, species distribution, density and
  temporal transitions in calm/storm/clear, moving/teleport and pressure
  recovery. Measure actual step invocations, ground samples, GPU compute
  and draw duration, frame tails and memory on matched routes. No claim
  of visual parity for a reduced density candidate. Keep disabled until
  accepted; native fixture/commands still TODO.

## P5 prerequisite — Metadata-aware shared contact sampling

- [ ] Run `node --test test/ground-contact-sampling.test.js test/ground-deformation.test.js test/biome-surface-response.test.js`.
- [ ] Add isolated native shader fixture for metadataAware true vs control;
  compare CPU oracle for valid/stale neighbouring tags, negative coordinates,
  true seam, 255/0 tag wrap, clock rollover and mixed ages. Confirm correct
  terrain cell-to-canonical Z conversion, WebGPU and WebGL construction,
  no new sampler or binding limit regression and no derivative artifact.
- [ ] Compare beach, desert, bog and snow contact shading, grass and wake
  consumers separately. Measure full material cost, not just texture load
  counts. Native fixture and exact invocation TODO. Existing clock jumps,
  4096 m tag alias and material ownership remain open; do not promote.
- [ ] P5.1/P5.2 new GPU deformation fields remain blocked until P4 parity
  and lifecycle gates pass; P6 independent static analysis can proceed.

## P6.1a — Exact-descriptor shared ground snapshots

- [ ] Run `node --test test/ground-patch-cache.test.js test/local-ground-patch-sharing.test.js test/local-ground-texture-retention.test.js`.
- [ ] Compare default vs `?sharedGroundPatches=1` on matched walking and
  orbit routes, terrain edit, teleport, floating origin, world replacement,
  and constrained deferred preparation/publication. Confirm same R16F
  samples/base, correct independent corners, revision misses and no texture
  disposal regressions. Record localGroundCacheSavedSamples, CPU preparation
  time, upload bytes, cache memory and frame tails; no claim of GPU savings.
- [ ] Verify snow/sand and wetness keep distinct grids and cadences.
  Shared slope/hollow derivation and spatial revision invalidation remain
  separate profiling-driven tasks. No default promotion before acceptance.

## P6.1b — Revisioned static wetness terrain analysis

- [ ] Run `node --test test/revisioned-ground-analysis.test.js` and existing
  wetness field/model tests with repository dependencies.
- [ ] Native A/B default vs `?wetnessStaticAnalysis=1`: read back both
  static gradient/hollow and final RGBA8 output on flat, sloped, hollow,
  steep, asymmetric and edge terrain. Verify orientation, signed channels,
  float render target support, and declare output tolerance (start at
  one RGBA8 LSB). Include terrain edits, rebase, moving patch, dry/wet
  transitions, sun/clock redraw, deferred publication, renderer state
  restoration, async GPU validation and device loss. No promotion on
  mismatch. Native fixture and exact invocation TODO.
- [ ] Measure static pass GPU and CPU cost, dynamic draws, number of
  dynamic redraws per ground revision, memory and cold pipeline cost;
  compare total GPU time and frame p95/p99, including one-draw-per-revision
  cases. No extra pass during inactive dry frames. Keep snow/sand separate
  until their own compatible stencil/precision candidate is justified.

## P6.1c — Revisioned static snow/sand analysis

- [ ] Run `node --test test/revisioned-ground-analysis.test.js` and existing
  snow and sand field tests with repository dependencies.
- [ ] Native A/B default vs `?snowSandStaticAnalysis=1`, separately and
  together with wetness static analysis. Compare full RGBA16F outputs and
  intermediate signed gradient/hollow on asymmetric slopes, flat,
  crest, hollow, clamp edges, large canonical coordinates and rebase.
  Verify exact output grid and render-target Y orientation, snow-only,
  sand-only, simultaneous cover, drift, thaw, dry skip, terrain revision,
  world replacement, renderer/device loss and deferred draw. Declare
  output tolerances before acceptance; no fixture execution yet.
- [ ] Measure snowSandStaticAnalysisBuilds, dynamic redraws/revision, extra
  pass time, texture memory at each resolution, cold shader time and
  p95/p99 including fast motion. No default promotion or merged wetness
  outputs until evidence demonstrates benefit.

## P6.2a — Input-aware dynamic weather redraws

- [ ] Run `node --test test/wetness-redraw-policy.test.js test/wetness-field.test.js`
  and existing snow/sand, local ground and environmental scheduler tests.
- [ ] Native A/B default vs `?weatherInputAware=1`, alone and with P6.1
  candidates. Compare RGBA8 wetness under stationary saturated rain,
  equal clocks below puddle threshold, active puddles, slow/fast clock
  divergence, tiny final dry transition, forced QA refresh, terrain
  changes and moving sun. Verify final dry output and first wet recovery.
- [ ] Exercise partial ground preparation canceled by inactive weather,
  repeated reactivation, rebase, teleport, world replacement and deferred
  publication. Preserve clocks, last valid textures and material masks;
  inspect no stale job publication, no new work on inactive frames.
- [ ] Measure actual dynamic draws, wetnessInputAwareSkippedRequests,
  localGroundCanceledPreparations, CPU/GPU timings and frame tails.
  Request counter is not a render count. Native commands/fixture and
  output tolerances remain TODO. Keep disabled until accepted.

## P7.1a — Cloud noise coordinate-space cache

- [ ] Run `node --test test/cloud-noise-cache-policy.test.js` and existing
  cloud shadow, atmosphere motion and meadow material tests.
- [ ] Native A/B default vs `?cloudNoiseCache=1` on meadow blade/card.
  Validate R16F renderability/filterability, exact Y orientation and
  interpolation error vs procedural cloudFbm2 at pixel centres and
  off-grid, signed/wrapped coordinates, low/overhead sun, variable wind
  and time, sharpness/density, lightning, frozen QA clock, rebases,
  teleports, window edge and recenter. Inspect coherence with terrain,
  trees and sky, no sampler/binding overflow, no double shadow.
- [ ] Test disabled cloud shadows, non-WebGPU fallback, cold boot, sky
  replacement and renderer teardown, synchronous/async errors and
  device loss. Validate actual build count (cloudNoiseCacheBuilds),
  extra pass cost, meadow shader GPU cost and total p95/p99 in dense
  meadow, forest, settlement and rapid travel. Native fixture and
  invocation TODO. No expansion to terrain/tree or default promotion
  without positive matched native evidence and layout review.

## P8.1a — Sampled compute timing coverage

- [ ] Run `node --test test/compute-timestamp-capture.test.js test/gpu-compute-profiler.test.js test/gpu-pass-feedback.test.js`.
- [ ] Native perf QA with existing GPU timings enabled and
  `gpuComputeTimings=1` in the page query. Confirm group UIDs, render then
  compute resolution, coverage counts, ms units, named snow and existing
  cull/ocean groups, incomplete and empty totals, no double counting or
  frame await; exact harness invocation and native fixture TODO.
- [ ] Test unsupported timestamps, repeated IDs/pool exhaustion, swallowed
  query-map failure, reset, device loss, path switch, frame error and
  disposal. Compare timestamp-on/off pacing and overhead; verify old
  render-only reports and admission remain unchanged. No promotion to
  feedback/quality control until measured valid representative coverage.

## P8.1b — Compute workload attribution and explicit untracked work

- [x] Isolated Node workload attribution and timestamp capture tests: 9/9
  passed at 4eb09af, exact source and test blob hashes verified.
  Command: `node --test test/compute-workload-attribution.test.js test/compute-timestamp-capture.test.js`.
- [ ] Run the full repository integration suite including `test/gpu-compute-profiler.test.js`.
- [ ] On native GPU, verify named FFT (grouped/fused/workgroup), snow
  step/copy and particle, ripple, swash and mixed impostor submissions.
  Confirm family aggregation matches actual group timestamps, unknown
  families and incomplete samples are not interpreted as zero.
- [ ] Enable Hi-Z occlusion and confirm untracked submissions/pass counts
  appear separately from measured Renderer.compute groups. Confirm CPU
  backend begin-to-finish interval, direct upload/copy counters, render
  timings and compute timings are reported distinctly. Do not equate
  their sum to GPU wall time. Compare timestamp-off frame pacing.
- [ ] Native GPU validation remains required before using compute timings
  in adaptive admission. No runtime quality or scheduler changes yet.

## P8.2a — Deadline ownership and inactive requests

- [x] Isolated `node --test test/environment-deadline-hygiene.test.js test/environmental-pass-scheduler.test.js`:
  9/9 passed on Node v22.16.0 at d3d8717; all five source/dependency/test
  blob hashes matched main.
- [ ] Run dependency-backed `test/gpu-compute-budget.test.js` and full suite.
- [ ] Native mixed weather/world/location transitions with compute admission
  enabled, and render scheduler control vs `?environmentDeadlineHygiene=1`.
  Verify urgent first publication, contacts, window changes and deadlines;
  inactive or clean requests must not force stale work on return.
  Compare frame tails, per-kind deferral/overflow and visible field age.
- [ ] P8.2b measured adaptive quality remains gated on P8.1 acceptance;
  no threshold calibration or automatic reductions introduced here.

## P8.2b — Offline adaptive workload advice

- [x] Isolated `node --test test/environmental-gpu-advice.test.js`:
  7/7 passed on Node v22.16.0; replay CLI syntax checked.
- [ ] Run replay with dependencies and a real P8.1 accepted QA report:
  `node scripts/replay-environment-gpu-advice.mjs tmp/perf-qa-latest.json path/to/policy.yaml`.
  Record settings, source SHA/adapter/scenario and transition trace.
  Example YAML deliberately has no active eligibility or thresholds.
- [ ] Test CPU-only load, GPU-only pressure, frame cap, missing/duplicate/
  stale timestamps, unknown/mixed/direct work, generation/scope changes
  and protection changes. Validate no false workload advice; a lower
  frame rate alone is not evidence.
- [ ] Calibrate per-family thresholds and visual age limits using native
  evidence. Define actual optional work and near-player protection.
  Ocean retains separate acceptance gates. Render-domain adaptation
  and runtime actuator integration remain TODO; do not enable anything
  based on offline recommendation traces.

## P9.1a — Matrix-free ambient instancing

- [x] Isolated `node --test test/analytic-particle-mesh.test.js`:
  4/4 passed on Node v22.16.0, exact helper/test blobs.
- [ ] Run `node --test test/analytic-particle-mesh-three.test.js` and
  existing ambient/particle budget tests with dependencies.
- [ ] Native A/B default vs `?ambientMatrixFree=1` with ambient effects
  enabled: compare instance IDs, geometry, material variants, positions,
  alpha and silhouettes in fixed-clock identical scenes across biomes.
  Include quality-tier changes, zero budget and recovery, camera motion,
  rebase, preparation deferral, teardown/recovery, and WebGL fallback.
  Verify transient pass exclusion and no changes to spell VFX or
  GPU spindrift. Native fixture and invocation TODO.
- [ ] Measure allocation and upload bytes, cold creation/compilation,
  GPU draw/overdraw and p95/p99; inspect actual matrix resource removal.
  Keep default off until accepted. P4 spindrift and any subsequent
  stateful particle expansion remain separately gated.

## P9.1b — Particle workload telemetry

- [x] Isolated `node --test test/particle-work-telemetry.test.js`:
  4/4 passed on Node v22.16.0.
- [ ] Run repository particle budget, ambient, weather and spell VFX
  integration tests. Confirm no change to simulation, sorting or alpha.
- [ ] Native matched captures with/without `?particleTelemetry=1`,
  including `ambientMatrixFree=1` independently. Inspect particleWork.*
  frame deltas and totals: offered prefixes, authored requests, VFX
  simulation/sort/pack CPU times and logical upload bytes. Cross-check
  actual draw and upload instrumentation; counters are update-side
  observations, not GPU timings or actual transfer bytes.
- [ ] Add representative rain, snow, dust, forest and mixed VFX routes;
  compare GPU overdraw, render costs and overhead before choosing P9.2
  candidates. Existing GPU snow and spray counters remain independent.
  Waterfall, extras, decals and water blobs are not covered by this tranche.

## P9.2a — Conservative disc billboard candidate

- [x] Isolated `node --test test/disc-billboard-geometry.test.js test/analytic-particle-mesh.test.js`: 8/8 passed on Node v22.16.0; exact four blob hashes matched 6fdce30c.
- [ ] Run `node --test test/analytic-particle-mesh-three.test.js` with repository dependencies; disc integration case added but not executed.
- [ ] Native fixed-clock A/B using `?ambientDiscBillboards=1` vs default,
  with matrix-free off and on independently. Use identical map, seed, camera,
  quality, weather, warmup and backend. Include soft, glint, firefly, fluff,
  close/large and distant/subpixel coverage, additive and normal blending,
  orbit/walking, rebase, budget recovery, cold draw and teardown. Check
  identical visible coverage and UVs, no seams or clipping, untouched puffs,
  streaks, shafts and spell VFX; WebGL must remain control. Check field
  discBillboard and trianglesPerInstance diagnostics.
- [ ] Compare native GPU render cost, p95/p99, pipeline misses and actual
  fragment/vertex workload if supported. Theoretical local area reduction
  is 16.82%; vertex count doubles and triangles triple. Do not equate area
  with measured overdraw or promote if vertex cost offsets the gain.
  TODO: add matched disc-heavy native fixture and queue its exact invocation
  after P9.1 native pilot and user approval; no headed run yet.

## P9.2b — Shared spell particle lighting candidate

- [x] Isolated `node --test test/particle-lighting-blend.test.js`: 3/3 passed
  on Node v22.16.0 (scalar stand-in, not TSL or GPU execution).
- [ ] Run `node --test test/fire-effects-shaders.test.js` with repository
  dependencies; generate both WGSL variants, inspect texture count, varying
  limits, and generated lighting work. Check existing spell/particle tests.
- [ ] Native fixed-clock A/B default vs `?vfxSharedLighting=1`; record VFX
  stats.sharedParticleLighting, same recipe/seed/camera/quality/time and
  backend, smoke/fire, additive sparks, mixed solids/volume, empty and full
  virtual light pool, facing extremes, HDR and bloom, overlap and day/night.
  Compare images within agreed floating-point tolerance and inspect no
  alpha/ordering or gameplay changes; exercise cold precompile and first cast.
- [ ] Compare actual GPU particle render cost, generated WGSL, frame p95/p99,
  precompile misses and shader size. Four source-level loop evaluations
  removed is not a GPU speedup claim. Keep default off pending evidence.
  TODO: queue exact matched capture commands when native pilot passes and
  user explicitly authorizes GPU runs. No new noise or discard variant yet.

## P9.2c — Conditional world-noise sampling candidate

- [x] Isolated `node --test test/particle-noise-work.test.js`: 3/3 passed on
  Node v22.16.0; verifies packed flag counters, rejection, sorting, additive
  stream and telemetry-off parity, empty update. Sampler helper syntax checked.
- [ ] Run `node --test test/fire-effects-shaders.test.js test/vfx-simulation.test.js`
  with repo dependencies. Inspect generated WGSL control flow: derivatives
  precede divergent If, both array samples use textureSampleGrad inside the
  branch, atlas derivatives stay valid after reconvergence. Verify WebGL
  fallback compilation and behavior if the option is explicitly requested.
- [ ] Native fixed-clock A/B ?vfxConditionalNoise=1 vs control, then independent
  2x2 matrix with ?vfxSharedLighting=1. Use ?particleTelemetry=1 to compare
  particleWork.vfx.billowInstances/nonBillowInstances. Match near/far mixed
  sprites, fire/smoke lifetimes, mip levels, high/low screen coverage, pure
  additive sparks, HDR/bloom, overlap and first cast/precompile. Verify no
  unexpected mip/edge seams, compile errors, missing effects or alpha changes.
- [ ] Record GPU time, frame p95/p99, shader size and pipeline misses; compare
  pure non-billow, pure billow and mixed cases for branch cost. Counts are
  packed instances, not actual rasterized fragments or saved fetches. Keep
  disabled pending native evidence. TODO: queue matched capture invocation
  after native pilot acceptance and explicit GPU permission.

## P9.2d — Subpixel ambient particle LOD candidate

- [x] Isolated `node --test test/ambient-screen-lod.test.js`: 5/5 passed on
  Node v22.16.0, scalar node stand-in; config, eligibility, projection,
  monotonic fade and invalid/near-zero clip/viewport fallback verified.
- [ ] Run `node --test test/ambient-screen-lod-three.test.js` with repository
  dependencies; inspect generated WGSL and viewport uniform updates.
- [ ] Native fixed-clock A/B ?ambientScreenLod=1 vs control; verify pollen
  and spores only, projected size and stable count, viewport size and
  render-scale changes, perspective and orthographic cameras, camera zoom,
  rebase/teleport, near/far and budget recovery, mixed biomes. Include
  independently toggled disc geometry and matrix-free variants. Inspect
  subpixel shimmer, density loss, sudden disappearance, HDR highlights,
  and native pipeline first use. Check per-field screenLod state.
- [ ] Measure GPU render times, fragment workload if available, vertex
  overhead and frame p95/p99; no inferred savings from unchanged instance
  counters. Keep default off if visually inferior or not faster.
  TODO: queue exact matched native capture invocation after P9.1 gate
  and explicit approval; no native run yet.

## P10.1a — Terrain bake source-capture audit

- [x] Isolated `node --test test/terrain-material-water-halo-copy.test.js`:
  5/5 passed on Node v22.16.0. Byte parity including signed coordinates,
  large halo, missing page, fresh edits, and 5,184-to-9 copy lookups.
- [ ] Run `node --test test/terrain-material-bake-runtime-halo.test.js test/terrain-material-bake-water-halo.test.js test/terrain-material-bake-cpu.test.js`
  with repo dependencies. Confirm exact-cache hit skips capture, halo
  residency deferral, byte parity, edits and seam behavior.
- [ ] Matched native chunk-cross and edited-world/coastal routes, control
  vs ?terrainChunkWaterHalo=1. Record terrainMaterialBakeChunkWaterHalo,
  terrainMaterialBakeSourceCaptureAttempts/Deferred/CpuMs and nested
  terrainMaterialBakeWaterHaloCpuMs; normalize by attempts and compare
  matching workload. Compare worker/CPU bake duration and GPU upload
  counts/bytes separately from render submission/GPU render timings.
- [ ] Verify deterministic pages, shared seams, negative chunks, map edits,
  cold/warm cache, streaming, missing neighbors and fallback. Keep candidate
  off until acceptance; no GPU filter justified by these source counts.
  TODO: queue exact matched invocation after core native gates and explicit
  user approval. P10.2+ remain research-only until measured need.

## P10.1b — Padded source neighbour resolution candidate

- [x] Isolated `node --test test/terrain-bake-neighbor-resolver.test.js`:
  5/5 passed on Node v22.16.0; all 256 neighbour masks, tiny chunks,
  missing-page and next-capture freshness, 1,064-to-8 lookup counts.
- [ ] Run `node --test test/terrain-material-bake-source-pad.test.js test/terrain-material-bake-runtime-halo.test.js test/terrain-material-bake-cpu.test.js test/terrain-material-bake-water-halo.test.js`
  with repo dependencies. Check all packed channels and float height bytes,
  optional-channel fallback, negative coordinates, border seams and edits.
- [ ] Matched native chunk-cross and edited-world captures: control,
  ?terrainMemoizePadNeighbors=1, ?terrainChunkWaterHalo=1, both enabled.
  Record variant counters, source-capture attempts/deferred/CPU ms and nested
  water-halo CPU ms, worker bake, GPU upload, frame p95/p99 and visual parity.
  Normalize by matching demand and cache behavior. Keep defaults off until
  evidence. TODO: queue exact invocation after core native gates and explicit
  user approval. No new GPU filtering, erosion or other P10 work promoted.

## P10.1c — Oversampled terrain shape reuse candidate

- [x] Isolated `node --test test/terrain-bake-shape-reuse.test.js`: 4/4
  passed on Node v22.16.0; 24 chunk/resolution combinations with identical
  synthetic intermediate/packed buffers, exact operation counts and row
  boundary guards. Not a complete bake test.
- [ ] Run `node --test test/terrain-material-bake-cpu.test.js test/terrain-material-bake-runtime-halo.test.js`
  with repo dependencies. Confirm all seven channels byte-identical at all
  quality tiers, yields, edge parity, worker/fallback request behavior,
  cache hits and invalidation. Exercise worker transport with option on.
- [ ] Native matched high-tier route control vs ?terrainReuseCellShape=1,
  record terrainMaterialBakeReuseCellShape, terrainMaterialBakeShapeEvaluations,
  terrainMaterialBakeShapeReusedTexels, existing worker/CPU bake duration,
  upload counts and frame p95/p99. Low/balanced should report no reuse.
  Compare equal cache misses; isolate other candidate switches. Confirm
  edited-world, snow/water borders and near/far visual parity. TODO: queue
  exact invocation after core native gates and explicit approval. Keep
  candidate off; no measured CPU or GPU gain claimed.

## P10.1d/e — Compact bake snapshots and water distance

- [x] Three isolated JS checks of exact helper source: mixed/uniform distance
  parity, padded central extraction and payload accounting; separate capture
  check using real padding logic found 94,724 bytes removed at 64 cells.
- [ ] Run `node --test test/terrain-bake-water-distance.test.js test/terrain-material-bake-cpu.test.js test/terrain-material-bake-runtime-halo.test.js test/terrain-bake-lab-cache.test.js`
  with repo dependencies. Verify seven-channel parity, snapshot ownership,
  worker fallback/retry, exact resident hits and cold persistent cache arms.
- [ ] Native matched dry, flooded and coastal routes with ?terrainCompactBakeSource=1
  and ?terrainSkipUniformWaterDistance=1 separately and combined. Record
  terrainMaterialBakeSourceCaptureBytes, terrainMaterialBakeWaterDistanceSkippedCells,
  capture/worker time, upload counts, frame p95/p99, memory and edited seams.
  No transfer-list change; do not mistake logical bytes for peak heap.
  TODO: queue exact invocation after core gates and explicit approval.

## P10.2–P10.4 — Conditional follow-up acceptance

- [ ] AO: use existing measuredGpuAdmission and atmosphericPassAdmission
  with native world, location, cinematic and volumetric fixtures. Inspect
  atmosphericAdmission.{world,location,godRays}.aoScale/aoSamples and
  gpuAdmission.ao.ms; check disabled and inactive pipeline gauges, camera
  switch, resize, history, visual contact and FPS. No new filter promoted.
- [x] NPC isolated exact-source JS checks: 5/5 passed, phase conservation,
  cadence, near approach, crossfade and eligible/protected records.
- [ ] Run `node --test test/resident-animation-clock.test.js` with checkout;
  add/run native dense settlement route control vs ?residentFarAnimationLod=1
  with ?residentAnimationTelemetry=1. Compare mixer CPU time/updates,
  residentAnimationEligible/HeldFrames, frame p95/p99, pose/cast shadows,
  walking, fade, near approach, teleport, floating origin, named interactions
  and manifest unload. Do not claim GPU culling or visual parity yet.
- [x] Drainage exact-source JS regression: 12 fixtures plus direct old-source
  parity; unchanged heights, receiver/order/area/slope and pins.
- [ ] Run `node --test test/drainage-workspace.test.js test/mountain-hydrology.test.js test/mountain-morphology-system.test.js`
  with repo dependencies. Offline Alpine lab control/candidate with
  reuseDrainageWorkspace true: compare all output bytes, memory/time and
  deterministic seams, rivers, lakes, roads, settlements; no canonical
  runtime flag. GPU erosion remains conditional on measured art/perf need.
- [ ] TODO: queue exact native invocations after core gates and user approval;
  do not start native/long work merely because candidates exist.

### December 13 follow-up CPU bake verification

At source revision `e41fe087ba0b6c8b3455352c9707bd1313486c92`,
all 10 tests from `test/terrain-material-bake-cpu.test.js` passed in an
isolated V8 source runner. The runner fetched the exact committed CPU
baker and its pure JS dependencies; it extracted the two EnvironmentalField
constant declarations and substituted Node's test/assert harness with
equivalent local assertions (including raw typed-array byte comparison).
This verified all seven material channels for the high-tier shape reuse
and compact-source/uniform-water candidate fixtures, deterministic output,
original border curvature and shared-edge fixtures, snapshot ownership,
material-aware far colour and configured channel size. This is stronger
than synthetic intermediate-only parity but is not a full Node repository
test run, worker transport check, native GPU run or measured speedup.
The compact-source fixture's logical payload was 201,624 -> 106,900 bytes
for 64-cell chunks with all optional arrays, excluding halo/canopy.
P10.2 shared-memory AO and GPU crowd/erosion algorithms remain deferred:
no native evidence justifies new passes or simulation changes.

## Cross-phase review: world switch and compute lifecycle regressions

- [x] World opt-ins (WebGPU only, exact =1): impostorWorkgroupCompaction,
  snowDeformationPingPong, snowDeformationTiledStencil,
  snowDeformationBinnedBrushes, snowDeformationSparseTiles,
  snowSpindriftBudget, snowSpindriftAsyncPrepare, snowSpindriftAdaptiveSimulation.
  Sparse + ping-pong intentionally resolves to no sparse dispatch; adaptive
  population implies budgeted draw. Verify actual path, not URL alone.
- [x] Isolated exact-source JS checks: 12 passed including original snow
  dispatch tests, lost/uninitialized/replaced renderer, unexpected Promise,
  and independent opt-in selection. Node test/assert and URL parsing were
  substituted locally; no GPU or Three integration run.
- [ ] Run `node --test test/snow-deform-dispatch.test.js test/synchronous-compute-submission.test.js test/environmental-qa-flags.test.js test/snow-compute-field-budget.test.js test/compute-preparation.test.js test/tree-impostor-empty-batch.test.js`.
- [ ] Native check snowDeform.dispatches/directSteps/tiledSteps/sparseSteps,
  snowDeform.pingPong/binned and treeImpostorWorkgroupCullsOffered; ensure
  nonzero intended variant and native correctness before timing. Spindrift
  actual preparation state, live/target/draw count must match selected arm.
  Exercise device loss/recovery, first activation, failure and world teardown.

## Consolidated preflight and execution order

Use [ordered environmental acceptance queue](shared-gpu-environment-run-queue-2026-12-18.md).
The new `npm run qa:environment:cpu` command covers all 60 distinct test
files named in this TODO; all paths were verified in the reviewed Git tree.
The script does not invoke browsers. It has not been run with the complete
checkout/dependencies here. Existing phase gates and general queue rules
remain binding. No native captures were executed or accepted.
