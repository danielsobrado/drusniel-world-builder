# QA warmup budget and far-terrain start

Companion to the [player movement performance QA guide](perf-qa-2026-12-22.md).

## Why warmup was slow

`settlement-approach --warmup 8 --settle` on `d7650d59` waited another 84–92 s
to settle in the first four LOD-sweep captures. Per-second queue snapshots
(`lodBaseline.settleSamples`) showed:

- Preparation shared a 3 ms per-frame target, while the player stood still.
- Draw preparation needs strict slack inside a 6.94 ms frame. With about 11 ms
  of fixed work there was none, so it relied mainly on its reserved turn, taken
  after four waiting frames.
- `MacroFarTerrainView.isActive()` stayed false until its first budgeted
  `update`. Until then, imported worlds used the procedural-world tree limit.
  At about 35 s the tree window grew from 49 to 121 chunks, which needed a
  second round of placement fields and rock manifests.

The `vegetation` blocker is the whole scenery preparation status. It includes
far terrain, settlements, geology and draw preparation.

## What changed

**Warmup budget, QA only.** With `--settle`, `PerfQaHarness.warmingUp` is true
during warmup until the first frame on which every readiness check passes.
`DeferredWorkBudget.setWarmup` then uses a 25 ms work cap and a 40 ms frame
target, and lifts the bound queues' time and build-count caps. Upload limits
and `drawPreparation.meshesPerFrame` do not change. If a check fails during the
60-frame hold, the warmup budget returns until every check passes again.

The harness advances its phase before the budget is set each frame, so the
first measured frame uses the gameplay budget, even after a settle timeout.
Warmups without `--settle` are unchanged.

**Far terrain, gameplay and QA.** `isActive()` resolves the generator itself, so
imported worlds request the full tree window from the start. Far terrain also
takes a turn in the `SceneryWorkScheduler` rotation. Its existing call in the
frame loop remains and uses any budget left over.

## Comparing captures

Settle time, and counters that include warmup, are not comparable across this
change. The far-terrain change also affects gameplay streaming, so use an A/B
for pacing. Do not add captures from this change to a sweep of an older
revision.

Measurement also starts with more terrain-material pages already baked: 80–85
against 26–27 on the settlement route, and 57–60 against 30–34 on grassland. The
most resident at the end of a run was 8.9 MB; the cap is 96 MiB.

## Validation

`npm test` on `13d81189` passes: 5,717 of 5,717. ESLint passes on the changed
files.

### A/B, 2026-11-29

Frozen `5777b628` (before) against `13d81189` (after), headed, real GPU. Three
alternating pairs per route, always before then after, with
`--warmup 8 --duration 20 --settle --settleTimeout 240 --gpuTimings 1
--hitchMs 16.667 --lodBaseline 1`. Grassland is `chunk-cross` from
`x=-1869 z=-4003`, yaw 142.55359, pitch -4.58366. All 12 runs exited 0, settled,
kept native focus, had no browser errors and passed the collision gate. No
competing browser, test or build was found at the run boundaries. One background
process, the Kingston RAM lighting driver, was using about one CPU core just
before the A/B.

One discarded run per arm filled the Vite caches first. Both exited 1 because
their 1 s warmup, without `--settle`, ended with 0 of 9 collision chunks ready.

Values are listed in run order. Settle wait excludes the fixed 8 s warmup.

| Route | Metric | Before | After |
|---|---|---|---|
| `settlement-approach` | Settle wait, s | 91.2, 91.1, 80.6 | 60.2, 61.3, 52.7 |
| | Average FPS | 56.0, 56.3, 63.6 | 65.3, 57.1, 61.2 |
| | p95, ms | 34.2, 33.4, 30.5 | 31.0, 34.1, 31.5 |
| | p99, ms | 50.5, 38.3, 40.1 | 47.0, 44.0, 36.5 |
| | Max, ms | 88.2, 97.6, 90.7 | 100.4, 91.2, 98.5 |
| | Frames over 16.667 ms | 490, 607, 303 | 216, 557, 407 |
| | Frames over 33.4 ms | 67, 55, 40 | 33, 66, 30 |
| Grassland | Settle wait, s | 63.9, 100.9, 62.4 | 52.2, 52.3, 52.2 |
| | Average FPS | 79.3, 79.1, 73.0 | 78.2, 78.6, 79.0 |
| | p95, ms | 20.8, 19.7, 25.5 | 20.8, 20.1, 21.4 |
| | p99, ms | 31.8, 32.5, 33.8 | 33.9, 33.8, 32.6 |
| | Max, ms | 325.1, 325.3, 305.4 | 306.8, 349.5, 337.4 |
| | Frames over 16.667 ms | 124, 120, 207 | 144, 129, 112 |
| | Frames over 33.4 ms | 11, 14, 18 | 17, 19, 14 |

**Settle wait.** The median fell from 91.1 to 60.2 s on the settlement route
(34%) and from 63.9 to 52.2 s on grassland (18%). Every pair improved. The
100.9 s grassland run is unexplained: its placement-field queue filled at about
54 s, against 15 s in the first grassland run.

**Pacing.** Every pacing range overlaps between arms, so there is no clear
regression or improvement. Three runs per arm cannot rule out a small one. Both
arms have a grassland frame of over 300 ms.

**Instance counts.** The rock, near, impostor and fallback tree, understory and
bush counts at the start of measurement are identical in all runs of a route.
Ground detail differs by 4–5 instances in one run per route: an after run on
settlement and a before run on grassland. Some end-of-run counts differ:

- Grassland `rockPlacementInstances` is 1,756 before and 1,781 after in all
  three pairs. The arms agree until each after run publishes an update in the
  last 0.02 s. The before runs end without it, so they do not show whether they
  would reach 1,781. `rockNearInstances` is 1,178 in every run.
- In settlement pair 2, `treeImpostorInstances` is 8,695 before and 8,633
  after. Before run 3 also passes through 8,633, so that value is not new.

### What still takes time

Timelines were read for one or two runs per arm on each route, and the draw
queue for all three settlement after runs and the first grassland one.

- On settlement, the last tree-manifest work moved from 88 s (before run 1) to
  38 s and 30 s (after runs 1 and 3). The after runs request all 121 chunks from
  the first sample.
- On grassland, both arms peak at 49 queued tree manifests, so the window change
  probably explains none of that gain.
- Draw preparation finishes last in the after runs. Its queue is over 100 meshes
  by 13–23 s. On settlement it grows again to about 230–240 at 39–46 s, and the
  last 13–17 s are mostly spent draining it. `meshesPerFrame` is still 2, and
  longer warmup frames give it fewer turns. That cap is the likely limit, but
  raising it has not been tested.

### Not covered

- The A/B measures both changes together and cannot attribute the gain to either.
- Measurement starts after settling, so it does not cover gameplay pacing during
  startup, when the larger tree window is first requested.
- No visual check, production build, reversal, revisit or post-movement recovery
  run was done.

## Affected sweep capture

A full test run started during this work overlapped the measured phase of the
sweep's `settlement-approach-admission-on-120s-2` capture (about 08:04:42–08:05:02
local time; tests from 08:04:43 to about 08:05). Do not use that capture's
timing results. The sweep's end-of-run check did not catch it, because the
tests had already been stopped. The original exited 3. Use
`settlement-approach-admission-on-120s-2-retry`, which exited 0 on the same
snapshot.
