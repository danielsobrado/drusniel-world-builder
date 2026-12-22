# Player movement critical-path review

## Scope

The review follows player movement through scenery preparation, the main WebGPU pass, and water reflections. The route was the grassland `chunk-cross` fixture at `x=-1869 z=-4003 yaw=142.55359 pitch=-4.58366`. Headed Chromium used an RTX 4080 at 1280 × 720, with an eight-second warmup, a readiness settle, and 20 seconds of measured movement. The results cover one route on one machine.

## Findings

1. **Meadow interaction scrolling.** Each movement update that crosses a texel shifts both the RGBA texture data and the floating-point pressure values. The old path copied, cleared, and restored individual texels through two scratch buffers. The implementation copies rows in place, then clears exposed spans while retaining opaque alpha. It removes 448 KiB of scratch buffers per default 256 × 256 map. Both the body-press and spell-mark maps use the same code. The regression tests check overlapping copies in both directions, clipping, teleport clearing, floating-origin rebases, and texture upload cadence.
2. **Terrain draw submission.** The default runs on `98fa0d94` averaged 6.53–7.29 ms per frame in CPU draw submission, across roughly 217–218 draws including auxiliary passes. The main-pass draw census attributed 1.58 ms per frame to 18.4 terrain-slot draws, the most expensive individual draw family. The terrain slots already share geometry buffers. The proposed experiment batches visible slots by compatible material profile and indexes per-slot textures by layer. Compare submission, GPU timings, and images across wet and dry profiles, a floating-origin snap, and a slot reassignment before adopting it.
3. **Prepared placement reads.** In the first diagnostic capture, 94.2% of 1,205,195 reads returned the same page as the preceding call. The later `a9faa2d0` change filled generated terrain blocks a page at a time. Two diagnostic runs on `f5776fae` still counted 351,661–404,575 reads, with 89.2–89.8% consecutive hits and 68.8–69.6% of reads coming from distance fields. Each hit validates a chunk signature and moves its entry to the tail of a `Map`. A last-page fast path could skip that work, provided edits, replacements, and evictions invalidate it. Both later runs lost native focus, so the counts describe their workload and their timings are excluded.
4. **Minimap recentering.** `MinimapRaster.build` accounted for 254 ms of sampled CPU time in an 18-second diagnostic window on `98fa0d94`. It reuses terrain samples but shades all 36,864 pixels for every default 192 × 192 redraw. At the same scale and terrain revision, a whole-pixel shift can reuse the overlapping raster and shade only the newly exposed strips and their relief borders. The full raster path still covers scale changes, edits, and shifts that change the sampling grid. The bitmap and its coordinates should continue to publish together.

Source entry points are [meadow interaction map](../../../src/editor/stylized/meadow/MeadowInteractionMap.js), [terrain slots](../../../src/editor/InfiniteTerrainView.js), [placement cache](../../../src/editor/world/PreparedPlacementStore.js), and [minimap raster](../../../src/editor/map/MinimapRaster.js).

## Meadow scrolling change

The direct benchmark compared `0f7c4b92` with `2d6c7301` using the default 256 × 256 map on flat ground. It timed only `scroll` calls across 1,500 frames at 75 Hz with constant diagonal movement at about 16 m/s. After a warmup for each implementation, four interleaved runs per version took **475–502 ms** in the control and **25–27 ms** with row copying. The median fell from 487.44 to 25.34 ms across the 1,500 frames, about 0.31 ms per simulated frame. The separate 220-frame comparison matched RGBA bytes, pressure values, ink bounds, peak values, and upload versions through turns, spell stamps, and a teleport.

The four movement runs below used the same route with reflection isolation off. All captures used native WebGPU, kept foreground focus, settled, passed the collision and asset checks, and reported zero browser errors. Endpoint vegetation and terrain counts matched at 5,594 visible instances and 49 resident chunks.

| Run order | Source | FPS | Frame p95, ms | Frame p99, ms | Longest frame, ms | Mean scenery CPU, ms | GPU p50, ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A1 | `0f7c4b92` | 71.63 | 26.580 | 33.900 | 51.0 | 3.908 | 4.127 |
| B1 | `2d6c7301` | 82.03 | 19.000 | 32.166 | 51.2 | 3.562 | 3.741 |
| B2 | `2d6c7301` | 82.81 | 18.525 | 32.945 | 53.8 | 3.501 | 3.830 |
| A2 | `0f7c4b92` | 81.30 | 18.575 | 33.500 | 44.7 | 3.765 | 3.822 |

Mean scenery CPU was lower in both candidate captures. The control runs differed by 8.0 ms at frame p95, and the second pair was within 0.05 ms on that metric. These runs verify the route and provide a check on frame pacing. The direct benchmark measures the scrolling gain.

The first full suite passed 5,916 of 5,917 tests. The remaining test still inspected the removed scratch buffer. Its assertion now checks that the published texture clears the red pressure channel and retains the spell marks. Both meadow test files pass after the correction (10 tests total). ESLint on the changed JavaScript files, the natural UI check, resident LOD validation, and the production build also pass.

The repository-wide `npm run verify` stops at an unused `float` import in `test/understory-shadow-transmittance.test.js`. Running asset validation separately reports a stale tree-impostor source hash for `AuthoredFoliageMaterial.js`. Both issues are present on the control revision.

## Reflection-layer isolation

The existing `renderLayerIsolation` switch changes participation in auxiliary passes. All four `98fa0d94` timing runs settled, kept native foreground focus, passed collision checks, and reported zero browser errors.

| Run order | Isolation | Draws per cube face | Cube CPU per face, ms | Frame p95, ms | Longest frame, ms |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 | Off | 144.7 | 6.88 | 31.24 | 68.2 |
| 2 | On | 91.5 | 7.08 | 30.60 | 666.3 |
| 3 | On | 92.9 | 4.87 | 31.10 | 59.3 |
| 4 | Off | 147.4 | 5.88 | 27.43 | 50.8 |

The switch consistently reduced cube draws. The frame-time results differed between pairs. The 666.3 ms gap followed a 665.8 ms main render callback, with 655 ms attributed to the diagnostics' aggregated `other` draw category. No reflection capture ran in that callback. An earlier separate profile on the default path had a 60.8 ms gap after a callback that spent 32.7 ms on a cube reflection capture. The observations point to more than one source of long frames. The isolation setting remains opt-in. This comparison exercised the whole switch, while the [pass-specific rendering plan](../../plans/pass-specific-rendering/README.md) describes the experiment that isolates detail omission.

## Reproducing the review

Use the [player movement performance QA guide](../../guides/qa/perf-qa-2026-12-22.md) for the native focus, readiness, and browser checks. Start the frozen snapshot server for the desired revision in one terminal and run the movement harness in another.

```powershell
node scripts/serve-world-visual-snapshot.mjs 98fa0d94 5198
node scripts/run-perf-qa.mjs --headed --url http://127.0.0.1:5198 --qa chunk-cross --x -1869 --z -4003 --yaw 142.55359 --pitch -4.58366 --warmup 8 --settle --settleTimeout 120 --duration 20 --gpuTimings 1 --hitchMs 16.667 --out tmp/critical-path-review-dec01/repeat.json
```

For the reflection comparison, add `?renderLayerIsolation=1` to the URL. For CPU attribution, add `--cpu-profile tmp/critical-path-review-dec01/repeat.cpuprofile` on a separate diagnostic run. Use the callback preceding a long frame interval when attributing a stall. Raw timing reports and the profile were saved locally under `tmp/critical-path-review-dec01/`. The four reflection captures are named `frozen-grass-timing.json`, `frozen-grass-isolation.json`, `frozen-grass-isolation-2.json`, and `frozen-grass-timing-2.json`.

For the meadow comparison, serve `0f7c4b92` and `2d6c7301` separately and use the same harness command on both. The raw reports are `meadow-control-a1.json`, `meadow-candidate-b1.json`, `meadow-candidate-b2.json`, and `meadow-control-a2.json`. The direct benchmark results are in `meadow-commit-bench.json`. Run `node --test test/meadow-interaction-press-disc.test.js tests/meadowInteractionCadence.test.js` to check texture and pressure behavior.

## Follow-up optimizations

`cb5e911c` implements three follow-up findings. The comparisons below use `a2f7c72b` as the control.

- **Understory clearance.** Compute the footprint's bounding radius once per candidate and calculate rotation only after an obstacle passes the distance check. All 4,800 placement decisions matched in synthetic tests with 24–768 obstacles per fixture. The isolated timing runs are in `understory-shipped-probe.json`.
- **Coastal swash.** Keep the bounded diffraction lattice across window moves and reset it when the world terrain revision changes. Fourteen windows moving by 8 m produced byte-identical textures, including after a headland edit. Ray probes fell from 7,103 to 1,474 at high quality and from 12,159 to 2,194 at ultra. The counts are in `swash-shipped-probe.json`.
- **Startup terrain.** When startup has a saved world or a loadable preset, allocate renderer resources first and wait to request terrain until world loading finishes. Recovery uses the saved orbit target, player position, or flight camera. A rejected incompatible preset still filled the procedural fallback before its first frame.

The 47 focused tests, ESLint on the changed files, and the production build passed. The shoreline probe measures ray queries and the understory probe measures isolated placement work.

The startup probe used headless Chromium with native WebGPU on the RTX 4080. Both builds loaded the same embedded version 6 world with a distinctive tile edit. It counted terrain slot assignments and inspected the visible pages when the first-frame signal reached the harness.

| Build | Assignments before preset | Assignments after preset | Visible pages at check | Navigation to first frame |
| --- | ---: | ---: | ---: | ---: |
| `a2f7c72b` | 49 | 98 | 12 | 35.96 s |
| `cb5e911c` | 0 | 49 | 49 | 33.60 s |

Both runs showed the preset's edited tile and recorded zero browser errors. These are assignment counts, which include cancellations and repeat assignments. The elapsed times come from one diagnostic pair. Local reports are `boot-validated-control.json`, `boot-validated-candidate.json`, and `boot-embedded-candidate.json` for the incompatible preset.

The device-loss probe on `58e092f4` restored flight and issued 49 terrain assignments, beginning at the saved camera's chunk `(4, 4)`. It reported one Three.js attribute disposal exception during renderer teardown. The earlier recovery report on `6d7ee8c2` records the same exception. See `boot-flight-recovery-device-loss.json` and `tmp/renderer-recovery-qa/report.json`.

## Scenery input and culling reuse

The next pass covers four sources of repeated work in foliage placement and draw preparation. The control is `9668d424`. `c3e319ec` implements the changes and `52f3466d` keeps the bush cache at a single 128-chunk limit across edits.

| Path | Change | Isolated check |
| --- | --- | --- |
| Ground detail | Reuse each chunk's obstacle inputs across build slices and cache hits. Validate published tree, rock, bush and debris sources when their revisions change. Array identity detects a replacement at the same count. | Ten slices reuse the first nine tree-provider reads. Moving a tree onto a plant clears the blocked placement. An unrelated obstacle revision reuses the completed manifest. |
| Bush scatter | Share evaluated candidates by source chunk and scatter index. Each manifest still applies its own blockers and spacing. | Evaluations in the 5×5 audit fixture fell from 99,000 to 21,560. Advancing one column fell from 19,800 to 3,080. All 5,717 placements matched. The regression test covers boundary reuse, rejected candidates, blocker changes, and edits. |
| Terrain revision keys | Memoize the exact per-chunk signature by neighborhood size and tracker revision. Bound the memo to 1,024 entries. | In the audit fixture, 8,000 samples after an edit used 16 distinct chunk signatures across 32,000 requests. The zero-edit fast path still applies. |
| Tree impostors | Prepare billboard axes and view-projection data once per camera pass. Reuse the extracted planes across batches. Main and reflection views use their own camera data. | The test checks the exact uploaded plane values and one matrix preparation per view, including a floating-origin recull and a distinct reflected camera. Each GPU batch retains ownership of its plane buffer. |

This command runs the focused regression cases.

```powershell
node --test tests/groundDetailManifestStreaming.test.js tests/bushManifestStreaming.test.js tests/stylizedChunkRevisionTracker.test.js tests/treeImpostorRuntime.test.js tests/stableScatterManifest.test.js tests/scatterClustering.test.js
```

The deterministic `edited-world` harness ran on the frozen control and candidate with two seconds of warmup, settling enabled, and six seconds of measurement. Both ran at 1280×720 in native headless Chromium with WebGPU on the RTX 4080.

| Metric | `9668d424` | `52f3466d` |
| --- | ---: | ---: |
| Bush clustering field builds plus cache hits | 371,948 | 80,040 |
| Mean scenery CPU per frame | 7.90 ms | 5.00 ms |
| Frame interval p95 | 66.68 ms | 34.30 ms |

Both runs applied two terrain edits, had zero browser errors, and ended with 49 resident terrain chunks and all nine collision chunks ready. The final counts matched for near bushes (1,359), proxy bushes (2,049), ground detail (1,119), and forest debris (605). The bush counter includes pre-measurement work. Frame timings come from one diagnostic pair. The raw reports are `followup-control-edited.json` and `followup-candidate-edited.json` under `tmp/critical-path-review-dec01/`.
