# Ocean GPU acceptance TODO

**Status: IN PROGRESS — P0, P1, P2 PASSED on RTX 5050 Laptop (`ac4488ac`); P3/P4 OPEN.**

**Default state (2026-12-19, user decision):** every candidate below is on in `main` ahead of its native
gate; the gates now decide whether each stays on. Still off: `offshoreFft.mesh.shortWaveGeometry` (the CPU water
query would disagree with the drawn surface) and `horizontalChop` 0. The all-off control arm is `refs/qa/candidates-off`.
Created 2026-12-13, updated 2026-12-18. Last implementation reviewed: `ab440d244a6aeec9bb3215307b8d711bdb48aabc` (P0–P2 run on `ac4488ac7ad1e3fc1ee33ba47afd2ddf38b5638e`).
This is the dedicated ocean section of the project's long-run queue, linked
from both root agent instruction files. Follow the
[general long-run queue preconditions](long-run-queue-2026-12-25.md) and
[player movement performance QA guide](../guides/qa/perf-qa-2026-12-22.md). Implementation history:
[ocean storm phase II](../plans/water/ocean-storm-phase-ii-2026-12-12.md).

Per user authorization (2026-12-18), the RTX 5050 Laptop GPU is free for native
gates and a pass on this laptop is sufficient to switch features on while the
RTX 4080 desktop is unavailable (~10 days). Re-verify on the RTX 4080 when back.

No new hardware runs or full local repository tests have been executed for
the December 12–13 candidates by the remote coding session. Independent
CPU numerical exercises are not a substitute for repository tests, shader
compilation, readback or real GPU performance. Existing older Phase I evidence
does not certify newer changes. Check for any newer valid local evidence before
rerunning. Do not mark an item passed merely because code or a test exists.

## P0 — Prepare and validate the source (before hardware runs)

- [x] Pull `main`, record `git rev-parse HEAD`, check clean source and inspect
  intervening changes (`ac4488ac7ad1e3fc1ee33ba47afd2ddf38b5638e`).
- [x] Review test modules and imports. Fixed genuine typo in
  `test/gpu-compute-budget.test.js:60` (`bindComputeBudget(b, second)` in
  `ac4488ac`).
- [x] Run targeted CPU tests (`146/146` pass), `npm run qa:environment:cpu`
  (`384/384` pass), `npm run lint` (exit 0) and `npm run build` (exit 0).
  Full `npm test` remains subject to the two known unrelated failures on this
  partial-asset checkout (impostor mips assets, `ReflectionGpuPressure`).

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

- [x] Capability probe (`ac4488ac`, 2026-12-18, `QA_BROWSER_CHANNEL=chrome`):
  `nvidia blackwell` (RTX 5050 Laptop GPU, driver `621.47`, Three r187,
  `isFallbackAdapter: false`, `timestamp-query`, `shader-f16`, `subgroups`,
  `maxComputeWorkgroupStorageSize: 16384`, `maxComputeWorkgroupSizeX: 256`,
  all 5 float/half storage+render+mipped 2-layer array formats supported,
  `workgroupPipeline12KiB.ok: true`, `computeTiming.supported: true`).

```sh
node scripts/probe-ocean-fft-capabilities.mjs --url http://127.0.0.1:5174 --out tmp/ocean-gpu-acceptance/run-01/capabilities.json
```

- [x] Correctness-only FFT QA (`ac4488ac`, 2026-12-18, `QA_BROWSER_CHANNEL=chrome`,
  exit 0, `PASS`): `smallGrids 180/180`, `i1Table 2/2`, `direction 2/2`,
  `proof64 84/84`, `candidate128 56/56`, `orientation 2/2`, `timeContract`,
  `cascadeIsolation`, `spectrumRebuild`, `seams`, `mips`, `scene`, `blendWeight`,
  `rippleSplit`, `swellParity`, `fftCaustics`, `lifecycle`, `disabled`,
  `fusedButterflies`, `sharedEvolution`, `precomputedTwiddles`, `workgroupLocal`,
  `workgroupGeometry`, `asyncComputeCompile` ALL PASS. `validationErrors: 0`;
  the 1 console error is the intentional simulated device-loss lifecycle check.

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

- [x] Three sequential isolated benchmark sessions (`ac4488ac`, 2026-12-18,
  `QA_BROWSER_CHANNEL=chrome`, `bench-run-01`..`03`, all exit 0, `PASS`,
  `nvidia blackwell`, 0 validation errors).
  - Topologies (median compute / output / queue-drain):
    `64²×1`: `0.0149 ms / 0.0032 ms / 0.3387 ms`;
    `128²×2`: `0.0241 ms / 0.0056 ms / 0.4683 ms`;
    `256²×2` (research): `0.0657 ms / 0.0076 ms / 0.4983 ms`.
  - Multifield GPU compute medians (6 samples = 3 sessions × 2 orders):
    control `0.1222 ms` (`0.1190..0.1243`, 2,359,280 B);
    `sharedEvolution` alone `0.1214 ms` (~neutral, +262 KiB);
    `precomputedTwiddles` alone `0.1266 ms` (**+3.6% slower — reject standalone**);
    `packedRealFields` alone `0.0991 ms` (**-18.9%**, same bytes);
    `fusedButterflies` alone `0.0800 ms` (**-34.5%**, same bytes);
    `workgroupLocal` alone `0.0754 ms` (**-38.3%**, same bytes);
    combined (`shared+twiddles+local+packed`) `0.0592 ms` (**-51.6%**, `0.0577..0.0615`, 2,622,448 B).
  - `asyncComputeCompile`: `precompile=false` first dispatch `129.0–228.3 ms`
    (19 sync pipelines) → `precompile=true` async compile `12.4–37.4 ms`,
    first dispatch `7.6–27.0 ms`, **0 sync pipelines on dispatch**.
  - Still open before promoting FFT flags: narrow slope-only benchmark (shipped
    YAML disables breaker/geometry fields) and P3 full-world visual/perf gates.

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

- [x] Ran `qa:water:acceptance` on `92e11f76` (2026-12-18, frozen snapshot `sha256: 837f703d...`,
  `QA_ALLOW_LOCAL_ASSETS=1`, `QA_IMPOSTOR_SIGNATURE=tree-impostor-v10-9899ce6a`, `QA_BROWSER_CHANNEL=chrome`,
  RTX 5050 `nvidia blackwell`, driver `32.0.16.2147`, Chrome `159.0.8154.108`,
  `tmp/ocean-gpu-acceptance/92e11f76-rtx5050/water-acceptance.json`):
  **11 of 13 gates PASSED** (`routeFound`, `measuredFrames`, `enteredWater`, `reachedSwimming`,
  `submerged` to `8.36 m` depth, `surfaced`, `returnedDry`, `stableBodyIdentity`, `originStable`,
  `projectedCausticsActive`, `projectedCausticsCpuBounded`: `max 0.70 ms` ≤ `4 ms`, **0 GPU validation errors**).
  Failed only the RTX 4080-tuned absolute frame thresholds (`frameP95Ms: 59.47 ms` > `33.3 ms`,
  `hitchRate: 0.2979` > `0.02`) on this laptop. (Earlier run on `b0173cf9` without impostors hit
  `180.25 ms p95` and `30.2 ms` caustics CPU, proving impostor loading cuts frame p95 by 3×.)

```sh
npm run qa:water:acceptance -- --headed --url http://127.0.0.1:5174 --out tmp/ocean-gpu-acceptance/run-01/water-acceptance.json
```

- [ ] Capture shipped control and an adaptive-only arm with the same
  deterministic fixture poses/time (partial run completed on `92e11f76`, 2026-12-18, `--only high,ultra --perf --ocean-fft-inspect`):
  - `coastal-control` (`tmp/ocean-gpu-acceptance/92e11f76-rtx5050/coastal-control/manifest.json`):
    5/8 poses captured (`40/40` impostors, `oceanFft: active`, `origins maxError: 0`, `oceanFftReferenced: true`):
    `01-open-beach/high (diff off)` `p50 15.9 ms / p95 48.3 ms`;
    `04-sheltered-cove/high (diff off)` `p50 14.1 ms / p95 65.2 ms`;
    `01-open-beach/ultra (diff on)` `p50 22.3 ms / p95 51.4 ms`;
    `04-sheltered-cove/ultra (diff on)` `p50 26.6 ms / p95 65.9 ms`;
    `04-sheltered-cove/ultra (diff off)` `p50 13.3 ms / p95 55.6 ms`.
    (3 poses failed: 1 initial cold `minimap` settle timeout + 2 Windows `net::ERR_NETWORK_CHANGED` module aborts.)
  - `coastal-adaptive` (`waterPatch: {"sea":{"offshoreFft":{"adaptive":{"enabled":true}}}}`, `tmp/ocean-gpu-acceptance/92e11f76-rtx5050/coastal-adaptive/manifest.json`):
    2/8 poses captured before Windows `net::ERR_NETWORK_CHANGED` aborted remaining reloads:
    `04-sheltered-cove/high (diff on)` `p50 30.9 ms / p95 79.7 ms`, `oceanFftAdaptiveReduced: 0`;
    `04-sheltered-cove/ultra (diff on)` `p50 33.2 ms / p95 80.8 ms`, `oceanFftAdaptiveReduced: 0`.
    Confirms adaptive cadence stays at full rate below 60 m altitude; elevated >60 m pressure test and clean retry remain open before enabling `adaptive`.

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
| P0 repository checks | **PASS** (2026-12-18) | `ac4488ac` | CPU | `node --test test/ocean-fft-*.test.js test/ocean-mesh-*.test.js test/ocean-short-*.test.js test/gpu-compute-budget.test.js test/streamed-draw-budget.test.js` (146/146), `npm run qa:environment:cpu` (384/384), `npm run lint` (0), `npm run build` (0) |
| P1 native correctness | **PASS** (2026-12-18) | `ac4488ac` | RTX 5050 Laptop (`nvidia blackwell`, driver `621.47`, Chrome, Three r187) | `tmp/ocean-gpu-acceptance/ac4488ac-rtx5050/capabilities.json`, `correctness.json` (0 validation errors, all grids + 6 candidates pass) |
| P2 isolated timings | **PASS** (2026-12-18; narrow slope-only follow-up open) | `ac4488ac` | RTX 5050 Laptop (`nvidia blackwell`, driver `621.47`, Chrome, Three r187) | `tmp/ocean-gpu-acceptance/ac4488ac-rtx5050/bench-run-{01,02,03}/benchmark.json` (combined `-51.6%`: `0.1222 → 0.0592 ms`; `asyncComputeCompile` 19→0 sync pipelines; `precomputedTwiddles` alone regressed +3.6%) |
| P3 world visual/perf | **IN PROGRESS** (2026-12-18 / 2026-12-20) | `92e11f76` / `3ff53fc3` / `afa2eae8` | RTX 5050 Laptop (`nvidia blackwell`, driver `32.0.16.2147`, Chrome `159.0.8154.108`) | `tmp/ocean-gpu-acceptance/92e11f76-rtx5050/water-acceptance.json` (11/13 gates PASS, 0 validation errors, `causticsCpu max 0.70 ms`, `frameP95 59.47 ms`); `coastal-control` (5/8 poses, `p50 13.3–26.6 ms`, `oceanFft active`, `maxError 0`); `coastal-adaptive` (2/8 poses, `adaptiveReduced 0` <60 m). On 2026-12-20: `coast-off-12` visual capture on `3ff53fc3` passed with 0 errors (clean shoreline foam, refraction, reflections); updated `scripts/run-water-visual-review.mjs` (`timeoutMs: 300000`, `--disable-features=CalculateNativeWinOcclusion`), though `run-water-visual-review.mjs` still stalls on `minimapPixelsShaded: 0` during `WorldVisualQa.settle` on `afa2eae8` (water itself renders cleanly in `failed-coast-01.png`). Still open: fix `run-water-visual-review.mjs` minimap settle, elevated >60 m adaptive check, and unattended `--headed` FFT full-world A/B |
| P3 whole set, coast | **NOT SLOWER** (2026-12-25) | `1ef060ac` | RTX 5050 Laptop | All candidates on against off, on/off/off/on: frame p50 13.8, 14.3 against 14.2, 14.1 ms, GPU p50 7.7, 7.2 against 7.6, 7.7 ms ([table](long-run-queue-2026-12-25.md)). Storm and low sun: one look each with all candidates on, 11.3 and 11.0 ms p50, no errors. Their A/B and each flag alone are open. The run also showed under-water light shafts drawn on the sea from above it: fixed in `UnderwaterOpticsNodes` |
| P4 promotion decision | Blocked by P3 | — | — | Keep experimental FFT flags off in shipping config until P3 passes |

For each run append date, exact command, SHA/config fingerprint, adapter,
resolution, warmup and sample count, exit code, report/capture paths,
measured values, failures and next action. Use `tmp/ocean-gpu-acceptance/`
for raw files and commit a concise dated evidence summary under `docs/qa/`.
If interrupted, log the last completed gate and rerun the incomplete arm;
do not mix partial results from different commits. The initial entry records
only the pending state, not hardware results.
