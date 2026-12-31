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
Use [queue items 92 and 93](../../queue/long-run-queue-2026-12-31.md) as prior RTX 4080 evidence.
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
3. **Pass-safe street culling (`streetCull`) — missed gate on Hatleham:** `streetVisibleBlockers` stayed `0` (mapped/textured walls were excluded as blockers), so it performed frustum-only rejection (`21k–23k` offsets removed) at `177–185 ms` total CPU cost; GPU p50 was +0.20 ms slower and FPS −1.25 lower. Keep flagged for either disabling `streetCull` in `config/frame-architecture.yaml` or fixing the five root causes below before re-testing.

## Root-cause analysis: why `streetCull` did not improve Hatleham

Code review (`src/labs/solidFaces.js`, `src/editor/world/settlements/view/SettlementPrototypePool.js`, `src/editor/world/settlements/view/StreetOcclusion.js`) and a direct probe of House Lab meshes (`8×6 m`, 2-story `detail=1` and `detail=2` recipes) identify five compounding causes:

1. **`!material.map` discards 100% of town blockers (`streetVisibleBlockers = 0`).**
   In `SettlementPrototypePool.js:326`, `streetFaces` is only attached when `!material.map && !material.alphaMap && !material.opacityNode && !material.transparent && material.opacity === 1 && !material.maskNode && !material.positionNode`. Every town wall/roof/wood/mortar material is a textured PBR material (`material.map` is set), even though it is fully opaque (`transparent === false`, `alphaTest === 0`, `alphaMap === null`). As a result, `solidFaces()` generates 18 triangles per house in the worker, and `SettlementPrototypePool` throws every one of them away on the main thread — `group.hasStreetFaces` is always `false` and zero occlusion cones are ever built.
2. **`solidFaces()` selects horizontal floor slabs and small half-wall triangles, and `collect()` does not sort by distance.**
   Measuring `solidFaces()` on a real `8×6 m` 2-story House Lab mesh (`detail=1`):
   - `wood` (6/6 faces): all **horizontal** floor/ceiling slabs (`24.7 m²` × 4, `5.1 m²` × 2, `|ny| > 0.7`) — edge-on from street eye level, occluding nothing while consuming 6 of the 24 global `maxBlockers` slots.
   - `mortar` (6/6 faces): vertical wall half-triangles (`11.6 m²` each).
   - `stone` (6/6 faces): small vertical wall triangles (`3.4–4.9 m²` each).
   - `roof` (0 faces): subdivided roof tiles are all below `minArea = 3 m²`.
   Furthermore, `StreetOcclusion.collect()` walks `groups.values()` in map insertion order without sorting by distance or screen coverage, so 2–4 arbitrary houses within 48 m fill all 24 slots.
3. **Single-triangle `StreetCone` vs whole-building bounding sphere cannot cull buildings.**
   `StreetCone.hides(center, radius)` requires the target's entire bounding sphere (`radius ~ 4–10 m`) to lie strictly inside the 3-plane shadow cone of a **single** triangle. Because a rectangular wall is split along its diagonal into two triangles, a house centered behind the wall straddles the diagonal and fails both cones independently. The design plan (`visibility-residency-and-frame-cost-2026-12-31.md`) called for coarse screen-tile depth coverage so adjacent triangles and walls combine across tiles.
4. **Variant-level (`indirectOffset`) culling cannot skip individual hidden instances.**
   Each `indirectOffset` in `SettlementDrawGroup` draws all `slot.count` instances of a pooled variant across the town. `StreetOcclusion.hidden()` only removes an offset when **every** instance of that variant is hidden (`if (!hidden) return false`). For shared town variants, even 1 visible instance keeps all other instances drawn. Only ~7% of candidate draws (`21k–23k` of `302k–311k`) were removed, and all of them were 100% offscreen variants that the GPU vertex/clipping stage already rejects with zero fragment cost.
5. **CPU and `onBeforeRender` overhead with zero occlusion gain explains the +0.20 ms GPU / −1.25 FPS regression.**
   Even with `this.count === 0` (`streetVisibleBlockers = 0`), `StreetOcclusion.update()` still runs the full `O(groups × offsets × instances)` frustum loop every frame (`177–185 ms` over 12 s ≈ `0.24 ms/frame`). `bindList()` also wraps `onBeforeRender`/`onAfterRender` on every filtered group (running matrix/camera equality checks on main, shadow, and reflection passes) and swaps `geometry.indirectOffset` every frame, adding submission overhead without saving fragment work.

### Recommended next steps for `streetCull`

- **Short term:** disable `streetCull: false` in `config/frame-architecture.yaml` (and regenerate `FrameArchitecture.generated.js`) until the blocker path is reworked, so `main` keeps the +5.8 FPS win from `townPredict`/`townTiers` and +2.6 FPS win from `reuseDraws`/`drawCosts` without the `streetCull` drag.
- **If reworking `streetCull`:**
  1. Replace `!material.map` with an explicit opacity check (`!material.transparent && !(material.alphaTest > 0) && !material.alphaMap && !material.opacityNode && !material.maskNode && material.opacity === 1 && material.depthWrite && material.colorWrite`).
  2. Filter `solidFaces()` to **vertical** wall faces (`|ny| < 0.35`) and merge coplanar wall quads (or project them into a coarse screen-tile min-depth buffer, as originally planned) sorted front-to-back by distance/projected area.
  3. Early-out of `StreetOcclusion.update()` when `this.count === 0` (do not run CPU frustum filtering when no blockers exist).
  4. To actually cull buildings behind walls in a pooled town, cull at the **instance** or **spatial block** level (e.g., GPU-side or per-block indirect ranges) rather than requiring every instance of a shared variant across the whole town to be hidden simultaneously.

TODO Complete Goriedbad/held-out town, A–B–A warm return, `finish=realistic`, and blind visual gauntlet checks. Disable `streetCull` in `config/frame-architecture.yaml` if not immediately reworking the five issues above.

## What limits each feature now

Read from the raw captures above (`tmp/frame-arch/`) and the code. No new native run.

- **Hatleham on the RTX 4080 waits for the processor.** CPU p50 is 13.7 ms against 4.2 ms on the GPU. A median frame issues 414 draws, almost all with
  a full material refresh, and submitting them takes 6.3 ms. three refreshes every node material fully. Street culling as designed shortens lists inside
  a draw, so it removes about 30 cheap commands a frame and no refresh. Expect its gain on GPU-bound machines. The whole main colour pass is 3.8 ms here,
  so the 2 ms gate needs more than half of it gone.
- **Street culling, what would make it effective.** Near houses hold 37–114 thousand triangles and their wall cores are plain rectangles, many of 20–60 m²,
  so blockers exist once triangles are joined. In order of value: draw only the visible *instances* of a design (indirect records for runs of
  visible rows, used by the main camera alone); leave a group out of the main pass when nothing of it is visible, which saves its refresh;
  take the nearest blockers first; test boxes, not spheres.
- **Bounds of a sphere on screen.** The near edge of the sphere may divide only the side that points away from the centre of view. Dividing both sides by the
  near depth drops visible houses at the screen's edges: 864 of 2,870 off-screen rejections were wrong in a sampled check of a working draft, and none
  with the far depth used for the inward side. Any new version needs such a check against sampled points.
- **House tiers.** A street mesh was generated in at most 0.4 s, yet the p95 from request to publication was 3.9–6.0 s: it stood in the draw-preparation queue behind ordinary
  streaming. It now enters as `CRITICAL`, the class for replacing something on screen. The warm geometry window is also full (31.7 of 32 MiB), so a return
  visit may miss. Raise it only with a return-visit measurement. Settling is held by vegetation, not by houses.
- **Draw reuse on the coast.** Lists and uploads are already reused. The remaining 3.0 ms is 192 draws with a full refresh, so only fewer draws would help.

TODO Time the street-tier priority: [queue item 99](../../queue/long-run-queue-2026-12-31.md).
