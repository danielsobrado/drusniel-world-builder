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

TODO: Calibrate regression thresholds using repeated hardware runs, add a deterministic sustained multi-chunk flight route and visual continuity capture, and validate complete readiness coverage for every provider.
