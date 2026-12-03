# Performance backlog — December 3, 2026

## Code changes

- Terrain workers reject superseded configuration results before further generation or publication after asynchronous waits. Settlement telemetry is revision-scoped; retired message ports cannot disconnect replacements or generate plans for another world.
- Far terrain retains raw double-precision height and tile samples for two exact snapped origins. Partially sampled origins can resume; shading, normals and final publication remain unchanged. Map/generator changes clear the cache and hide the obsolete backdrop. A translated polar lattice does not have reliable whole-ring correspondence, so new origins still sample the exact canonical terrain. The two-origin cache costs at most 26 bytes per vertex (1,064,960 bytes for a 160 x 256 grid), is lazy, and is accounted separately.
- Resource accounting version 4 separates Three.js reported GPU accounting from tracked CPU/source buffers, counts shared backing buffers once, and includes far-terrain staging and the origin cache. These are not driver VRAM measurements. Missing per-object renderer entries are counted as unknown.
- Construction geometry submissions enforce their existing two-job capacity, reject malformed responses, and record worker CPU build, round-trip, and main-thread decode counters. The quality, geometry algorithms and publication budgets are unchanged.

## Acceptance — not yet executed on target hardware

Use a clean Windows checkout and the existing hardware-accelerated Chromium. Start the dev server once, then run the following sequentially in another terminal. Keep the browser foregrounded; do not run builds, other QA jobs or GPU workloads during timed captures.

```powershell
npm ci
npm test
npm run lint
npm run build
npm run dev
```

```powershell
npm run qa:world:persistence
npm run qa:construction:perf
npm run qa:perf -- --headed --qa lod-revisit --settle --resources --heap-profile tmp/lod-revisit.heap.json --out tmp/lod-revisit-memory.json
npm run qa:perf:matrix -- --headed
```

The construction runner captures three independent unprofiled runs and separate CPU and GPU diagnostic runs. Inspect all reports; a zero runner exit means capture validity, not that the hitch target passed. Compare the three baselines against the same three runs from the previous commit on the same hardware, settings and foreground conditions. Inspect measured frame p95/p99/max and hitch rate, and the constructionGeometryWorkerCpuMs, constructionGeometryRoundTripMs, constructionGeometryDecodeMs and constructionGeometryDiscarded counters. GPU/CPU diagnostic results are not pacing evidence.

Persistence QA uses a disposable browser context, real IndexedDB, reload, concurrent saves/deletes and an actual module-worker JSON download. It checks exact export bytes. Per-key operation ordering is within one JS context, not a cross-tab transaction guarantee.

For memory, compare the same accounting version across repeated near/far return cycles, checking retained CPU bytes, renderer-reported bytes, outstanding workers and cache sizes separately. Heap profiling is diagnostic; use clean captures for pacing. Verify unchanged screenshots and canonical terrain on new and revisited origins. A never-before-seen origin remains a full sample; no FPS improvement is assumed.

TODO: Attach clean target-machine reports, screenshots and CPU/GPU profiles; validate the full test/build suite and close hardware acceptance only when the existing scenario gates pass. No GitHub Actions are required.
