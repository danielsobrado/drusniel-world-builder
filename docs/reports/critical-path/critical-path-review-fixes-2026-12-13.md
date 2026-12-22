# Critical-path review: AAA quality and frame pacing (2026-12-13)

## Scope and evidence

Baseline: `df70c3b9919a0275983c47364f43917d7d71ffc3`.
Reviewed candidate (code and tests): `e84cde0d68b8f6124c3a2be6dd84cec1802a84c5`.

This is a first targeted source-review tranche, not a complete engine audit. Existing subsystem ownership, Azgaar IDs, renderer revision, quality defaults and experimental feature gates remain unchanged. No dependencies or GitHub Actions added.

## Implemented

| Area | Source | Change |
| --- | --- | --- |
| Placement | PreparedPlacementStore | Reuse last-page distance fields; invalidate memo on eviction, replacement or base terrain change. |
| Readiness | WorldReadiness | Scenery errors are explicit blockers even when queues are empty. |
| Entry | PlayerEntryTransition | Validate warm spawns, prevent false ready state, reject stale loading actions, preserve replacement teleport orientation and wait for camera-cut handoff before sweeping. |
| Loading | LoadingTracker | Restore correct active step after regression and suppress unchanged progress publications. |
| Streaming | StreamingPublicationScheduler | Cancel stale tasks; preserve reentrant same-key replacements; skip removed lanes. |
| Minimap | minimapRelief, MinimapRaster | Direct RGB writes, reusable shading parameters and base terrain revision invalidation. |

Regression tests added or extended in tests/playerEntryTransition.test.js, tests/loadingTracker.test.js, tests/movementPrepared.test.js, tests/streamingSchedulerGaps.test.js, tests/minimapRelief.test.js, test/minimap-raster-preparation.test.js and test/world-partition-destination-readiness.test.js.

## Validation performed

48 isolated synchronous JavaScript checks passed: 15 entry, 13 loading-model, 10 publication scheduler, 3 relief, 2 raster, 3 destination/readiness, 1 placement fixture, 1 baseline parity comparison. These used source fetched from GitHub with module imports injected and minimal fixtures where required, not the native Node repository test runner. The parity comparison covered 36,864 deterministic pixels across land, water, slopes and contour heights; all RGB channels matched the baseline exactly, and the alpha channel was untouched. The placement fixture confirmed 100 consecutive reads without increasing the cache clock, plus eviction and base revision invalidation. No runtime frame-rate improvement is claimed from those checks.

Full checkout, package installation, native Node tests, lint, build and hardware/browser acceptance were unavailable. The isolated test harness is not a substitute for them.

## TODO: CPU and integration acceptance

On a normal checkout of main with project dependencies:

```sh
node --test tests/playerEntryTransition.test.js tests/loadingTracker.test.js tests/movementPrepared.test.js tests/streamingSchedulerGaps.test.js tests/minimapRelief.test.js test/minimap-raster-preparation.test.js test/world-partition-destination-readiness.test.js
npm run lint
npm test
npm run build
```

Record exact SHA, Node version, failures and command exit codes. Do not mark the tranche fully accepted before these checks pass. Use existing project rules for changes.

## TODO: Native GPU acceptance

Follow [performance QA](../../guides/qa/perf-qa-2026-12-22.md) and [existing long-run queue](../../queue/long-run-queue-2026-12-22.md). Only run headed or timed tests after explicit PC availability confirmation. This document supplements, rather than replaces, the queue. Do not enable pending ocean or environmental candidates to benchmark unrelated work.

Start the dev server using `npm run dev`. Use the same native WebGPU adapter, browser, resolution, quality profile, world, seed, camera path and warmup on baseline and candidate. The WSL setup should use the existing Windows harness as documented. A/B/B/A order is preferable to a single pair.

Suggested grassland route, from the existing critical-path review:

```sh
npm run qa:perf -- --headed --qa chunk-cross --x -1869 --z -4003 --yaw 142.55359 --pitch -4.58366 --warmup 8 --duration 20 --settle --gpuTimings 1
```

Also cover settlement approach, camera-turn/revisit, dense vegetation, player entry, rapid teleport supersession, cold/warm map load, minimap recenter and base-map replacement. Use the existing visual QA workflow for matched captures. Inspect actual visuals for popping, missing collision, lighting, silhouette, material transitions and temporal instability. Report p50/p95/p99/max frame time, hitch counts and duration, CPU and GPU timings, draw calls, queue depth, readiness, allocations/GC, cache activity, upload traffic, pipeline misses and memory trends. Report unavailable counters explicitly. Do not compare focus-lost runs as authoritative timings.

Existing acceptance gates remain in force. Proposed longer-term quality targets (not measured or adopted as defaults): p95 <= 16.67 ms for the 60 FPS reference profile, p99 <= 33.3 ms, zero synchronous gameplay pipeline misses, no reproducible severe stalls and visual rubric >= 8/10 per approved scene. Maintain existing collision and scenery-recovery gates. No visual degradation to meet a timing number without explicit tradeoff review.

## Next review priorities

| Priority | Investigation | Engine technique / acceptance |
| --- | --- | --- |
| P0 | Frame spike attribution | Instrument and rank the worst frames by CPU phases, worker/commit pressure, shader creation, GC and GPU passes. Fix demonstrated critical-path causes before optional features. |
| P0 | Shader precache | Audit existing StreamedDrawPreparation and pipeline-precache coverage; make first visible draw asynchronous-ready, avoid synchronously compiling variants after entering gameplay. |
| P0 | Streaming scheduling | Audit speculative worker heap churn, cancellation lifetime, upload admission, fairness and old-resource retention on reversal. Reuse existing budgets and scheduler; verify bounded work per frame. |
| P1 | Terrain draw submission | Investigate material/profile-compatible batching and texture arrays only if fresh profiling reproduces submission cost. Preserve terrain seams, culling granularity, material and biome fidelity. |
| P1 | Minimap raster | Investigate scroll/dirty-strip reuse for grid-aligned shifts, preserving exact relief sampling and atomically published coordinates. No interpolation drift. |
| P1 | Shadows/reflections | Profile per-pass costs, stable cascades, update frequency, cached static contributions, reflection resolution and camera invalidation. Preserve contact shadows, lighting and motion stability. |
| P1 | Vegetation and HLOD | Audit existing instancing, visibility compaction, impostors and HLOD transitions. Use screen-space error and hysteresis rather than blunt distance reductions. Validate coverage and silhouettes. |
| P1 | Environment | Use existing ocean, particle, snow and wind acceptance queues; test pending candidates individually, including overdraw, bandwidth and compute dispatch costs. |
| P2 | Adaptive quality | Evaluate resolution scaling only for verified GPU pressure, with hysteresis and temporal stability; keep independent from streaming CPU pressure. |
| P2 | Art direction | Review biome scale, terrain transitions, material variation, atmospheric depth, architecture, interior lighting and foliage. Match before/after views at the same camera and settings. |

Reference engine techniques: Unreal Engine PSO precaching, World Partition HLOD, temporal super resolution, dynamic resolution; Unity SRP batching. Apply principles to the current Three.js/WebGPU architecture rather than introducing competing owners or porting systems wholesale. Measure each change independently and retain rollback controls for risky GPU variants.

## Historical evidence (not measurements of this candidate)

The December 2 [critical-path review](critical-path-performance-review-2026-12-02.md) identified frequent consecutive placement-page reads and distance-field traffic, and terrain submission overhead. The earlier capture data is useful for ranking investigations but does not establish current FPS or hitch counts. In particular, timings from focus-lost diagnostic runs must not be used as performance acceptance.

The ultimate acceptance is both visual and temporal: stable, coherent, high-quality frames during actual gameplay, not just attractive stationary captures or a high average FPS.
