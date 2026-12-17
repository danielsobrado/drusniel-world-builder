# Ocean GPU acceptance TODO

**Status: OPEN — waiting for explicit permission to use the native GPU/PC.**
Created 2026-12-13. Last implementation reviewed: `6b4fdfe858dd27a4e79fb48472db0575f0dbff2a`.
This is the dedicated ocean section of the project's long-run queue, linked
from both root agent instruction files. Follow the
[general long-run queue preconditions](../long-run-queue-2026-12-17.md) and
[player movement performance QA guide](../perf-qa.md). Implementation history:
[ocean storm phase II](../plans/ocean-storm-phase-ii-2026-12-12.md).

No new hardware runs or full local repository tests have been executed for
the December 12–13 candidates by the remote coding session. Independent
CPU numerical exercises are not a substitute for repository tests, shader
compilation, readback or real GPU performance. Existing older Phase I evidence
does not certify newer changes. Check for any newer valid local evidence before
rerunning. Do not mark an item passed merely because code or a test exists.

## P0 — Prepare and validate the source (before hardware runs)

- [ ] Pull `main`, record `git rev-parse HEAD`, check clean source and inspect
  intervening changes. The implementation SHA above is a minimum reference,
  not a requirement to roll back newer work. Freeze the exact tested source,
  dependency lock, world/map, seed, assets, configuration and QA fixtures.
- [ ] Review the new test modules and imports, fixture assumptions, shared
  evolution and workgroup dispatch signatures, barrier uniformity, storage
  indexing, packed output channels, compile lifecycle and adaptive cadence.
  In particular, check that tests reference real exports, calculate expected
  credits from actual field/quad counts, and that QA reports fail on missing
  candidate execution rather than silently accepting a fallback.
- [ ] Run targeted CPU tests, then full tests, lint and production build. Fix
  genuine failures on main, rerun affected tests, record unrelated failures
  separately; do not weaken thresholds to obtain a pass.

```sh
npm ci
node --test "test/ocean-fft-*.test.js" "test/ocean-mesh-*.test.js" "test/ocean-short-*.test.js" test/gpu-compute-budget.test.js test/streamed-draw-budget.test.js
npm test
npm run lint
npm run build
```

Dependency installation is only needed if the lockfile/install is stale.
Verify actual test file names and shell glob support on the local Node version.
The project uses Node's built-in test runner. Heavy CPU runs also require
the user's permission if they would disturb PC usage.

## P1 — Native device and correctness gate

Only run after the user explicitly confirms the PC is free and authorizes the
ocean queue. Use the RTX 4080 reference hardware if available, headed native
WebGPU (not SwiftShader/WARP), quiet GPU/CPU, sufficient free RAM/VRAM, no
competing jobs or other agents changing the checkout. Preserve foreground
focus. Record OS, browser, GPU/driver, Three r187 or actual lockfile version,
adapter features/limits and resolution. A different native GPU can provide
correctness evidence, but not a directly comparable RTX 4080 timing baseline.

Start a dedicated local dev server from the frozen source, with no concurrent
edits, in a separate terminal:

```sh
npm run dev -- --host 127.0.0.1 --port 5174 --strictPort
```

Use a unique output directory per SHA/run; paths below are examples for the
first run, not permission to overwrite earlier evidence. Verify server source
before and after each run. Stop the server/windows this task starts afterwards.

- [ ] Capability probe: WebGPU hardware adapter, storage buffers, RG16F array
  targets, timestamp queries, compute limits, workgroup memory. Check 128-wide
  groups and 2 KiB shared memory for the workgroup candidate; record fallback
  explicitly if unsupported. Do not manufacture a speed result when GPU
  timestamps are missing.

```sh
node scripts/probe-ocean-fft-capabilities.mjs --url http://127.0.0.1:5174 --out tmp/ocean-gpu-acceptance/run-01/capabilities.json
```

- [ ] Correctness-only FFT QA, before benchmarking:

```sh
npm run qa:ocean-fft -- --url http://127.0.0.1:5174 --no-benchmark --out tmp/ocean-gpu-acceptance/run-01/correctness.json
```

- [ ] Require native adapter, exit 0, report.pass, no console/shader/validation
  errors, finite fields and all expected cases actually executed.
- [ ] Check the existing CPU-oracle bounds in `scripts/ocean-fft-qa/cases.js`
  (f32 relative 1e-5, absolute 1e-7; half relative 2^-10, absolute 2^-24).
  Preserve per-case tolerances, including geometry/contact and breaker cases.
  Inspect absolute error for near-zero values and leakage between packed
  channels. Do not relax tolerances to accept a candidate.
- [ ] Validate orientation, normalization, wind direction, Nyquist/DC,
  cascade isolation, deterministic repeat/seek, weather rebuild, mips,
  cubic reconstruction, long swell and caustics.
- [ ] Validate all candidate reports: `fusedButterflies`,
  `sharedEvolution` (including packed and combined cases),
  `precomputedTwiddles`, `workgroupLocal`, `workgroupGeometry`,
  `asyncComputeCompile`. Confirm actual candidate activation and expected
  dispatch counts, not merely a successful control fallback.
- [ ] Stress alternate field modes, paused/forward/backward time, same-tick
  geometry demand changes, calm/strong wind, unequal field magnitudes,
  spectrum upload while warm, reconfiguration, device replacement/loss,
  suspension, disposal, resource recovery and WebGL/authored fallback.
- [ ] Verify short-wave height/contact parity, mixed mesh topology seams,
  intermediate morph weights, rapid reversal, recycled slots, failed
  preparation, aged sliced uploads and compute admission deadlines.
- [ ] Verify asynchronous compile-only path creates real async compute
  pipelines, submits zero GPU dispatches during precompile, publishes nothing,
  creates zero new sync compute pipelines on first use, detects backend errors
  and releases retired resources after compilation. Separately measure
  synchronous render/output/mipmap/foam pipeline misses; output precompilation
  is still a follow-up, not implemented acceptance.
- [ ] On failure: retain the raw report/screenshots/console, isolate the
  smallest failing case, fix it, rerun P0 and P1. Do not proceed to promotion.

## P2 — Isolated FFT performance calibration

- [ ] After correctness passes, run the full native benchmark. Repeat with
  unique output paths for at least three valid sessions (more if noisy).
  No parallel runs. Compare only like hardware, viewport, driver, source,
  topology, spectrum, clock, enabled fields and warmup. Preserve rejected runs.

```sh
npm run qa:ocean-fft -- --url http://127.0.0.1:5174 --out tmp/ocean-gpu-acceptance/run-01/benchmark.json
```

- [ ] Inspect `topologies`, `butterflyFusionTiming`,
  `sharedEvolutionTiming`, `clockStates`, `restart`, and
  `asyncComputeCompile`. Compare control against each available arm and
  combined candidates; the existing harness alternates/reverses variant order.
- [ ] Measure slope-only and optional-field workloads separately. The current
  multifield benchmark enables breaker/geometry fields that are off in the
  shipped YAML. Add a narrow slope-only comparison for each contender if
  missing; do not treat multifield savings as production savings.
- [ ] Record GPU compute/output timings, queue-drain throughput, CPU prepare,
  first transform, shader build/compile time, submits, memory, median and
  tail latency (retain samples). Distinguish timestamp-covered work from
  mip-generation and full-frame costs. Run 64/128/256 where supported;
  256 remains research, not a shipping tier.
- [ ] Compare fused vs unfused, shared spectrum on/off, lookup vs trig,
  workgroup-local vs global, packed vs separate, and compile-only vs cold
  first use. Check cache effects, column stride, barriers, memory traffic,
  occupancy, pipeline count and cancellation accuracy. Reject regressions.
- [ ] Confirm resource reclamation after repeated quality rebuilds, inland
  suspension and return, including no growth in live buffers/textures and
  no stale publication. Report measured, not estimated, allocation deltas.

## P3 — Full-world functional, visual and performance acceptance

- [ ] Run the existing native water acceptance harness:

```sh
npm run qa:water:acceptance -- --headed --url http://127.0.0.1:5174 --out tmp/ocean-gpu-acceptance/run-01/water-acceptance.json
```

- [ ] Capture shipped control and an adaptive-only arm with the same
  deterministic fixture poses/time. Confirm the applied patch in the report.
  These runner options are supported; use the project's shell quoting for JSON.

```sh
node scripts/run-coastal-review.mjs --url http://127.0.0.1:5174 --perf --ocean-fft-inspect --out tmp/ocean-gpu-acceptance/run-01/coastal-control
node scripts/run-coastal-review.mjs --url http://127.0.0.1:5174 --perf --ocean-fft-inspect --water-patch '{"sea":{"offshoreFft":{"adaptive":{"enabled":true}}}}' --out tmp/ocean-gpu-acceptance/run-01/coastal-adaptive
```

- [ ] Select identical calm, windy, storm, low sun, lightning, coast, open
  ocean, lake, river, underwater and player-eye-level fixtures. Use existing
  water visual runner/manifest for matched screenshots; add missing motion
  fixtures, do not claim a static image tests temporal quality.

```sh
node scripts/run-water-visual-review.mjs --url http://127.0.0.1:5174 --out tmp/ocean-gpu-acceptance/run-01/water-visual
npm run qa:perf:matrix -- --headed --url http://127.0.0.1:5174 --water-only
```

- [ ] Exercise camera descent/ascent, flight, 360-degree turns, swimming,
  waterline transitions, chunk boundaries, teleport, floating-origin rebase,
  invisible/inland ocean, return after suspension and near-water geometry
  promotion/demotion. Include reflection/refraction, caustics, foam and spray.
- [ ] Adaptive-specific: force repeatable elevated pressure above 60 m and
  >=22 ms frame intervals for 500 ms; verify reduced mode and 20 Hz target
  (subject to scheduler/frame cadence). Verify recovery below 40 m or after
  1000 ms <=18 ms, and protection for near-water geometry, underwater, storm
  >=18 m/s, first publication, seeks, invalid/gapped clocks and forced updates.
  Check `oceanFftAdaptiveReduced`, `oceanFftAdaptiveDeferred`,
  `oceanFftTransforms`, texture generation, maximum stale age and contact
  snapshot. Inspect motion/glints/foam/caustics for temporal aliasing and
  flicker; frame intervals are not GPU timing.
- [ ] For FFT runtime flags and async precompile, the constructor flags are
  QA-only and not normal world configuration. Before full-world A/B, add
  minimal opt-in QA plumbing for the winning candidates and confirm their
  activation in captures. Do not silently enable them in production or
  invent unsupported URL flags.
- [ ] Use frozen same-source A/B arms, identical map, seed, camera path,
  weather, render settings, warmup and resolution. At least three valid
  alternating pairs, five if near noise. Compare p50/p95/p99/p99.9,
  hitches/long tasks, CPU/GPU timings by pass, memory, upload/compile misses,
  and cold entry vs steady-state. Inspect video as well as still captures.
  Run real performance comparison at 1440p on RTX 4080; record actual
  resolution of every run. Do not compare unlike resolutions.
- [ ] Existing phase-II proposed targets (not measurements): total exclusive
  ocean GPU <=3 ms, added CPU <=0.5 ms/frame, added GPU memory <=64 MB,
  no added gameplay synchronous pipeline compilation, no new inland FFT or
  particle pass work. Ensure no visual/physics regression and no material
  p95/p99 degradation beyond repeat-run noise. Report exceptions; do not
  present a target as a measured result.

## P4 — Decision and remaining engineering

- [ ] Record independently accepted/rejected/blocked flags and the evidence
  for each. Prefer a simple measured winner over enabling every candidate.
  Hardware-dependent decisions need a safe default and feature fallback.
- [ ] Promote only after P0–P3 pass for that candidate and the user approves
  production enablement. Keep other flags off. Re-run the acceptance matrix
  on the actual shipping config after any change.
- [ ] Follow-up: integrate accepted async compute precompile with location
  warmup/deferred scheduler; separately evaluate async output render
  pipelines. Measure first-use hitches and readiness, not just compile time.
- [ ] Follow-up: GPU-based quality calibration and adaptive cadence informed
  by reliable measured GPU pressure, not frame intervals alone. Do not add
  dynamic FFT topology changes without binding/physics and transition gates.
- [ ] Update the phase-II plan, this dated TODO, and both agent links with
  results. Keep open tasks unchecked. Commit and push main; no GitHub Actions.

## Evidence log

| Gate | Status | Tested SHA | Adapter | Evidence |
| --- | --- | --- | --- | --- |
| P0 repository checks | Pending | — | CPU | — |
| P1 native correctness | Pending | — | — | — |
| P2 isolated timings | Pending | — | — | — |
| P3 world visual/perf | Pending | — | — | — |
| P4 promotion decision | Blocked by P0–P3 | — | — | — |

For each run append date, exact command, SHA/config fingerprint, adapter,
resolution, warmup and sample count, exit code, report/capture paths,
measured values, failures and next action. Use `tmp/ocean-gpu-acceptance/`
for raw files and commit a concise dated evidence summary under `docs/qa/`.
If interrupted, log the last completed gate and rerun the incomplete arm;
do not mix partial results from different commits. The initial entry records
only the pending state, not hardware results.
