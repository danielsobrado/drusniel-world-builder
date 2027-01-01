# Grass recovery, staged exits and Lab cache pressure · 31 December 2026

P1 implementation for the [frame cost plan](../../plans/performance/visibility-residency-and-frame-cost-2026-12-31.md).
Native acceptance pending. The comparison parent is `22f0c468`. Keep the [P0 switches](frame-architecture-2026-12-31.md) fixed.

## What the incoming evidence supports

I reviewed the [20 incoming PNGs](../../qa/lab-integration-2026-12-30) alongside [queue items 87 and 90–98](../../queue/long-run-queue-2027-01-01.md).
The quoted item 92 measurements predate P0 and P1. They cannot establish a speedup for this patch.

- Item 92 records 56 hits and 125 ms of generation on the repeat visit, yet 36.3 s to settle. The 48.7 s read and 51.1 s queue totals include concurrent work. Item 93 has a 73 s settle outlier. The latest main separates Lab meshes from terrain in the drusniel-lab-meshes database. Measure this baseline before enabling metadata batching. Split storage, decoding and queue timings before increasing worker count. Lab workers now combine advisory last-used updates per 120 ms window. A failed writer post releases blocked jobs and copies the original arrays before transfer.
- Items 87 and 91–95 show broadly consistent Hatleham streets. The development and preview viewpoints differ. Item 95 shows lower GPU medians with library houses while presented medians remain similar. Keep library houses. Check return visits and distant district transitions separately.
- Item 97 shows a fuller deciduous canopy. The noon, rainforest and snowy views cannot establish wind stability, dusk colour or rain response. The [trunk review](../../plans/libraries/valleys-trunk-branch-gauntlet-2026-12-31.md) now includes a separate T1 walk and rain review. Branch geometry remains open.
- Item 96 shows a road and woodland. Item 98 shows a palm grove. Neither pair demonstrates close slope contacts, a wall edit or collision. Reframe those captures before visual approval. Check item 94 sleep and persistence manually.

## Runtime and rollback

Reload after changing a switch. Compare one at a time against the same build with that switch off. Defaults are in [frame-architecture.yaml](../../../config/frame-architecture.yaml).
After editing defaults run `node scripts/generate-frame-architecture.mjs`.

| Switch | Candidate | Control |
|---|---|---|
| Recovery | `?grassRecovery=1` | `?grassRecovery=0` |
| Placement reuse | `?grassCache=1` | `?grassCache=0` |
| Staged return | `?stagedExit=1` | `?stagedExit=0` |
| Lab recency writes | `?labBatchTouches=1` | `?labBatchTouches=0` |

For a P1 control use `?grassRecovery=0&grassCache=0&stagedExit=0&labBatchTouches=0`.
The existing `surfaceLoad=1` selects full background loading and `surfaceLoad=0` forces it off with no staging.
Omit both when evaluating the staged path. Safety guards and diagnostic changes remain in both arms. Use the parent for a whole-patch control.

### Grass

The layer owns the template family and preserves its stable rank prefix. Completed retired prefixes move into an exclusive per-layer cache capped at 64 tiles and 12 MiB of typed arrays. Taking an entry removes it. Recycled pools, active tiles and GPU pages are separate allocations. Canonical cell and ground revision include terrain, forest, rock, path, growth and placement inputs. A different world, epoch or base terrain discards the previous window. Wind, spells and body interaction remain live.

The near layer gets a recovery turn after 100 ms without compaction progress, targeting 0.35 ms with at least one opportunity to advance a slice. The existing GPU publication limits still apply. A worker overdue by 12 seconds falls back to sliced CPU work. An unready page that lost its preparation request can requeue. The requested tile revision, compactedRevision, uploadedRevision, visibleRevision and firstVisibleAt are available on the tile. Uploaded means page rows are populated. Visible means the mesh is eligible to draw. Neither proves that a pixel reached the screen.

### Exits

The location runtime targets one surface anchor. A quiet frame after the initial delay can prepare nearby settlement plans and one cached terrain request at a time. Only an unlinked surface exit within 24 m admits the surrounding ring. Indoor frames above 20 ms, inadequate remaining time and an outstanding request defer speculation. A stale visit drops its plans and ignores late results. Shared requests can finish into the world cache. Existing memory, distance and byte caps still govern GPU warmup, which waits for this preparation on quiet frames and carries on during slow ones.

Walking exits limit terrain selection to the destination ring during the cut. Collision and a published destination mesh must both be ready before movement resumes, including with partition streaming off. Normal streaming resumes after the gate. The ordinary restore path still handles evicted resources. Slow devices may skip speculative terrain loading entirely, but still warm GPU resources near an exit. Fly-mode returns retain their original path.

## Local acceptance

Run on the full checkout from the repository root.

```sh
node scripts/generate-frame-architecture.mjs --check
node --test test/p1-streaming.test.js test/lab-cache-pressure.test.js test/meadow-tile-layout.test.js test/meadow-publication-budget.test.js test/lab-builder.test.js test/visual-cache.test.js
node --test test/surface-background-load.test.js test/location-surface-residency.test.js test/location-early-retirement.test.js test/camera-cut-coordinator.test.js test/world-partition-destination-readiness.test.js
npm run build
npm run qa:ddc
```

Start the local server and substitute its URL. Use fresh filenames for each run.

```sh
mkdir -p tmp/p1
npm run qa:perf -- --headed --url "http://localhost:5173/?grassRecovery=1&grassCache=1" --qa lod-reversal --warmup 8 --duration 20 --settle --gpuTimings 1 --out tmp/p1/grass-B1.json
npm run qa:perf -- --headed --url "http://localhost:5173/?labBatchTouches=1" --qa settlement-approach --burg 21 --warmup 10 --duration 10 --settle --gpuTimings 1 --out tmp/p1/town-B1.json
```

1. Alternate A B B A. Freeze seed, route, finish, weather, time and resolution. Keep the browser focused. Separate first visit, reload in the same profile and same-session return. Track presented p50/p95/p99, longest frame, frames over 33/50 ms, CPU and GPU time, peak and retained memory. Keep outliers and logs.
2. Repeat item 77 camera cuts between distant grass-bearing locations ten times. Stop for 15 seconds, turn 180 degrees, cross an origin boundary, then edit terrain and revisit. Repeat with workers unavailable and after a world change. Compare time to first blades and complete coverage. Check visibleMissing, inViewMissing, pendingPages, cachedRankBytes, meadowRecoveryMs, meadowCutJobs, meadowRetiredRanks, meadowCachedRanks, meadowWorkerTimeouts, meadowRequeuedPages and meadowBatchPublicationBytes. Require eventual current revisions on every eligible near tile, correct empty ground, no stale-world stems and no persistent queue growth.
3. Repeat item 59 from a saved underground session and normal entry. Walk toward an exit, retreat, visit a linked chamber, then exit. Repeat rapidly and after device pressure, with partition on and off. Compare indoor p95, exit-to-control time and time to complete surroundings. Check locationSurface.stagedChunks, pressureSkips, stageCpuMs and stageFailures under the same prefix. Reject missing footing, blocked controls after readiness, persistent holes, stalls or unbounded memory growth.
4. Repeat 92 and 93. Inspect labMainQueueMs, labWorkerQueueMs, labStoreLookupMs, labMeshDecodeMs, labCacheReadMs, labQueueWaitMs, labBuildMs and actual settlement time. Lookup and decode are summed per record. The worker queue starts at message reception. Do not sum these counters into wall time. Reject any storage correctness regression or slower return p95.
5. Use the [Gauntlet Loop and blind critic protocol](../../plans/libraries/lab-integration-visual-gauntlet-2026-12-30.md). Randomise sides independently. Give three critics four matched views plus motion without build labels, timings or HUD. Ask them to mark exact frames and locations for popping, floating grass, thin crowns, shadow breaks, late terrain and collisions. Include slopes and 70–84 m outcrop transitions, wall gate/raise/undo/reload, deciduous rain and dusk, and a held-out exit. Lock verdicts before disclosing metrics. Repeat both finishes. Reject any reproducible disappearance or gameplay failure.

TODO Record native evidence and the tested SHA. Close the grass defect only after a repeated-cut walk passes.
