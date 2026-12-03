# Settlement prototype preparation and residency

Status: implementation on main; native acceptance pending.

## Changes

- Worker dispatch applies backpressure to both in-flight jobs and completed results awaiting installation. Default combined count is four; no more than two worker jobs are in flight. New dispatch is suspended when completed-result bytes reach 64 MiB. The byte threshold is not a hard allocation cap: previously admitted jobs may finish and exceed it.
- Completed meshes are installed in nearest-request order. Results returned after eviction are discarded. Queue status exposes in-flight, queued and completed counts and pending mesh backing-store bytes.
- Prewarm scans at most 64 placements per site per update, retains at most 12 unique candidate keys, and requests only candidates within 240 m of predicted focus. Actual selection continues to request required variants independently.
- Placement key counts are constructed in the existing sliced site preparation. When a site leaves, exact keys referenced by surviving sites are retained, rather than retaining every variant with the same dressing prefix. Unfinished sites retain their prefix conservatively until placement preparation completes.
- Identity-transformed worker geometry uses its existing typed arrays; installed instance geometry shares immutable CPU arrays through the existing instanceGeometryArrays helper. Each GPU attribute keeps its own identity and disposal lifetime. Worker-only materials and geometry are released after packing.
- All new runtime preparation budgets are validated in config/settlement-visual-quality.yaml and included in the profile fingerprint.

## Verification

Seven focused source checks passed, including the real pool's dispatch and eviction methods with simulated worker completions and stubbed rendering dependencies. Nine modules passed isolated syntax checks with imports/exports removed. Added dependency-backed regressions in test/settlement-pool-queue.test.js. Full tests, lint, build and hardware benchmarks were not run remotely.

## Native acceptance

Run npm test, npm run lint and npm run build. Capture controlled approach and retreat through a dense city, repeated same-dressing town adoption/eviction, and cold startup with terrain streaming competing for the installation budget. Compare peak pendingMeshBytes, queue depth, worker build latency, main-thread geometry preparation, renderer-accounted bytes, first visible building time, p95/p99 frame times and visual coverage. Confirm no starvation from the bounded queue, no missing geometry on eviction or re-adoption, and correct shared-array disposal. Compare against the previous baseline before claiming savings.

The draw groups still mirror source geometry into merged buffers, near and far geometry are both built when eligible, and no hard resident GPU memory cap or persistent geometry cache has been introduced. These remain potential optimization opportunities if measurements justify them. No GitHub Actions used.
