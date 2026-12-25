# Critical-path review, tranche 2 — 2026-12-14

Continuation of [tranche 1](critical-path-review-fixes-2026-12-13.md).

Baseline: `0e2d9d54ed386a074c4ef1c1ef37075b1a2ee9f3`.
Candidate (code and tests): `515e3c9aaeff6007c7c092aca3a50cde669e238d`.

## Changes

- **World Partition scheduling:** skip heap rebuilds when cell priorities have not changed. Under speculative-worker backpressure, preserve the heap and scan for stale generations without popping/reinserting valid jobs. Preserve deferred GPU upload deduplication keys until a task runs or is removed. Clear invalidates dispatched-but-not-started work and aborts available active worker controllers; actual workers remain counted until their promises settle.
- **Frame budget:** resetting timing history invalidates outstanding CPU and upload reservations, preventing stale callbacks from subtracting time or bytes from the new frame.
- **Draw preparation:** rejected async pipelines are logged and counted as failures, not successful preparation or speculative warmup. Existing explicit material-bypass policy remains; failed alternate geometry is not promoted. This distinguishes preparation from fallback, not a guarantee of correct driver output.
- **Deferred warmup:** candidate visits, including obsolete candidates and non-lease registrations, are bounded by the existing available lease count per update. A cursor avoids repeated array shifts and clears consumed mesh references.
- **Minimap:** exact overlapping shaded pixels are copied row-wise when the sample grid aligns, scale/spacing match and canonical terrain is unchanged. The relief halo makes overlap valid even at old viewport borders. Unaligned moves, zoom, large cuts and terrain revisions use full shading. Sample-map maintenance and object overlays remain unchanged. The last completed terrain bitmap is retained, adding up to one RGBA bitmap (144 KiB at 192 x 192). A cancelled redraw does not replace the completed bitmap.
- **QA:** visual settling reports include async pipeline rejections, failed draws and minimap shaded/reused pixel counts.

No quality defaults, dependencies, Azgaar IDs, GPU candidate flags or GitHub Actions changed.

## Isolated validation

18 distinct synchronous/asynchronous checks passed against retrieved source, with imports supplied in an isolated JavaScript harness and minimal fixtures where required:
- 7 scheduler/reservation tests;
- 5 draw preparation and deferred warmup tests;
- 1 existing warmup test;
- 3 new minimap overlap tests;
- 2 existing minimap raster tests.

15 of those are new committed regression tests. Repeated execution of four draw preparation tests is counted only once. The deliberately rejected pipeline produced the expected warning.

### Deterministic work-count comparison

| Fixture | Baseline | Candidate |
| --- | ---: | ---: |
| 24 valid speculative jobs, paused for 60 dispatches: heap pops | 1,440 | 0 |
| Same fixture: heap pushes | 1,440 | 0 |
| Same fixture: queued jobs retained | 24 | 24 |
| 32 x 32 raster, 48-cell extent, aligned shift of 4 pixels horizontally and 6 vertically: shaded pixels | 1,024 | 296 |

The scheduler comparison executed both retrieved baseline and candidate implementations. The raster comparison uses a fresh full render as the control; all RGBA bytes matched. Both directions, no movement, unaligned recentering, zoom, large teleport, edit, base revision and cancellation were covered. 728 of 1,024 pixels were reused (71.1% fewer shading operations). These are operation counts, not frame-time or end-to-end rendering speed claims. The scheduler still performs linear stale-generation checks under backpressure; minimap sample-cache maintenance still visits the full grid.

## TODO: CPU integration

Run from a normal checkout with project dependencies:
```sh
node --test test/critical-path-scheduler-regressions.test.js test/critical-path-draw-preparation-regressions.test.js test/minimap-raster-overlap.test.js test/minimap-raster-preparation.test.js test/world-partition-core.test.js tests/pipelinePrecacheDiagnostics.test.js tests/streamingSchedulerGaps.test.js
npm run lint
npm test
npm run build
```

The native Node suite, lint, build and hardware/browser runs were unavailable here. Isolated checks are not equivalent to those commands.

## TODO: native acceptance

Follow [performance QA](../../guides/qa/perf-qa-2026-12-22.md), [existing long-run queue](../../queue/long-run-queue-2026-12-25.md) and [pipeline precache](../../guides/rendering/pipeline-precache-2026-12-25.md). Do not run headed or timed captures until the PC is explicitly available. Compare the pinned baseline/candidate on matched native WebGPU routes, preserving map, seed, camera path, quality, warmup and backend.

- Compare chunk-cross, dense forest, settlement approach and camera reversal/revisit, including backpressure and warmup. Collect p95/p99/max, hitch distribution, CPU phase, upload budgets, preparation backlog and pipeline misses.
- Confirm timing resets during tab visibility changes and camera cuts never yield negative reserved CPU/bytes or expose missing collision.
- Confirm `streamedDrawAsyncPipelineRejections` and `streamedDrawAsyncFailedDraws` are zero for accepted gameplay. Any bypass is not proof of successful compilation. Shared-pipeline failure attribution and driver errors handled internally by Three remain separate investigation items.
- Inspect minimap raster/marker alignment and measure `minimapPixelsShaded` versus `minimapPixelsReused`. Compare CPU duration and memory, not just reuse count.
- Keep existing GPU acceptance queues and feature flags unchanged; independently validate candidates before promotion.

## Next review

Prioritize terrain material-compatible batching, first-visible shadow/reflection pipeline coverage, allocation/upload hotspots and measured shadow/reflection pass cost. Avoid expanding the renderer or reducing visual quality without evidence. The first two tranches address specific code paths, not a completed full engine audit.
