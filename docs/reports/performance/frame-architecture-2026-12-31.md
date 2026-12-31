# P0 frame architecture and local acceptance · 31 December 2026

These are candidates on main. Native timing and visual acceptance remain open.
See the [design and original evidence](../../plans/performance/visibility-residency-and-frame-cost-2026-12-31.md).
No density, view distance, shadows, weather or finish settings need changing.

## What changes

- Street visibility uses exact worker triangles from solid house parts. It rejects uncertain alpha, mapped surfaces, moving blockers and active fades. At most 24 nearby triangles form camera-relative volumes. Test each instance sphere against the frustum and those volumes. Shorten a member list only after testing every offset in the group. A partial group stays intact. The 0.45 ms target is cooperative. No mask survives the next update. The rendering hook checks the exact camera, projection and pose and restores the original list after submission. Secondary cameras keep full lists. Only compatible WebGPU groups participate. A town with textured walls may benefit mostly from frustum rejection.
- Town scheduling measures distance along the existing approach segment, protects demand around the camera, ages queued work and uses the rolling p95 of up to 32 street promotions to advance requests. Speed is estimated from the lookahead. The nearest request for a shared variant wins within a selection pass. This is a priority estimate. It cannot guarantee a deadline on a cold town.
- Library houses beyond the approach ring ask for the middle shell first. Close spawns request both levels together. The worker persists separate tier records, generates paired misses together and checks recipe, version and pane layout. A per-client warm cache retains up to 24 entries and 32 MiB of geometry array buffers, separate from active allocations, metadata, GPU buffers and staging. Materials retain their own dressing and ownership. A ready shell survives until the near meshes publish, then the ordinary fade takes over. An unsuccessful promotion leaves the shell available. Check logs for this even if silhouettes look complete.
- Draw preparation learns CPU time by material identity and version, split at 256 KiB of estimated uploads. A batch supplies its mean cost. This approximates pipeline reuse. The existing preparation scheduler still controls bytes, concurrency and aged work.
- Detail levels retain indirect offsets and skip unchanged argument uploads. Selection reuses temporary level arrays. Town groups copy only dirty instance streams and merge dirty rows into one span per stream. Changes to count, publication revision, storage and transforms invalidate reuse. Identical offsets can still issue multiple GPU commands.

## Local sequence

Use a full checkout and the normal project install. From the repository root run

```sh
node scripts/generate-frame-architecture.mjs --check
node --test test/frame-architecture.test.js test/settlement-tier-handoff.test.js test/visual-cache.test.js test/house-parts.test.js test/visual-finish.test.js test/town-houses.test.js
npm run build
```

After changing [the YAML](../../../config/frame-architecture.yaml), regenerate with
`node scripts/generate-frame-architecture.mjs`. Start the normal dev server. Substitute its actual URL below.
Keep the browser in front with no competing benchmark. Record SHA, driver, browser, adapter, seed, clock, weather, resolution and DPR.
Confirm WebGPU and first-instance support. Confirm the library house provider is active for tier trials.
Use [queue items 92 and 93](../../queue/long-run-queue-2026-12-30.md) as prior RTX 4080 evidence.
Item 92 recorded 56 second-visit hits and 125 ms of generation but 36.3 s to settle. Item 93 includes a 73 s outlier.
Keep file surfaces fixed. Record labCacheReadMs, labBuildMs, labQueueWaitMs and vegetation readiness independently.
Separate a same-session return (warm geometry window) from a page reload (persistent records only). Watch for more
storage requests when a paired hit reads two independent records. Repeat the storage checks with `npm run qa:ddc`.

| Trial | URL query |
|---|---|
| A, features disabled | `?frameArchitecture=0` |
| Count only | `?frameArchitecture=0&streetProbe=1` |
| Main view filtering | `?frameArchitecture=0&streetCull=1` |
| Approach priority | `?frameArchitecture=0&townPredict=1` |
| Separate tier residency | `?frameArchitecture=0&townTiers=1` |
| Draw preparation cost | `?frameArchitecture=0&drawCosts=1` |
| Draw and upload reuse | `?frameArchitecture=0&reuseDraws=1` |
| All candidates, default | `?frameArchitecture=1` |

Reload for each change. The control keeps shared loop refactoring and the new generator version. Compare against parent
`7a4ddf23` in a second checkout for whole-patch timing. Warm each cache independently. Use separate clean browser profiles
for cold comparisons. Keep saved worlds intact.

```sh
mkdir -p tmp/frame
npm run qa:perf -- --headed --url "http://localhost:5173/?frameArchitecture=0&finish=drusniel" --qa settlement-approach --burg 21 --warmup 10 --duration 10 --settle --gpuTimings 1 --out tmp/frame/town-A1.json
npm run qa:perf -- --headed --url "http://localhost:5173/?frameArchitecture=0&streetProbe=1&finish=drusniel" --qa settlement-approach --burg 21 --warmup 10 --duration 10 --settle --gpuTimings 1 --out tmp/frame/town-probe.json
npm run qa:perf -- --headed --url "http://localhost:5173/?frameArchitecture=0&reuseDraws=1&finish=drusniel" --qa chunk-cross --pose coast --warmup 8 --duration 10 --settle --gpuTimings 1 --out tmp/frame/coast-B1.json
```

1. Run A, B, B, A with cooldowns and distinct output names per row. Repeat separately with `finish=realistic`. Keep cold approach, warm return and A–B–A travel separate. Check Hatleham, Goriedbad and one held-out town. Reverse before settling, teleport, rebase, edit and leave repeatedly. Check doors, collision, shell handoff, missing pieces and retained memory. For the coast repeat queue item 83 including `--pose core-rainforest` as a control. Record stationary, straight and hard turns separately.
2. Collect presented p50/p95/p99, worst frame, counts over 33/50 ms, CPU submission and selection, per-pass GPU times, actual commands, uploaded bytes and memory after leaving. Record first playable, first complete visible street and final settle separately. Capture the approach itself, since settled samples omit early stalls.
3. Inspect PerfCounters in the QA capture or debugger. Compare streetVisibleBlockers, streetCandidateDraws, streetRejectedDraws, streetRemovedOffsets and streetCullCpuMs. Probe must remove zero offsets. Rejected includes offscreen draws. Removed counts hook selections, so confirm backend commands in a GPU capture. Compare townVariantQueueMs, townTierWaitMs, townShellRequests, townStreetRequests, townStreetPromotions, townStreetReadyP95Ms, townGeometryWarmHits and townGeometryWarmBytes. Wait counters sum concurrent work. Promotion p95 ends at mesh publication, before first presented pixels. Compare streamedDrawCostDeferredFrames, streamedDrawAtomicOverrunMs and attributeBytesUploaded.
4. Replay identical poses with full and filtered object IDs. Check alleys both ways, doorways, gates, rooftops, low sun, rain, reflections, cuts, FOV changes and moving shadows. Exercise unsupported first-instance and WebGL fallback. Reject any wrong exclusion, late silhouette, persistent blank, duplicate fade, changed interaction or resource growth.

## Gauntlet Loop and blind critics

Follow the [visual Gauntlet guide](../../plans/libraries/lab-integration-visual-gauntlet-2026-12-30.md) for each isolated switch.
Use four matched stills and one motion clip per route. Include a narrow opening, sunlit facade, roofline and view back after a fast turn.
For coast use near plants, backlit crowns, shoreline and the same crossing in reverse. Hide filenames, HUD, timing and build labels.
Randomise left/right per pair and keep the key separate. Give three independent critics only the captures and this prompt.

> Pick left, right or tie. Identify the exact frame and region for missing geometry, popping, sparkle, shadow mismatch, contact, LOD transitions or lost regional identity. State confidence and the most serious defect. Do not infer speed from stills.

Lock verdicts before revealing timings. Reproduce any reported defect and rerun its smallest failing route after a fix. Keep a separate held-out route for the combined winners. Do not mask faults with blur or reduced density.

- Street gate requires at least 2 ms lower moving GPU median, at most 0.5 ms extra selection CPU p95 and better presented timing.
- Town gate requires at least 20% lower p95 to first complete visible street, stable first playable and traversal p95 and bounded memory. Collect enough independent visits to report a meaningful p95.
- Coast gate requires lower moving CPU p95 and higher presented FPS with identical coverage. Confirm a GPU win does not hide a CPU regression.

TODO Record local evidence, including failures, under the tested SHA. Disable any losing switch individually in YAML and regenerate. Consider new shared coastal geometry pages or simplified shadow casters only after profiling attributes the remaining cost to those passes.
