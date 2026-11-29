# QA warmup budget and far-terrain start

Companion to the [player movement performance QA guide](perf-qa.md).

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

## Validation

- The targeted tests for the budget, settle gate, scheduler and far terrain
  pass, and so does ESLint on the changed files.
- Pending: the full test suite, and a warmup, pacing and instance-count A/B. The
  LOD sweep was using this machine, and its runner stops if it finds
  `node --test` running at a run boundary.
- The warmup speedup has not been measured.

A full test run started during this work overlapped the measured phase of the
sweep's `settlement-approach-admission-on-120s-2` capture (about 08:04:42–08:05:02
local time; tests from 08:04:43 to about 08:05). Do not use that capture's
timing results. The sweep's end-of-run check did not catch it, because the
tests had already been stopped.
