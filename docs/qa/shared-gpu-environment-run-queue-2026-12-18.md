# Shared environmental optimization — ordered acceptance queue

Status: in progress (updated 2026-12-18) — Step 0 CPU preflight PASSED (`384/384`, `ac4488ac`/`ab440d24`), Ocean P0–P2 PASSED (`ac4488ac`), Step 1 isolated impostor compaction PASSED correctness (`ab440d24`) and REJECTED for promotion (~15–25% slower on RTX 5050 Blackwell); Step 2+ queued. This is the dedicated
environmental supplement to the [general long-run queue](../long-run-queue-2026-12-22.md).
Its authorization, quiet-PC, foreground, lock, clean-checkout, GPU and
evidence rules apply unchanged. Keep all existing queue items and ocean
acceptance separate. See [detailed phase gates](shared-gpu-environment-acceptance-todo-2026-12-19.md).

## 0. CPU preflight (no browser)

On clean main with pinned dependencies already installed:

```powershell
npm run qa:environment:cpu -- --list
npm run qa:environment:cpu
npm run lint
npm run build
```

The focused command includes 60 distinct existing test files across P1–P10,
including real TSL construction, not just arithmetic mocks. It does not open
a browser. Do not silently skip a failed test or install dependencies without
approval. Run full npm test and npm run verify under the existing local
preconditions. Record actual exit codes, test counts and failures. No native
work until CPU preflight and prior ocean/shared adapter dependencies pass.

## 1. Isolated native vegetation correctness, then timing — DONE (2026-12-18, REJECTED for promotion)

Ran on RTX 5050 Laptop (`nvidia blackwell`, driver `621.47`, installed Chrome via `QA_BROWSER_CHANNEL=chrome`):
- `ac4488ac` correctness failed and caught two real GPU bugs (`ImpostorCullNodes.js` scan closure + `GpuTreeImpostorBatch.js` `frameUniform` stale `countUniform`).
- Fixed in `ab440d24`; correctness (`tmp/impostor-compaction-qa/ab440d24-rtx5050/correctness.json`) and 3 ABBA timing sessions (`timing-{01,02,03}.json`) all exited 0 (`PASS`).
- Control GPU compute median `0.0063–0.0089 ms` vs candidate `0.0084–0.0118 ms` (~15–25% slower on Blackwell). **Keep `impostorWorkgroupCompaction` disabled by default** (skip Step 2 world A/B for this flag).

Freeze source to 26af418378a3c0a41dd2806807fad0c8a67e785a (or explicitly update this queue to a later reviewed
SHA). Require native WebGPU on the RTX 4080 reference adapter; check source and
lockfile before starting. Start the existing isolated fixture on clean main at
that SHA, as documented in the phase TODO:

```powershell
npm run dev -- --host 127.0.0.1 --port 5174 --strictPort
node scripts/run-impostor-compaction-qa.mjs --url http://127.0.0.1:5174 --out tmp/impostor-compaction-qa/review-01/correctness.json
```

The server is a separate terminal; do not time against a changing checkout.
Require correct visible ID sets, indirect count, bounds, no duplicates/errors,
and actual candidate selection. Only after a pass, execute three separate
timing sessions, each with a unique output:

```powershell
node scripts/run-impostor-compaction-qa.mjs --url http://127.0.0.1:5174 --timing --out tmp/impostor-compaction-qa/review-01/timing.json
node scripts/run-impostor-compaction-qa.mjs --url http://127.0.0.1:5174 --timing --out tmp/impostor-compaction-qa/review-02/timing.json
node scripts/run-impostor-compaction-qa.mjs --url http://127.0.0.1:5174 --timing --out tmp/impostor-compaction-qa/review-03/timing.json
```

Use the phase TODO gates; stop only this task's server afterwards.

## 2. Frozen full-world matched runs

Separate terminal, same immutable source for all flag comparisons:

```powershell
node scripts/serve-world-visual-snapshot.mjs 26af418378a3c0a41dd2806807fad0c8a67e785a 5198
Invoke-RestMethod http://localhost:5198/__worldVisualSource
```

Verify the returned SHA and snapshot hash. Record it before/after each batch.
On Windows use the existing headed harness (WSL users use its Windows
wrapper). Do not start a batch until its own phase prerequisites pass.
The following example is a complete ABBA pair for world impostors after
isolated correctness and timing, using the existing procedural fixture and
matching viewport, density, warmup and settle:

```powershell
$base = 'http://127.0.0.1:5198/?qaEnvironmentLooks=1'
foreach ($arm in @('A1','B1','B2','A2')) {
  $url = $base
  if ($arm.StartsWith('B')) { $url += '&impostorWorkgroupCompaction=1' }
  node scripts/run-perf-qa.mjs --headed --url $url --qa chunk-cross --pose core-rainforest --density dense-forest --warmup 8 --settle --settleTimeout 120 --duration 20 --gpuTimings 1 --hitchMs 16.667 --out "tmp/environment-review/impostor-$arm.json"
  if ($LASTEXITCODE -ne 0) { throw "QA failed: $arm" }
}
```

Inspect treeImpostorWorkgroupCullsOffered and effective visibility; zero
candidate work is not a successful A/B. The helper does not authorize runs,
and no result is assumed. Use distinct directories on repetitions.

### Remaining sequence (do not skip gates)

| Gate | Candidate | Route / required evidence |
| --- | --- | --- |
| P3 | wind publication | fixed clock/seek, rebase, calm–storm–calm; native material probe fixture still needed |
| P4.1–P4.3 | snowDeformationPingPong, snowDeformationTiledStencil, snowDeformationBinnedBrushes, snowDeformationSparseTiles | deterministic native RGBA16F brush readback fixture still needed; compare each arm before world timing; sparse excludes ping-pong |
| P4.4 | snowSpindriftBudget, snowSpindriftAsyncPrepare, snowSpindriftAdaptiveSimulation | snow-active fixture, initialized/retired population, cold entry, player wake; effective population counters |
| P5/P6 | sharedGroundPatches, wetnessStaticAnalysis, snowSandStaticAnalysis, weatherInputAware | bog-cross, coast, desert, snow; metadata and field readback before performance; move/rebase/edits |
| P7/P8 | cloudNoiseCache, compute attribution, environmentDeadlineHygiene | grassland and core-rainforest; fixed clock/sky; current accepted compute-timestamp reports; advice remains offline |
| P9 | ambientMatrixFree, ambientDiscBillboards, ambientScreenLod, vfxSharedLighting, vfxConditionalNoise | individual arms and combined, particleTelemetry=1 on both; matched fixed-clock spell and ambient visual fixtures; no empty workload acceptance |
| P10.1 | terrainChunkWaterHalo, terrainMemoizePadNeighbors, terrainReuseCellShape, terrainCompactBakeSource, terrainSkipUniformWaterDistance | grassland, bog-cross, edited-world, coast; equal actual cache misses; explicitly set matched high-tier material resolution before shape-reuse timing |
| P10.2 | measuredGpuAdmission and atmosphericPassAdmission | world/location/cinematic/volumetric AO, scoped timestamps and actual effective scale/sample gauges |
| P10.3 | residentFarAnimationLod | settlement-approach, residentAnimationTelemetry=1 on both; nonzero eligible cosmetic residents and phase/pose/interaction checks |
| P10.4 | reuseDrainageWorkspace | offline Alpine lab control/candidate, identical output bytes, memory and CPU time; no runtime GPU erosion |

Use the same ABBA runner pattern with one independent flag at a time and
matching conditions. Example resident route after NPC correctness (the
existing settlement-approach fixture loads Ilondar):

```powershell
$base = 'http://127.0.0.1:5198/?residentAnimationTelemetry=1'
foreach ($arm in @('A1','B1','B2','A2')) {
  $url = $base
  if ($arm.StartsWith('B')) { $url += '&residentFarAnimationLod=1' }
  node scripts/run-perf-qa.mjs --headed --url $url --qa settlement-approach --warmup 8 --settle --settleTimeout 120 --duration 20 --gpuTimings 1 --hitchMs 16.667 --out "tmp/environment-review/residents-$arm.json"
  if ($LASTEXITCODE -ne 0) { throw "QA failed: $arm" }
}
```

For incomplete isolated fixtures, resolve fixture and exact invocation before
scheduling their native timing. Do not treat this sequence as a runnable
all-phases batch. Validate correctness before measuring, preserve rejected
runs, require repeatable improvement beyond repeat noise (target 10% of the
specific measured cost unless a smaller absolute gain is meaningful), no
material p95/p99/hitch regression, no loss of near quality, no new visible
compile misses or growing live resource counts. Save raw JSON, images, SHA,
driver, adapter, browser, flags, source hash, workload, GPU time when available
and decision. Unknown GPU time is not zero. Never promote automatically.
