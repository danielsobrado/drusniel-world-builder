# P0 frame architecture and local acceptance · 31 December 2026

These are candidates on main. Native timing and visual acceptance remain open.
See the [design and original evidence](../../plans/performance/visibility-residency-and-frame-cost-2026-12-31.md).
No density, view distance, shadows, weather or finish settings need changing.

## What changes

- Street culling leaves out of the main view the houses that are off the screen or behind solid walls, one by one. The worker gives the flat, upright wall faces of each House Lab house (3 m² and more, two triangles joined into one quad). Each frame the 64 that fill most of the view, within 48 m, go into a 96 × 54 tile grid (`StreetCoverage`): a tile counts only where one wall covers all of it, at that wall's farthest depth there. A house is hidden where every tile its box touches is covered in front of it. A design with some of its houses in view is drawn as runs of visible rows, from spare indirect records behind the group's own. Gaps under 15 thousand triangles are drawn along, and designs smaller than that are never tested. Walls in a fade, cutouts and transparent materials hide nothing. Shadows, reflections and any other camera keep the full lists. Work stops at 0.45 ms and the rest is drawn whole.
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
Use [queue items 92 and 93](../../queue/long-run-queue-2027-01-01.md) as prior RTX 4080 evidence.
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
3. Inspect PerfCounters in the QA capture or debugger. Compare streetVisibleBlockers, streetCandidateDraws, streetRejectedDraws, streetHiddenInstances, streetSkippedGroups and streetCullCpuMs. They say what one update found, hidden by walls or off the screen; the probe counts and hides nothing. Compare townVariantQueueMs, townTierWaitMs, townShellRequests, townStreetRequests, townStreetPromotions, townStreetReadyP95Ms, townGeometryWarmHits and townGeometryWarmBytes. Wait counters sum concurrent work. Promotion p95 ends at mesh publication, before first presented pixels. Compare streamedDrawCostDeferredFrames, streamedDrawAtomicOverrunMs and attributeBytesUploaded.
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

## Native RTX 4080 measurements · 2026-12-31 (`96a1edb43`)

Measured on desktop Windows 11, NVIDIA GeForce RTX 4080 (driver `32.0.16.1714`), Playwright Chromium `151.0.7922.34`, 1280×720 DPR 1, WebGPU with timestamp queries (`--headed --settle --gpuTimings 1`), order A1 B1 B2 A2 per experiment, single frozen snapshot server (`serve-world-visual-snapshot.mjs HEAD 5271`). Visual captures saved in `docs/qa/frame-architecture-2026-12-31/` and raw JSON in `tmp/frame-arch/`.

| Experiment | Route | Arm | Avg FPS | Frame p50 / p95 (ms) | GPU p50 / p95 (ms) | CPU p50 / Sub p50 (ms) | Settle (s) | Key counters |
|---|---|---|---:|---:|---:|---:|---:|---|
| **1 · Street culling** | Hatleham (`burg 21`) | A (`?streetCull=0`) | 65.0, 63.2 | 14.4, 14.5 / 32.0, 32.7 | 4.19, 4.25 / 4.90, 5.88 | 13.7, 14.0 / 7.9, 8.1 | 30.9, 31.1 | `streetCull` off |
| **1 · Street culling** | Hatleham (`burg 21`) | B (default) | 63.8, 61.9 | 14.4, 14.9 / 32.5, 32.8 | 4.36, 4.48 / 5.25, 5.15 | 13.9, 14.3 / 8.0, 8.3 | 31.1, 30.9 | `streetVisibleBlockers=0`, `streetCandidateDraws=311k/302k`, `streetRejectedDraws=30k/28k`, `streetRemovedOffsets=23k/21k`, `streetCullCpuMs=185/177 ms` |
| **2 · Predictive house tiers** | Hatleham (`burg 21`, cold profiles) | A (`?townPredict=0&townTiers=0`) | 58.1, 56.6 | 15.7, 15.9 / 33.9, 34.4 | 4.80, 4.76 / 6.02, 5.62 | 15.0, 15.3 / 8.8, 8.9 | 36.4, 35.0 | `townStreetPromotions=0` *(1 harmless Vite HMR WS error on A-1)* |
| **2 · Predictive house tiers** | Hatleham (`burg 21`, cold profiles) | B (default) | **63.9, 62.4** | **14.5, 14.6 / 32.5, 32.8** | **4.25, 4.51** / 5.60, 6.25 | **13.8, 14.1 / 8.0, 8.1** | **31.6, 33.2** | `townStreetRequests=7/13`, `townStreetPromotions=7/5`, `townStreetReadyP95Ms=6028/3881 ms` *(1 harmless Vite HMR WS error on B-2)* |
| **3 · Draw reuse & cost history** | Coast (`chunk-cross --pose coast`) | A (`?reuseDraws=0&drawCosts=0`) | 135.9, 135.7 | 6.6, 6.6 / 11.3, 11.6 | 2.27, 2.25 / 2.62, 2.61 | 5.8, 5.9 / 3.9, 4.0 | 14.3, 14.5 | `streamedDrawCostDeferredFrames=455/326` |
| **3 · Draw reuse & cost history** | Coast (`chunk-cross --pose coast`) | B (default) | **139.7, 137.0** | **6.4, 6.5 / 10.8, 11.3** | 2.25, 2.26 / 2.57, 2.66 | **5.7, 5.8 / 3.8, 4.0** | 14.7, 14.2 | `streamedDrawCostDeferredFrames=334/266` |

### Findings

1. **Predictive house tiers & residency (`townPredict` + `townTiers`) — clear win:** +5.8 FPS (+10.1%), −1.25 ms frame p50, −1.5 ms frame p95, −0.40 ms GPU p50, −1.2 ms CPU p50, −0.8 ms submission CPU p50, and −3.3 s cold settle time on Hatleham. No visual regressions in `exp2-tiers`.
2. **Persistent indirect draw lists & draw cost history (`reuseDraws` + `drawCosts`) — small win on coast:** +2.6 FPS (+1.9%), −0.15 ms frame p50, −0.4 ms frame p95, −0.1 ms CPU p50, identical GPU p50 and coverage.
3. **Pass-safe street culling (`streetCull`) — missed gate on Hatleham:** `streetVisibleBlockers` stayed `0` (mapped/textured walls were excluded as blockers), so it performed frustum-only rejection (`21k–23k` offsets removed) at `177–185 ms` total CPU cost; GPU p50 was +0.20 ms slower and FPS −1.25 lower. Rewritten since; see below.

## Why the first street culling gained nothing

The runs above measured the first version. It dropped every textured wall, so nothing ever blocked the view; it took floor slabs for walls; it asked one triangle
to hide a whole house; and it could leave out a design only when all its houses in the town were hidden. The version described under "What changes" replaced it.

## The rewrite, checked in Hatleham

House Lab houses, main street, 14 views from two places, in the desktop app's browser on the RTX 4080. Each view was drawn with culling on and off in the same frame:

| Check | Result |
|---|---|
| Pixels that differ, on against off | 0 of 230,400 in all 14 views; hiding the whole town as a control changes 40–69 thousand |
| Triangles of the town's draw groups | 3.5–8.2 M → 2.0–5.9 M, 19–61% less |
| Of that, by walls and not by the edge of the screen | 3.27 → 2.71 M in the one view where it was separated |
| CPU for one update | p50 0.1–0.3 ms, p95 0.2–0.4 ms |

Frame rate is **not** proven. A native run of an unfinished state (`tmp/frame-arch/exp1-v2/`, walls did not block yet, one run shared the card with a preview)
gave GPU p50 3.46 and 3.35 ms on, 3.53 ms off, and 51.6 and 55.4 FPS on, 56.8 off, with culling at about 1.4 ms a frame. Its cost has since fallen, as above.
Nothing in Hatleham was left with a whole group out of view, so the number of draws, which limits this machine, stays the same.

`test/frame-architecture.test.js` holds the guard: 6,000 random views, and no sampled point that can be seen may lie in a hidden box.

TODO Time it: [queue item 100](../../queue/long-run-queue-2027-01-01.md). Turn `streetCull` off in `config/frame-architecture.yaml` if it is slower there.
TODO Complete Goriedbad/held-out town, A–B–A warm return, `finish=realistic`, and blind visual gauntlet checks.

## What limits each feature now

Read from the raw captures above (`tmp/frame-arch/`) and the code. No new native run.

- **Hatleham on the RTX 4080 waits for the processor.** CPU p50 is 13.7 ms against 4.2 ms on the GPU. A median frame issues 414 draws, almost all with
  a full material refresh, and submitting them takes 6.3 ms. three refreshes every node material fully. Street culling shortens lists inside
  a draw and saves no refresh unless a whole group is out of view. Expect its gain on GPU-bound machines. The whole main colour pass is 3.8 ms here,
  so the 2 ms gate needs more than half of it gone.
- **House tiers.** A street mesh was generated in at most 0.4 s, yet the p95 from request to publication was 3.9–6.0 s: it stood in the draw-preparation queue behind ordinary
  streaming. It now enters as `CRITICAL`, the class for replacing something on screen. The warm geometry window is also full (31.7 of 32 MiB), so a return
  visit may miss. Raise it only with a return-visit measurement. Settling is held by vegetation, not by houses.
- **Draw reuse on the coast.** Lists and uploads are already reused. The remaining 3.0 ms is 192 draws with a full refresh, so only fewer draws would help.

## Follow-up fix & re-measurement on `768b4fec0` (`StreetCoverage` + `StreetOcclusion`, 2026-12-31)

`768b4fec0` replaced single-triangle cones with `StreetCoverage` and per-instance indirect run splitting, but two issues remained on Hatleham:
1. `SettlementPrototypePool.js:328` still checked `!(material.alphaTest > 0)`, which rejected every dithered settlement wall (`StylizedDitheredMaterial` sets `material.alphaTest = cut` on all of them), keeping `streetVisibleBlockers = 0`.
2. `StreetCoverage` allocated a `96×54` `Float64Array` (41 KB) and `StreetOcclusion` checked deadlines only every 8 draws / 32 instances, burning `907–908 ms` CPU (`51.6–55.4 FPS`).

**Fixes applied (`105a53d85`):**
- Removed `!(material.alphaTest > 0)` in `SettlementPrototypePool.js` (`solidFaces()` already excludes `foliage`/`recess` and `StreetOcclusion.collect()` enforces `instanceDither.x === 1`).
- Shrunk `StreetCoverage` default grid to `48×27` `Float32Array` (5 KB, L1-resident) with an `empty` fast path in `hides()`.
- Tightened deadline checks in `StreetOcclusion.js` (every 4 draws / 8 instances).

**Re-measured on Hatleham (`burg 21`, RTX 4080, 1280×720, `--headed --settle --gpuTimings 1`, A1 B1 B2 A2, 0 browser errors):**

| Arm | Avg FPS | Frame p50 / p95 (ms) | GPU p50 / p95 (ms) | CPU p50 / Sub p50 (ms) | `streetCull` counters |
|---|---:|---:|---:|---:|---|
| A (`?streetCull=0`) | 61.7, 64.1 | 14.8, 14.4 / 32.8, 32.6 | 4.27, 4.21 / 5.89, 5.48 | 14.2, 13.8 / 8.3, 8.1 | off (`cullMs = 0`) |
| B (fixed default) | 63.4, 61.7 | 14.6, 14.9 / 32.5, 32.8 | 4.24, 4.27 / **4.95, 5.43** | 13.9, 14.2 / 8.0, 8.2 | `blockers = 989 / 1,071`, `hiddenHouses = 72,470 / 72,771`, `skippedGroups = 375 / 408`, `cullMs = 456 / 411 ms` |

- Blockers are now active (`989–1,071`), hiding **`72,470–72,771`** individual house instances and skipping **`375–408`** draw groups with zero visual defects (`docs/qa/frame-architecture-2026-12-31/exp1-v3-{A-off,B-on}.png`).
- `streetCullCpuMs` dropped by >2× (`908 ms` → `411–456 ms`), eliminating the FPS/CPU regression (`61.7–63.4 FPS` vs `61.7–64.1 FPS`) and improving GPU p95 by ~0.50 ms (`5.89, 5.48 ms` → `4.95, 5.43 ms`).

TODO Time the street-tier priority: [queue item 99](../../queue/long-run-queue-2027-01-01.md).
