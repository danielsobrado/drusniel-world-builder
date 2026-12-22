# Critical-path review, tranche 5 — 2026-12-14

Continuation of [tranche 4](critical-path-review-tranche-4-2026-12-14.md).
Baseline: `5855a849006235a6dd69c2586f1bb0aa9f6c14dc`.
Code candidate: `3e357c7b0be916e8e2c829e0208fd34940760063`.

## Changes

- `9614db1`: bulk world-worker terrain scoring retains the existing job ordering, eligibility, priority values and pump behavior but repairs the heap once in O(n) rather than performing individual O(log n) repairs. Equal scores skip repair. If a scorer throws after changing priorities, heap repair still runs.
- `e9e6c9a`: return staging pages to the existing bounded CPU pool on publication cancellation, failure, and successful completion. Cover tree assembly, scatter preparation and publication (rocks/bushes), kit towns and procedural settlements. Generator cleanup unwinds delegated staging before releasing its CPU pages. Unpublished rows and finalizers are not applied by discard. This is resource cleanup, not transactional rollback after an irreversible GPU or CPU commit; commit failures can still leave partially published state.
- `3e357c7`: retain the latest worker priority in the prepared placement token while an asynchronous cache lookup is pending, rather than capturing the initial priority for the eventual miss. The existing cache identity, result validation, and speculative cache-write classification remain unchanged.

## Evidence

Four dependency-free worker heap tests passed using source and test files with Git blob hashes matching the committed versions. A deliberately adverse 4096-job priority reversal required 40,974 swaps and 8,192 top-level repair calls with individual updates, versus 4,085 swaps and 2,048 repair calls with the bulk method. Both drained in identical priority order. This is a deterministic work count, not a representative player frame or timing result.

Three isolated publication lifecycle checks passed (cancel/reuse, successful commit, throwing finalizer), using the exact committed publication and pool sources with lightweight fixtures for upload-range accounting, counters and the empty draw handoff. No GPU execution or full consumer integration was performed. The committed scenery test covers cancellation and page identity reuse; the committed placement integration test exercises a delayed lab-cache miss after focus movement but has not been run.

## TODO: CPU integration

```sh
node --test test/worker-priority-queue.test.js test/world-chunk-worker-client.test.js tests/streamingSchedulerGaps.test.js test/scenery-instance-publication.test.js test/scatter-instance-rows.test.js test/sliced-instance-publication.test.js test/instance-patch-page-pool.test.js tests/placementResidency.test.js test/prepared-placement-lab-cache.test.js
npm test
npm run lint
npm run build
```

## TODO: native acceptance

Follow [performance QA](../../guides/qa/perf-qa-2026-12-22.md), the [long-run queue](../../queue/long-run-queue-2026-12-23.md) and existing environmental acceptance gates. Run only on an explicitly authorized quiet PC with a clean candidate checkout and native WebGPU. Use matched baseline/candidate A/B/A/B runs under standard and dense-forest/dense-mixed density; include chunk crossing, reversal, teleport/rebase, settlement revisit and an edited world. Record p95/p99/max frame time, hitches, worker queue wait/latency, allocation/GC, resident vegetation coverage, publication bytes, recovery and visual parity. Require the previous scenery snapshot to remain intact during cancellation, no duplicate page ownership, no missing instances or stale draw ranges, and no new shader/pipeline failures. Treat theoretical work counts and isolated tests as insufficient for frame-time acceptance.

## Remaining work

- Actual GPU staging-buffer allocation/reuse and retirement require queue/device ownership and native validation; no GPU buffers were pooled here.
- Review prepared sample lookup allocations, publication invalidation, LOD stability, and material node-update cost.
- Terrain texture arrays and GPU instancing remain experimental/pending as documented in tranche 4.
- No dependencies, quality settings, experimental flags or GitHub Actions were changed.
