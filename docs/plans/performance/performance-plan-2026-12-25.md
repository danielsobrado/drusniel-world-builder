# Performance plan: culling, detail levels, precalculation, caching

**Date:** 2026-12-25. **Baseline:** `main` at `e360ba17`. Status is in [status.md](../../status.md); native runs are items 82 onwards
of the [long-run queue](../../queue/long-run-queue-2026-12-25.md).

## Context

The goal is a large speed-up with no visible quality loss. I read the code and the 2026-12-25 laptop reports
(`tmp/alloff`, RTX 5050, 1280×720). I ran no new timed runs.

| Route | FPS | Frame p50 / p95 ms | GPU p50 ms | Triangles a frame | Of which small ground plants, debris, shore |
|---|---|---|---|---|---|
| Town | 36.5 | 24.2 / 55 | 23.3 | 20.6 M | 16.7 M |
| Forest | 46.1 | 17.2 / 50.5 | 17.1 | 27.4 M | 23.3 M |
| Coast | 52.2 | 13.8 / 47 | 7.7 | 11.4 M | 11.6 M |

(The plant count comes from a separate estimate, so it can slightly exceed the total.)

**What is wrong**

1. **Ground detail draws everything at full detail.** `StylizedGroundDetailView.js:49` has one band: no detail levels, no
   distance rule, no view culling. The 80 code-made plants have a median of 19,440 triangles for a 0.67 m plant. The November decision
   for "one band" was made when this layer cost 730,000 triangles.
2. **The HLOD horizon culler has never worked with vistas on.** `BackdropHorizon.request` refuses when `view.vista` exists, so it samples
   heights on the main thread instead. In 98 of 98 saved runs it never finished a map or culled anything, at a median of 6 s of
   main-thread time a session. At the coast it takes 2.2 s of a 12 s route, with single frames up to 96 ms.
3. **Stutter from work that cannot be split:** draw preparation units up to 73 ms, town row publication up to 53 ms. In GPU-bound
   scenes, meadow uploads also seem to wait for the GPU (inferred, not traced).
4. **The cache loses work:** about 28% of finished pages are dropped instead of saved (96 of 342 in one run), and the final plant, tree
   and rock placements are never saved.

**Not yet proven:** how many GPU milliseconds finding 1 costs. Triangle share is not time share, so phase 0 measures it first.

**Targets (not predictions), same laptop and routes:** forest GPU p50 17.1 → 10 ms or less; town 23.3 → 14 ms or less; coast frame p95
47 → 33 ms or less; no phase makes any route worse.

**"No quality loss" means:** the nearest plants keep today's geometry; a simpler version is used only where its error is under one
pixel at the real render height; picture differences stay within the difference between two identical runs.

## Phase 0: baseline (small)

- Split the `regionalCost.detail` counter by layer in `src/editor/performance/RegionalRenderCost.js`.
- Add debris, shore, aquatic and town to the layer map in `src/editor/performance/qa/WorldVisualVegetation.js`, so that
  `scripts/run-vegetation-family-cost.mjs` can hide each one.
- Queue two native runs: cost per family; and `?detailVisibility=1` against `main`. That switch already does view culling for two layers, so
  it gives a first number with no new code.
- **Gate:** if hiding all detail layers saves under 3 ms in the forest, do phase 1a only, then go to phase 5 before 1b.

## Phase 1: ground detail (largest expected gain)

**1a. View culling. Changes no pixels.**
- Extend `src/editor/stylized/lod/BudgetedDetailVisibility.js` to all five detail layers. It already has the 12° turn margin and separate
  culling for reflections. It was switched off because of Hi-Z measurements, but it uses no Hi-Z.
- Fix its known costs: `reset()` clones all vertex data (use `instanceGeometryArrays`, which shares the arrays), and it must keep the last selection
  through a rebuild instead of showing everything.
- Skip draws whose selection is empty.

**1b. Detail levels by pixel error.**
- Give each prototype two or three simpler versions. My in-memory test at one pixel of error (1080p): median 19,440 → 407 triangles at 12 m
  and 209 at 25 m. Leaf area falls to 88% at 25 m and 72% at 50 m, so each version must keep at least 97% of its leaf area
  (stop earlier, or widen the remaining leaves).
- Bake them offline, following `scripts/bake-resident-lods.mjs` (stored indices, signature check, `--check` in asset validation). Reuse the attribute-weighted
  simplify call in `scripts/build-mock-people.mjs:104`. A missing or stale bake falls back to full geometry.
- Choose the version per plant in the 1a selection pass, using `projectedLod.js` (`projectedPixelHeightAt`, `wantsHlodProxyByScreenError` with hysteresis).
  Switch with the existing dithered fade.
- Reflections choose by their own resolution (256 px faces), which removes most of their cost too.
- Keep `StylizedGroundDetailView.js` from growing (990 lines): put selection and versions in a new `lod/detail/` folder.
- Settings go in `editor.config.yaml` (`maxScreenErrorPixels: 1`) with a URL override for A/B.

Rough estimate: 23 M detail triangles in the forest become 1–2 M.

## Phase 2: horizon culler off the main thread (small, independent)

- `src/world-partition/BackdropHorizon.js`: accept vista terrain and limit the search to `view.vista.split`, as `sampleBackdrop` in
  `hlod/RegionalSamples.js` does. The inner mesh reaches 15 km; the map needs about 5 km. First check that vista relief only raises
  ground, or subtract it, so that nothing visible is culled.
- `HlodHorizonCuller.js`: never sample on the main thread during play. With no map yet, cull nothing.
- Then count what it culls. If that is almost nothing, switch it off (queue item 53).
- `CanopyStandHlodView.js:523` and `RockClusterHlodView.js:196` also sample far heights on the main thread: move that sampling to the chunk worker.

## Phase 3: remaining stutter (after phases 1 and 2, on new measurements)

- Name the unlabelled `stylized` work first (1.2–2.2 s a route), then fix the largest.
- `StreamedDrawPreparation.js`: estimate cost by kind of draw (new or known pipeline, upload size) instead of one average, and start a
  unit only if it fits.
- If uploads still wait once GPU load is lower, hold non-urgent meadow uploads while the GPU is behind, using `performance/gpu/GpuPassFeedback.js`.
- Send town rows through `SlicedInstanceUploads.js`. **Wait for this:** another session has uncommitted changes in the settlement draw-group files and
  `InfiniteTerrainView.js`.

## Phase 4: caching and precalculation

- **4a. Stop losing pages (small, independent).** `src/cache/DerivedCache.js:360`: keep refused writes in a byte-limited queue and save them when idle.
- **4b. Save final placements.** Add a cache domain for finished tree, bush, rock and detail manifests per chunk, next to
  `PlacementChunkCodec` and `PlacementChunkRecipe`. The key covers the placement page, layer settings, prototype set and local edits. Existing placement rules
  still decide; only their result is stored.
- **4c. Ship the starting area ready-made.** Export the start position's 25 chunks as a cache pack (about 1.3 MB). The earlier benchmark took
  4.1 s to generate 25 chunks and 35 ms to read them. Keep it only if cold start measurably improves.

## Phase 5: overdraw and draw calls (what is left)

- Write tree, bush and detail instances nearest first, so that hidden leaves are rejected early. Tree crowns were measured at up to 16 layers a pixel.
- Rerun `scripts/probe-render-census.mjs`, and merge draws only where the count is still high.

**Not repeated, already measured as slower or useless:** baked visibility, Hi-Z, GPU impostor compaction, two shadow cascades, warming every shader at start.

## Measured 2026-12-25, and what comes next

Results are in queue items 53 and 82–85. GPU p50 fell from 18 to 13.6 ms in the forest, 23.6 to 20.4 in the town and 8.2 to 6.1 on the coast. The first two miss their targets, and the coast runs at
73 FPS instead of 84 while moving: with fewer plants drawn, memory reads get slower on this laptop, whichever way the plants are left out (item 83). The cure is less processor work a frame there.

**Three town ideas, tried in the middle of Hatleham (burg 21), two views, frozen.** The town itself costs 20–21 of 26–28 ms.

| Idea | GPU saving | Verdict |
|---|---|---|
| Leave out houses and props hidden behind other houses | 9.7 and 8.2 ms (25 → 15–17) | Build it. Houses looked the same in both views |
| No town shadows at all, the most any shadow work can save | 5.5 and 3.6 ms | Second; hidden houses already took 2–2.5 ms off the shadow pass |
| Merge districts nearer than 360 m, by cutting the view at 360 m | 5.8 and none | Unclear, and the views are noisy (n 6). After the first two |

The occlusion test hid 221 and 167 buildings and about 1,000 props with boxes of footprint by eave height, in under 50 ms of unoptimised code. It is a prototype in one standing view. The real one belongs in
`SettlementView.inView` and must: hide only what stays hidden until the next selection, as the camera moves; keep houses whose shadow falls into view; count doors, arches and gates as open;
and leave a house out of coverage checks rather than call it missing.

**Next, in this order:** street occlusion; the bake for authored plants; the coast slowdown; then phases 3, 4b, 5 and 4c.

## Order and commits

0 → 1a → 2 → 4a → 1b → measure → 3 → 4b → 5 → 4c. Phases 1, 2 and 4a touch different files and can run in parallel. Each step is its own
commit on `main`, with a switch where it changes drawing. The first commit adds this plan as
`docs/plans/performance/performance-plan-<date>.md`, its index link and a `docs/status.md` row. Each later step updates that row.

## Verification

- **Tests:** extend `detail-visibility`, `scatter-instance-rows`, `scatter-pool-growth`, `hlod-backdrop`, `derived-cache-core` and `projectedLod`. New tests: every baked version is within
  its error and leaf-area limits; the culler never samples on the main thread; vista and plain terrain give a safe map; a refused write is
  saved later; a cached manifest equals a fresh one.
- **Commands:** `npm run test:fast` while working; full `npm test` before each push of streaming, cache or shared code; `npm run audit:placement` for 4b;
  `npm run validate:assets` for 1b.
- **Pictures:** `npm run qa:look` at the four standard poses (`core-deciduous-off-12`, `core-rainforest-off-12`, `edge-deciduous-grassland-off-12`,
  `core-taiga-snow-12`), old build twice to get the noise, then new. Add a walking clip for popping and one water reflection view.
- **Timing:** the three routes above in the order A B B A with `--headed --warmup 8 --settle --gpuTimings 1`. Compare frame p50/p95, GPU p50, triangles, longest frame and
  synchronous shader compiles.
- Picture and timing runs go in the long-run queue and start only when you say the PC is free. Until then a step counts as
  built, not accepted. A step that fails its run is switched off until fixed.
