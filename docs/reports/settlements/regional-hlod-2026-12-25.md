# Regional HLOD comparison

All six candidates are on by default under `worldPartition.hlod.options` in
`editor.config.yaml` since 2026-12-19, by the user's decision ahead of the native
comparison below. Original HLOD and World Partition remain enabled.
Use `hlodOptions=none` as the control, then each option individually, then
`hlodOptions=all`. Comma-separated names select only the named candidates.
`hlod=0` disables the HLOD families and is a separate comparison.

| Option | Scope | Check |
| --- | --- | --- |
| `demandHorizon` | Start on an eligible proxy query. Retain aligned samples across windows with matching terrain revision. | Count reused cells and CPU time after a 1,024 m move and reversal. |
| `backdropWorker` | Build minimum heights from the published Azgaar polar grid in a worker. The central hole and outside rim stay open. Vista terrain is used up to its split, at its lowest height. Procedural worlds and worker failure hide nothing; heights are never sampled on the main thread in play. | Require worker activity on a regular Azgaar import. Compare tested and culled proxies to CPU cost. |
| `publishedHandoff` | Check current tree and rock publications, including known draw failures. Select a second simplified rock index range when projected error permits. | Check late buffers, missing manifests, rapid reversal and partial coverage. Some wrapped GPU attributes have unknown submission status. Publication alone cannot prove a draw reached the screen. |
| `bakedMaterials` | Bake vertex tint and approximate cavity shading while preparing a proxy. Use one shared repeating wall and roof texture for architecture. Keep dynamic Lambert lighting, fog, rain and snow. | Inspect close handoffs, window scale, roof contrast, snow, reflections, depth and shadow passes. |
| `regional` | Batch distant relief, canopy and settlement silhouettes by 2,048 m region through 12 km. | Check landscape and town handoffs, underside exposure on cliffs, coastlines and rebase stability. |
| `adaptive` | Smooth frame intervals and scale error thresholds for districts, compounds, rock ranges and regional features. | Compare scale with measured frame times at each display refresh rate. Check for oscillation. |

## Streaming and cache

Regional preparation starts after the imported backdrop publishes. Only the
bounded working set near the viewer and predicted travel direction is prepared.
The worker generates independent visual proxies from the published terrain
and settlement profiles. An underground settlement gets its gate. Individual
footprints, collision, nav and gameplay state stay with the original owners.
The existing macro mesh continues under these silhouettes.

A region uses one indexed mesh. Only changes to its visible feature set rewrite
the active index prefix. The previous mesh survives a same-world backdrop
refresh until a replacement is ready or the region is empty. World replacement,
eviction and disposal cancel stale work. Rendering uses the existing preparation
queue. The main-thread fallback yields between features.

The derived cache stores regional mesh buffers and index ranges, keyed by
origin, sample contents and builder revision. Increment the revision in
`RegionalBuilds.js` when mesh rules change. Persistent admission still depends
on generation time, cost and backpressure. A cheap region may only enter memory.
Terrain edits invalidate touched clusters and the sampling halo. The regional
layer resolves edits at its coarse sample locations. Forest edits bypass
persistent canopy reuse where individual tree identity may be stale.

## CPU verification

Run from the root with the repository dependencies.

```sh
node --test test/hlod-backdrop.test.js test/hlod-budget-coverage.test.js test/hlod-materials.test.js test/hlod-workers.test.js test/regional-hlod.test.js test/world-partition-hlod.test.js test/stylized-cluster-hlod.test.js test/sliced-hlod-builds.test.js test/settlement-district-lod.test.js test/derived-cache-hlod.test.js test/construction-compound-hlod.test.js
```

The focused run passed 44 checks on Node 24.24.0 with Three.js 0.187.0.
These include WGSL generation without a GPU, worker-thread transfers,
a cache reload through an in-memory backing store, grid interpolation,
cancellation and handoffs. Actual browser IndexedDB, native GPU timings,
screenshots and the full application build remain unverified.

## Native acceptance

TODO Follow [queue item 64](../../queue/long-run-queue-2026-12-26.md) and
[performance QA](../../guides/qa/perf-qa-2026-12-22.md). Use one build, lock the camera and settings
and alternate A/B/A/B. Give each report its own filename.

```sh
npm run qa:perf -- --headed --qa chunk-cross --warmup 40 --duration 12 --gpuTimings 1 --settle --hlodOptions none --out tmp/hlod-a1.json
npm run qa:perf -- --headed --qa chunk-cross --warmup 40 --duration 12 --gpuTimings 1 --settle --hlodOptions demandHorizon,backdropWorker --out tmp/hlod-b1.json
```

Repeat with the other switches, the settlement approach and the World
Partition flight. Use Ilondar, both 720p and 1440p, near streets and a high
ridge overlooking woods and an above-ground city. Include sunrise, dusk,
rain, snow, approach, retreat, a full turn, teleport, sculpt and undo,
worker failure, a floating-origin change and a return to the same anchor.
Require the intended subject to be visible. Check both cold and warm runs.

Record p95/p99, hitches, render CPU, GPU timestamps, shader misses, actual
draw calls, geometry memory, worker time and cache hits. Track
`hlodHorizonCpuMs`, `hlodHorizonWorkerMs`, `hlodHorizonReusedCells`,
`hlodHorizonTested`, `hlodHorizonCulled`, `regionalHlodPrepareMs`,
`regionalHlodPending`, `regionalHlodBatches`, `regionalHlodTriangles`,
`regionalHlodCacheHits` and `hlodErrorScale`. Batch counts are offered
geometry before camera frustum culling. Confirm pending work drains while
stationary. Reject holes, duplicate silhouettes, visual jumps, shader
errors and growing memory on revisit. Promote each switch separately
only with a repeatable benefit and acceptable visual evidence.
