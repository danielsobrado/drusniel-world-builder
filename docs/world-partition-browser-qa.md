# World Partition browser acceptance

Run locally with the dev server and a native hardware WebGPU browser. The runner uses the existing GPU lock, visual QA map importer and canonical environment-look fixture poses. No CI workflow is required.

```sh
npm run dev
# In another terminal, on the hardware host:
npm run qa:world-partition -- --runs 1 --cycles 1
npm run qa:world-partition -- --runs 2 --cycles 5 --out tmp/wp-endurance.json
npm run qa:world-partition -- --runs 1 --cycles 2 --pressure-mib 512 --out tmp/wp-pressure.json
```

On Windows/WSL use native Windows Node and Playwright Chromium to exercise the host GPU. Install Chromium with `npx playwright install chromium` if needed. Use `--url` for a different dev server, `--partition on|off|both` for isolated diagnosis, and `--config` for a custom YAML route. Do not run concurrent GPU workloads. Headed is the default; `--headless` is diagnostic only.

## Protocol

- Both variants run in separate fresh browser processes; pair order alternates between repetitions. Browser profiles are fresh, not guaranteed cold driver or OS shader caches.
- The dev-only `qaWorldPartition` switch changes partition admission before manager construction, leaving the rest of the renderer unchanged. Both variants enable the existing regional retirement budget and GPU timing instrumentation. A supplied pressure limit changes that budget in the QA page only. The pressure run fails coverage if the threshold is never exceeded or if the enabled partition never reports active pressure.
- Procedural forest, grassland and taiga, followed by frozen imported Astalor town, snow and tundra locations. Each visit measures the camera-cut transaction, actual player-entry release, 360-degree turn, forward sprint, reversal and scenery settling. Routes record distance and visited chunks; they do not simulate continuous travel between distant biomes.
- Return to the first pose of each world and settle after every cycle. Compare resource snapshots at these matched anchors rather than comparing different biomes' resource footprints.
- Hardware, frame counts, cut and entry times, p50/p95/p99 and severe frame intervals, sampled WebGPU render pass p95, fixed and deferred CPU gauges, upload and compile deltas, streaming queues, readiness, memory and browser errors are written to JSON after every phase. Partition-only metrics are null for the disabled variant.
- Comparison deltas are on minus off; negative frame-time deltas favor partitioning. A/B pairs with a failed check are excluded. Movement paths may diverge because the same wall-clock input does not guarantee the same simulated distance; inspect distance and chunk counts before interpreting performance comparisons.

## Acceptance and interpretation

The runner exits nonzero for browser errors, failed phases, an unverified hardware adapter, failed terrain/collision or entry readiness, insufficient player movement, no observed chunk crossing, or an unexercised explicitly requested pressure condition. A motion sample is not a screenshot-level assertion of visual quality. The report records memory growth; it does not automatically declare a leak or enforce uncalibrated performance thresholds.

Frame intervals measure browser pacing, not CPU/GPU execution separately. GPU timestamps sample render passes and exclude compute and uploads. CPU gauges are sparse samples, not full distributions; detailed snapshots occur outside measured phases and may perturb adjacent frames. Renderer-reported memory and tracked allocations are not physical VRAM. Actual screenshots, GPU/driver tools and repeated settled-anchor trends remain necessary for visual and memory acceptance.

## Continuous flight and visual review

Each world/cycle now includes an out-and-back flight starting at its first fixture pose. The default route covers 12 chunk widths in each direction, with 360 spatial steps per leg (721 rendered positions including both endpoints). It uses the existing free-flight camera and the ordinary terrain streaming and floating-origin update, rather than repeated camera cuts. The starting cut is outside the measured flight phase. The same canonical horizontal positions are visited in both variants; terrain height estimates, wall-clock velocity, and frame timing can differ. This is fixed-spatial-step stress, not a fixed metres-per-second gameplay benchmark.

The report includes visited chunks, missing focus-terrain frames and longest consecutive missing run. It also records publication-loss candidates when the same cell loses previously available terrain, tree records or a sampled settlement representation. Same-cell terrain publication loss fails the run; tree and settlement candidates require review because valid culling and LOD transitions can change their records. Terrain publication does not establish that pixels were visible, and shared instance records cannot prove an individual tree was rendered. Settlement probes are sparse and can miss short gaps.

For a separate visual review:

```sh
npm run qa:world-partition -- --runs 1 --cycles 1 --video --out tmp/wp-visual.json
```

Video artifacts are stored under `wp-video` beside the report. Use the bounded event log (canonical cell, position, route step and browser timestamp) to investigate suspect transitions. The video run is diagnostic only: capture overhead changes frame pacing, so its A/B performance comparisons are suppressed and the baseline comparator rejects it.

## Hardware regression baseline

On the target host, with the same browser, renderer settings, viewport, route, GPU and power settings:

```sh
npm run qa:world-partition -- --runs 3 --cycles 2 --out tmp/wp-baseline.json
# After the change, restart the dev server on the candidate revision:
npm run qa:world-partition -- --runs 3 --cycles 2 --out tmp/wp-candidate.json
npm run qa:world-partition:compare -- tmp/wp-baseline.json tmp/wp-candidate.json
```

The comparator requires complete schema-v2 reports with both partition variants, at least two independent runs per variant, matching phase coverage and matching hardware/browser metadata and route configuration. It compares medians of per-run measurements separately for each variant and phase. It rejects video, headless, failed or incomplete runs. Missing metric samples are unverified and cannot pass a configured gate. The local Git revision is recorded for provenance, but it does not prove the server is serving that exact revision; use a clean checkout and restart the server.

The default policy in `scripts/fixtures/world-partition-regression.yaml` allows the larger of a relative and absolute change, for example p95 +10% or +2 ms, p99 +15% or +5 ms, renderer bytes +10% or +64 MiB, and missing focus terrain fraction +0.005. These are provisional engineering tolerances, **not measured hardware acceptance limits**. Pass an alternate policy YAML as the third comparator argument if calibration requires different tolerances. The comparator writes `tmp/world-partition-regressions.json` and exits nonzero on failure or unverified checks.

TODO: Run the full browser suite on native hardware, calibrate the policy against independent repeated runs, add pixel-level temporal validation with controlled camera/lighting, and verify full renderer readiness coverage.
