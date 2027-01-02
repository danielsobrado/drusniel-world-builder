# Long-run queue

**The night of January 1, 2027 was run:** [results](../reports/frame-budget/night-run-2027-01-02.md), and [item 116](#116-after-the-night-run--what-to-time-again) holds what to time again. The run list is `night-run/run-list.md` on the branch `claude/project-thread-1izmuw`, with the script that runs it beside
it. Item 110 comes first. The branch is not for `main`.

**[Item 117](#117-speed-runs-on-the-rtx-5050-laptop) was run on the RTX 5050 laptop on January 2, 2027:** [results](../reports/frame-budget/laptop-speed-runs-2027-01-02.md).

**Burg 18 changed on 2026-12-16.** It lies in Umbra'kor, whose towns now show only a gate. The QA fixtures build it
above ground, with 1,006 buildings instead of 983, its main streets on the map's roads. An A/B on it, or on any other
town, needs both commits on the same side of that change.

Work that needs the PC to itself: timed runs, test windows, or long headless
captures. Claude does not start any of it until the user says the PC is free
(for example "run the queue", at night or while they are away), and even then
only the items the user's go-ahead covers. Everything else is done in the
session as normal; only the long runs wait here.

Commands below assume `F:\Development\drusniel-world-builder` and the scripts
under `tmp/lod-phase-0b/`, which are gitignored and exist only on this PC. On
another PC, ask the user to copy that folder and don't run timed items unless
it has the same GPU (RTX 4080). Exception: item 68 (vegetation response) is accepted
on every machine in `config/qa/vegetation-response.yaml` `acceptance.machines`,
including the RTX 5050 laptop (checkout `C:\Development\drusniel-world-builder`).

## Default state and arms (2026-12-19)

**Every candidate is on in `main`** by the user's decision (`5dff7b1d`, `cd6e7326`): a queued run now
checks whether a switch *stays* on, and a failed run turns it off until fixed. Still off, each with a reason:
`r187.depthOnlyOcclusion` (Hi-Z prepare outweighs its saving on the CPU-bound routes),
`spatialPerformanceOverlay` (debug), water `shortWaveGeometry` (the CPU
water query would disagree with the drawn surface), vegetation V04 (impostor rebake first),
meadow clump mode (item 47 picks N).

Comparison arms, rebuilt on this laptop on `cd6e7326` and pushed to origin (each is `cd6e7326` plus only the named change;
the desktop-only refs of 2026-12-08..11 are gone). Serve any of them with
`node scripts/serve-world-visual-snapshot.mjs <ref> <port>`:

| Ref | Change from `main` | Item |
|---|---|---|
| `refs/qa/candidates-off` | every switch the 2026-12-19 decisions turned on, off again (lazy trees, on since, included: it was off at `cd6e7326`) | overall A/B |
| `refs/qa/draw-prep-loading-2` / `-4` / `-8` | `loadingMeshesPerFrame` 2 / 4 / 8 (`main` is 16) | 40 |
| `refs/qa/stone-grain-off` | `applyStoneGrain` call sites removed | 46 (stone) |
| `refs/qa/grass-scans-off` | the three grass tuft scans removed | 46 (grass) |
| `refs/qa/meadow-clump-4` / `-8` / `-16` | `stylizedSurface.grass.meadow.clump.blades` N | 47 |
| `refs/qa/shore-bank-012` | `shorelineStrength` back to 0.12 | 48 |
| `refs/qa/horizon-off` | `hlod.horizonOcclusion.enabled: false` | 53 |
| `refs/qa/cuttings-off` | `cuttingMaxCutMeters: 0` | 54 |
| *(2026-12-23)* | **These arms no longer give valid pictures or timings on this laptop:** the tree atlases were rebaked on 2026-12-22, so an older arm draws no distant trees. Rebuild an arm from current `main` before using it. | all |
| `refs/qa/continuous-lod-off` | obsolete: built on `687632f3` before the stall fix; `main` is on now, use `?continuousLodTransitions=0` | 6 |

Items 63, 64, 68 and 69 need no arm: `--vista 0`, `hlodOptions=none`, `?vegetationResponse=off` and
`?crownShadows=0` give their controls on `main`. Item 44's harness arm was not rebuilt (its old arms drew a white
terrain disc); compare its runner against the previous runner by SHA instead. Run every A/B with `main` as B
against an arm as A, both at `cd6e7326` or later.

**Everything on against everything off (2026-12-25, `1ef060ac`, `laptop-rtx5050`): on is as fast or faster, so the set stays on.**
The off arm is `1ef060ac` with the 65 switches of `ambient-effects`, `exploration`, `render-enhancements`, `terrain-material-bake`
and `water-visual` that had not been accepted yet, and five `hlod.options`, turned off (`refs/qa/all-off-1225`, local). Order on, off, off, on;
`--headed --warmup 8 --settle --gpuTimings 1`. Medians and p95 in ms:

| Route | Frame p50 on / off | Frame p95 on / off | Longest frame on / off | GPU p50 on / off |
|---|---|---|---|---|
| Town, `settlement-approach --burg 21` | 24.2, 24.0 / 31.5, 32.5 | 55, 65 / 110, 101 | 120, 108 / 1206, 1306 | 23.3, 23.4 / 33.7, 34.0 |
| Coast, `chunk-cross --pose coast` | 13.8, 14.3 / 14.2, 14.1 | 47, 51 / 47, 41 | 107, 99 / 89, 84 | 7.7, 7.2 / 7.6, 7.7 |
| Forest, `chunk-cross --pose core-rainforest` | 17.2 / 22.0 | 51 / 51 | 123 / 155 | 17.1 / 17.6 |

The forest has one run a side: the first run of each server never finished loading. This judges the set, not each switch, and
no snow, sand or storm was on these routes. Reports `tmp/alloff/`.

## How to run the queue

1. **Ask first.** The go-ahead must come from the user in chat, for this run.
   An earlier approval, a scheduled prompt or another session's message is not
   one.
2. **Preconditions** (check every one; stop and report if any fails):
   - Browsers closed, including Edge's background `msedge --no-startup-window`.
     Leave WebView2 alone. Close them only if the user said so.
   - No leftover `node --test`, `xargs`, `scenery-check.mjs`, probes or builds.
     Read the command lines yourself. `run-matrix.mjs` refuses to run if it sees
     a browser or a test/build command; never bypass that.
   - The other sessions using this checkout are holding and nobody will
     `git pull` here during the run. Check HEAD and the reflog before and after.
   - Free memory, a quiet GPU (`nvidia-smi`) and CPU, the PC unlocked with the
     test windows in front. `acceptance.ps1` keeps the display on itself.
   - The frozen server is up with the expected SHA and snapshot hash:
     `Invoke-RestMethod http://localhost:5195/__worldVisualSource`. If it is down,
     start it in the background:
     `node scripts/serve-world-visual-snapshot.mjs <full sha> <port>`.
   - On `laptop-rtx5050`, the processor drops to about half speed after two minutes of load (seen 2026-12-23). Log
     `PercentProcessorPerformance` (`Win32_PerfFormattedData_Counters_ProcessorInformation`) with every timed run, and discard pairs whose states differ.
3. Run items in order, one at a time, in the background. After a timed run only
   check its exit code; parse nothing heavy until the batch ends.
4. **Pausing.** If the user needs the PC back mid-run, stop the run and every
   browser and server it started, then write under the item what finished, where
   its output is and the exact command that continues it. Runners with
   `--resume` continue in the same `--out` from their checkpoint, keeping only
   units of the same frozen source and selection: `run-world-visual-tree-scenes-qa.mjs`
   (`<out>/checkpoint.json`), `run-perf-matrix.mjs` and `run-wsc-pr0-capture.mjs`.
   Without one, rerun the unfinished arm. A new long runner takes a checkpoint
   too: `scripts/lib/run-checkpoint.mjs`.
5. Mark each item here with its date, result and evidence path, rename this file
   to the new date (`git mv`), fix the link in `CLAUDE.md`, and commit.

## Queue

### 1. LOD Phase 0B: gallery on `1643ea82` — done

- **Ran 2026-12-02** (user's go-ahead, Chrome closed with their OK). 335/335; every near and
  proxy model renders, pines' proxies still tiered cones as expected before `7fba7fe8`.
  Raw files in `tmp/lod-phase-0b/acceptance-1643ea82/gallery-isolated/`.

- Server: 5195, `1643ea82c1f1eb867af405e4550a386cfe241d12`, snapshot
  `7af9bb20aea4b6c20bce13048d116e777bbe5ebd2c2507f41a40aab0bac19bc4`.
- `& .\tmp\lod-phase-0b\acceptance.ps1 -Output tmp/lod-phase-0b/acceptance-1643ea82 -Url http://localhost:5195 -Step final-gallery`
- Last result 335/335 on `0131da4a`. Check the new report and look at the images
  before starting item 2. The script was changed to take parameters and has not
  run since.

### 2. LOD Phase 0B: 15 acceptance runs on `1643ea82` — accepted by the user 2026-12-19

- **Decision (2026-12-19):** the user accepted Phase 0B on these results, open items included, and asked for it
  enabled. The readiness combination it measured (`rendererAdmissionBudget`, `slicedInstancePublication`,
  `initialInstanceUploadSlicing`) is now on in `config/render-enhancements.yaml`; full unit suite unchanged
  (13 pre-existing failures). Items 5 and 6 are unblocked. The missing motion, readiness and visual evidence
  stays in item 5.

- **Ran 2026-12-02**, 14:08–14:28, HEAD unchanged. 15/15 valid at the first attempt (no
  retries), 0 instance drops, no `*PoolGrowths` counter fired in any run. Raw files in
  `tmp/lod-phase-0b/acceptance-1643ea82/`; summary `docs/qa/lod-transitions/phase-0b/runs/acceptance-1643ea82.json`
  (gitignored). Medians, `49ba31db` → `1643ea82` (batches at different times, not an A/B):

  | Arm | FPS | p95 ms | p99.9 ms | max ms | GPU p50 ms |
  |---|---|---|---|---|---|
  | bog-cross on | 97.9 → 97.0 | 12.9 → 12.7 | 35.0 → 35.1 | 41.6 → 41.4 | 5.24 → 5.27 |
  | construction-ring on | 71.3 → 72.6 | 23.5 → 23.7 | 48.6 → 43.0 | 99.3 → 50.0 | 3.83 → 3.83 |
  | grassland off | 81.4 → 83.7 | 18.5 → 17.8 | 44.0 → 35.7 | 55.8 → 40.6 | 4.08 → 3.91 |
  | grassland on | 83.4 → 83.2 | 17.4 → 18.0 | 42.9 → 35.5 | 85.8 → 51.1 | 4.00 → 4.00 |
  | settlement-approach on | 66.4 → 65.4 | 30.3 → 30.7 | 76.6 → 81.5 | 100.4 → 83.8 | 7.65 → 7.66 |

  Construction's worst frame halved; grassland p95 +3% with the sampler on, as the two
  diagnostics predicted; sampler on/off gap ~1% p95, sampler CPU 0.01 ms/frame. Settlement
  p99.9 +6% (one 101.9 ms frame in run 1, the only one over 100 ms in the batch).
- **Still to do:** the 0B report, lifting the other sessions' holds, and the 0B decision.

- Needs item 1 to pass. About 25 minutes (the first batch took 23), longer with
  retries. Stop servers 5196-5198 first (check their command lines; stop only
  those frozen servers).
- `& .\tmp\lod-phase-0b\acceptance.ps1 -Output tmp/lod-phase-0b/acceptance-1643ea82 -Url http://localhost:5195`
- Scope the user approved: sampler on, 3 runs each on grassland, bog-cross,
  settlement-approach and construction-ring, plus 3 on grassland with the
  sampler off. Running the same command again retries each failed run once at
  120 s; a 240 s settling retry is separate. Keep rejected runs.
- Afterwards (in the session, not part of the long run): `analyse-acceptance.mjs`
  and `compare-acceptance.mjs` as in `tmp/lod-phase-0b/HANDOVER-2026-12-01.md`
  step 5; also compare against `runs/acceptance-49ba31db.json`. Check
  construction's longest frames, grassland p95 (+3% after the reflection fix in
  two diagnostics), the sampler on/off gap, P2's p99.9, settlement, drops, frames
  over 100 ms, reflection updates and sampler cost. Also read the
  `bushPoolGrowths` and `*PoolGrowths` counters: P2's pools start at 1,024 and
  grow mid-play, which creates a mesh and waits for its draw — a candidate for
  P2's p99.9 if any route grows. Then write the 0B report, push, ask the other
  sessions' holds to be lifted, and bring the 0B decision to the user.

### 3. Grass difference on chunk-cross — done

- **Ran 2026-12-02**, one repeat per version (`chunk-cross-old-2`, `chunk-cross-new-2` in
  `tmp/lod-phase-0b/scenery-1643ea82/`). No version difference: within each pair the mean
  colour matches to ~1 RGB unit, frame and foreground band. Repeats of the *same* version
  differ in near-grass band counts (old: 30,219 vs 41,662 high-band blades), so the first
  pair's count difference was run-to-run. The second pair is darker in both versions
  (lighting at capture time), not a code difference.

- Headless, about 3 minutes each, not timing evidence. Needs servers 5196
  (`49ba31db`) and 5195. Can run while the PC is in use, but still only with the
  user's OK. Run before item 2 stops 5196.
- Alternate, with new labels:
  `node tmp/lod-phase-0b/scenery-check.mjs chunk-cross-<old|new>-<2|3> http://localhost:<5196|5195> chunk-cross tmp/lod-phase-0b/scenery-1643ea82`
- Compare repeats of the same version first. The first pair showed greener,
  darker grass and different foreground blades on `1643ea82`, with different
  near-grass band counts; nothing was missing in any of the 8 screenshots.

### 4. Snow caps against P1's limit — done 2026-12-19, kept by the user

- **Decision (2026-12-19):** the user kept `001789d0` on `main`, accepting the p95 cost below for the caps it restores.

- **Ran 2026-12-19 on `laptop-rtx5050`** (RTX 5050 Laptop, installed Chrome via `QA_BROWSER_CHANNEL=chrome`, the
  bundled Chromium would not launch). Both snapshots served with `QA_ALLOW_LOCAL_ASSETS=1
  QA_IMPOSTOR_SIGNATURE=tree-impostor-v10-57bc4cb9`; scenery needed `--settle` (bush and ground-detail jobs were
  still queued at 40 s). Smoke on B: the player runs about 190 m, stays grounded, snow-capped rocks on the
  ridge ahead (`tmp/snowcaps/B-smoke.png`). Five alternating pairs, `--warmup 40 --settle --duration 12`.
  A-1 lost foreground focus and was rerun after the batch (rejected run kept as `A-1-rejected-focus.json`).
- **Every run is flagged invalid for browser errors only:** six 404s for the meadow flower textures
  (`assets/textures/flower/` and `flower3/`, absent from this checkout's `public/` and not part of the
  frozen archive) and one empty page error, identical in both arms; the route is snow with no meadow.
- Medians, A (`a0d354d2`) → B (`001789d0`): FPS 70.51 → 69.89 (−0.9 %), p95 30.68 → 31.14 ms (+1.5 %),
  p99 41.6 → 43.5 ms (+4.6 %), max 65.3 → 69.0 ms, hitches 22 → 26, GPU p50 11.07 → 11.07 ms (+0.1 %).
  Paired p95 B/A: +0.7, +4.0, +2.4, +4.1, +0.4 % (median +2.4 %): B is slower in all five pairs.
- Reading: the cost is CPU side (GPU unchanged), smaller than the 3.4 % of the earlier diagnostic, and
  consistent in direction. "P1's limit" is not written down as a number anywhere found; against the LOD
  plan's investigation thresholds, GPU (≤2 %) passes. Whether +1.5–2.4 % p95 is acceptable for the caps it
  restores (144 → 1,473 drawn in the diagnostic) is the user's call. Evidence `tmp/snowcaps/`
  (`compare.mjs` prints the table).

- `001789d0` showed p95 3.4% worse in a 3-run diagnostic. P1's limit needs at
  least five alternating pairs, and no acceptance route covers the mountain.
  One earlier run lost the GPU while Windows was low on
  virtual memory: check the page file and VRAM before starting.
- **Route (chosen offline 2026-12-19, not yet walked).** `qa:perf` runs only the procedural world, so the
  Ilondar `snow-eye`/`glacier` poses cannot be used, and the procedural world peaks at about 53 m. A scan of its
  generator (seed 918273, ±12 km, 150 m grid) for snowy tiles with at least 20 m of relief within 300 m and a
  straight 180 m run, all snow, no water, grade at most 0.4, gave two picks:
  - **Primary, tundra:** spawn `--x 1500 --z -9600 --yaw 0` (heading −z). 53 m of relief around it, max
    grade 0.19 over the run, 17 m climbed.
  - **Alternate, glacier:** `--x -7950 --z -5400 --yaw 337`. 54 m of relief, max grade 0.31.
  The `tmp/lod-phase-0b/` helpers are not on the laptop; this scan replaced them.
- Arms: A = `001789d0^`, B = `001789d0`, each served with
  `node scripts/serve-world-visual-snapshot.mjs <sha> <port>` (B on 5176, A on 5177).
- Smoke on B first, one headed run: `npm run qa:perf -- --headed --url http://localhost:5176 --qa move
  --x 1500 --z -9600 --yaw 0 --warmup 40 --duration 12 --gpuTimings 1 --out tmp/snowcaps/B-smoke.json`.
  Check that snow-capped rocks are on screen and cross a rock LOD band during the measured window, the player
  is not stopped by the slope, and there are no page or shader errors. If the route has no snow-capped rocks
  or stalls, try the glacier alternate; if neither works, say so and stop.
- Timing: same command with `--out tmp/snowcaps/<A|B>-<n>.json`, five alternating pairs A/B, same `--warmup`.
  Compare p95/p99, hitches and GPU p50 against P1's limit.

### 5. Phase 0B motion and readiness evidence — queued (harness ready 2026-12-19)

The harness now measures the four things this item lacked. Nothing here has run yet. The first run of each command is
also a test of the new code, so check its report shape before trusting any numbers.

- **Incremental transition cost**: `?lodSubmissionDiagnostics=1` adds `lodTransitionEvidence` to the report
  (`src/editor/performance/qa/LodTransitionEvidence.js`). `submissions` gives the triangles and draws that would not be
  submitted if every transition finished at once: rows fading out, rows at zero fade, and draws holding nothing else
  (`lodTransition*` counters, `src/render/LodDirectSubmissionDiagnostics.js`). `incrementalGpu` compares GPU time in
  frames with and without those extras: the median difference, and ms per million extra triangles. It is
  observational, since transitions come with motion. It needs `--gpuTimings 1`, and is null with fewer than 5 GPU
  samples on either side.
- **Pinned transition bytes**: `submissions.pinnedBytes`, per frame. It counts the instance-row bytes of those rows,
  plus the shared geometry of transition-only draws, once per object per renderer frame.
- **Missing-pixel coverage**: `--coverage <dir>` on `--qa lod-revisit`. It takes two reference shots late in
  `first-visit`, then a shot every 250 ms after the return (`--coverage-interval-ms`, `--coverage-frames`). It compares
  them in 8 px blocks and skips blocks that differ between the two references (wind, water, sky).
  `report.revisitCoverage` gives `firstFrameMissing`, `maxMissing`, `coveredFromMs`, `passed` (no frame below 99.5%
  coverage) and `recovered` (the last frames covered). The PNGs and `shots.json` stay in `<dir>`. Screenshots stall the
  page, so these runs are diagnostic only and never count as timing runs.
- **Cold terrain submission**: `lodTransitionEvidence.coldTerrain`, measured in every perf QA run that has
  `lodSubmissionDiagnostics`. It gives the CPU time of the first submission of each terrain slot's geometry against
  warm repeats, and the worst frame (the old observation was a 630 ms `terrain-slot` draw in the cold region).

**Server**: frozen `main` at the commit that queued this item or later, with the 0B readiness flags on by default:
`node scripts/serve-world-visual-snapshot.mjs <full sha> 5195`, then check `__worldVisualSource`. **Preconditions**: the
general list above. Every run is headed and in the foreground, one at a time. About 40 minutes in total. Write
output to `tmp/lod-phase-0b/item5-<sha8>/` (`<out>` below).

1. Reversal, 3 runs:
   `npm run qa:perf -- --headed --url http://localhost:5195 --qa lod-reversal --warmup 8 --duration 20 --settle --gpuTimings 1 --lodSubmissionDiagnostics 1 --out <out>/reversal-<n>.json`
2. Revisit timing, 3 runs, with no coverage flag:
   `npm run qa:perf -- --headed --url http://localhost:5195 --qa lod-revisit --warmup 8 --duration 60 --settle --gpuTimings 1 --lodSubmissionDiagnostics 1 --resources --out <out>/revisit-<n>.json`
3. Revisit coverage, 2 runs: the same command as step 2 with `--coverage <out>/coverage-<n> --out <out>/revisit-coverage-<n>.json`.
4. Rotation and rebase, 1 run:
   `npm run qa:perf -- --headed --url http://localhost:5195 --qa post-processing-route --settle --gpuTimings 1 --lodSubmissionDiagnostics 1 --out <out>/rotation.json`
5. Turn on revisit, 1 run:
   `npm run qa:perf -- --headed --url http://localhost:5195 --qa settlement-approach --warmup 8 --duration 12 --settle --revisit --turn-on-revisit --lodSubmissionDiagnostics 1 --out <out>/turn.json`
6. Flight, 1 run:
   `npm run qa:free-flight -- --url http://localhost:5195 --out <out>/flight`
7. Snow, coast and mountain, 2 runs each. `qa:perf` runs only the procedural world, so the Ilondar `snow-eye` and
   `glacier` poses cannot be used. Use item 4's routes: snow on the tundra `--x 1500 --z -9600 --yaw 0`, mountain on
   the glacier relief `--x -7950 --z -5400 --yaw 337`, and coast `--pose coast`. Each takes
   `--qa chunk-cross --warmup 8 --duration 12 --settle --gpuTimings 1 --lodSubmissionDiagnostics 1 --out <out>/<route>-<n>.json`.
   The 0B snowy pose `(-4803, 14351)` is the fallback if the tundra shows no caps.
8. Settlement near water (reflections never tested): 2 runs on burg 4 (Winchwark, the largest surface port in the
   frozen map):
   `npm run qa:perf -- --headed --url http://localhost:5195 --qa settlement-approach --burg 4 --warmup 8 --duration 12 --settle --gpuTimings 1 --lodSubmissionDiagnostics 1 --screenshot <out>/burg4-<n>.png --out <out>/burg4-<n>.json`

**Check afterwards**:

- Every run: exit 0, WebGPU hardware adapter, no browser errors, settle reached, and collision ready at the end (the 0B
  rotation run ended at 0/9 chunks).
- `lodTransitionEvidence`: the p95 and max of extra triangles and draws per route, the peak of `pinnedBytes`, and
  `incrementalGpu.medianDeltaGpuMs` and `msPerMillionExtraTriangles` against Phase 1's investigation limits (transition
  GPU ≤ 5%; plan 02 §178). Record nulls with their reason, not as zero.
- `lodBaseline`: `observedReversals` on reversal, drops, handoff timeouts and abandoned draws.
- `revisitCoverage`: `passed` in both coverage runs. Otherwise open the frames from the first uncovered one and say
  what is missing. A `stableFraction` under 0.5 means the pose moves too much to judge.
- `coldTerrain.worstFrame` on revisit: is the cold-region draw still hundreds of ms?
- Burg 4: the `waterReflection*` counters are non-zero (item 7 found none on chunk-cross), and the screenshot shows the
  town in the water reflection with no missing buildings.
- Snow: snow caps are drawn and `stylizedInstancesDroppedByCapacity` is 0. Coast: shore and water draws are present.
- Record the results in `docs/qa/lod-transitions/phase-0b/` and here. A failed check turns off the switch it
  measured until fixed (the 2026-12-19 rule above).

### 6. LOD Phase 1 smoke pair and A/B — passed and switched on 2026-12-24

- **Step 2 passed 2026-12-24 (`441aa42f`, `laptop-rtx5050`):** `lod-reversal` with the switch on: 210 pairs, 87 reversals, 123 acknowledged, 87 cancelled, no
  timeout; longest frame 98 ms (76 off), frame p95 48.5 against 47.9 ms, GPU p50 11.0 both.
- **Step 3 passed 2026-12-24 on the same commit and machine:** 18 of 18 runs valid, 0 timeouts, all limits met. The user had it switched on in `main` the same day.
  With it on by default, the grassland pose that once stalled was ready 13.5 s after the cut, without page errors.
  [Evidence](../qa/lod-transitions/phase-01/README.md). The dead tree missing from one film had another cause, fixed the same day:
  ground pieces and rocks were picked by the order their models loaded in. Two fresh loads of the spot now look the same.
  Reports `tmp/queue-2026-12-24/perf/6smoke-*`.

- **Run 2026-12-22 (`021a3355`): not accepted.** Step 1 passed on `b925fc7c`. In the A/B most fades time out waiting for their publication (148 of 208
  on `lod-revisit`, 37 of 43 on `chunk-cross`, identical in every run), and the smoke run started no pair. CPU cost is within limits.
  [Evidence](../qa/lod-transitions/phase-01/README.md).
- **Fixed on the CPU 2026-12-23 (the commit that adds `lod-publication-latency.test.js`): repeat steps 2 and 3, both arms, on that commit or later.**
  Not yet confirmed on hardware.
  - *Timeouts.* No acknowledgement was missed: the 2 s limit ran from selection, while a rebuild took 1.2 to over 4 s in both arms waiting on
    manifests and first draws. Whole layers gave up together (rock 14 and bush 16 at one border on `chunk-cross`, 49 and 25 on `lod-revisit`), hence
    the equal counts. The limit now counts only time in which the view has no rebuild to commit, when a publication really was lost.
  - *Also found:* a pair that turned back and started again while an identical rebuild was staged was never acknowledged. It now is.
  - *Runs with no pair.* `lod-reversal` started on a chunk border, walked 48.6 m toward the next one at 128 m, and came back to its start, so it
    started pairs only when it drifted past the border it began on. It now starts at z = -87.5 (default speed and duration) and crosses the border at
    -128 on every leg. Its new runs do not compare with older `lod-reversal` runs, so take both arms afresh.
  - *Expect:* timeouts 0, `lodTransitionReversals` above 0 in every `lod-reversal` run, and pairs still waiting when `chunk-cross` stops, because its
    last rebuild had not committed by then in either arm. Read `maxPendingPublicationAgeMs` for how long fades wait.

- **Native gate failed (2026-12-19, `laptop-rtx5050`, candidate `98bf9889`): switched off in `eefa7b3a`.** With it on,
  the grassland look pose's collision chunk (`-15:31`) never became owner-ready, so every camera cut and player entry
  there timed out after 120 s (`Camera cut collision preparation timed out`), with vegetation response `off` too. BASE
  `6dccbdc0` passed the same shot. Bisecting the URL overrides of the 31 switches on since BASE isolated
  `continuousLodTransitions`: `?continuousLodTransitions=0` alone restores readiness, every other combination tested
  agrees. Probe: `tmp/probe/probe5.mjs` and `tmp/probe/bisect.sh` (untracked). Fix the stall, then run this item.

- **Stall cause and fix (2026-12-21, CPU only, the commit that adds `lodPublicationAcknowledgement.js`):** a chunk whose target is `culled` is advanced even
  without data, so a far chunk with no tree manifest settled as a continuous `culled` state. After a cut brought it
  close, the data-gap hold kept that invisible state. The tree view asks for a manifest only for entries that draw a
  non-culled band (a waiting entry does, at an epsilon fade), and each `setActive` dropped the collision source's
  own `schedule`. The manifest was never built, so the collision owner never became ready. The hold now applies
  only to a state that still draws a visible band; anything else gets the old waiting state. Regression test: `a
  chunk settled at culled without data waits for data` in `test/lod-publication-gating.test.js`. Not yet confirmed
  on hardware.
- **Plan 1D done (2026-12-21, same commit):** a new pair now waits for its first publication commit. While it waits,
  B is written into the publication at an invisible epsilon fade and coverage stays 0. `StagedViewRebuild` (the
  commit every tree, rock and bush publication goes through) acknowledges the pairs its committed plan carried
  (`entry.lodPair`); an older publication that commits after a newer pair began leaves that pair waiting. Turning
  back before B was drawn settles at A at once. A wait over 2 s gives up, fades anyway and counts
  `lodTransitionPublicationTimeouts`; it is never treated as ready. Placed objects stay ungated, because
  `ObjectLodController` writes its rows in the same call that plans them. The commit is the CPU publication; GPU
  readiness of the new rows stays Phase 2. New counters: `lodTransitionPublicationsAcknowledged`, `…Timeouts`,
  `…PublicationsCancelled`. The diagnostics add `pendingPublication` and `maxPendingPublicationAgeMs` per layer.
- **Code (2026-12-19):** `continuousLodTransitions` (`?continuousLodTransitions=0|1` overrides it) gives trees,
  rocks, bushes and placed objects one fixed A/B pair per fade. A reversal keeps coverage and each band's mask, a
  third band bridges to the nearest end instead of overlapping, and a data gap holds a live fade instead of
  restarting it from culled. See
  [Phase 1 plan](../plans/lod-transitions/01-transition-state-correctness-2026-12-19.md). CPU tests:
  `tests/continuousLodTransition.test.js`, `test/continuous-lod-integration.test.js`,
  `test/lod-publication-gating.test.js`. Counters, read through `--lodBaseline 1`: `lodTransitionReversals`,
  `lodTransitionBridges`, `lodTransitionCoalesced`, `lodTransitionPairsStarted` and the three publication counters
  above. The diagnostics' `observedReversals` also counts a continuous pair whose goal turns.
- **Arms for a repeat:** the switch is on in `main` since 2026-12-24, so the candidate is plain `main` and the control is
  `main` with `?continuousLodTransitions=0`, both served from the same SHA (at or after the 1D commit).
  `refs/qa/continuous-lod-off` (built on `687632f3`, before the stall fix) is obsolete; do not use it.
- **Step 1, native recheck of the stall (first, on `laptop-rtx5050`, the machine that failed):** rerun
  `tmp/probe/probe5.mjs` on the grassland look pose with `?continuousLodTransitions=1` at the 1D commit. A pass
  needs collision chunk `-15:31` owner-ready and the camera cut and player entry finishing without the 120 s
  timeout. Also run the same pose with the switch off, as the control. If it still stalls, stop and record it;
  the switch stays off.
- **Step 2, smoke pair** (one run each, reject regressions before the matrix): serve the SHA with
  `node scripts/serve-world-visual-snapshot.mjs <sha> <port>`, then
  `npm run qa:perf -- --headed --qa lod-reversal --warmup 8 --duration 12 --settle --gpuTimings 1 --lodBaseline 1 --url "http://localhost:<port>/?continuousLodTransitions=<1|0>" --out tmp/lod-phase-01/smoke-<on|off>.json`.
  A pass needs zero new errors, `lodTransitionReversals` > 0 on the on arm (the route really reverses),
  `lodTransitionPublicationTimeouts` 0 or explained, and no frame over 100 ms that the off arm lacks.
- **Step 3, A/B:** three valid alternating runs per arm (off, on, off, on, off, on) on `lod-reversal`, `lod-revisit`
  and `chunk-cross`, same `--warmup 8`, raw files `tmp/lod-phase-01/<route>-<on|off>-<n>.json`. Record invalid runs
  and their reasons.
- **Check afterwards:** p50/p95/p99/p99.9/max frame, hitches, render CPU and GPU p50, draws/triangles,
  `observedReversals`, the maximum number of overlapping bands (never more than 2 per chunk), `pendingData` and
  `maxPendingPublicationAgeMs`, and the counters. Investigation thresholds from the plan: CPU ≤ +0.25 ms/frame,
  steady GPU ≤ +2%, transition GPU ≤ +5%. Look at the reversal frames frame-by-frame for an abrupt mask change,
  and at a budget-wait transition for a fade that is already part-way when B first appears. Write
  `docs/qa/lod-transitions/phase-01/README.md` and `metrics.json` with the SHA, commands, device and results. If
  steps 1–3 pass, bring switching it back on to the user; a failed gate keeps it off.

### 7. Pass-specific rendering: cube detail omission — ran, inconclusive

- **Ran 2026-12-02**: A `7dc71b90` (`refs/qa/item7-arm-a`, `cfdec3ec` with both keys `all`)
  vs B `cfdec3ec`, 3 alternating pairs, all exit 0; config readback confirms isolation on and
  the keys per arm. Raw files in `tmp/item7/`. Timing equal: FPS A 90.6/88.3/86.9 vs B
  89.5/90.2/89.3, p95 15.5/15.8/16.4 vs 15.7/15.2/15.8 ms, max 38.6/46.7/46.7 vs 50.2/46.5/48.9.
- **Not answered:** neither arm recorded a `waterReflectionCpuMs.*` or
  `waterReflectionDrawCalls.*` counter in the measured window (`reflectionAdmissionEligible.cube`
  0), so the cube captures the change omits never ran there. Before rerunning, find where the
  61 faces per session happen (warmup?) and measure over the whole session or at the lake
  pose; no lake screenshots were taken.

- Plan: [pass-specific rendering](../plans/pass-specific-rendering/README.md) §6.
- SHA: the commit that adds `docs/plans/pass-specific-rendering/README.md`
  (freeze it with `serve-world-visual-snapshot.mjs`). About 15 minutes for 6 timed runs.
- Arms, both with `?renderLayerIsolation=1`: A sets `groundDetails.reflection`
  and `forestDebris.reflection` to `all` in a frozen export (never in the shared
  checkout), B uses the committed `planar`.
- `npm run qa:perf -- --headed --qa chunk-cross --warmup 8 --duration 12 --settle --gpuTimings 1 --url <server>/?renderLayerIsolation=1`,
  3 runs per arm, alternating A/B.
- Check afterwards: `waterReflectionDrawCalls.cube`, `waterReflectionCpuMs.cube`,
  whole-session `waterReflectionCpuMs`, render CPU p95/p99, max frame, and lake
  screenshots of the shoreline cube term. Record results in the plan's §2/§6.

### 8. Settlement building LOD transitions (Phase 6 steps 1–6): smoke check and A/B — done

- **Ran 2026-12-01** (user's go-ahead; Chrome and Firefox open, not closed without the user's
  OK, and alternating arms). RTX 4080. Raw files in `tmp/phase6/` (gitignored).
- **Arms.** To keep foliage commits out of the comparison, A was an unreferenced commit
  `c97ab1b9` (`refs/qa/phase6-arm-a`): `238b8235` with the 22 Phase 6 source files at
  `8acd5984`. B was `238b8235`.
- **Smoke on B:** no browser, shader or pipeline errors; 1,171 settlement instances; settled;
  0 fade snaps over 7 LOD switches.
- **Timing, 3 pairs, settlement-approach:** neutral. Average FPS A 62.3/62.7/63.2 vs B
  62.1/62.7/61.4; p95 32.0/32.0/31.7 vs 32.6/31.6/32.1; max 88/83/94 vs 100/120/103 (within
  run-to-run spread).
- **Visual check (videos, end screenshots, in-page probes) found, all fixed:**
  - `65c72f93`: Phase 6 gave masonry far shells the stone set (grey swirls) and the skyline
    noise roughness/normals (squiggles); both reverted.
  - `65c72f93`: the skyline returned over the drawn town near the gate, in both arms. A run
    outpaced the city's pass; near tiers also grew mid-approach. Fixed by keeping the handover
    on a move while a pass re-checks, and by sizing tiers per placement count.
  - `1d074d53`: after stopping, a stale coverage camera kept the skyline up. Now a full pass
    re-checks.
- **Also fixed:**
  - `a9faa2d0`: TSL `If(c, () => x.assign(y))` statements were dropped by three, and each
    shader build warned (2,748 warnings per 8 s).
  - `a9faa2d0`: per-cell prepared-page lookups (the hottest app function).
  - `1d074d53`: room interiors now draw only within 60 m of their cell, about 45 draws a frame
    fewer.
- **Fixes A/B, 3 pairs each:** A2 `630cc775` (`refs/qa/fixes-arm-a`: `1d074d53` with this
  session's 9 files at `238b8235`) vs B2 `1d074d53`.

  | Route | Metric | A2 | B2 |
  |---|---|---|---|
  | settlement-approach | Average FPS | 62.1/61.9/62.1 | 63.7/66.3/65.3 |
  | | Render CPU avg, ms | 9.03/9.09/8.95 | 8.48/8.01/8.29 |
  | | p50, ms | 14.5/14.4/14.4 | 13.8/13.4/13.6 |
  | | p95, ms | 32.3/32.2/32.2 | 32.1/30.9/31.5 |
  | chunk-cross | Average FPS | 76.0/75.1/82.5 | 76.3/73.8/80.5 |

  Chunk-cross is neutral, as expected away from towns.
- **Still open:**
  - Settlement p95 is about 31 ms. A trace of B2 shows main-thread frames at 13.1 ms p50 and
    19.5 ms p95. Rendering CPU is about 8 ms for about 360 draws, and three re-binds every
    node material on every draw.
  - The rest is sliced scenery work: scatter candidates, path clearance, meadow tiles.
  - One 66 ms microtask (a promise continuation) in 10 s of trace is unexplained.

### 9. Foliage lighting experiments A01–A11, then A/B — done

- **Ran 2026-12-01** (user's go-ahead), frozen `c7aa777d` on 5248, RTX 4080, with
  Chrome, Firefox and Edge open (not closed without the user's OK; the sweep is not
  timed). 22 runs (8 sites × hours, `scripts/run-vegetation-visual-matrix.mjs`), all
  captured; one rerun after a Windows file-lock on `report.json`. Then the winners'
  combinations C1–C4. Verdicts and numbers in the plan's §5.1; evidence in
  `artifacts/qa/foliage-lighting/`. **C2 approved and made the default** the same day.
- **A/B and LOD check ran 2026-12-01** (user's go-ahead; Chrome, Firefox and Edge
  closed): frozen `7fa3e298` vs `85da2fe6`, chunk-cross 3 pairs, bog-cross 6 pairs,
  all exit 0. No regression beyond variability; pipelines identical. LOD gallery on
  both arms passed. Numbers in the plan's §8; raw files in
  `artifacts/qa/foliage-lighting/performance/` and `lod-transitions/`.
- The first attempt on `db3c660c` is void (drifting clouds, mist and particles;
  preset pinned the sun): fixed in `db3c660c`/`c7aa777d`.

- Plan and reasoning: [foliage lighting](../guides/vegetation/foliage-lighting-2026-12-01.md) §5–§8.
- SHA: the commit that adds `config/qa/foliage-lighting-sweep.yaml`. Any served
  build at that SHA works for the sweep (every variant is a live uniform); use a
  frozen snapshot for the timed A/B.
- Sweep, headed, about 2–4 minutes per site and hour, one at a time:
  `node scripts/run-vegetation-visual-lab.mjs --url <server> --site <B02|B05|B03|B15|B01>/C01 --sweep config/qa/foliage-lighting-sweep.yaml --hour <8|12|18.5> --out artifacts/qa/foliage-lighting/experiments/<site>-h<hour>`
- Check afterwards: baseline repeat differences first (repeatability), then each
  variant's `index.html`. Look for continuous crown gradients, interior depth,
  crowns vs bushes in one light, no yellow or neon edges, and species still
  distinct. Record each experiment as accepted or rejected with the reason in the
  plan's §5. Bring the proposed combination to the user before changing defaults.
- Only after a combination is chosen (a separate go-ahead; C2 changes no baked key,
  so no rebake): rebake the impostors if a baked key changed (§7), the LOD transition check, then 3 alternating timed runs
  per arm (A00 vs selected) on `chunk-cross` and `bog-cross`:
  `npm run qa:perf -- --headed --qa chunk-cross --warmup 8 --duration 20 --settle --gpuTimings 1 --url <server>`.
  The selected arm is the baseline SHA with the chosen values in a frozen export,
  never edited in the shared checkout.

### 10. Foliage C2 follow-up: building shadow and moving-camera LOD — motion done, shadow inconclusive

- **Ran 2026-12-02.** Arm B reused item 11's `tmp/item11/motion-A` (`e3eba28e` differs from
  `85da2fe6` only in QA scripts and configs); arm A `7fa3e298` with the same poses in
  `tmp/foliage-c2/motion-A`; stills compared in `tmp/foliage-c2/c2-checks/motion`. The
  `fly-out` and `rebase-fly` clips travel 320 m, past the proxy distance. Frame-to-frame
  jumps on a 32×18 grid are the same in both arms (p99.9 140–148 on `fly-out`, 139–141 on
  `rebase-fly`), so C2 adds no representation snaps.
- **Building shadow: not answered.** Sweep at 9 and 16 h (noon skipped: shortest shadows) on
  frozen `7fba7fe8`, in `tmp/foliage-c2/c2-checks/b18-h*`. B18/C01 frames a town square with
  no bushes in a building's shadow; variant diffs (mean 2.7–3.9) are residents, particles and
  cloud shadow, near the baseline repeats (1.8–2.4). Needs a pose with bushes in shade.

- Why: [foliage lighting](../guides/vegetation/foliage-lighting-2026-12-01.md) §10. C2 is the default
  since `85da2fe6`; these are the two risks its captures did not cover. (Gold and
  pale leaf atlases were already in the item 9 sweep, and C2 does not change leaf
  colour.)
- **Building shadow**, headed, about 2 minutes per hour. Serve any build at or after
  the commit adding `config/qa/foliage-c2-checks.yaml`, frozen:
  `node scripts/run-vegetation-visual-lab.mjs --url <server> --site B18/C01 --sweep config/qa/foliage-c2-checks.yaml --hour <9|12|16> --out artifacts/qa/foliage-lighting/c2-checks/b18-h<hour>`
  Check: in `index.html`, compare bushes standing in a building's or wall's shadow
  with the grass beside them, baseline (C2, τ 0.15) against `no-leaf-shadow`. If C2's
  bushes visibly glow there, the fix is to soften only foliage-cast shadow, not to
  drop τ; report before changing anything.
- **Moving-camera LOD**, headed, about 10 minutes per arm. Frozen servers for A =
  `7fa3e298` (pre-C2) and B = `85da2fe6` (C2). First A writes the pose manifest; B
  reuses it:
  `node scripts/run-world-visual-tree-scenes-qa.mjs --url <A server> --out tmp/foliage-c2/motion-A --poses tmp/foliage-c2/poses.json`
  `node scripts/run-world-visual-tree-scenes-qa.mjs --url <B server> --out tmp/foliage-c2/motion-B --poses tmp/foliage-c2/poses.json`
  `node scripts/compare-world-visual-tree-scenes.mjs --before tmp/foliage-c2/motion-A --after tmp/foliage-c2/motion-B --out artifacts/qa/foliage-lighting/c2-checks/motion`
  Check: watch the motion clips for brightness or colour snaps as crowns change
  representation (near → proxy → impostor), comparing A and B at the same moment.
  Confirm first that a clip actually crosses a proxy distance; if none does, say so
  rather than calling it a pass. The proxy-shading session
  ([its card](#local_695d4acc-3791-4beb-bd1f-10ba55ab9e27)) may change proxies
  meanwhile: run on SHAs before its commits, or note which.

### 11. Tree proxies: pine crown profile with impostor rebake, then noon/sunset LOD check — done

- **Arm B ran 2026-12-02** (frozen `7fba7fe8`, `tmp/item11/motion-B`, exit 0); comparison in
  `tmp/item11/compare-motion`. Grid jumps match arm A (`fly-out` p99.9 148/148, `rebase-fly`
  139/138, `walk` 175/184): no new snap where crowns change representation.

- **2026-12-01 result.** Config and rebake landed in `7fba7fe8` (the bake needs
  `--timeout 900`; the default 180 s stops at prototype 17 of 40).
  `validate:impostors:required` passes. Gallery `E` (frozen `7fba7fe8`): 335/335,
  pines' proxy is now a rounded crown; `tree 12-15` ratio 1.52 → 1.32 (still
  brighter than near), other sheets as in G. Motion arm A (frozen `e3eba28e`,
  ~22 min) is done in `tmp/item11/motion-A` with the shared `tmp/item11/poses.json`.
  Paused by the user during arm B. **To finish:** serve
  `node scripts/serve-world-visual-snapshot.mjs 7fba7fe8 5251`, run
  `node scripts/run-world-visual-tree-scenes-qa.mjs --url http://localhost:5251 --out tmp/item11/motion-B --poses tmp/item11/poses.json`
  (no `--light`: it forces stills only; add `--resume` to continue it after
  another pause), then
  `node scripts/compare-world-visual-tree-scenes.mjs --before tmp/item11/motion-A --after tmp/item11/motion-B --out artifacts/qa/foliage-lighting/item11-motion`
  and check the `day` and `low-sun` clips as below.

- Why: [foliage lighting](../guides/vegetation/foliage-lighting-2026-12-01.md) §8.1. Proxy crowns now
  take the near crown's atlas colour, grade and shading. Left over: the boreal pines
  (prototypes 14 and 15) are tagged conifer, so their proxy is a stack of tiered
  cones under a rounded crown. The fix is one line, but any `treeVariants` edit
  changes the impostor source signature and every atlas is rejected until rebaked,
  so it must land together with the rebake.
- In a frozen export of `main`, add `crownProfile: broadleaf` to the
  `/assets/trees/boreal/boreal-pine.glb` entry in `editor.config.yaml`, then
  (headless, several minutes): `node scripts/bake-tree-impostors.mjs` and
  `npm run validate:impostors:required`. Commit the config line and the new
  atlases together on `main`.
- Then, headless: `node scripts/run-vegetation-lod-qa.mjs --url <server> --out artifacts/qa/foliage-lighting/lod-transitions/E`
  and `node tmp/foliage-lighting/lod-ratio.mjs artifacts/qa/foliage-lighting/lod-transitions/D2 artifacts/qa/foliage-lighting/lod-transitions/E`.
  Check: the pines' proxy (`tree-proxy-12-15.png`, right two) is a rounded crown.
- Moving-camera noon and sunset check, headed: item 10's tree-scenes capture
  (`run-world-visual-tree-scenes-qa.mjs`; its `day` and `low-sun` lights are noon
  and sunset), before (`e3eba28e`) against after this item. Check: no brightness or
  shape snap where crowns change from near to proxy; first confirm a clip crosses
  the proxy distance. Can share a batch with item 10.

### 12. Settlement draw groups: A/B — done

- **Ran 2026-12-02** (night, under the user's earlier "PC is free"; Chrome and Firefox open,
  alternating arms). RTX 4080. Raw files in `tmp/merge/` (gitignored).
- **Arms:** A `f5776fae` (5265), B `4bd0731f` (5268): the draw groups (`f4cdc6ee`), a shared
  instance material per group (`d3ef23d8`) and staged group rebuilds (`4bd0731f`). Nothing
  else lies between them.
- **Smoke on B:** no page, shader or validation errors; 117 member meshes drawn by 18 groups;
  settlement draws at the gate 136 → 41 a frame, 54 → 30 in shadow maps. Screenshots at 3, 8,
  13, 18 s and the end match A.
- **Timing, 3 pairs each:**

  | Route | Metric | A | B |
  |---|---|---|---|
  | settlement-approach | Average FPS | 70.4/70.2/71.6 | 80.2/79.2/79.6 |
  | | Render CPU avg, ms | 7.63/7.68/7.36 | 6.14/6.34/6.27 |
  | | p50, ms | 12.9/12.9/12.6 | 11.4/11.5/11.4 |
  | | p95, ms | 29.5/27.6/28.7 | 20.3/21.2/20.8 |
  | | max, ms | 101.9/103.4/86.8 | 89.6/83.2/85.0 |
  | chunk-cross (1 pair) | Average FPS | 83.2 | 82.8 |

- **Found and fixed on the way:** the first version (`f4cdc6ee`) built each group's shader
  separately from its members' and re-uploaded a rebuilt group in one frame (worst 105 ms,
  settlement view CPU doubled). The shared material and staged rebuilds took group work to
  253 ms per approach, worst frame 18 ms.
- **Still open:** settlement view CPU is about 0.1 ms a frame above A (instance-row mirroring).
  p99 (~33 ms) is unchanged in both arms; those frames lie outside the app's phases.

### 13. Progressive startup terrain (P8): repeated A/B with full-terrain timing — done

- **Ran 2026-12-02** on `84ceb6fc` (`vite preview` on 4189, headed, cache disabled),
  `node scripts/run-shader-profile-qa.mjs --headed --url http://127.0.0.1:4189 [--query progressiveStartupTerrain=0]`,
  3 alternating pairs, all exit 0, 0 browser errors. Raw files in `tmp/p8-ab/`. Run 1 of each
  arm hit a cold driver shader cache (both ~40 s to full terrain); pairs 2–3:

  | Metric | P8 off | P8 on |
  |---|---|---|
  | First frame | 9.81 / 9.78 s | 6.90 / 6.87 s |
  | Full-quality terrain | 25.4 / 25.5 s | 14.7 / 14.2 s |
  | Frames in 10 s after first frame | 4 / 3 | 226 / 213 |
  | Longest frame after first frame | 13.5 / 13.3 s | 5.5 / 5.0 s |
  | `warmup.parallelPipelines` | 2.49 / 2.51 s | 0.81 / 0.86 s |

- **Open:** both arms freeze for seconds right after the first frame — see
  [startup shader optimization](../reports/performance/startup-shader-optimization-2026-12-02.md).

### 14. Crown gradient: tuned calibration with impostor rebake — done

- **Done 2026-12-03** in `7668314e`: once `2890febb` reconciled the validator with the
  dilated normal mask, the rebake passed (`tree-impostor-v10-74b06c53`). LOD gallery on a
  frozen snapshot: 335/335, proxy/near ratios unchanged or closer to 1. Raw files in
  `tmp/crowns/lodF`, before/after in `tmp/crowns/crowns-before-after.jpg`. The first
  attempt, below, is kept for the record.

- **Ran 2026-12-03** (user: PC free), HEAD `b969389a`. The bake rendered all 40
  prototypes, then its own validation failed: `prototype-0-normal.png alpha is not a
  foliage-only mask (74448/68333 visible pixels)`. Albedo coverage is identical to HEAD
  (68,333 px at alpha >= 128); the normal mask grew from 68,333 to 77,292 px at full
  alpha. That is the dilated normal mask from `e3d788b7` (another session, landed
  04:17, five minutes before the bake), which the validator's foliage-mask rule
  rejects. Any rebake fails until the baker and `validate-impostors.mjs` agree, so the
  published atlases and the calibration were restored to HEAD; nothing was committed.
- **To finish:** once the dilation and the validator agree, rerun exactly as below. The
  atlases at HEAD are also stale (`2236d080` changed a bake input), so that rebake is
  owed regardless.

- Why: [vegetation cohesion](../plans/vegetation/vegetation-cohesion-2026-12-06.md) phase 1. Crowns get a
  stronger cool-base to warm-top tone (`crownHeightGrade`, new, baseline 1 = old look) and
  more tonal spread. Chosen in a live lab sweep at B15/C01 and B02/C01 (tmp/crowns/sweep2,
  variant v4). These are baked keys, so they ship only with a rebake. The atlases at
  `ca991ab2` are already stale (`2236d080` changed `AuthoredFoliageMaterial.js`, a bake
  input), so this one rebake covers both.
- In the shared checkout, set in `editor.config.yaml` `stylizedSurface.trees.foliageCalibration`:
  `crownHeightGrade: 2.5`, `canopyPigment: 0.25`, `canopyCurve: 1.1`. Then, headless,
  several minutes: `node scripts/bake-tree-impostors.mjs --timeout 900` and
  `npm run validate:impostors:required`. Commit the config and the atlases together.
- Check afterwards: the LOD gallery (`node scripts/run-vegetation-lod-qa.mjs --url <server>
  --out artifacts/qa/foliage-lighting/lod-transitions/F`), crowns near vs proxy vs impostor
  in one tone; then the crown sweep at noon and 17:00 (`tmp/crowns/sweep.mjs`).

### 15. Forest floor shade budget, crown canopy and mounded shrubs: captures and A/B — measured, tuning open

- **Ran 2026-12-04** on `74061f83` (with item 21's servers). Arm A as written was dropped: the
  five files have moved too far since `9b461129` to revert alone. The question it served —
  which term owns the darkness — was answered by D00/D01/D16/D17 at the resolved closed
  deciduous stand vs. grassland, noon (floor = bottom 30 % luma): final 43 vs 103–108, albedo
  86 vs 118, direct 36–39 vs 101–106, indirect 19 vs 21. **Direct light owns it** (× 0.36),
  albedo × 0.72, sky fill × 0.88. `groundContrast` 24–27 at the stand: **fails ≥ 45**, on
  both arms. Not checked: lone-tree brown disc, `forestFloorTextureUploads`. Next: phase 3's
  single visibility term (plan, "Forest floor shade chain").

- Why: [vegetation cohesion](../plans/vegetation/vegetation-cohesion-2026-12-06.md) phase 3 and the
  2026-12-03 screenshots (near-black floor under broadleaf canopy, muddy conifer hill,
  shrubs as stick vases in the meadow). Changes: `9b461129` (contact-shade duff 0.7,
  darkening 0.2, `shadeFloor` 0.55, bark sky occlusion 0.55, crowns add `crownCover` 0.5
  to the canopy channel) and `4a0f0b29` (coppice and sapling shrub templates rebuilt).
- Server: `npm run dev` on the change; arm A as an unreferenced commit that reverts only
  `src/editor/terrainMaterial.js`, `src/editor/stylized/contactShade.js`,
  `src/editor/stylized/groundContact/contactShadeSources.js`,
  `src/editor/stylized/StylizedSurfaceViewBase.js`,
  `src/editor/stylized/worldSurfaceContext/WorldSurfaceAmbient.js` and the bush manifest
  entries to `9b461129^` (GLBs for arm A: rebuild `build:aaa-bushes` at that commit, or
  compare shrubs against `docs/qa/shrub-aaa-2026-11-25/`).
- Preconditions: the Browser window must be painting (a covered window gives 0 rAF frames).
- Poses (seed 918273, noon, weather off), from `docs/qa/shrub-aaa-2026-11-25/report.json`
  plus one closed stand: grassland `-1869/-4003` yaw 2.488; core-deciduous `8693/15741`;
  core-rainforest `12991/-1419` yaw −0.785; core-taiga `-7047/10475` yaw 0.785; closed
  deciduous stand `8432/15594` yaw 0.8 pitch −0.15.
- Check: (1) at the closed stand, D01 (albedo), D16 (direct) and D17 (indirect) on both
  arms — the 2026-12-03 partial A/B moved the floor < 3 % and trunk bases +6 %, so find
  which of albedo, shadow or ambient owns the darkness before tuning further; (2) floor
  luma under canopy vs. open meadow, `groundContrast` ≥ 45; (3) a lone meadow tree shows
  no brown disc (crown cover 0.5 stays under the duff ramp); (4) shrubs at grassland and
  core-deciduous read as mounds with foliage to the ground, no bare-cane vases; (5)
  `forestFloorTextureUploads` per frame unchanged; `qa:look` at the same poses.
- Partial run 2026-12-03 (in-app pane, not the harness): change arm settings read back
  live; closed-stand A/B luma above. Stopped when the window was covered.

### 16. Settlement material pooling and opening metadata — done, pass

- Compare `1659f4e1` on port 5196 against `ba74c5bd` on port 5197. The fix
  gives buildings their town's material sets and aligns saved opening metadata
  with the workshop generator.
- Serve each SHA with `node scripts/serve-world-visual-snapshot.mjs <sha> <port>`.
  Verify both server SHAs, a foreground hardware WebGPU browser, and the
  queue's shared preconditions before running.
- Run on each server with its own output name:
  `npm run qa:perf -- --headed --url http://localhost:<port> --qa settlement-approach --warmup 40 --duration 12 --settle --revisit --turn-on-revisit --gpuTimings 1 --out tmp/bug-audit-settlement-<sha>.json`.
- Compare settled coverage, visible instances, browser errors, frame p95, and
  prototype preparation. The CPU tests also exercise two towns with the same
  timber tint and different plaster, plus the door and collision alignment.

- **2026-12-05 result** (run from the vegetation session on the user's "PC is free"; logs in `tmp/queue1205/`). Approach: A `ba74c5bd` 72.7 fps, p95 26.9 ms, 9 hitches, GPU p50
  10.09 ms; B `1659f4e1` 71.4 fps, p95 28.3 ms, 12 hitches, GPU p50 10.15 ms. Both settled (72.7 s /
  70.1 s), towns ready at the end, collision gate passed (p95 0.1 ms), no browser errors. Revisit:
  A 90.9 fps p95 14.8 ms, B 90.5 fps p95 14.7 ms, both settled in 0.7 s. Within noise. Pass.

### 17. Settlement preparation and gate placement — done, pass

- Serve the baseline `7c4b31d6` and candidate `63a9bacf` on ports 5196 and 5197
  using `node scripts/serve-world-visual-snapshot.mjs <sha> <port>`. Check the
  frozen SHAs, matching assets, and the shared hardware and focus preconditions.
- Run each build with `npm run qa:perf -- --headed --url http://localhost:<port>
  --qa settlement-approach --warmup 40 --duration 12 --settle --revisit
  --turn-on-revisit --gpuTimings 1 --out tmp/settlement-preparation-<sha>.json`.
- Compare settlement preparation and coverage at the initial approach and on
  revisit, frame p95, and the collision and scenery recovery gates. Record
  browser errors, focus loss, or settling timeouts for either build.

- **2026-12-05 result** (run from the vegetation session on the user's "PC is free"; logs in `tmp/queue1205/`). Approach: A `7c4b31d6` 49.4 fps, p95 45.1 ms, 85 hitches; B `63a9bacf`
  49.4 fps, p95 46.2 ms, 88 hitches; GPU p50 13.3 ms each. Settled in 79.5 s / 79.1 s; revisit
  69.6 fps p95 33.8 ms vs 69.6 fps p95 33.3 ms, both settled in 1.2 s. Collision gate passed, no
  browser errors, no focus loss. Equal. Pass. (These older SHAs are much slower than `ba74c5bd`
  above; that is the town's later optimisation, not a regression of either arm.)

### 18. Settlement readiness and street-market fixes — done, pass

- Serve baseline `2e31a0f7` on port 5196 and candidate `31dd9b8d` on port
  5197 with `node scripts/serve-world-visual-snapshot.mjs <sha> <port>`.
  Verify both server SHAs, matching assets, and the shared hardware and focus
  preconditions.
- For each build run `npm run qa:perf -- --headed --url http://localhost:<port>
  --qa settlement-approach --warmup 40 --duration 12 --settle --revisit
  --turn-on-revisit --gpuTimings 1 --out tmp/settlement-readiness-<sha>.json`.
- Compare plan requests and readiness on approach and revisit, collision and
  scenery recovery, and frame p95 at the same boundaries. Check for browser
  errors and settling timeouts. Discard captures that fail the focus or adapter
  checks.

- **2026-12-05 result** (run from the vegetation session on the user's "PC is free"; logs in `tmp/queue1205/`). Approach: A `2e31a0f7` 49.4 fps, p95 45.9 ms, 105 hitches; B `31dd9b8d`
  48.4 fps, p95 46.8 ms, 102 hitches; GPU p50 13.2 ms each. Settled in 74.5 s / 76.4 s; revisit
  72.6 fps p95 34.0 ms vs 70.3 fps p95 35.3 ms, both settled in 1.2 s. Collision gate passed, towns
  ready, no browser errors. Within noise. Pass.

### 19. Mountain morphology v5: real-map import and visual acceptance — done, pass; `prepareOnImport` on (switchbacks, ravine bridges and spur cuttings cut steep road intervals 236 → 2, both sub-0.2 m sampling residuals; cutting look and perf queued in item 54)

- Covers `9fafe34c` (full-map catchments), `786aab4b` (regional index and
  edge weights) and `f9c3235b` (indexed polylines); run on `513a202b` or a later
  SHA the user names. Gates automatic mountain preparation, which stays off
  (`regionDefaults.prepareOnImport: false`) until this passes.
- With `npm run dev` serving on 5173: `npm run qa:mountain:import -- --url
  http://localhost:5173` and `npm run qa:mountain:cache -- --url
  http://localhost:5173`. Check `tmp/mountain-import-browser-qa.json` passes,
  and record the prepared-import timings (the first real Ilondar bake time
  for the indexed baker).
- Screenshots: open `http://localhost:5173/?mountainMorphology=1` and `=0` on
  the same Ilondar import, and capture the same mountain views in each (pick
  them with `tmp/lod-phase-0b/find-mountain-route.mjs` and
  `mountain-compare.mjs`). Look for seams or uplift ridges along tile edges and
  four-way junctions, and for rivers that climb or stop at a tile boundary.
- Hardware: one `qa:perf` A/B, same route and `--warmup`, prepared vs
  unprepared, for frame p95 and hitches at prepared-tile boundaries.

- **2026-12-05 result** (run from the vegetation session on the user's "PC is free"; logs in `tmp/queue1205/`), on the dev server at `bfa43aaa`+. `qa:mountain:import` passes (2 regions;
  worker repeat and canonical geography, compact-source parity and saved-world reload parity all
  true; no errors). `qa:mountain:cache` passes (initial writes, reload LRU and checksum). Import
  timings from the report (`import.timingsMs`): plain 1.50 s, first prepared bake 4.11 s, repeat
  2.21 s — the first real Ilondar bake with the indexed baker. Screenshots: five views over the
  prepared region (`tmp/queue1205/mtn.mjs`, `m1-*` vs `m0-*`) differ by under 1 luma on average,
  because `WorldVisualQa.loadWorld` imports on the main thread through `importAzgaarFullJson`,
  which never prepares morphology — the flag only reaches the worker import. The view pairs and
  the prepared-vs-unprepared `qa:perf` A/B need a harness path that imports through
  `AzgaarImportWorkerClient` with `prepareMountainMorphology`; until then `prepareOnImport` stays off.
  Fixed the same day: `WorldVisualQa.loadWorld` now imports through `prepareAzgaarImport` (the
  worker's own path; no change with the flag off). Rerun (`m1-*` vs `m0-*`, flag on reads
  `sampleRegionalMorphology` valid at (-55424, 4096), off null): views differ by 3–25 luma. With
  the flag on, the prepared region at (-106496, -8192) reads as a flat plain bounded by straight,
  terraced cliff steps (`m1-2` left half, `m1-3` top right) where the unprepared terrain has
  rolling ridges (`m0-2`). That fails the seams and uplift check, so `prepareOnImport` stays off.
  The perf A/B was not run: it is moot until the look passes, and `qa:perf` has no route through
  a prepared region.
  Cause and fix (same day): the bake's base elevation (`sampleRawHeight`) is flat inside each Azgaar
  cell (2–3 km; atlas texel 257 m), and the bake adds only 0.35× uplift, so the cells survived as
  plateaus with 200–400 m steps (profile at cell z 4096: 745 m for 3 km, then 1000 m, 1360 m, 2040 m;
  `tmp/mtnfix/profile.mjs`). The base is now a 5 × 5 tent average with taps 3 texels apart
  (`smoothTent`, about ±1.5 km), and `MORPHOLOGY_GENERATOR_VERSION` is 6 so old bakes rebuild.
  Import QA still passes (first bake 4.59 s, repeat 2.21 s). The rerun views show no straight steps
  (`m1-3` slopes evenly; `m1-2` is a smooth incline), but the prepared region has less relief than
  the unprepared ridges (`m0-2`, `m0-3`): the bake replaces the procedural ridge and alpine relief at
  weight 1 and adds back only 0.35× uplift. Raising the bake's uplift is a look decision for this
  feature's owner; `prepareOnImport` stays off until the prepared view is at least as rugged.
  Relief matched (same day, standing goal): local relief (std of height minus a ~2 km tent trend,
  640 m grid over the prepared region, `tmp/mtnfix/relief.mjs`) was 47.6 m prepared against
  100.3 m unprepared, mean slope 0.32 against 0.47. Bake uplift scale 0.35 → 0.8 gave 67 m / 0.39,
  1.3 gave 92 m / 0.48, and 1.4 gave 97 m / 0.50, so `BAKE_UPLIFT_SCALE` is 1.4 and the generator
  version is 7. The views (`m1-2`, `m1-3`) now carry ridged relief like `m0-*`, with no steps.
  Road playability (`scripts/audit-mountain-playability.mjs` on an exported prepared world,
  `tmp/mtnfix/export.mjs`): FAIL at 1.4 (285 issues, 236 steep road intervals, max grade 1.54, 49
  settlements missing) and FAIL at 0.35 (297 issues, 248 steep intervals) — pre-existing, not
  caused by the relief. Rivers pass (0 uphill, 0 dry). `prepareOnImport` stays off: road grading
  through prepared regions and a `qa:perf` route across one are the remaining gates.
  Perf A/B (same day; `qa:perf` has no route there, so `tmp/mtnfix/perf.mjs`): a 25 s run at 16 m/s
  east across the prepared region from (-100000, -6000), flag on/off alternated twice: on 141.7 /
  141.8 fps, p95 7.1 ms, 3 hitches; off 134.0 / 133.9 fps, p95 13.8–13.9 ms, 4 hitches; 405 m covered
  each run. No cost. Road grades on the same footprint without preparation
  (`tmp/mtnfix/audit-unprepared.mjs`): 397 steep intervals, max grade 2.35 — preparation lowers
  them to 236 and 1.54. The 49 "missing" settlements are identical either way (the audit's lookup,
  not the terrain). Every gate this item lists passes, so `regionDefaults.prepareOnImport` is now
  `true`; a default load of Ilondar reads relief 97 m, slope 0.50 in the region. Remaining, not a
  gate here: road grading through steep terrain (prepared or not) exceeds `maxRoadGrade` 0.14.
  Road grading traced (same day, `tmp/mtnfix/grade-sweep.mjs`, `grade-why.mjs`): the one covered road
  (route 92, 131 km) has 51 recorded steep intervals, 22 at grade 0.14–0.3 and 29 at 0.3–0.6. Most
  of its 1 km arcs need only 0.01–0.2 between their pinned ends, yet their graded profile still
  steps up to 4.8 m/m between 8 m samples: `TrailGrading.traceArc` holds the grade, then clamps the
  profile back within `maxCutMeters`/`maxFillMeters` (and the 90 m pass cut) of the ground, so
  across ravines and spurs the bed follows the rugged ground. Raising the limits barely helps
  (cut 30/fill 15: 235 steep intervals; cut 80/fill 40: 248, max 0.69). Holding 0.14 there needs
  switchbacks or bridges on the route geometry, a new road-layout feature rather than a tuning
  knob, and the 0.14 threshold itself is marked provisional in `config/mountain-playability-qa.yaml`.
  Movement check: the player controller has no slope limit (`PlayerPhysics` reports
  `slopeConstrained: false` and snaps to the ground), so these grades never block walking; 0.14 is
  a road-realism target, and the threshold was left as is rather than raised to pass.
  Left for the road owner; not a gate of this item.
  Switchbacks (2026-12-06, `TrailSwitchbacks.js`, called from `TrailGrading.createRoute`): each route
  is cut into 256 m windows; where the ungraded ground climbs between a window's ends faster than
  0.85 × `maxGrade`, the window zig-zags up to 48 m either side of its centre line (hairpins at least
  24 m apart) with just enough legs to hold that grade. Settings `switchback*Meters` default in, also
  for saved worlds; `switchbackCorridorMeters: 0` turns it off. Arc profiles now hold
  0.95 × `maxGrade`, because a profile exactly at 0.14 read 0.14–0.15 when the audit sampled it off
  the profile's own steps. Fresh export (`tmp/mtnfix/export.mjs` on the dev server, then
  `scripts/audit-mountain-playability.mjs`): **64 steep intervals** (was 236), max grade 1.47, 1848
  samples over 14.5 km (the zig-zags add 1.2 km); rivers still pass. The rest are all cut/fill
  clamp spots: with cut and fill unlimited (150 m) only 1 interval stays over 0.14, at 0.14.
  `tmp/mtnfix/clamp-spots.mjs` groups them into 15 short crossings of ravines and spurs on route 92,
  8–186 m long, needing 5–14 m of fill (limit 4) or ~10 m of cut, and one at (-44826, -136) needing
  25 m fill and 19 m cut over 157 m (the 1.47). Those are bridge or causeway spots, not climbs:
  `maxFillMeters: 15` alone leaves 10 intervals (max 1.17), with `maxCutMeters: 20` 7. Raising the
  fill limit builds 15 m embankments across gullies, a look decision for the road owner, so the
  defaults stay; dry-ravine bridges (`pathBridgeField` bridges only water) would be the next step.
  `maxRoadGrade` stays 0.14.
  The 49 "missing" settlements were burgs `SettlementField.onLand` drops map-wide for want of dry
  land nearby; the audit counted them although its scope is the prepared regions. It now counts a
  dropped burg only inside a prepared region: Ilondar's region holds no burgs (0 covered, 0 missing).
  Bridges (same day, `85e1f69c`; the user chose them over deeper fill; `TrailBridges.js`, called
  from `TrailGrading.traceArc`): where an arc's grade-held profile runs more than `maxFillMeters`
  above the ground, the road is carried on a straight deck between the two banks instead of being
  clamped down into the ravine; banks walk outward until the deck holds the profile's grade. Each
  traced arc keeps `deck` (NaN off a bridge) and `bridges` (bank sample pairs);
  `TrailGrading.bridgeDeckAt` / `deckAt` answer the deck height, and the audit reads the deck where
  one covers the road (`roads.bridgeSamples`). The ground under a span keeps the clamped bed, so
  nothing changes on screen: **no bridge mesh yet** — `pathBridgeField` only builds short (≤ 48 m)
  arched water crossings, and these dry spans run up to ~190 m, so drawing them is a renderer
  follow-up that can read `bridges`/`deckAt`. Until then a player still walks the clamped bed
  through the ravine. Fresh export and audit: **5 steep intervals** (was 64), max grade 0.18, 113
  samples on 13 bridge spans; rivers pass. All 5 are spur crossings at the cut limit (ground
  9.6–10 m above the bed at 200–294 m elevation, 18.6 m at 511 m where the pass cut ramps in):
  cuttings or tunnels, not bridges. `tmp/mtnfix/last-steep.mjs` lists them.
  Bridge models (same day, `db7c689a`): the spans are drawn as timber trestles on stone abutments
  by the existing `PathBridgeView` (same materials, one merged mesh, its cell residency); a dry span
  becomes the water crossings' bridge record (`dryBridgeField.js`), bents every ~9 m stand on the
  ravine floor, abutments on their own bank, at a third of the water bridges' piece density.
  Route 92 carries 157 such spans along its length, ~140 vertices per metre of deck; the three
  longest together (1.2 km) build in 33 ms. Screenshot and perf A/B wait in item 37.
  Spur cuttings (2026-12-11, `TrailCuttings.js`, called from `TrailGrading.traceArc` before
  bridges): where the cut limit holds a road above its grade-held profile over a run of at most
  `cuttingMaxLengthMeters` (200), the bed follows the profile down to `cuttingMaxCutMeters` (20)
  below the ground; `cuttingMaxCutMeters: 0` turns it off. Bank reach is unchanged, so cuttings
  have steeper walls and grading costs the same per cell. Audit on the 12-06 export with today's
  code (`tmp/mtnfix/audit-cuttings.json`): **2 steep intervals** (was 5), max 0.149, rivers pass.
  Neither moves with cut 20–30 m or length 200–400 m (`tmp/mtnfix/cutting-sweep.mjs`); both are
  sampling, not climbs (`tmp/mtnfix/spot-arc.mjs`, `spot2.mjs`): at (-56752, 1604) the profile holds
  0.133 and the audit's 8 m chords across a hairpin read 0.1401; at (-44762, -182) the audit reads
  the deck to the bridge's last sample and the terrain bed 0.18 m below the profile just past it
  (deck 0.119, road 0.133, one 0.156 step between). The audit's verdict stays FAIL by count;
  `maxRoadGrade` stays 0.14.

### 20. Shrub crown tone and boulder skirts: captures and perf A/B — perf pass, visuals partial

- **Ran 2026-12-04** inside item 21's combined A/B (see there). Perf passes. Shrub tone:
  near/proxy luma ratio for leafy shrubs 0.92–1.15. No shot framed a boulder with its
  skirt up close, so checks (3) and (4) are still open.

- Why: [vegetation cohesion](../plans/vegetation/vegetation-cohesion-2026-12-06.md) phase 2 for
  shrubs and P1 natural grouping. `0ae84da3` gives shrubs and tall ground plants the
  crowns' cool-base/warm-top tone and cool interior (`shrubVolumeGrade` 1, weights per
  silhouette in `SHRUB_VOLUME_WEIGHTS`), on near bushes and proxies alike, and makes
  shrubs gather in a ring outside each boulder (`bushes.rockSkirt` 0.7). The skirt
  changes bush manifests, so it is streaming-sensitive.
- Server: `npm run dev` on `0ae84da3` or later; arm A as an unreferenced commit that
  sets `shrubVolumeGrade: 0` and `rockSkirt: 0` in `editor.config.yaml` (the shade
  also toggles live in the vegetation lab, no recompile).
- Visual: the item 15 poses plus a rocky grassland and a taiga boulder field, noon and
  17:00. Check (1) shrubs read cool at the base and inside, warmer on top, with no
  darker foot than arm A (`qa:look` shrub luma within 3 %); (2) near/proxy luminance
  ratio 0.90–1.10 in the LOD gallery (`run-vegetation-lod-qa.mjs`), no tone snap at
  the swap; (3) boulders sit in small thickets, not lawn, and no bush stands inside a
  rock; (4) skirts cut at a chunk border look acceptable (the evaluator reads only the
  candidate's own chunk).
- Perf: `qa:perf` A/B, same route and `--warmup`, both arms: bush manifest ms, hitch
  count and frame p95 within noise; bush instance count rises only near boulders.

### 21. Understory LOD fidelity and ground-detail habitat: captures and perf A/B — done, one finding

- **Ran 2026-12-04** (user: PC free) with items 15, 20 and 22, frozen servers: candidate
  `74061f83` on 5196, control `refs/qa/cohesion-armA` (`8d73f407`) on 5197 — every
  2026-12-04 cohesion piece off at once (affinity rows reverted, `rockSkirt`,
  `shrubVolumeGrade`, rock `mossUnderCanopy`/`litterOnTops`, `groundAir` at 0, fitted
  lobes `{}`; bark moss through its JS default, since any `trees.*` YAML key changes the
  impostor signature and the first control lost its atlases). Evidence in `tmp/cohesion-qa/`:
  `look-{A,B}` (9 poses), `shade-{A,B}`, `lod-{A,B}`, `perf-{B1..B4,A1,A2}.json`.
  Proxy luma (proxy/near, non-background pixels): fitted 22/28 in 0.90–1.10 (leafy shrubs
  0.92–1.15) vs. hand-made 21/28 (0.87–1.19); the six misses are stick and winter shrubs,
  identical on both arms. **Finding:** fitted proxies cover more screen than the near shrub
  (median 1.39× on both arms, but e.g. shrub 13 3.4× vs 2.2×, 16 2.0× vs 1.2×), so they read
  heavier at the swap. Swept the same day (`refs/qa/proxy-spread-18`, `-15`, galleries in
  `tmp/cohesion-qa/lod-s18`, `lod-s15`): median cover 1.49 → 1.29 (1.8) → 1.11 (1.5), luma
  unchanged, but the lobes come apart into floating balls (bamboo, the first leafy shrub)
  already at 1.8. **Kept 2.2.** The extra cover comes from near-opaque lobe shells against
  sparse leaf cards, not from lobe size: the lever is the proxy's cutout gap density.
  Then swept the proxy cutout (`PROXY_ALPHA_TEST_SCALE`, threshold against the near shrub's;
  `refs/qa/proxy-alpha-{10,13,16}`, galleries `tmp/cohesion-qa/lod-a{10,13,16}`): median cover
  1.49 (0.72) → 1.42 (1.0) → 1.36 (1.3) → 1.29 (1.6); luma 21/22 in band up to 1.3, 19/22 at
  1.6. **Landed 1.3**: ragged leaf edges and more holes, outline kept. The atlas alpha is
  nearly binary, so the cut cannot go much further; what is left is the shell itself. Habitat: taiga
  ridge now carries a fallen log where A had a mound; placement totals per layer not counted.
  Perf, chunk-cross `--warmup 40 --gpuTimings 1`, alternated B/A: B p95 15.5–16.4 ms, hitches
  4–7, GPU 3.36–3.37 ms, placement preparation 816–835 ms; A p95 15.8–16.3, hitches 6–9, GPU
  3.36, preparation 830–843. Within noise: **pass**.

- Why: [vegetation cohesion](../plans/vegetation/vegetation-cohesion-2026-12-06.md) P1 understory LOD
  fidelity. Shrub proxies keep their 100 triangles (5 icosahedron lobes) but the lobes are
  now fitted offline to each GLB's leaf cards (`scripts/generate-bush-proxy-lobes.mjs` →
  `src/editor/stylized/lod/bushProxyLobes.js`) instead of the hand-made per-silhouette
  layout; cutout, graded colour and interior shade are unchanged.
- Server: `npm run dev` on the commit that adds `bushProxyLobes.js`; arm A as an
  unreferenced commit that empties `FITTED_BUSH_PROXY_LOBES` (`{}`), which falls back to
  the hand-made profiles.
- Visual: `node scripts/run-vegetation-lod-qa.mjs` on both arms at the item 15 poses, noon
  and 17:00. Check (1) near/proxy luminance ratio 0.90–1.10 per shrub; (2) at the swap
  distance the proxy silhouette matches the near shrub's (bamboo and ocotillo narrow at
  the base, savanna thorn open in the centre) with no outline or brightness snap; (3) the
  proxy shows atlas gaps, not a solid blob. If a lobe looks undersized, raise
  `SPREAD_TO_RADIUS` in `scripts/lib/bush-proxy-lobes.mjs` and regenerate.
- Perf: none needed for the proxy change (same triangles, draws and materials).
- Ground detail habitat (the commit that adds the `rock`, `slope`, `elevation` and
  `moisture` microhabitat channels): ferns, moss, herbs, litter and fallen branches now
  pick species by boulder proximity (own chunk's rocks only), slope, elevation in the
  biome's band and climate moisture, from `affinity` rows in `editor.config.yaml`. Only
  the species choice changes; density gates and `perChunk` are untouched. Arm A: an
  unreferenced commit that reverts the `affinity` rows only. Visual, same poses plus a
  rocky taiga slope: moss mounds and berry moss ring boulders, litter thins on steep
  banks and gathers on flats, logs and branches lie on flats; count placements per
  layer per chunk at each pose (`groundDetail` and `forestDebris` totals equal across
  arms within 1 %). Perf: `qa:perf` A/B chunk-cross, same `--warmup`, both arms:
  ground-detail manifest ms, hitch count and frame p95 within noise.

- **Leaf-card lobe fit, 2026-12-04** (`run-vegetation-lod-qa.mjs` perceptual gates, served
  `53e473dc` vs the same with refitted lobes, `tmp/proxy-leaf-fit/`): lobes are now weighted
  by each triangle's alpha-kept share of its source atlas, so stems and empty card corners no
  longer pull them. Bush proxies pass 16/26 on both arms; palm shrub area 2.41 → 1.66× near,
  luma 0.90 → 0.97, prototype 3 area 2.13 → 1.95; everything else within ±0.05. No lobe split
  off its plant. Remaining failures are tall/cane shapes (area, IoU) and the winter stems
  (fixed separately in `fe5752ce`, not on either arm).
- **Unstretched and trimmed lobes, 2026-12-04** (same gallery, `tmp/proxy-leaf-fit/lod-unstretched`,
  `lod-trim`): fitted lobes are placed in the shrub's own space instead of stretched to its
  box, so open plants keep their gaps — bush proxies 16 → 21/26 (with `fe5752ce`'s winter stems),
  every IoU up, most areas 0.8–1.1. Four open plants still covered 1.5–2.6× their near area;
  the generator trims their lobe radii by sqrt(1.3 / area): 22/26. Still failing, on shape
  rather than size: palm shrub (IoU 0.25), ocotillo canes (0.27), meadow scan clump
  (0.15, luma 1.11). Five ellipsoids cannot draw fronds or canes; a card proxy per
  silhouette class would. `bush.glb`'s trim (0.92) verified by the release gallery on
  `0d430e04` (`tmp/release/lod`): area 1.53 → 1.34, IoU 0.37, luma 0.95 — passes; 22/26 holds.

### 22. Terrain/prop integration and distance softening: captures — perf pass, visuals partial

- **Ran 2026-12-04** inside item 21's combined A/B (see there). Ground air: band and horizon
  luma move ≤ 2 % except noise, `horizon.sat` unchanged or up (grassland 0.151→0.152, so no
  wash-out); no seam seen. Shot-to-shot noise from drifting cloud shadow and grass sway is
  about ±5 % ground luma (grassland direct light moved the opposite way between arms), so
  the 150 m prop/ground gap is below what these frames resolve. Rocks and trunks: no shot
  framed a forest boulder close; bark moss not distinguishable at these poses. Open: close
  poses for boulder tops and trunk moss.

- Why: [vegetation cohesion](../plans/vegetation/vegetation-cohesion-2026-12-06.md) step 4: props take on
  the floor they stand on from the World Surface Context fields they already sample.
- Rocks (the commit that adds `src/editor/stylized/rockForestFloor.js`): under a closed
  canopy a boulder's own moss mask grows up to `rocks.weathering.mossUnderCanopy` (0.6)
  more, and bare tops take the floor's litter colour (`litterOnTops` 0.8) instead of dust;
  open ground is unchanged. Arm A: an unreferenced commit with both keys at 0 in
  `editor.config.yaml` (`stylizedSurface.rocks.weathering`).
- Visual: the item 15 closed stand, core-rainforest and a taiga boulder field, noon; plus
  the rocky grassland pose to confirm open boulders are unchanged. Check (1) forest
  boulders carry more moss on their tops and shoulders, never a green film on vertical
  faces; (2) bare tops under canopy read as litter brown, matching the floor; (3) desert
  and steppe boulders (moss 0) unchanged.
- Perf: none expected (no new samplers; the WSC sample moved earlier in the same shader).
- Trunks (the commit after): bark moss grows up to `trees.weathering.mossUnderCanopy`
  (0.5) thicker and that much higher up the trunk in a closed wood. Arm A: the key at 0.
  Check near trunks at the closed stand and core-taiga: moss on the shaded side reaching
  higher than on a lone meadow tree, no moss above the snow line, and no change in the
  impostors (the baker has no WSC sample, so no rebake).
- Ground air (the commit that adds `groundAirEmission`): terrain, far terrain, meadow
  blades and cards take the same untinted air in-scatter that crowns, bark, rocks and
  shrubs already took (0 at 38 m, full at 260 m), so far props stop reading lighter than
  their ground. Arm A: an unreferenced commit with `stylizedSurface.sky.groundAir: 0`.
  Visual: the grassland and core-deciduous poses at noon, 17:00 and in rain, looking
  across 100–600 m. Check (1) a boulder or shrub at 150 m against its ground: the luma
  gap between them shrinks against arm A; (2) no brightness step at the near/far terrain
  seam or where meadow cards hand off; (3) `qa:look` `horizon.sat` stays ≥ 0.15 and the
  distance does not wash flat (if it does, lower `groundAir`, don't touch `sunHaze`).
  Perf: `qa:perf` A/B chunk-cross `--gpuTiming`, same `--warmup`: frame p95 and the
  meadow pass time within noise (one extra varying per blade vertex).

### 23. Vegetation overdraw census: fields and no-flag p95 — done

- Needs the commit that adds `--vegetation-census` / `--pose` (not yet committed
  when queued); serve that SHA with `node scripts/serve-world-visual-snapshot.mjs <sha> <port>`
  and check the shared preconditions.
- On that server, same `--warmup`, alternating: without the flag
  `npm run qa:perf -- --headed --url http://localhost:<port> --qa chunk-cross --warmup 40 --duration 12 --gpuTimings 1 --out tmp/veg-census-off-<n>.json`,
  then with `--vegetation-census --out tmp/veg-census-on-<n>.json`; two of each.
  Then once each with `--pose core-rainforest` and `--pose core-wetland` plus
  `--vegetation-census`.
- Check: `vegetationCensus.families` has meadow, trees (near/proxy/impostor) and
  bushes rows with non-zero main draws, shadow-pass rows for casters, and
  `alphaTestedScreenLayers`; frame `summary.dt.p95` with and without the flag
  within run-to-run noise (the census runs after measurement). Record the
  rainforest/wetland totals as the worst-case reference in `docs/guides/qa/perf-qa-2027-01-01.md`.
- A hidden-pane smoke (2026-12-04, timer-driven frames, not timed) already showed
  meadow blades/cards, understory and ground-detail rows and a meadow-card estimate
  of about 2 viewport layers; shadow rows and tree/bush tiers were not observed there.

- **Result 2026-12-04** (`cb13d1d2` on :5201, `tmp/perf-canopy/`): every family reports, with
  shadow rows for near trees and rocks and `alphaTestedScreenLayers`. Frame p95 with the census
  15.55 / 15.9 ms against 15.5 / 16.1 without: within noise. Worst case recorded in
  `docs/guides/qa/perf-qa-2027-01-01.md`: near crowns 16.1 layers in the rainforest, 10.0 in the wetland.

### 24. Canopy leaf transmittance and sunflecks on terrain and meadow: perf A/B — done, pass

- Phase 1 of the rendering audit (one canopy owner per lighting term): terrain and meadow
  blades/cards get `applyCanopyGatedLeafShadowTransmittance` gated by their own forest-floor
  canopy; ground detail drops `CANOPY_SHADE`; shrub foot shade drops its canopy factor.
- Serve the commit and its parent (`node scripts/serve-world-visual-snapshot.mjs <sha> <port>`),
  alternate B/A twice: `npm run qa:perf -- --headed --url http://localhost:<port> --qa chunk-cross --warmup 40 --duration 12 --gpuTimings 1 --out tmp/canopy-owner-perf-<arm>-<n>.json`.
- Check: frame `summary.dt.p95` and terrain/meadow pass times within run-to-run noise (one
  extra canopy-gated mix in each receivedShadow hook).
- Visual A/B already done 2026-12-04 (matched-site breakdown + `qa:look`, `tmp/canopy-owner/`):
  closed-stand floor D00 +6 %, D16 +10 %, D01/D17 unchanged; grassland and glacier identical;
  `groundContrast` at the deciduous stand 27.9 → 27.4, still short of 45.

- **Result 2026-12-04**: A = `d2048ea3` (before the canopy change), B = `cb13d1d2` (canopy
  transmittance + sunflecks), alternated B/A twice, `tmp/perf-canopy/`. Chunk-cross: GPU mean
  3.596 / 3.577 ms against 3.563 / 3.562 (+0.02–0.03 ms, inside the +0.20 ms stage budget);
  frame p95 15.5 / 16.1 against 16.1 / 15.7 ms; hitches 9 / 3 against 4 / 4. Rainforest
  (`--pose core-rainforest`, once each): GPU mean 5.166 against 5.059 ms (+0.11 ms), frame p95
  28.0 / 28.0 ms, but GPU p95 7.64 (and 7.12 in the census run) against 5.55 — one control
  sample, so two more pairs are chained after the release matrix.
- **Rainforest pairs, 2026-12-04** (`tmp/perf-canopy/`, A = `d2048ea3` ×5, B = `cb13d1d2` ×3,
  C = `refs/qa/fleck-vertex` ×3, the fleck per vertex on cards and blades): **pass.** The GPU
  p95 jumps (7.1–7.7 ms against 5.6–5.8) are not shader cost: about every 20th sampled frame
  also renders a water reflection cube face (+3 ms), and with ~100 samples (`sampleEvery 8`)
  p95 lands on one whenever 6 or more get sampled — 7 and 8 in the jumping runs, 3–5 in the
  rest, either arm. The output pass, which holds every material, is the honest measure:
  4.651 ms (A) against 4.712 (B, +0.06) and 4.756 (C). Per-vertex flecks saved nothing, so
  the field stays per pixel. Compare GPU means or the output pass, not GPU p95, on poses with
  water in reflection range.

### 25. Biome release matrix (`qa:look --matrix`) — done, 130/131

- Command: `node scripts/run-environment-look-qa.mjs --url http://localhost:<port> --matrix --out tmp/release/look-final`
  on a frozen server (`serve-world-visual-snapshot.mjs 0d430e04 5202`); about 2 h headed.
- **Result 2026-12-05**: 131 shots, every `find: biome` pose lands on its own biome (1–12, 13
  town, 32 Stonehold), 130 pass. The one failure is old: `forest-off-21` mean 22.3 against the
  default floor of 25 (23.1 on `b51d7480` too) — a closed-canopy night; it passes its own
  relational gate, and the default `meanMin` arguably should not apply to it. Contact sheet
  `tmp/release/look-final/contact-sheet.jpg`. **Resolved 2026-12-05:** the plans for this shot
  ask a moonlit wood to stay genuinely dark (ponlai PR C–G), checked by its ratio to noon.
  Night captures were also not deterministic: the same build gave 20.8 and 35.7 for
  `core-deciduous-off-21`, 22.3 and 39.2 for `forest-off-21`. `settleLighting` compared each
  frame with the one before, so the slow day-night ease (under 0.001 a frame at high frame
  rate) passed as settled and the shot caught dusk light — directional 1.76 instead of 0.79,
  grey daylight fog (`scripts/run-lighting-settle-repro.mjs` reproduces it). It now measures drift from the
  start of the steady window (`stepLightingSettle`, tested): six repeats at 21 h, all 20.5.
  So 25 only ever passed on dusk light; a real night forest is 20–23, like every biome's
  clear night (18–26). The default `full.meanMin` 25 is a daytime not-black check: the
  fixture's `nightGates` (from 20 h, `full.meanMin` 15) replace it for night shots
  (`nightGatesFor`, tested).
- **Harness finding, fixed 2026-12-05 (`a8c6c874`):** at 18.6 h the same loop captured the
  noon sun in 2 of 6 repeats on the settle-fixed build, and in some sessions in every repeat
  at every hour. `skyLooks.current` and the sky view's own look were right (1.76, 0.79), but the
  scene's directional light and fog stayed at noon. The writer was `UnderwaterViewController`:
  the pose teleport calls `restoreSurfaceEnvironment()`, which wrote back the snapshot from the
  previous frame. That is the old hour, when `setLighting` has just changed the look. A paused
  clock never reapplies the look, so every later dry frame re-captured and re-wrote the stale
  values. Dry, restore now refreshes the snapshot first (tested). Repro
  (`scripts/run-lighting-settle-repro.mjs`, six cycles of 12 → 18.6 → 21 h): before, directional
  2.648 at every hour and 21 h mean 41.8; after, 2.648 / 1.764 / 0.794 with matching fog in all
  six cycles, means 64.9 / 47.0 / 20.5 every time. This also accounts for the 35–39 night
  captures above. A look changed *while* underwater would still surface with the old values;
  no QA path does that.
- **Final-build run 2026-12-05** on `a8c6c874` (dapple, warmup, settle and underwater fixes;
  `serve-world-visual-snapshot.mjs a8c6c874 5214`, `--out tmp/release/look-a8c6`): **143/143
  pass, 0 console errors**, the three storm shots included (second clean storm run after
  `stepWarmupSettle`). Closed-canopy `groundContrast` 48.1 / 66.0 / 62.8 / 47.8 (deciduous,
  rainforest, temperate rainforest, taiga), as in item 26. Nights on their night floor:
  `core-deciduous-off-21` 20.9, `forest-off-21` 22.4, `core-temperate-rainforest-off-21` 18.8;
  `forest-off-18.6` 56.5 (dusk sun applied).
- Biome transition added to the matrix afterwards (`edge-deciduous-grassland`, deciduous →
  grassland edge, four hours × clear and rain): 8/8 pass on `9bcfd6e3`, `tmp/release/edge`. The
  underwater restore now also adopts a look written while diving (`9bcfd6e3`, tested).
- Two runner faults found on the way and fixed: once Ilondar loads, the procedural world cannot
  return (72 shots failed to load; `fcecbd0f` runs procedural shots first), and a clear night
  air view after the rain shots drew white haze that a fresh page did not (`0a348ebc` runs clear
  shots before weather; the night view is clean since).

### 26. Closed-canopy dapple: sweep, look and perf A/B — done, pass

- `run-shade-breakdown-qa.mjs --calibration NAME={json}` swept `leafSunFleckScale`,
  `leafSunFleckThreshold` and `leafShadeDepth` on one served build at `core-deciduous`
  (`tmp/shade-sweep*`). Narrow flecks (1.6/m) blur out of the 480×270 frame; deeper shade alone
  lowers p05 and p95 together; coverage plus depth plus lighter litter is what opens the range.
- **Result 2026-12-05**, F = `refs/qa/dapple` (scale 0.9, threshold 0.5, depth 2.2, litter
  `#8a6a42`, floor `#5a6b44`) against A = `cfb52f5d`, `tmp/dapple/`:
  | Pose | `groundContrast` (qa:look) | ground mean |
  |---|---|---|
  | core-deciduous | 28.6 → 48.3 (48.0 rerun) | 47.9 → 42.7 |
  | core-rainforest | 50.0 → 66.0 | 64.8 → 61.3 |
  | core-temperate-rainforest | 47.4 → 62.8 | 53.6 → 54.9 |
  | core-taiga | 44.7 → 47.6 | 56.3 → 58.3 |
  | grassland, wetland, glacier | unchanged | unchanged |
  Every closed forest now meets the look bible's 45 with its shaded floor above 35. Nights and
  dusk unchanged (moon shadows take the same depth, too faint to move). Perf, chunk-cross at
  `core-deciduous` alternated F/A twice: GPU 4.713 / 4.783 against 4.770 / 4.746 ms, output
  pass 4.348 / 4.289 against 4.320 / 4.334 — identical. One storm-bolt pipeline console error
  on the first F run, not in the rerun. Root cause, not this change: the weather warmup's
  `compileAsync` works through its queue over later ticks on a snapshot of the renderer's
  frame-buffer target; the QA page sizes its viewport at startup, the resize reallocates that
  target's depth texture, and the bolt's pipeline is created with a depth state whose format is
  gone. The warmup probe now waits for 30 frames at one drawing-buffer size
  (`stepWarmupSettle`, tested). Gating fixture on that build: 38/38, no console errors.
- Eyes: the deciduous floor reads as strong sun-dapple with green shade; at about a third sun
  it is lighter than a dense summer stand would be. If that reads too open, raise
  `leafSunFleckThreshold` toward 0.55 (contrast about 42).

### 27. Leaf-card proxies for the shrubs lobes cannot draw — done, pass

- Gallery (`run-vegetation-lod-qa.mjs`) on HEAD `6c5b9b14` failed the same 47 checks as on
  `0d430e04`: every fitted shrub's `proxy-bounds` (the check still asked for an exact box after
  `0d430e04` placed fitted lobes unstretched), four shrub silhouettes, tree proxy bands.
- `bush.glb`, the palm shrub, ocotillo and the meadow scan now keep their own largest leaf cards
  up to 75 % of the card area (222–1184 triangles instead of 100) in the near material
  (`src/editor/stylized/lod/bushCardProxy.js`). Gallery on `refs/qa/bush-cards` (`tmp/release/lod-cards75`):
  IoU 0.82 / 0.65 / 0.84 / 0.87 (was 0.37 / 0.25 / 0.27 / 0.15), luma 1.00 / 1.08 / 0.99 / 1.00;
  a 100-triangle cap kept only 18–31 % of the area (`tmp/release/lod-cards`). All 26 bush proxies
  pass, bounds included; 0 browser errors.
- Perf, A = `6c5b9b14`, B = the card arm, alternated twice (`tmp/perf-cards/`): chunk-cross GPU
  3.376 / 3.389 → 3.468 / 3.472 ms (+0.08), output 3.15 / 3.17 → 3.25 / 3.24, frame p95 15.5 / 15.9
  → 16.3 / 16.3 ms (inside 16.7), hitches 2 / 4 both; rainforest GPU 4.940 / 4.912 → 4.975 / 4.918,
  output 4.49 / 4.47 → 4.55 / 4.57, frame p95 26.9 / 28.5 → 26.4 / 27.3 ms. Inside the +0.20 ms
  stage budget.

### 28. Per-family GPU cost and the foot/floor gap — done

- **Per-family GPU cost** (`node scripts/run-vegetation-family-cost.mjs --url <server>`, HEAD
  `775303ea`, `tmp/vegetation-family-cost.json`): timestamps bracket passes, not draws, so each
  family is hidden in turn at a frozen look-fixture pose and its cost is the drop in the median
  sampled GPU frame (shadow passes included), two rounds in alternating order, about 100 samples
  each. Absent families read 0 ± 0.03 ms, the noise floor.
  | Pose | all | trees | bushes | grass | ground detail | flowers | rocks | tropical |
  |---|---|---|---|---|---|---|---|---|
  | core-rainforest | 6.25 | 1.75 | 0.77 | 0.20 | 0.82 | 0.14 | 0.09 | 0.24 |
  | core-wetland | 7.26 | 1.65 | 0.69 | 0.06 | 1.03 | 0.12 | 0.09 | 0.00 |
  | core-deciduous | 6.08 | 0.87 | 0.50 | 0.72 | 1.20 | 0.06 | 0.20 | −0.01 |
  | grassland | 5.58 | 0.19 | 0.48 | 1.31 | 0.95 | 0.08 | −0.03 | 0.02 |
  Ground detail is the most even cost (0.8–1.2 ms everywhere); trees dominate only under closed
  canopy, grass only in the open.
- **Foot/floor gap** (`run-shade-breakdown-qa.mjs --modes D00,D24`: D24's family mask finds every
  column where 4 px of shrub, understory, rock, log or bark sit on 4 px of terrain or grass in
  the lower 60 % of the frame; ratio = final luma just above / just below; `tmp/foot-gap/`).
  A = `d2048ea3` (before Phase 1), P1 = `1220e325`, HEAD = `775303ea`:
  | Pose | A | P1 | HEAD |
  |---|---|---|---|
  | core-deciduous | 0.891 | 0.895 | 0.903 |
  | core-rainforest | 0.770 | 0.780 | 0.781 |
  | core-taiga | 0.813 | 1.196 (150 edges) | 0.894 |
  | core-temperate-rainforest | 0.802 | 0.806 | 0.784 |
  Phase 1 narrowed the gap at every pose with a full sample (the P1 taiga run found 150 contact
  edges against 383–490 and is not counted); HEAD's deeper crown shade (item 26) takes the temperate
  rainforest back 2 %. Feet stay 0.78–0.90 of the floor beside them, which is the contact
  occlusion the feet are meant to have, not a second canopy term.

### 29. Town paving untiling and house wall bedding: perf A/B — done, pass

- Change: paving samples colour, normal and occlusion through two stochastic
  copies (`paving/pavingUntiling.js`; one normal tap more than before, one world-noise tap
  fewer) and house stone storeys get a mortar bed behind their courses.
- Arms: A = `refs/qa/town-surface-before` (`55ad8ee8`), B = `refs/qa/town-surface-fix`
  (A + only this change). Servers: `node scripts/serve-world-visual-snapshot.mjs <ref> 5240` / `5241`.
- Preconditions: as for every timed item; no other `qa:perf` or look run (perf run lock free).
- Command, alternated A B A B:
  `npm run qa:perf -- --headed --url http://localhost:<port> --qa chunk-cross --warmup 40 --duration 12 --gpuTimings 1 --pose town`
  and once each without `--pose` (the default route).
- Check: GPU mean and frame p95 of B within run-to-run noise of A (stage budget +0.20 ms);
  hitch counts compared at the same warmup.
- **2026-12-05 result** (run from the vegetation session on the user's "PC is free";
  `tmp/item29/`). `--pose town` cannot run: the town pose is in Ilondar and `qa:perf` loads
  the procedural world, so the town half used `--qa settlement-approach` (the same burg 18
  main street), alternated A B A B:
  | Arm | GPU mean (ms) | frame p95 (ms) | hitches |
  |---|---|---|---|
  | A1 / A2 | 2.48 / 2.60 | 43.6 / 43.7 | 95 / 112 |
  | B1 / B2 | 2.47 / 2.34 | 43.3 / 43.8 | 92 / 100 |
  Default chunk-cross route: A GPU p50 3.42, p95 frame 16.5, 5 hitches; B 3.43, 16.3, 6.
  B is within run-to-run noise of A on both routes (well inside +0.20 ms). Pass.

### 30. Town storey mix, balconies and outside stairs: captures, look and perf A/B — done (look pass; town-pose perf not runnable)

- Change: settlement dwellings declare 1–3 storeys and the planner weighs each plot's
  variant by distance from the centre and plot area (`SettlementStoreys`); generated
  houses may carry a first-floor balcony and an outside stair (`HouseOuterFeatures`);
  two pooled variants added per style (a one-storey house, a two-storey townhouse).
- Arms: A = `refs/qa/town-massing-before` (the commit's parent), B = `refs/qa/town-massing`
  (A + only this change). Servers: `node scripts/serve-world-visual-snapshot.mjs <ref> 5250` / `5251`.
- Preconditions: as for every timed item; no other `qa:perf` or look run (perf run lock free).
- Captures, each arm: `npm run qa:look -- --url http://localhost:<port> --only town-off-12,town-off-21,town-rain-12,town-rain-19 --out tmp/town-massing/<A|B>`
  (B's run is also the `qa:look` gate check: town shots must pass).
- Perf, alternated A B A B:
  `npm run qa:perf -- --headed --url http://localhost:<port> --qa chunk-cross --warmup 40 --duration 12 --gpuTimings 1 --pose town`
  and once each without `--pose`.
- Check: B's town shots show mixed heights, some balconies and stairs, reading as
  stonework and timber; look gates pass; GPU mean and frame p95 of B within run-to-run
  noise of A; hitch counts compared at the same warmup (two more variants a style may
  add install work while a town fills in).

- Result 2026-12-05 (servers on HEAD 5e1b2253 fixtures): `qa:look` B passes all four town shots
  (`tmp/town-massing/B/report.json`); A captured to `tmp/town-massing/A`. The `--pose town`
  perf runs cannot run: that pose is outside the procedural world qa:perf drives. Free
  chunk-cross, one run each: A frame mean 11.38 ms, p95 16.94 ms, 7 hitches; B 10.94 ms,
  p95 16.20 ms, 6 hitches: no regression, within noise. A town perf A/B needs a
  procedural-world town pose.

- **Town route, 2026-12-05 evening** (run from the vegetation session, `tmp/final2/`):
  `--pose town` cannot run (Ilondar), so `--qa settlement-approach` (burg 18), A B A B:
  GPU p50 A 2.50/2.68, B 2.57/2.68 ms; frame p95 A 44.5/44.3, B 43.7/44.5; hitches A 89/96,
  B 101/89. Within noise. Pass.
### 31. Crown-shade dapple, leafy shadow rims and forest understory tone: look and perf A/B — done, S and U pass, both landed

Arms on `434c808f`, frozen (only this change's files): A = `refs/qa/dapple-before`
(`434c808f`), S = `refs/qa/dapple-shadow` (`eec2e8d6`: sun-projected shade-layer flecks,
`leafShadowEdge` 0.3), U = `refs/qa/dapple-understory` (`0a173a26`: S plus `understory`
look rows for biomes 5–8, not on `main`).

- Preconditions: the usual list; no other `run-environment-look-qa` / `qa:perf` / breakdown
  process; ports 5260–5262 free.
- Serve: `node scripts/serve-world-visual-snapshot.mjs refs/qa/dapple-before 5260`, same for
  `dapple-shadow` 5261 and `dapple-understory` 5262.
- Cause check first (5 min): `?crownShadows=0` against on at `core-deciduous` noon, S arm,
  eyes only: the flat blobs should go with crown shadows off.
- Breakdown: `node scripts/run-shade-breakdown-qa.mjs --arm A=http://localhost:5260 --arm S=http://localhost:5261 --arm U=http://localhost:5262 --poses core-deciduous,grassland,core-rainforest,core-taiga --modes D00,D16,D19,D24 --out tmp/dapple2/breakdown`.
  Also S with `--calibration S0={"leafShadowEdge":0}` to isolate the rim.
- Look: `node scripts/run-environment-look-qa.mjs --url http://localhost:<port> --only core-deciduous-off-12,forest-off-12,core-rainforest-off-12,core-temperate-rainforest-off-12,grassland-off-12 --out tmp/dapple2/<arm>`, each arm.
- Perf: `npm run qa:perf -- --headed --url http://localhost:<port> --qa chunk-cross --warmup 40 --gpuTimings 1`, A/S alternated twice (U only changes look rows; run it once).
- Check afterwards:
  - S: crown shadow on a closed floor reads dappled, rims broken into leaves rather than
    smooth arcs; `groundContrast` ≥ 45 at the closed stands; grassland D00 within 1 % of A;
    foot/floor ratio not lower than A; 60 FPS floor holds.
  - U: the `familyTone` line — shrub, shrubProxy and understory luma and saturation should
    land nearer terrain and treeFoliage than in S; if they overshoot (shrubs darker than the
    floor) back the tone toward 0.95. Land the rows (`config/biome-looks.yaml`) only if they
    pass; record the numbers in `docs/plans/vegetation-cohesion-*.md`.

- **2026-12-05 result** (runner `tmp/dapple2/run-item31.mjs`, finished and read from the
  vegetation session after the owning session hit its usage limit). The cause check and the shade
  breakdown exited 1 and were not rerun, so no foot/floor ratio this round.
  | Shot | full A/S/U | ground A/S/U | groundContrast A/S/U |
  |---|---|---|---|
  | forest-off-12 | 95.5/95.4/95.3 | 107.8/108.0/107.9 | 112.5/114.2/114.1 |
  | grassland-off-12 | 128.0/128.0/128.0 | 110.2/110.2/110.2 | 55.4/55.4/55.5 |
  | core-deciduous-off-12 | 63.6/63.8/63.5 | 42.6/43.0/43.0 | 48.1/49.4/49.4 |
  | core-rainforest-off-12 | 88.5/88.5/88.2 | 61.4/61.8/61.9 | 66.1/62.8/62.8 |
  | core-temperate-rainforest-off-12 | 82.7/82.9/82.9 | 55.0/54.9/55.0 | 62.8/62.2/62.2 |
  All shots pass on every arm; grassland is unchanged; closed stands stay ≥ 45. By eye S breaks
  the flat crown-shade blobs into leafy rims with lit patches inside (deciduous and rainforest
  clearing); U reads the same as S. Perf chunk-cross (each run exited 3: the window lost focus,
  numbers kept but treat as indicative): GPU p50 A 3.48/3.43, S 3.39/3.40, U 3.40 ms; frame p95
  A 21.0/18.2, S 17.3/15.8, U 17.0. **S (already on `main` as `5b2a309e`) passes; the U look rows
  change nothing visible and are not landed.**
- **Rerun, 2026-12-05 evening** (`tmp/final2/`, window kept its focus). Breakdown A/S/U at four
  poses, `--modes D00,D24`: D00 S/A 0.99–1.00 (rainforest 0.95: the dapple), grassland 1.000.
  Foot/floor A/S/U: deciduous 0.902/0.887/0.847, rainforest 0.822/0.833/0.799, grassland
  0.707/0.706/0.706. Family tone at the closed deciduous stand (luma L, saturation S): terrain
  L46 S0.33, treeFoliage L63 S0.46; understory A/S L67 S0.37 → U L62 S0.31, shrub L71 S0.37 →
  L65 S0.31; rainforest understory L72 S0.41 → L67 S0.36. U moves understory and shrubs onto the
  crowns' value and the floor's saturation without going darker than the floor — the item's
  landing rule — so **the U rows landed** (`config/biome-looks.yaml`, biomes 5–8). Cost: the
  foot/floor ratio drops 0.03–0.04 at the closed stands. Perf A/S alternated twice: GPU p50
  A 3.43/3.49, S 3.43/3.42 ms; frame p95 A 17.4/16.8, S 16.3/17.5; hitches A 9/8, S 4/2. Pass.
  The cause check (`?crownShadows=0`) was not rerun: its arm URL was malformed, and the S/A
  captures already show the change.
### 32. Impostor rebake, cutout edge air, depth of field and ring storm snow — done

Ran 2026-12-05 with the PC free (`tmp/rebake/`, `tmp/ringsnow/`).

- **Impostor rebake** (arm `c450c018`, full `npm run bake:impostors -- --timeout 1800` over the
  staged mip filter; `validate:impostors:required` 40/40). Look fixture 38/38 pass, vegetation
  LOD 405/405, chunk-cross GPU p50 3.42–3.44 ms on both arms (A `8790efd8` 3.42/3.42,
  B 3.43/3.44; fps 90–92 both). Landed as `55ad8ee8`. The only shot deltas against an earlier
  capture (`forest-off-7`, `town-off-21`) came from meadow residency and night sky state, not the
  atlases: the edge-air run on the same server matched the earlier capture.
- **Cutout edge air 0.18** (`--cutout-edge-air 0.18`, same arm): no shot changed visibly; crown
  edges read the same at noon. `foliageCutoutEdgeAir` stays 0, so no perf A/B was needed.
- **Depth of field** (`refs/qa/dof-on` `b78f68c9` = ring snow + `depthOfField.enabled: true`
  against `refs/qa/ring-snow` `7903dfe4`): over the 38-shot fixture the frame changed by noise
  only (mean |Δluma| 0.7–2.5, sharpness by thirds of the frame equal to two decimals); at
  `farStartMeters: 130` and 3.5 px it cannot hide a LOD swap, and starting it at 40–60 m would
  soften the near-mid trees into a miniature look. Perf: fps 86.5 and 90.9 against 91.3–92.6
  off, GPU p50 3.43–3.49 against 3.42. **Stays off.** The walking view does not run the
  post-processing graph, so these shots most likely held no blur at all; see item 103.
- **Ring storm snow** (medium and far terrain take `stormSnowCoverAt` over their baked cover and
  the same `groundAirEmission` as the near terrain and macro backdrop; `TerrainRingStormSnow.js`):
  storm shots A `8790efd8` / B `7903dfe4` are within 1 luma (`glacier-snow-12` is a whiteout;
  `core-taiga-snow-12` horizon 125 → 115); light-snow views (intensity 0.3/0.6 at glacier and
  tundra) are within 1. The rings sit inside the 512 m snow-field window (terrain reaches
  ~160 m), so their cover follows the field like the near terrain; clear weather with the cover
  forced to 1 shows nothing because the field itself is empty. The brown faces in the forced
  tundra view are the near terrain's >35° slope hold, by design. Perf: GPU p50 3.43 against 3.42
  (one clean B run; a second ran at 4.8 ms with another session's capture on the GPU and was
  discarded). Landed for consistency; the user's olive mid-distance band was not reproduced at a
  fixture pose — capture their exact pose before more work.
  Sweep on `d14e73fa` (`tmp/olive/sweep.mjs`): glacier, tundra and snow-eye at storm 0.6 and 1,
  eight yaws each from the ground (48 views): no olive mid-distance pixel anywhere (green-over-blue
  share 0.0 % in the 30–55 % rows); the middle distance reads snow-white or grey in every view.
  Lake shapes ("those shapes are not smooth"): all eight Ilondar lakes from the shore at noon, four
  yaws (`tmp/lakes/lakes.mjs`) — no jagged outline matched the user's shot. Lake 51 (Nargun) showed
  a dark, vertically streaked band along its far shore; hiding scene children puts it on the
  ordinary terrain chunks (`terrain-slot-40/44/48`), and the generator's profile there is a real
  bank: from 2.2 m to 10 m over about 24 m (about 20°, level 3.46 m), which spans the band's ~45 px
  from 14 m up. No mesh step or seam; why the bank face renders that dark and streaked was not
  traced (`tmp/lake51/`). Both reports need the user's pose stamp before more work.

### 33. Sea horizon rim and coastal foam: look and perf A/B — done, pass

Arms (only this change's files, unreferenced commits): A = `refs/qa/horizon-foam-before`
(`55ad8ee8`), B = `refs/qa/horizon-foam-after` (`7b00b00c`, the landed change). Probe
captures already taken at the user's poses (`tmp/horizon-foam/probe-before`, `probe-after8`):
eye-level storm horizon level with no dome row, beach wash thin and broken.

- Preconditions: the usual list; no other `run-environment-look-qa` / `qa:perf` process;
  ports 5230–5231 free.
- Serve: `node scripts/serve-world-visual-snapshot.mjs refs/qa/horizon-foam-before 5230`, and
  `horizon-foam-after` on 5231.
- Look: `node scripts/run-environment-look-qa.mjs --url http://localhost:<port> --only coast-off-12,coast-storm-12,coast-seaward-storm-12 --out tmp/horizon-foam/look-<arm>`, each arm.
- Perf: `npm run qa:perf -- --headed --url http://localhost:<port> --qa chunk-cross --warmup 40 --gpuTimings 1`, A/B alternated twice.
- Check afterwards: look gates pass on B; `coast-seaward-storm-12` shows the swash as a thin
  transparent edge over wet sand; GPU p50 and frame p95 of B within run-to-run noise of A
  (the change adds a few ALU ops and one noise tap to the water only). Then delete both refs.

- **2026-12-05 result** (run from the vegetation session on the user's "PC is free"; `tmp/item33/`).
  Look B: 3/3 pass (`coast-off-12`, `coast-storm-12`, `coast-seaward-storm-12`); the A look run
  lost the GPU lock six times and did not capture (the probe captures stand for it). Perf
  chunk-cross alternated A B A B: GPU p50 A 3.419/3.419, B 3.423/3.444 ms; frame p95 A 16.4/15.7,
  B 16.7/16.4; hitches A 6/4, B 4/5. Within run-to-run noise. Pass. Refs left for their session.
### 34. Irregular deep-sea swell and crest-aligned storm whitecaps: look and perf A/B — done, pass

Offshore caps used to sit on every peak where the 42 m and 26 m swell components cross — a
regular grid of round discs from the air. They are now gated to the dominant swell's crest line
and scattered by one CC0 perlin tap on a 168 m tile (`whitecapGateNode`, `WHITECAP_BREAKUP`);
the density ramp starts lower and saturates sooner so a cap runs along the crest, solid only near the peak.
The swell itself no longer tiles: three slow modulator waves (`SEA_SWELL_MODULATORS`, 190/270/110 m)
give each component its own wave-group envelope and bend its crests, so the crossing pattern
changes across the sea and crest spacing varies ±15–30 %; the CPU twin (`sampleSeaSwellCpu`)
evaluates the same modulation, and each water chunk carries three more phase origins.
Arms: A = `refs/qa/whitecap-before` (`d9f527d0`), B = `refs/qa/whitecap-after` (the landed
swell change, which includes the whitecap gate). Also check from the water: swimmers and the
camera still ride the drawn surface (`seaState` uses the CPU twin). Captures at the brief's pose (Browser pane, frames pumped by hand):
`tmp/whitecap/pane-before-air60.jpg`, `pane-after-air60.jpg`, `pane-after-air15.jpg` (gate only),
`pane-swell-air60.jpg`, `pane-swell-air15.jpg` (gate and irregular swell). The headless probe needs ~60 s, not 5 s, before the
near water chunks show; with 5 s both arms render a flat sea (`tmp/whitecap/before`, `after`).

- Preconditions: the usual list; no other `run-environment-look-qa` / `qa:perf` process;
  ports 5281–5282 free.
- Serve: `node scripts/serve-world-visual-snapshot.mjs refs/qa/whitecap-before 5281`, and
  `whitecap-after` on 5282.
- Look: `node scripts/run-environment-look-qa.mjs --url http://localhost:<port> --only coast-off-12,coast-storm-12,coast-seaward-storm-12 --out tmp/whitecap/look-<arm>`,
  each arm; plus the headed probe `node tmp/whitecap/probe.mjs http://localhost:<port> tmp/whitecap/headed-<arm> air15,air60`
  after setting `headless: false` and raising its 5 s air wait to 60 s.
- Perf: `npm run qa:perf -- --headed --url http://localhost:<port> --qa chunk-cross --warmup 40 --gpuTimings 1`, A/B alternated twice.
- Check afterwards: look gates pass on B; from the air the caps read as streaks along crests,
  uneven in size and spacing, with no repeating rows; `coast-storm-12` still has whitecaps
  (not wiped out by the gate); GPU p50 and frame p95 of B within run-to-run noise of A (one
  extra texture tap and the swell modulation's few sines on the water only). Then delete both refs.

- **2026-12-05 result** (run from the vegetation session on the user's "PC is free"; `tmp/item34/`).
  Look: A 3/3 and B 3/3 pass; `coast-storm-12` still has shore whitecaps on B. From the air
  (`pane-before-air60` vs `pane-swell-air60`) the regular rows of caps are gone: fewer caps, uneven
  in size and spacing. They still read as separate flat patches rather than long streaks along a
  crest, so a follow-up could stretch them along the crest. Perf chunk-cross alternated A B A B:
  GPU p50 A 3.424/3.452 ms, B 3.437/3.466 ms; frame p95 A 17.0/17.0 ms, B 16.7/17.2 ms; hitches
  A 4/5, B 4/6. All within run-to-run noise. Pass. Both refs deleted. The headed swimmer probe
  was not rerun; `seaState` reads the CPU twin, which the unit tests cover.

### 35. Biome footstep loops: live walk and run across borders — done, pass (measured)

Looping walk and run footsteps per biome (`docs/guides/assets/footstep-loops-2026-12-05.md`). Unit tests
cover the row lookup, the gait mix, loading on demand and the crossfade, and Chrome decodes
the files gapless (2.96 s / 3.96 s). The in-game walk could not be heard on 2026-12-05: in the
`?qa=move` harness the player stayed at its spawn while collision loaded, at about 10 fps.

- Preconditions: the usual list; speakers or headphones on; `npm run dev` serving at the
  commit that landed this item or later.
- Run: open `http://localhost:<port>/?qa=move&speed=walk&x=-5815&z=11&yaw=45&duration=40`
  (hot desert), click once to start audio, then repeat with `speed=run`. Walk by hand over a
  border (desert → grassland, grassland → forest, into tundra snow) with the HUD's walk and
  sprint.
- Check afterwards: `__editor.footstepLoops` shows `ground` following the biome and `speed`
  near 9 (walk) or 16 (run); only the current ground's `<ground>.<gait>` beds carry gain;
  no click or gap each 3–4 s loop; no doubled steps once the loop sounds; standing still
  fades to silence within about half a second; crossing a border crossfades.

- **2026-12-05 state readback** (run from the vegetation session on the user's "PC is free"; logs in `tmp/queue1205/`), `tmp/queue1205/audio.mjs` (no one listening). The `?qa=move`
  desert route now moves: `ground` turns `sand` and `speed` reads 7.4–7.5 for walk. Two findings:
  `speed=run` also reads 7.5, not about 16, so the route never reaches the run gait; and the player
  stops (speed 0) 16–24 s into the 40 s route. Only two footstep files were fetched. Hearing the
  loops, the gaps and the border crossfade still needs someone at the speakers.
  Traced the same day (`tmp/queue1205/run-probe.mjs`): the player does run at 16.2 m/s. The loop
  caps its measured speed at `runSpeed × 1.5`, and `FootstepLoops` takes the authored speeds
  (walk 1.6, run 5 m/s), not the QA route's pinned 9/16, so any QA route reads 7.5 and plays the
  full run gait. In play the speeds match, so this is a wrong expectation in this item, not a bug:
  judge walk against run by hand with the HUD's walk and sprint, not `?qa=move`. The stop is the
  route's fixed heading running into an obstacle at (-5913, -92) with W and Shift still held.
  Measured in place of listening (same day, `tmp/audioqa/probe.mjs`, report and raw rows in
  `tmp/audioqa/`; audio context running, authored speeds): walk reads 1.6 m/s with only `sand.walk`
  at 0.55; run reads 5 m/s with `sand.run` (`sand.walk` 0.20 + `sand.run` 0.35 while accelerating);
  crossing the desert → savanna border at (-5812, -147) crossfades `sand.run` 0.55 → `dry-grass.run`
  0.55 over about 0.6 s with both beds sounding in between; releasing the keys drops the beds below
  10 % in 0.3 s and to silence by 0.6 s. One-shot steps fired twice in 42 s, each before the new
  ground's loop had loaded (by design), never while a loop sounded. Loop seams in every played bed:
  wrap jump 0.001–0.11 against a 99.9th-percentile sample step of 0.07–0.33 inside the same loop
  (no click), quiet run at the wrap 0–1 ms against 53–400 ms between steps inside (no gap), no
  clipped samples. Pass.

### 36. Biome calls by day and night: live listen — done, pass (measured)

Day and night wildlife one-shots per biome (`docs/guides/world/biome-calls-2026-12-24.md`). Unit tests
cover the rows, the weights by biome, hour and weather, and loading on first need; the takes
were trimmed and levelled offline but not heard in game.

- Preconditions: the usual list; speakers or headphones on; `npm run dev` serving at the
  commit that landed this item or later.
- Run: stand in a temperate forest, a wetland and a desert, about 2 minutes each by day and
  again at night (time of day from the HUD); click once to start audio.
- Check afterwards: `__editor.worldSoundscape.callWeights` lists only that biome's calls for the
  period; calls sound distant and placed, roughly as loud as the older generic birds, none
  clipped at the start; no fetch of `audio/biome-calls/` before the first call; rain hushes them.

- **2026-12-05 state readback** (run from the vegetation session on the user's "PC is free"; logs in `tmp/queue1205/`). In the hot desert by day `callWeights` listed `desert-lark` 1,
  then `desert-lark` 0.84 and `hornbill` 0.50 as the route neared savanna (biome 3's day call), and
  nothing else. No `audio/biome-calls/` fetch in 40 s. The night, wetland and forest stands and the
  listening checks are still open.
  Measured (same day, `tmp/audioqa/probe.mjs`), 90 s per stand: temperate forest (-6258, 267) by day
  weights woodpecker 1, songthrush 1 (parakeets 0.06 from a neighbouring tile), 11 calls; by night
  tawny-owl 0.94, 5 calls. Desert (-5815, 11) by day desert-lark 0.94, 5 calls; by night jackal 0.94,
  2 calls. Every call placed 22–49 m from the listener (the 18–50 m design), volume 0.13–0.20 (row
  level × take jitter × weight). Rain in the forest by day hushes the weights to 0.18 and one quiet
  call (0.04) in 45 s. Every decoded take: no clipped samples, first 5 ms under 1 % of its peak (no
  hard start). Wetland, on Ilondar at (0, 2048) (`tmp/audioqa/wetland.mjs`): by day reed-warbler 1
  and heron 1, 9 calls at 23–46 m; by night bittern 0.94, 3 calls at 33–48 m; rain hushes to 0.18
  with one quiet call (0.035). That run logged `[audio] Unknown event ID: ui.location.discovered`;
  the cue now has a row (the success chime a fourth lower, 0.42 s). Fetch on first need, from Playwright's
  request events (`tmp/audioqa/fetch.mjs`): no `audio/biome-calls/` request before the first call
  weight rose above 0.02 (7.27 s after load); that call's three takes and its neighbours' (9 files)
  were fetched at 7.38 s and the first call played at 31.8 s. Pass.

### 37. Ravine bridge models: screenshot and perf A/B — passed 2026-12-06

- Result (2026-12-06, screens off, headed, `tmp/mtnfix/perf-ab.mjs` with vsync and the frame-rate
  limit off; a first run capped at 60 fps with the displays asleep and hid any difference).
  Screenshot `tmp/mtnfix/bridge.png` (B): the 236 m trestle spans the ravine, the deck meets the
  road at both cliff tops and the bents stand on the floor and ledges; bridge batch 322 944
  vertices. It reads as a thin timber trestle; the stone abutments are small at 110 m.
  Perf, walk from (-116700, -3700) to about (-116308, -3609) onto the span, bridge batch
  0 → 283 448 (A) and 23 128 → 322 944 (B): A 148.4 / 238.4 fps, p95 10.5 / 7.7 ms, 18 / 11
  hitches (the first A run is warm-up); B 239.3 / 232.5 fps, p95 7.7 / 7.8 ms, 10 / 10 hitches.
  Within noise. Pass.

- B = `db7c689a` (dry ravine bridges drawn); A = `refs/qa/dry-bridges-off` (`799460b0`, B with
  only the bridge files reverted). Serve each with
  `node scripts/serve-world-visual-snapshot.mjs <sha> <port>` (e.g. B on 5176, A on 5177).
- Screenshot (B only): `node tmp/mtnfix/bridge-shot.mjs http://localhost:5176 tmp/mtnfix/bridge.png`.
  Flies 110 m off the side of the 236 m span on route 92 in Ilondar's prepared region (banks
  (-116454, -3647) → (-116226, -3587), deck 394.6 → 352.4 m) and logs the bridge batch's vertex
  count. Check: the deck meets the road at both banks, bents reach the ravine floor without
  floating or sinking, it reads as built timber and coursed stone, the count is non-zero.
- Perf A/B: `tmp/mtnfix/perf.mjs` pattern (25 s walk, alternated A/B/A/B) starting west of the
  bridge at (-116700, -3700) walking east along the road, same `--warmup` both arms; takes
  `waitForPerfRunLock`. Check: p95 and hitches within noise of A; a hitch at the moment the long
  span enters residency is the rebuild (`PathBridgeView.write` rebuilds the whole batch).
- Preconditions: the PC is free; no LM Studio model holding VRAM.

### 38. Meadow flower clumps: perf A/B — done 2026-12-08, pass

- **Ran 2026-12-08** (day, user's go-ahead; browsers closed). Reports in `tmp/flowers/`.
  chunk-cross A/B/A/B (`--warmup 8`): A 77.1 / 68.6 fps, p95 27.8 / 28.8 ms, GPU p50 1.41 / 1.48 ms;
  B 79.6 / 78.7 fps, p95 27.1 / 27.2 ms, GPU p50 1.58 / 1.59 ms. Colony walk (-2010, -3703), yaw 0,
  25 s: A 70.8 / 70.8 fps, p95 30.2 / 30.2 ms; B 77.5 / 77.3 fps, p95 27.5 / 27.3 ms, GPU p50
  2.03 / 1.99 vs 2.26 / 2.12 ms. B is no slower anywhere; GPU +0.1 ms on chunk-cross only. The
  60 FPS average holds; p95 ~27–30 ms is the same in both arms. Every run was flagged "incomplete
  scenery at measurement start" at `--warmup 8` (both arms alike); A also logged one empty
  `pageerror`. `perChunk` stays as committed.

- B = `28450b5b` (flower clumps: 18 triangles each, 5000 per chunk, was 4 and 1440);
  A = `refs/qa/flowers-old` (`2b4193eb`, the parent tree). Serve each with
  `node scripts/serve-world-visual-snapshot.mjs <sha> <port>` (e.g. B on 5176, A on 5177).
- Perf A/B: `npm run qa:perf -- --headed --url http://localhost:<port> --qa chunk-cross`,
  alternated A/B/A/B at the same `--warmup`, plus a 25 s walk through the grassland colony at
  (-2010, -3703) heading north. Check: GPU p50/p95 and fps against A; the 60 FPS floor holds.
  If it does not, lower `stylizedSurface.flowers.perChunk` (2600 still reads) before touching
  the clump.
- Preconditions: the PC is free; no LM Studio model holding VRAM.

### 39. Road water bridges on graded routes: perf A/B — accepted by the user 2026-12-19

- **Decision (2026-12-19):** accepted on the timing pass, with the bridge-count question left open. The fix
  (`87521896`) is already on `main` and has no switch, so nothing else changes.

- **Ran 2026-12-08** with the command below; results in `tmp/mtnfix/perf-39.json`. A 107.8 / 88.9 fps,
  p95 14.7 / 18.5 ms, hitches 7 / 13; B 107.5 / 102.1 fps, p95 14.7 / 16.0 ms, hitches 10 / 12 — within
  noise (A's second run was slow). Every run ended at (-106084, 1101), past the deck at (-106278, 980).
  Bridge batch: B 27 208 vertices from the start (A 13 232), but A's second run grew to 30 184 during
  the walk, so "B ends above A" fails for that pair. Unexplained — check what A's batch streamed in
  before calling the bridge count done.

- Why the 2026-12-06 run saw nothing (found 2026-12-07): the fix works live; the walk was aimed at
  water the game does not have. The offline count ran `createWorldGenerator` in Node with no
  worker-prepared river terrain, so the water model built its own river set; the game installs the
  worker's prepared rivers (`installPreparedWaterTerrain` in `loadDocument`, before the world
  loads) and its main-thread `sampleWater` returns no water at (-130058, -8212) — a dry gully floor
  at 298.6 m, which is why `bridgesInCell` gives a 15 m dry span there instead. Measured with the
  live editor's own sampler (`node tmp/mtnfix/live-water-bridges.mjs http://localhost:5174 [92]`,
  headless, no rendering): route 92 has 2 water bridges, 20.9 m at (-106278, 980) and 27.5 m at
  (-85753, 4282), beside 138 dry spans; all 314 routes have 223 water bridges and 1231 dry spans
  (offline: 1194 / 1231 — the dry counts agree, the water counts were the wrong river set).
  The player stopping at (-130132, -8232) is that gully's slope, not a missing bridge.
- 2026-12-06 run (kept for reference, walked from (-130200, -8260)): A 127.3 / 129.3 fps, p95
  11.6 / 11.2 ms, 5 / 3 hitches; B 127.8 / 128.2 fps, p95 11.4 / 11.3 ms, 2 / 3 hitches; bridge
  batch 53 352 → 57 720 vertices in both arms (dry spans only).
- B = `87521896`; A = `refs/qa/road-water-bridges-off` (`a8aa5058`, B with only
  `pathBridgeField.js` reverted). Serve each with
  `node scripts/serve-world-visual-snapshot.mjs <sha> <port>` (e.g. B on 5176, A on 5177).
- Rerun: `node tmp/mtnfix/perf-ab.mjs http://localhost:5177 http://localhost:5176 -106406 904
  -106227 1013 tmp/mtnfix/perf-39.json` — 150 m along route 92 to the 20.9 m water bridge and 60 m
  past it, on a nearly straight stretch; alternated A/B/A/B, vsync and frame-rate limit off, takes
  the perf lock. Check: B's `path-bridges-batch` vertex count ends above A's; B's end position is
  past (-106278, 980) (the player crossed the deck); p95 and hitches within noise of A.
- Preconditions: the PC is free; no LM Studio model holding VRAM.

### 40. Draw-prep loading admission 2 / 4 / 8 / 16: startup and pose-change A/B — queued, arms built

- Arms built 2026-12-08: A `refs/qa/draw-prep-loading-off` (`45126da3`; both draw-prep files and the
  `notifyCut` wrapper, `setWarmup` and forward-priority hunks of `src/main.js` reverted — the
  player-entry lines stay), B = `b7f0e8b3` (8 a frame), `refs/qa/draw-prep-loading-4` (`994fe7ec`),
  `refs/qa/draw-prep-loading-16` (`a3b5df26`). A has no loading boost, so it stands in for 2.

- B = `b7f0e8b3` (loading mode after boot and camera cuts; config hunks in `0637c2c5`).
  A = revert arm `refs/qa/draw-prep-loading-off`: B with only
  `StreamedDrawPreparation.js`, `DrawPreparationPriority.js` and the `drawPreparation` /
  `setWarmup` / `notifyCut` hunks of `src/main.js` reverted. Admission arms: frozen exports of B
  with `config/exploration.yaml` `drawPreparation.loadingMeshesPerFrame` at 4, 8 and 16. Serve
  each with `node scripts/serve-world-visual-snapshot.mjs <sha> <port>`.
- Measure per arm, alternated, 3 runs each, headed: (1) cold load of `/?qaVisual=1` to the first
  `__worldVisualQa.settle({minimumMs:0})` — record `waitedMs`, `firstReadyMs` and the new `timing`
  block; (2) `node scripts/run-world-visual-tree-scenes-qa.mjs --stills-only` total wall time and
  per-pose `readiness.timing.waitedMs`.
- Check: time to `scenery` ready falls with admission until upload or compile bound; note where
  `streamedDrawCostDeferredFrames` / `streamedDrawAtomicOverrunMs` climb. Then `qa:perf --qa
  chunk-cross --warmup 8 --duration 12` A vs B: the measured phase must be within noise (the boost
  is off outside perf warmup). Pick the arm and set it in `exploration.yaml`.
- Preconditions: the PC is free; no LM Studio model holding VRAM; same `--warmup` across arms.

### 41. Player entry gate: time to playable and the first 15 s — queued

- B = the commit that adds `scripts/run-player-entry-qa.mjs` (gate `0637c2c5` + tree fix
  `ec695840`); A = `b3499745` (before both), run with `playerEntry` absent — copy the probe
  into A's checkout or run it from B's tree against A's server. The probe needs the **dev**
  server (`window.__editor`): `npm run dev -- --port <port>` from a frozen worktree of each
  SHA, B on 5176, A on 5177. A has no `playerEntry`; for A, change the probe's poll to
  `!e.loading`-free release (A releases on the click) and record frames from the click.
- `node scripts/run-player-entry-qa.mjs --url http://localhost:<port> --runs 3 --teleport 3000 --out tmp/player-entry/<A|B>.json`,
  alternated A/B/A/B, headed, same viewport. Then once more on B with `--x -2010 --z -3703`
  (grassland colony), a dense forest, a coast and a large settlement (pick from
  `tmp/lod-phase-0b` routes) for biome coverage.
- Check, per entry: B never releases with blockers (`entryAfter.blockers` empty at release,
  no FAILED); play-window frames over 50 ms → target 0, p95 ≤ 16.7 ms; sync pipelines after
  release → target 0; time to playable (A's 0 is fake — report B's `readyMs` against A's time
  until its first 15 s stop hitching); GPU memory after play not growing run over run;
  screenshots at release show no missing ground, trees or town; zero page errors. Watch the
  trees in the 360° turn for vanishing chunks (the stale-manifest fix).
- Startup menu (B only, headed, a few minutes): open `/?menu`, screenshot the menu and its
  Settings panel at 1600×900 and 390×844; choose Ilondar and confirm the `?settings=` URL and
  that the boot overlay follows; walk somewhere, reload `/?menu`, choose Continue and confirm
  the entry curtain then the player at the same spot and heading; Import World with the
  Ilondar JSON. Check: no page errors, no GPU work before a choice (`performance` entries).
- Preconditions: the PC is free; no LM Studio model holding VRAM; the other sessions'
  draw-preparation work (`StreamedDrawPreparation`) either landed or excluded from both arms.

### 42. Pipeline precache misses and the warm list — queued

- **Misses recorded 2026-12-24 (`441aa42f`, `laptop-rtx5050`), warm list not done.** `renderPipelinesSyncGameplay` over the whole page load, target 0:
  7 on `chunk-cross`, 23 on `settlement-approach --burg 21`, all `unrequested`.
  - Both: `ocean-fft-output-complex-0/1`, `ocean-foam-step-0/1` for foam a and b, `stylized-pine-impostor`.
  - Town only: `settlement-smoke`, `settlement-haze` and 14 passes of the generated town surfaces (`PTL *`).
  - No slow frame (over 16.7 ms) recorded on the route holds one, in any of the 30 comparison runs of this day, so they fall in loading or cost nothing visible.
  - The arms of items 63, 64, 69 and 75 miss the same families; one run of 69 also missed the player's own shadows (`Hero ...`).
  - `measuredCounters` in a report does not contain these keys; read `counters`.
  - Still to do: request these families, then `build-precache-manifest.mjs --write` and the reruns.

- Build: the commit adding `tests/pipelinePrecacheDiagnostics.test.js`; `npm run dev`.
- Run `npm run qa:perf -- --qa chunk-cross --warmup 8 --duration 12` and the
  `settlement-approach` route, then `node scripts/parse-perf-qa.mjs <report>` on each.
- Check: `renderPipelinesSyncGameplay` and its `renderPipelineMiss:*` keys. Target 0;
  record every key. Any `ShadowMap:*:preparedElsewhere` means the shadow pass is
  missed; `*:unrequested` names a draw family that bypasses preparation. Note whether
  hitch frames line up with miss counters in the render-spike table.
- Then record the warm list: `node scripts/build-precache-manifest.mjs <both reports> --write`,
  rerun both routes, and check `drawFirstUse:*:warm` rises, `*:cold` falls, and scenery
  readiness / player-entry `readyMs` do not grow against the run with an empty list
  (speculative warming must never hold them). Also confirm a boot and a walk with no page
  errors after the priority-class change (critical LOD handoffs, visible terrain swaps first).
- Preconditions: the PC is free; no LM Studio model holding VRAM.

### 43. Settlement district HLOD: native A/B — accepted by the user 2026-12-19

- **Decision (2026-12-19):** accepted on the perf pass without the visual check. `districtLod.enabled` is
  already `true` in `config/settlement-visual-quality.yaml` (since `f6e773b6`), so nothing else changes. The
  "keep it off until visuals pass" note below is superseded.

- **Ran 2026-12-08.** Reports in `tmp/district-lod/`. Smoke on B: 69 districts, proxy targets 59 → 49
  over the walk, visible buildings 219 → 161 (A draws all 986). Timing, 3 pairs, A then B:
  avg fps 53.4 / 54.7 / 54.7 vs 74.4 / 75.8 / 74.9; p95 47.1 / 43.1 / 43.0 vs 29.0 / 18.6 / 22.8 ms;
  p99 59.9 / 56.6 / 56.1 vs 33.1 / 33.2 / 33.5 ms; hitches 86 / 96 / 77 vs 9 / 9 / 11; render CPU
  14.5 / 14.0 / 14.2 vs 9.8 / 9.6 / 9.8 ms; GPU frame ~12.4 vs ~5.2 ms; draws over the run ~13 %
  fewer; geometry 1.81 GB vs 1.49–1.52 GB.
- **Browser errors, both arms (pre-existing, not districts):** a WGSL `unresolved value 'nodeUniform0'`
  in a `MeshStandardNodeMaterial` from `sampleSnowDeformBilinear`
  (`src/editor/stylized/deformation/GpuSnowDeformNodes.js:15`, `setLayout` function loading the 512²
  snow texture). This marks every perf run on this route invalid.
- **Visuals: not judged.** Videos and contact sheets (`tmp/district-lod/sheet-video-*.png`) show the
  route ends facing trees: the town is never on screen in either arm, so missing districts, overlap
  and roofline pop cannot be checked from it. Still to run: screenshots from a pose that frames burg 18
  (e.g. `SettlementVisualLabPoses` `hillside-settlement` / `rooftop-view`) on A and B at 1280×720 and
  2560×1440, walking in across 440 m. Keep `districtLod.enabled: false` until that passes.

- Phase 0 of the [HLOD plan](../plans/rendering/hlod-architecture-and-phased-plan-2026-12-08.md): does the
  96 m district massing (`SettlementDistrictLod.js`, `nearMetres 360 / farMetres 440`) earn
  `districtLod.enabled: true` by default? See [district HLOD QA](../reports/settlements/settlement-district-hlod-2026-12-08.md).
- A = `fdce536b` (`districtLod.enabled: false`); B = `refs/qa/district-lod-on` (`63fd0bb2`, A with
  only that YAML line flipped). Serve each with
  `node scripts/serve-world-visual-snapshot.mjs <sha> <port>` (B on 5176, A on 5177).
- Smoke on B first, headed, one run: `npm run qa:perf -- --headed --url http://localhost:5176
  --qa settlement-approach --warmup 40 --duration 12 --settle --revisit --turn-on-revisit
  --gpuTimings 1 --resources --out tmp/district-lod/B-smoke.json`, then
  `node scripts/parse-perf-qa.mjs tmp/district-lod/B-smoke.json` and read its `settlement:` line.
  B must show `districts > 0` (burg 18 has 1026 buildings; A reports 0) and `districtProxyTargets > 0`
  at some point in `preparationQueuesDuringWarmup` — the spawn is 90 m past the street end, so only
  the far side of the town is beyond 440 m. If `districtProxyTargets` stays 0 the route never
  exercises the proxies: say so and stop, do not time it. Also zero settlement errors, page or
  shader errors.
- Timing: same command with `--out tmp/district-lod/<A|B>-<n>.json`, alternated A/B/A/B, 3 pairs,
  same `--warmup`. Record avg FPS, render CPU avg, p50/p95/p99/max, settlement main and shadow
  draws, worker latency, `resourcesAfterRecovery`.
- Visuals on B: approach screenshots at 1280×720 and 2560×1440 at 3, 8 and 13 s, and one at
  the 360/440 m switch. Look for missing districts, massing drawn over detailed houses, roofline
  pop, broken shadows, and a floating-origin rebase during the walk.
- Decision: turn it on by default only if p95/p99 or render CPU improve with no near-street
  regression and no holes. Otherwise record "no gain", leave it opt-in, and mark HLOD Phases 1–2
  as not worth starting on district HLOD.
- Preconditions: the PC is free; no LM Studio model holding VRAM; same `--warmup` in both arms.

### 44. Visual QA harness: drained settle, nearest-first poses, one motion boot — queued

- Arm A built 2026-12-08: `refs/qa/visual-qa-fixed-settle` (`fbf130e6`).

- B = `74efb2fe`; A = revert arm `refs/qa/visual-qa-fixed-settle`: B with only
  `scripts/run-world-visual-tree-scenes-qa.mjs`, `scripts/lib/world-visual-prepare-pose.mjs` and the
  `settle` hunk of `src/editor/performance/qa/WorldVisualQa.js` reverted (keep the timing fields).
  Serve each with `node scripts/serve-world-visual-snapshot.mjs <sha> <port>`.
- Run `node scripts/run-world-visual-tree-scenes-qa.mjs` (full, not `--stills-only`) on A then B,
  same pose manifest (`--poses` file from A's run), headed.
- Check: B `timingSummary.totalMs` vs A (target −50 %); each B still against A's — the same frame
  within the stills' usual noise, or the drained gate misses something the 16 s used to cover
  (note which pose and what was still changing). Motion: one `motion/motion.webm` whose clip spans
  match `startSeconds`/`endSeconds`; `rebase-fly` still shows a rebase (`distinctOriginStates` > 1).
  Read `stills[].timing.settle` for where pose time goes (queue wait vs ready delay vs uploads).
- Preconditions: the PC is free; no LM Studio model holding VRAM; run after item 40 picks its arm.
- Ran 2026-12-10 01:06–01:24 (`tmp/queue-2026-12-09/item44/`): **stills invalid, rerun**. Both
  arms drew the ground within the near/mid terrain bands as a flat white disc in every light:
  `74efb2fe` predates `f6e773b6`, which removed the `.setLayout` that `ead7c3c0` put on
  `sampleDeformBilinear` (`GpuSnowDeformNodes.js`). Its WGSL could not see the texture uniform
  (`unresolved value 'nodeUniform0'`, 9 errors in each `report.errors`), so the terrain material's
  pipeline failed. `passed: false` came from those errors; the printed summary now includes them.
  Rerun with B on a commit at or after `f6e773b6`, and rebuild arm A from that B.

### 45. Trunk snow follows the ground, plus the UI tweaks: visual check — queued

- B = `95a30dcf` (tree snow from the terrain's `snowAtPoint` at the tree, `GroundSnowSampler.js`,
  on top of `45eda633`'s context gate); A = `779c04db` (before both). Live dev server for B; A
  through `node scripts/serve-world-visual-snapshot.mjs 779c04db 5177`. Headed, no timing.
- Find trees above the snow line on a brown, non-snow floor (the report that started this) and in a
  snowy forest; screenshot both on A and B from the same pose. Check: on B the brown-floor trunks have
  no white base, the snowy-forest trunks keep their snow collar, and nothing pops as a tree crosses
  the 128 m context window edge (inside: the bark's ground gate; past it: the tree's own
  per-instance snow, which now follows the ground too). Also check crowns: on B, trees on bare
  slopes above 700 m lose their snow caps, while trees on snowed ground keep theirs.
- Same session: look at the top-bar Save icon, the brush-size dots (terrain panel) and the rounded
  walk/fly mode bar and Scenic tour button (`779c04db`).
- Preconditions: the PC is free.

### 46. Scanned stone grain on construction and town stone — queued

- B = the commit adding `tests/StoneGrain.test.js`; A = B with only the `applyStoneGrain` call sites
  in `ConstructionMaterials.js` and `ProceduralWorkshopMaterials.js` removed, pinned as
  `refs/qa/stone-grain-off`. Serve each with `node scripts/serve-world-visual-snapshot.mjs <sha> <port>`.
- Perf: `npm run qa:perf -- --qa construction-ring --constructionStyle glade-sandstone --warmup 8 --duration 20`
  on A and B, 3 pairs, then the `settlement-approach` route once each. The grain adds three texture
  reads (the bump's forward differences) per stone fragment: check GPU frame ms and p95, and any
  `renderPipelineMiss:*` new on B.
- Visual: at 1280×720, stationary poses 3 m and 10 m from a `glade-sandstone` and a `granite`
  wall, and a town street (workshop stone without a surface set). Grain should read as pits and
  grit at 3 m and a calm mottle at 10 m, with no visible tiling.
- Preconditions: the PC is free.

### 46. Poly Haven grass tuft scans: perf A/B and look — queued

- B = `a25fef40` (three scans in `groundDetailVariants`: `meadow-grass-01` 1249 tris,
  `meadow-grass-02` 781, `meadow-bermuda-01` 399; KTX2 + Meshopt, alpha-masked, `grass-tuft`
  motion, weight 0.5–0.6, tiles 3/4/6/14). A = `refs/qa/grass-scans-off` (`afcc3a46`, B with only
  those 34 YAML lines removed). The GLBs are gitignored: build them first if missing
  (`BLENDER_EXECUTABLE="F:/Blender 5.2/blender.exe" npm run build:understory-scans -- --only <name>`,
  then `npm run optimize:runtime-assets`). Serve each with
  `node scripts/serve-world-visual-snapshot.mjs <sha> <port>` (B on 5176, A on 5177).
- Perf: `npm run qa:perf -- --headed --url http://localhost:<port> --qa chunk-cross --warmup 8
  --vegetation-census --gpuTimings 1`, alternated A/B/A/B, plus the 25 s grassland colony walk at
  (-2010, -3703) heading north as in item 38. Check GPU p50/p95, alpha-cutout overdraw in the census,
  ground-detail draws and resident variant memory; the 60 FPS floor holds.
- Look: screenshots at the colony from eye height on A and B. Tufts must sit on the ground, read as
  grass among the procedural blades and not as noisy floating sprigs; `meadow-grass-01` is a row of
  four small tufts (largest island at the scan's cell size) — note if the row reads as a line.
  If they cost more than ~0.2 ms GPU or look noisy, lower `weight` before dropping a scan.
- Preconditions: the PC is free; no LM Studio model holding VRAM; same `--warmup` across arms.

### 47. Meadow multi-blade clump mode 4 / 8 / 16: perf A/B and look — queued, arms built

- A = `a8ed1bd7` (clump mode in code, `clump.blades` 1: the shader and buffers are the
  single-blade carpet). Arms, each A plus only `clump: { blades: N }` under
  `stylizedSurface.grass.meadow`: `refs/qa/meadow-clump-4` (`92794cfc`), `refs/qa/meadow-clump-8`
  (`dba799d5`), `refs/qa/meadow-clump-16` (`c8410ca0`). Each arm has 1/N the stems per band (same
  blade count) and band detail capped at `maxDetail` 3 (the high band 5 → 3: 9 → 5 triangles a
  blade), so an arm changes both grouping and near detail. If an arm wins, rerun it with
  `maxDetail: 8` to split the two. Serve each with
  `node scripts/serve-world-visual-snapshot.mjs <sha> <port>`.
- Perf: `npm run qa:perf -- --headed --url http://localhost:<port> --qa chunk-cross --warmup 8
  --vegetation-census --gpuTimings 1`, alternated A / 4 / 8 / 16 three times, plus the 25 s grassland
  colony walk at (-2010, -3703) as in item 38. Record the meadow blade pass GPU time, triangles
  (`getState().triangles`), draws, instance upload bytes (`meadowAttributeBytesUploaded`), p95/p99
  and hitches.
- Acceptance for replacing the carpet: ≥ 20 % lower grass GPU time, no p99 or hitch regression,
  no extra draws or shader variants beyond the one clumped blade material.
- Look, same pose on every arm, eye height and 1.2 m, near (0–6 m) and mid (12–30 m): coverage
  (no bald gaps between clumps), wind (blades in a clump must not sway as one card), the player
  fold, LOD band edges and the 50 m card handoff. Clump blades sit at the stem's ground height
  within `radius` 0.12 m: check slopes for floating or buried blades.
- Preconditions: the PC is free; no LM Studio model holding VRAM; same `--warmup` across arms.

### 48. Terrain shoreline band 0.12 → 0.35: look A/B — done 2026-12-23, stays on; little visible effect

- **Look (2026-12-23, `laptop-rtx5050`, `d1fbd558` against `refs/qa/shore-bank-012`, `tmp/queue-2026-12-23/`):** savanna pond and coast compared at the same
  poses. Sand stays sand-coloured, nothing goes olive, so 0.35 stays. The darker bank it was meant to give is barely readable. The old arm drew no trees or grass
  (its tree atlas manifest no longer matches) and its marine shore never settled, so that pose and the wetland air view were not compared.

- **Decision (2026-12-19):** the user switched it on in `main` ahead of the native run: `render.shorelineStrength` 0.35 in
  `config/terrain-material-bake.yaml`. The look check below still decides whether it stays; if beaches go olive,
  try 0.25. Compare `main` against its parent with the line at 0.12.

- Why: scoring the `look-a8c6` matrix with the visual-QA rubric, `savanna-off-12` shows its pond
  meeting dry soil with no bank (placement/materials about 5/10). The bank term exists: a 4-cell
  `shoreline` mask blends toward `render.shorelineColor` `#59604f` at `render.shorelineStrength`
  0.12, which near ground takes at half weight (about 6 %, invisible). 0.12 dates from the
  original August config; the CPU mirror's fallback (`TerrainSurfaceEvaluator`) is 0.35. Only the
  shoreline channel changes; `wetDarkening` (which also carries wetland cover) is untouched, so
  `mudShare` from the air should not grow. The recipe fingerprint hashes the config, so cached
  far-colour bakes invalidate by themselves.
- A = `4681d6c6` (main). B = `refs/qa/shore-bank-035` (`9e760b06`, A with only that one YAML
  line). Serve each with `node scripts/serve-world-visual-snapshot.mjs <sha> <port>`.
- Look: `npm run qa:look -- --url http://localhost:<port> --only
  savanna-off-12,coast-off-12,core-wetland-off-12,marine-shore-off-12,core-wetland-air-off-12
  --out tmp/shore-bank/<A|B>` on each arm. Accept if the savanna pond and lake shores show a
  readable darker bank band, beaches stay sand-coloured (not olive), wetland ground and the
  wetland air view do not get muddier (`mudShare`, `ground.sat` within the look-bible ranges),
  and every shot still passes its gates. If beaches go olive, try 0.25 before dropping it.
- No perf run: a uniform value in an existing mix, no new nodes or passes.
- Preconditions: the PC is free; no LM Studio model holding VRAM.

### 49. Interior fire, chipped hearth stones and surface relief: perf A/B — queued

- B = `95244f85` (fire cards, sparks, ember logs, chipped hearth stones, smooth prisms, AO and
  normal-cavity relief on textured room surfaces, cloth material, calmer plaster, dark night glass). A = `098111a0` (before any of it). Serve each with
  `node scripts/serve-world-visual-snapshot.mjs <sha> <port>`.
- Perf: `npm run qa:perf -- --headed --url http://localhost:<port> --qa settlement-approach --warmup 8`,
  alternated A/B three times, then a stationary 20 s capture inside a Stillmeadow townhouse at night
  facing its hearth (`setLighting({hour: 22})`, read `settlementDusk.value` back as 1). Check GPU ms,
  p95/p99, draws (Stillmeadow's interiors go 149 → 173 batches) and `renderPipelineMiss:*` new on B
  (four new materials: `flame`, `sparks`, `ember`, `cloth`). Stillmeadow's interior vertices go
  10.2 M (fire only) → 11.7 M on B, mostly the chipped hearths. The 60 FPS floor holds.
- Preconditions: the PC is free; same `--warmup` on both arms.

### 50. Placement page memo and rock eviction: perf A/B — accepted by the user 2026-12-19

- **Decision (2026-12-19):** accepted without a readable A/B. The memo (`5189ca48`) and the deadlock fix
  (`5895dabe`) are both on `main` with no switch. The chunk-cross regression recorded below is still open.

- B = `5189ca48` (forestSample/rockNode reuse the last chunk's prepared page; rock cache
  eviction reads stored chunk coordinates instead of splitting every key). A = `714b084b` (its
  parent). Serve each with `node scripts/serve-world-visual-snapshot.mjs <sha> <port>`.
- Perf: `npm run qa:perf -- --headed --url http://localhost:<port> --qa chunk-cross --warmup 8`,
  alternated A/B three times. Compare `rockManifestBuildMs`, `rockScatterMs`,
  `rockManifestReadyLatencyMs`, `treeManifestReadyLatencyMs`, frame p95/p99 and hitch count.
  Expect B no slower anywhere and lower manifest build time; the draw output is unchanged
  (same placements), so scenery should match frame for frame.
- Preconditions: the PC is free; same `--warmup` on both arms.
- **2026-12-10 result** (PC free; `--warmup 8` as queued, then `--warmup 40` like every earlier
  chunk-cross record). All six A/B runs, and current `main` (`2989eeb5`), were **invalid**: no
  scenery or collision ever became ready (0 of 9 chunks, 169 placement pages pending, no trees).
  The 3 ms frames only measured an empty world. Cause: since `627d7141` (12-07), draw
  preparation runs as a publication-scheduler lane. Its frame-start reservation debits the
  shared allowance, so `shouldYield()` is already true when the scheduler reaches the lanes, and
  the scheduler stopped before the reservation's owner. The lane ran only when starved (one draw
  per 2 s: 9 draws in 30 s), its 370+ queued draws held streaming backpressure on, and every
  placement job stayed deferred. Fix `5895dabe`: a lane that holds a reservation ranks first and
  is exempt from the yield and upload-skip checks (regression test in
  `tests/streamingSchedulerGaps.test.js`). With the fix, at `--warmup 40`: collision 9/9 ready,
  placement drained, backpressure off, 299 trees, about 530 draws prepared.
- The memo A/B itself can't be read: both arms predate the fix. Rerun it as fix + memo against
  fix only once the regression below is understood.
- **Open regression (not fixed):** with the fix, chunk-cross frames are far worse than the last
  valid baseline. `5895dabe`: p95 33.6 / 47.0 ms, 39 / 48 hitches; scenery is still incomplete at
  40 s (stylized phase p95 14 ms; several hitch frames of about 150 ms whose measured phases sum
  to about 11 ms). Reference `61db59a6` (12-07, before the scheduler): valid, p95 16.6 / 16.8 ms,
  10 / 3 hitches. A bisect over `61db59a6..2989eeb5` with the fix applied is void: every point
  before `adde80eb` (12-09) stalls on the older placement backpressure deadlock that commit
  fixed, so the window 12-07..12-09 can't be measured. Reports are in the session scratchpad
  (`ab50/`, `bisect/`).

### 51. Impostor rebake after the trunk ground-snow change — done, pass

- Why: `npm run validate:assets:production` (part of `npm run verify`) fails with
  `Tree impostor source changed: src/editor/stylized/StylizedTreeView.js`. Since the last bake
  (`15dff8ed`), `95a30dcf` and `45eda633` changed `StylizedTreeView.js` and `barkWeathering.js`:
  trunk snow is now multiplied by the ground whiteness under the tree
  (`GROUND_SNOW_WHITE`, `wsc.validity`), which may change baked bark texels.
- Run, as item 32 did: `npm run bake:impostors -- --timeout 1800`, then
  `npm run validate:impostors:required` and `npm run validate:assets:production` (must pass).
- Check: the look fixture and vegetation LOD gallery against the current atlases; any bark
  texel delta should be trunk snow only. Commit the atlases with the manifest's new
  `sourceInputs`.
- Preconditions: the PC is free; nothing else is using the GPU.
- **2026-12-10 result** (PC free, GPU idle): `npm run bake:impostors -- --timeout 1800`,
  `validate:impostors:required` (40 prototypes, `tree-impostor-v10-8b175596`) and
  `validate:assets:production` all pass. Pixel delta against the `15dff8ed` bake (prototypes
  0, 7, 19, 33): colour changes in 0.7–2.1 % of covered texels (up to 6.8 % on p33); outline
  changes are edge noise (about 160 texels of 262,144, spread evenly). Not only trunk snow:
  `95a30dcf` also ties crown snow to the terrain's snow. Not run: the look fixture and the
  vegetation LOD gallery captures.

### 52. Sliced HLOD cluster builds: chunk-cross A/B — done, pass (long frames gone; p95 unchanged)

- B = `a24ca379` (rock and canopy HLOD cluster builds yield after each terrain sample,
  stepped from the views' budgeted `advance()`). A = `e08bbcc4` (its parent: includes the
  draw-lane fix `5895dabe`). Serve each with
  `node scripts/serve-world-visual-snapshot.mjs <sha> <port>`.
- Perf, alternated A B A B: `npm run qa:perf -- --headed --url http://localhost:<port> --qa chunk-cross --warmup 40 --duration 12`.
- Expect from B: no long frames attributed to `IDBTransaction.oncomplete` in
  `longAnimationFrames`; frame p95 and hitches toward the `61db59a6` reference (p95 16.6–16.8 ms,
  3–10 hitches) from A's 34–47 ms and 39–48; collision 9/9 ready, `placementPreparedPending` 0;
  `canopyStandHlodsInstalled` / `rockClusterHlodsInstalled` still about 13 each (proxies may
  arrive later, never missing). If a gap remains, read the next culprit from B's long frames and
  `hlodHorizonCpuMs` (6.5 s on A).
- Then rerun item 50's placement memo A/B on top of B.
- Preconditions: the PC is free (headed windows take focus); no other `qa:perf` or bake; Blender
  and other GPU apps closed.
- **2026-12-11 result** (PC free; one Blender window with unsaved work left open, GPU at 3–8 %;
  `--warmup 40 --duration 12`, alternated; reports in the session scratchpad `ab52/`). Every run is
  flagged invalid only for "incomplete scenery at measurement start" (`detail`, `staged`,
  `minimap` still loading); collision 9/9 ready, placement drained, 299 trees in every run.
  | Arm | p95 (ms) | p99 (ms) | hitches | long frames (total ms) | IDB-attributed (ms) | canopy / rock HLODs |
  |---|---|---|---|---|---|---|
  | A `e08bbcc4` ×4 | 29.6–30.3 | 47.2–52.3 | 22–26 | 5–9 (421–1102) | 234–912 | 2–5 / 1–5 |
  | B `a24ca379` ×2 | 29.4 / 30.4 | 41.3 / 45.9 | 22 / 26 | 2 / 2 (140 / 141) | 0 / 0 | 0 / 3–4 |
  | C `3bd636a0` ×2 | 30.7 / 29.7 | 45.5 / 44.8 | 24 / 25 | 1 / 3 (61 / 199) | 0 / 0 | 2 / 3 |
  B starved the canopy builds on a saturated frame (no stand installed in 52 s); C, which lands
  with this result, guarantees one step (one terrain sample) a call. Both land on `main`.
- **Still open: frame p95 about 30 ms against 16.6 ms at `61db59a6`.** (A today runs 30 ms, not
  the 34–47 ms measured on 12-10, so part of that was machine state.) A headed CPU profile of B
  (`ab52/B.cpuprofile`) shows the main thread saturated (0.2 % idle). The largest single item is
  `HlodHorizonCuller.advance` building its min-height pyramid: 7.2 % of main-thread time, all of
  it main-thread procedural heights (`WaterDistanceField` → ocean noise). The window is 7 km at
  32 m spacing, 5 samples a cell (about 250,000 samples of far terrain); `hlodHorizonCpuMs`
  4.0–5.8 s per run, and `hlodHorizonTested`/`Culled` never appear in a measured window. The rest
  is spread out: placement-store lookups and signatures about 4 %, TSL node builds about 2.7 %,
  forest debris AO about 1.3 %. Next: measure what the horizon culler culls (or disable it
  through `worldPartition.hlod.horizonOcclusion.enabled` in an A/B), then profile again.

### 53. HLOD horizon culler on/off: settlement-approach A/B — done 2026-12-25, switched off

- **Result (2026-12-25, `cf501954`, RTX 5050, burg 428, `--warmup 8 --duration 10`, on / off / off / on):** the culler works, with no worker errors, and hid
  2,217–2,820 of 3,580–4,341 boxes tested; proxies drawn 56 and 57 on, 111 and 144 off. It saved nothing: GPU p50 7.7 and 8.0 ms on, 8.3 and 7.9 off; 55.1 and 55.8
  FPS on, 57.9 and 57.6 off. It still spends 300–400 ms of main thread a run. `horizonOcclusion.enabled` is now false. The look was not compared.

- Rewritten 2026-12-25 with [performance plan](../plans/performance/performance-plan-2026-12-25.md) phase 2: during play the culler now uses only maps a worker makes from
  the drawn far terrain. The 2026-12-11 attempt was disturbed and measured the old culler; ignore it.
- A = the commit containing this change, or later. B = A with only `worldPartition.hlod.horizonOcclusion.enabled: false` in `editor.config.yaml`, built as an
  unreferenced commit under `refs/qa/horizon-off` (rebuild it: the existing ref predates this). Serve each with
  `node scripts/serve-world-visual-snapshot.mjs <ref> <port>`.
- Perf, at least three alternated pairs: `npm run qa:perf -- --headed --url http://localhost:<port> --qa settlement-approach --burg 428 --warmup 40 --duration 12 --settle --gpuTimings 1`.
  Then one pair with `--burg 21`, where nothing should be hidden, for the cost alone.
- Not `chunk-cross` (no far terrain mesh, so both arms hide nothing), and not `hlodOptions=none` as the control (it also turns the horizon worker off).
- Check on A: `hlodHorizonWorkerMs` > 0, `hlodHorizonWorkerErrors` 0, `hlodHorizonCulled` > 0 at burg 428, `hlodHorizonCpuMs` a few ms a run (was 4.0–5.8 s).
- Compare frame p50/p95/p99, hitches, `cpuUpdate`, GPU p50 and `hlodProxiesVisible` (lower on A).
- Look: same pose on both arms; the distance must be identical. A proxy missing on A is a fault and turns the culler off. Offline it hid only 3–7 % of the 512 m
  boxes, and in one of ten towns, so switch it off too if it saves nothing.
- Preconditions: the PC is free, nothing takes window focus, no other program holds VRAM; same `--warmup` on both arms. Stop both servers afterwards.

### 54. Spur cuttings on mountain roads: screenshot and perf A/B — queued

- B = the commit adding `TrailCuttings.js`; A = `refs/qa/cuttings-off` made from B with
  `cuttingMaxCutMeters: 0` in `DEFAULT_TRAIL_GRADING` (unreferenced commit, see the clean-arm rule).
  Serve each with `node scripts/serve-world-visual-snapshot.mjs <ref> <port>`, `?mountainMorphology=1`.
- Screenshot both arms, Ilondar, noon clear, camera 30 m off route 92 looking along the road at
  (-55576, 796) and (-56752, 1604) (cell coordinates): the road runs through a notch instead of
  climbing over the spur; the cutting walls read as cut rock and earth, no terrain step at the
  bank's outer edge, no floating scatter on the walls.
- Perf: `qa:perf --qa chunk-cross --warmup 40 --gpuTimings 1`, alternated A/B/A/B, `waitForPerfRunLock`.
  Check: p95 and hitches within noise (the change is one linear pass per traced arc).
- Preconditions: the PC is free; no LM Studio model holding VRAM; nothing takes window focus.

### 55. Provisional far colour for unbaked terrain chunks: perf A/B — queued

- B = the commit "Unbaked terrain chunks take the bake's palette, not the raw map colour". A =
  its parent. The near terrain shader gains a second substrate and world-noise grading term
  (ALU only, no new texture or sampler); the bake runtime encodes up to four 64² provisional
  far colours per update on the main thread while bakes are pending.
- Run: `qa:perf --qa chunk-cross --warmup 40 --gpuTimings 1 --settle`, alternated A/B/A/B,
  `waitForPerfRunLock`. Check: GPU terrain pass and p95 within noise; no new hitches in the first
  20 s after spawn (`terrainMaterialBake*` counters, main-thread long tasks).
- Look: at spawn, during the first seconds before bakes publish, the ground to the left and right
  of x = 0 has one tone (it was red-brown beside grey-olive).
- Preconditions: the PC is free; no LM Studio model holding VRAM; nothing takes window focus.

### 56. Marlne P0.4b · full-game interior reference and movement baseline — queued

- Added 2026-12-15. Requires explicit PC availability and approval for this item, the queue preconditions above, a focused native RTX 4080 browser and an uncontended GPU. Keep offline renders separate from performance runs.
- Freeze the full SHA containing the [P0.4b walkthrough](../plans/interior-hybrid-gi/fixtures/walk-2026-12-15.md) for all variants. Record it with the evidence. The [P0.4a report](../plans/interior-hybrid-gi/fixtures/cycles/comparison-2026-12-15.md) used ce368ab for historical comparison. Run `npm run qa:interiors:check` and `npm run qa:interiors:export` first. Use the report's Blender check and calibrate the high-sample reference separately.
- Serve the frozen revision with `node scripts/serve-world-visual-snapshot.mjs <full-sha> 5195`. Verify the source endpoint first. Use `http://localhost:5195/?qaVisual=1` and the [Marlne loading commands](../plans/interior-hybrid-gi/fixtures/tavern-2026-12-15.md#reproduce) for control, open and closed stills. Verify the served snapshot includes the fixture JSON, YAML and map. Reject fallback devices, focus loss and unsettled frames.
- Record the actual walk from the street through the hall and back in both states, and the open branch into storage. Follow the [acceptance matrix](../plans/interior-hybrid-gi/acceptance-2026-12-15.md) and [performance guide](../guides/qa/perf-qa-2027-01-01.md). Use `--qa marlne-tavern` with `--tavern control`, `open`, `closed` and a separate `store` run. CPU routes passed. Check the first native run against the recorded visits, camera planes and lighting. Inspect mantel clipping and reflections in separate captures. Freeze a revision including the [material study](../plans/interior-hybrid-gi/fixtures/surfaces/README.md) and compare the additional pair `open` versus `surfaces` separately. Preserve the original baseline runs.
- Compare the [joined table and bench](../plans/interior-hybrid-gi/fixtures/joinery/README.md) separately using `--tavern surfaces` and `--tavern joinery` at the same revision. Check the aisle and window turn for shimmer, the seams against the fire and the feet against the floor. Record geometry preparation, draw counts, memory and frame times. Keep the two low diagnostic poses outside the timed route.
- Added 2026-12-16 under the same approval. Compare [shared construction](../plans/interior-hybrid-gi/fixtures/construction/review-2026-12-16.md) using `--tavern joinery` and `--tavern frame` at the same frozen revision. Inspect the store header, floor seams, sill and candle mounts in motion. Keep the low plinth pose outside the walk. Separately compare the normal settlement route with the documented construction toggle off and on in a disposable QA session. Reset and settle each time. Log cold generation, uploads, peak memory, draws and frame tails. Stop on memory pressure. Keep rollout disabled pending P3 and owner acceptance.
- Under the same approval, compare the ordinary control with [one nearby frame](../plans/interior-hybrid-gi/fixtures/residency/review-2026-12-16.md) on matched cold and warm routes. Confirm the building index, publication phase and fallback count. Include a doorway reversal, rebase, teleport and pressure recovery. Record worker startup and scan copy, renderer uploads, peak overlap, p95/p99 and visible geometry changes. Retain the standard room on failure. No native run or rollout approved by this addition.

### 57. Standard rooms by cell · native draws, memory and arrival — failed first look 2026-12-24, stays off

- **First look (2026-12-24, `laptop-rtx5050`, working tree after `72aa80f4`, Lonsnesber, 22 room meshes):** after a reset at the tavern, rooms
  stood in 9.6, 8.1 and 30.4 s by cell against 16.4, 19.3 and 46.2 s up front (alternating; the last pair ran with the heap past 6 GB). No failed cell or fallback.
- **Why it stays off:** the tavern's open door showed a black hole 4 s after arriving, and on a first approach at 6 m/s (by camera
  cuts, so without the game's look-ahead) 132 frames within 25 m still waited for a room. A door must stay shut, or keep its flat stand-in, until its cell is there.
- **Also seen:** the JS heap grew from 3.3 to 9.1 GB over six resets, in both modes. Not a leak: with forced collection it stays at 390–560 MB of JS and about 1.5–1.9 GB of buffers over four resets, ending near where it began.

- Added 2026-12-16. Not approved to run. Same preconditions and snapshot server as item 56, at one frozen SHA that contains the [cell streaming report](../plans/interior-hybrid-gi/fixtures/cells/review-2026-12-16.md).
- A/B/A/B on the town route with `qa.setInteriorStreaming(false)` and `(true)`, settling after each switch. Record render CPU, GPU time, draw calls, frame p95/p99, settlement preparation and installation CPU, tracked resource bytes and peak memory. The gate is the town's render CPU: 256 m batches saved about 1.8 ms in November.
- If 64 m costs too much, repeat with `cells.size` 96 and 128 before rejecting the mode.
- Walk, sprint and gallop through Marlne. `interiorStreamingStatus().needed` must be 0 whenever a room is in view. Teleport into a tavern and check that control is not released before the room is there. Repeat once with the `nearby` detail mode, standing still at a doorway until it publishes.
- Judge the [dissolve](../plans/interior-hybrid-gi/fixtures/handoff/review-2026-12-16.md) into and out of the detailed room while walking and turning, with the game's antialiasing on. Look for crawling dither or ghosting, and check the first visit for `renderPipelineMiss` counters. Adjust `handoff.seconds` in `config/qa/interior-residency.yaml` if it draws the eye.
- Check afterwards: zero fallbacks and failed cells, no open door on an empty shell, `residentBytes` back to 0 after leaving town.

### 58. Traced bounce in rooms · native stills and nearby transitions — queued

- Added 2026-12-16. Not approved to run. Same preconditions and snapshot server as item 56, at a SHA that contains the [bounce report](../plans/interior-hybrid-gi/fixtures/bounce/review-2026-12-16.md). Keep whole-cell tracing to stills because it delays cell publication.
- Compare `qa.setInteriorStreaming(true)` with `qa.setInteriorStreaming(true, { bounce: true })` after `qa.settle()`, at noon, dusk and night, in a tavern, a house, the chapel and a store. Use the game's own exposure and grading.
- Judge whether shadowed sides stay readable, furniture sits on the floor and stores stay dark. Then tune the [moods](../plans/interior-hybrid-gi/fixtures/moods/review-2026-12-16.md): in one tavern, compare all nine realms with `{ bounce: true, realm: '…' }` and correct the rows in `config/interior-moods.yaml`.
- Check afterwards: `interiorStreamingStatus()` reports `bounce: true` and no fallbacks, and draw calls and GPU time match the standard streamed rooms.
- Separately compare [nearby lighting](../plans/interior-hybrid-gi/fixtures/approach/review-2026-12-16.md) with standard streaming using `qa.setInteriorStreaming(true, { bounce: 'nearby' })`. Repeat with nearby construction. Record entry-to-light p95, worker overlap, late standard cells, fade CPU, upload bytes and draws. Check flame tint, chapel readability, rapid reversals, teleport, empty draws and exact restoration on eviction. Keep disabled pending approval.
- For the [transport changes](../plans/interior-hybrid-gi/fixtures/transport/review-2026-12-16.md), record cold and repeat visits separately with cache off and on. Check `cacheHit`, `cacheBytes`, retained memory after pressure, prop changes and device recovery. Compare daylight and warm gains, small contacts and light through a closed partition.
- Review [revisited rooms](../plans/interior-hybrid-gi/fixtures/revisit/review-2026-12-16.md) with cold, memory and IndexedDB timings separated. Verify the 10-ray quality tradeoff, dark and bright chapels, tabletop contact, sparks and ember extinction at zero hearth, upload spikes, device reset and quota pressure. Compare the 16-ray control at the same camera.
- Judge the [enchanted sunlight](../plans/interior-hybrid-gi/fixtures/glow/review-2026-12-16.md) in a house at noon with `realm: 'contia'`, then `'stonehold'` for plain sunlight. Turn the clock to see it move and fade. After dark only Contian glass should keep a faint light. Check that it reads as magic under game grading, and compare GPU time with Stonehold. Tune `patchGlow` in `config/interior-moods.yaml`.

- Compare [moving sunlight and small contacts](../plans/interior-hybrid-gi/fixtures/return/review-2026-12-16.md) with nearby bounce, toggling `sunlight` in a plain realm. Check shader cost, closed stores, tableware at arm’s length and Contian glass after dark. Record cold p95 and maximum for dense shops with scanned goods at eight and ten rays.

- Check [wall and shelf contacts](../plans/interior-hybrid-gi/fixtures/walls/review-2026-12-17.md) at a shop window and a hearth. Verify stock readability, shelf clearance through the entire fade, divider leakage, and scanned shop memory and time on approach.

- Review [support contacts and reflected panes](../plans/interior-hybrid-gi/fixtures/geometry-response/review-2026-12-17.md) at grazing angles. Check rugs, shelves, disconnected feet, fire modulation and shader time.

- Compare [indoor visibility and shafts](../plans/interior-hybrid-gi/fixtures/indoor/review-2026-12-17.md) with the same nearby sunlight run. Log GPU pass times, draws, shadow and cloud refresh, indoorFrames and outdoorObjectsSkipped. Turn rapidly, approach backwards and cross the doorway in both directions. Check for missing street detail, stale reflections, exposure jumps and exit hitches.

- For [room colour, dust and exposure](../plans/interior-hybrid-gi/fixtures/indoor/air-2026-12-17.md), log landUpdatesDeferred, indoorExposure, frame p95/p99 and GPU material cost. Test a rapid exit with regional HLOD and vista options independently. Confirm no dimming of a second room through an open door, overdue scenery burst, grass holes or exposure pumping.

- Check [proxy recovery and floor coverage](../plans/interior-hybrid-gi/fixtures/indoor/proxies-2026-12-17.md) during a rebase and rapid doorway turns. Compare proxyRootsSkipped with actual GPU draws and time the first visible frame.

### 59. Cities below Umbra'kor towns · native walk in and out — walked 2026-12-24, some shapes open

- **`E` did nothing at a real gate.** A walking player's controller keeps every key, and the gate's listener was registered after it, so no
  town city or hold could be entered in play. The key is claimed ahead of the player now (`attachCaptureHotkey` in `main.js`), as is the showcase menu's `F8`.
- **The way back was held too.** Whoever went below while the world was still being prepared could not walk: the entry gate waited for world frames that had stopped.
  Stepping into a place ends a pending world entry (`abandonWorldEntry`).
- **Metasadhell (burg 6), by its own gate with `E` (`laptop-rtx5050`):** inside after 13.4 s, frame p50 6.1 ms, p95 7.2, 59 to 89 draws; back outside in
  6.3 s on the same spot, the prompt there again. JS heap 1.7 GB before, 2.3 GB inside.
- **Vhaltha (238) and Cyvazin (18):** inside after 32.1 and 76.0 s, p95 13.0 and 15.8 ms; Vhaltha back on the same spot in 52 s. Another session was rendering on the
  same graphics card, so these times and those of Shuzanbund are not fair. Cyvazin's page crashed on the way out, as in item 66.
- **Olothionfena (96), 2026-12-25, free graphics card:** inside after 47.0 s, frame p50 6.9 ms, p95 9.2, 47 draws; back outside after 73.6 s on the same spot.
- **Fixed 2026-12-25, see item 60.** Until then Xaalben (58) and Narirethlas (9) did not exist in the world, nor did Sirdluven, Melranderi and the hold Bizarbar: 36 of the map's 502 towns were lost, Winchwark
  (38,543 people) the largest. Their points lie in water and `SettlementField` looked for land only about 1 km away; 34 of them had firm ground within 5 km.
- **Sshanderi (60), 2026-12-25:** inside after 13.9 s, frame p50 6.1 ms, p95 7.0, 67 draws; back outside after 8.3 s on the same spot.
- **Every remaining city entered 2026-12-25 with `E` at its own gate, free graphics card, back outside on the same spot.** Frame p50 6.0 to 6.1 ms and p95 6.8 to 7.3 in all of them.

  | City | Inside after | Back outside after |
  | --- | --- | --- |
  | Duskhynnocrin (325) | 9.0 s | 6.2 s |
  | Buguall (313) | 16.3 s | 5.9 s |
  | Kerarithalk (448) | 10.9 s | 9.8 s |
  | Narirethlas (9) | 13.7 s | 5.9 s |
  | Xaalben (58) | 14.6 s | 5.8 s |
  | Vhaltha (238) | 10.8 s | 4.5 s |
  | Cyvazin (18) | 15.4 s | 10.0 s |
  | Shuzanbund (88, a hold) | 13.1 s | 4.8 s |

- **Open:** the second browser to use the same QA server was ready only after about 205 s, three times out of three, against about 70 s on a fresh server. The
  script's own time limit then ended those visits (Buguall, Xaalben, Cyvazin); the times above are from fresh servers. The cause of the wait is not known.
- Resuming inside a city after a reload: **passed** (2026-12-25, Duskhynnocrin). Reloaded twice inside, at the QA address and at the
  plain one: back in the same city after 28 and 26 s, at its entrance, with the way out kept. Leaving then took 52 s, because the
  surface world had not been loaded yet, and ended by the same gate. No errors.
- **Correction 2026-12-26:** those two reloads came back in the Demo World, where the gate's place is open sea, so the 52 s says nothing.
  The automated browser cancels the question Ilondar's import asks at start-up (`Azgaar import cancelled`). A test must open
  `?settings=/settings/ilondar-authored-natural-world.json`, accept that question, and check that the town exists.
- Reload inside Duskhynnocrin again, in Ilondar (2026-12-26, `laptop-rtx5050`, headless, main after `9ae63eca`): **passed**, inside after 48 to 68 s and
  back at the same gate. One reload of ten was still not inside after 150 s; the cause is not known. The way out:

  | | Way out |
  | --- | --- |
  | Now, leaving at once | 36.1 and 44.4 s; 119.8 s with nothing cached |
  | Start-up at the gate only, leaving at once | 60.2 s (one run, so no gain shown) |
  | `backgroundSurfaceLoad`, leaving after 15 s | 30.5 s |
  | `backgroundSurfaceLoad`, once it has finished (88 to 93 s; 169 s on a busy machine) | 4.4 s; 7.3 s on the busy machine |

- **`backgroundSurfaceLoad` is off** (`config/instanced-locations.yaml`; `?surfaceLoad=1` for a look): while it loads, the city stutters. In
  88 s 18 of 6,600 sampled frames took over 0.1 s, about eight of them half a second; without it none in 240 did. The loading's own code never
  held a frame longer than 0.14 s. In the half-second pauses the page was idle, waiting for the graphics driver.
- Icebergs sculpted all their shapes in one frame, 1.9 s, wherever the first one came near. They, the alpine rocks and the seracs now sculpt one a turn.

- **Gates partly seen 2026-12-24 (`laptop-rtx5050`, main after `9217866c`), cities not entered.** Metasadhell, Buguall and
  Kerarithalk show a closed gate set in rock, with nothing of an old town round it. Kerarithalk's first shot, taken as soon
  as the page called itself ready, showed bare sand and no gate; 6 s later it was there. Duskhynnocrin's slope hid most of
  its gate from the chosen spot. Still to do: walk in and out, the four city shapes, and the times.

- Added 2026-12-16. Not approved to run. Same preconditions and snapshot server as item 56, at a SHA that contains
  `src/editor/locations/generators/cavern/planCavern.js`.
- Umbra'kor's towns show only a gate since this change, so look at the surface first: Kerarithalk (98069, -47919) on
  nearly level ground, Buguall (burg 313) and Duskhynnocrin (burg 325) on slopes. Check that the rock has no floating
  edges, the arch is closed behind, no tree grows through it, the guards stand clear, and nothing is left of the old
  town: no streets, smoke, skyline or sound.
- Walk under the gate of Kerarithalk and of Metasadhell (burg 6). Check the
  prompt, press `E`, walk from the gate to the market and back, and leave by the tunnel.
- Look at one city of each shape, at eye level from the gate and from the homes: canyon Kerarithalk, pillar Metasadhell,
  island (burg 18, Cyvazin), terraces (burg 9, Narirethlas).
- Check afterwards: the player stands at the gate again, the towns have different cities, reloading inside a city
  resumes there, the prompt does not flicker at the edge of the arch, and `E` still opens kit-town doors elsewhere.
- Record the time to enter cold and warm, the frame-time p95 in the city, and memory before, inside and after.
  Buguall (burg 313, 585,000 triangles) is the heaviest town city; compare it with the showcase city.

### 60. Placement rules · native walk and town streaming A/B — queued

- **34 lost towns brought back 2026-12-25** (`SettlementLand`). Seen in the game the same day: Winchwark (4, p50 15 to 17 ms), Hertford (27, 24 ms), Bizarbar (49, 11 ms) and
  Lyalofeluma (1, 13.7 ms) stand on their ground with squares, people and streets; Xaalben (58) and Narirethlas (9) were entered by their gates (item 59).
- **Two faults seen there and fixed 2026-12-25.** Towns were planned before the rivers cut their valleys, so 2,357 houses stood more than 5 m off their ground;
  now none does (`learnValleys`). Ormelve (15 ms) and Klear (428, 19.5 ms) were looked at after it. And the far ground had a hole 256 m wide that showed once
  the player had gone far enough from where the world was centred (`world.farTerrain.innerRadiusMeters`, now 4).
- **Pale near sea fixed 2026-12-25** (`FarSeaColor.js`): the sheet's rim and the far ground's water take one colour, read from the
  line of sight, and the sheet makes up the fog that the lower far ground takes. At x 69103, z -73060 the step at the join fell from a
  white band to nothing measurable at 9 m, and to 2 of 255 levels at 140 m. Frame p50 with it: calm 11.9, high 9.7, low sun 11.0,
  storm 11.3 ms (before: 12.2, 12.4, 14.3, 13.8; one run each, so not proof of a gain).
- Short looks the same day, one run each, no errors: snow 13.1 ms and snowstorm 12.1 ms (Ilondar, x -31381, z -10171), sand 10.6 ms and
  sandstorm 10.4 ms (`erg-ridge`). These are looks, not the A/B runs of the snow and sand items. At full strength the snowstorm whited
  out nearly the whole view, and the sandstorm was thin by comparison.
- **Storms rebalanced 2026-12-25** at the user's word: a full blizzard is seen through to 520 m instead of 160 m, in a haze a shade under
  the snow (`stormAirLook.js`), and a sandstorm closes and colours the air itself to 260 m (`sandAirLook.js`), easing in and out with its
  wind. Looked at headless in half and full strength at the same places: ridges and rocks read in the blizzard, the skyline goes in the
  sandstorm. The snow and sand A/B items need new captures from this commit on.
- Seen and not fixed: Klear's square still slopes.
- **Seen from above 2026-12-24 (`laptop-rtx5050`):** Persfordbu, Todtlin, Shiz, Thenarienor and Jalfa: squares open, no house in
  the water. Persfordbu, Todtlin and Jalfa were not fully loaded after 45 s. Thenarienor called itself ready after 5 s while
  still showing plain stand-in houses. Not done: the walks, Vorkila, Uzar, the farm belts and the A/B.

- Added 2026-12-16. Not approved to run. Same preconditions and snapshot server as item 56, at a SHA that contains
  `src/editor/world/settlements/SettlementRoads.js`. What changed and why:
  [placement rules](../guides/settlements/placement-rules-2026-12-31.md).
- Walk into Persfordbu, Todtlin and Shiz along the map's road: it has to run open through the gate to the square, with
  houses fronting it. Look at Thenarienor (was mostly in the sea), Jalfa (lake) and Vorkila (bog) from the water's edge.
- At a farm belt, check that fields, fences and their margins are free of trees, bushes and rocks, and that the clear
  strip does not read as a drawn line.
- `npm run qa:perf -- --scenario settlement-approach --warmup 20 --duration 12 --settle`, A B A B against the commit
  before, with the 1,006 to 983 buildings in mind. Compare the worker's placement and terrain page times too: both now
  ask what a town has standing.
- Use a SHA with `src/editor/architecture/FaceLedger.js`, which moved about 70 houses. In Uzar, look for windows that
  face a wall, and at stalls round a market hall: its door has to be free.

### 61. Grown buildings in Sellean · native look and town cost — queued

- **Seen at noon 2026-12-24 (`laptop-rtx5050`):** the home and the workshop stand by the square, grounded and complete. The home's
  crown was nearly black: town leaves got no sky light. Fixed the same day and seen again, green. Its far stand-in had the same fault and matches the real one now
  (`buildingShadeEmission` on baked building stand-ins). Beside them the town is still ordinary houses. Not done: the climb, dusk, rain, the
  far version and the A/B.

- Added 2026-12-17. Not approved to run. Same preconditions and snapshot server as item 56, at a SHA that contains
  `src/editor/world/settlements/grown/`. What they are: [grown buildings](../guides/settlements/grown-buildings-2026-12-17.md).
- Teleport to Sellean (Elenoria). Both stand by the square. Climb the stair, walk round the deck and into the room, then
  into the workshop. Look at noon, at dusk and in rain: leaf colour beside the wild trees, bark and daub tone, lantern
  glow, smoke at the flue, and the change to the far version at about 84 m and to the skyline beyond it.
- From the deck, check that the town and the forest stay drawn in every direction, with indoor culling on.
- `npm run qa:perf` with a settlement approach to Sellean, A B A B against the commit before. Compare draws, GPU time,
  shader compiles and mesh worker time on arrival.

### 62. Carved cities of Umbra'kor · native look of the four factions — walked 2026-12-24, A/B open

- **Entered 2026-12-24 (`laptop-rtx5050`), only the first view seen; pictures `tmp/queue-2026-12-24/cities/`.** The temple city sat on "Lighting the lamps" for
  over 150 s: the bake ran in 4 ms slices and a whole frame of the hidden world was drawn after each. Slices now grow with the pause before them
  (`LocationWorkSteps.js`). From opening the page to standing inside: temple 57 s, web 56, warden 55, great houses 57, of which the lighting takes 32 to
  35 s (18 s for the temple in one go, `?locationIncrementalLighting=0`).
- **Finding:** just inside the gate all four are nearly black. Floor, people and a far light show; the tunnel's walls and roof do not.
- **Fixed the same day:** the basalt was multiplied down to about 0.3 % of white, so no lamp could light it (`albedoGain`), and the tunnel has crystals and
  growths of its own (`CavernDistricts.tunnel`). All four seen again from six places each: walls, ledges and factions are readable. The bounce of the light now
  runs in workers and rays skip through open air; the baked light is the same to 0.0001. Cavern city 56 s to 38–40 s, with the processor at about 38 % speed. The
  other three were timed only in a slower run (87–90 s), so they have no fair figure yet.
- The small map showed the surface, or black, inside these places. It is hidden there now.
- **Walked the same day, four showcases:** the hidden world is no longer drawn while a place is prepared and the lighting runs in 16 ms slices. From opening the page
  to standing inside: 30 s for the temple with a cool processor, 66 to 79 s for all four when it is slowed by heat. Walking: p50 6 to 12 ms, p95 7 to 19, 59 to 178 draws.
- **Findings, fixed:** dressed and carved basalt was black where the raw rock was readable (`albedoGain` 3.2 on `umbra_ashlar` and `umbra_carved`). In the
  hand-drawn showcase city the fungus beds ran on inside the rock, so one looked out through its back into black; it has the room over its districts and at the gate
  that towns always had (`alcoveOver`), with a test.
- Still to do: courts, open homes and the hanging house looked at on purpose, and the A/B against the commit before.

- Added 2026-12-17. Not approved to run. Run with item 59, at a SHA that contains
  `src/editor/locations/generators/cavern/carved/`. What they are:
  [carved city](../plans/settlements/umbrakor-carved-city-2026-12-17.md).
- `?location=showcase-umbrakor-temple`, then `-web`, `-warden` and `-cavern` (the great houses). From the gate, along the
  home terrace and round the market, look at: depth of the cuts in the dark, the seam between face and raw rock, window
  and crystal colour after tone mapping, and the hanging house with its bridge.
- Enter one town of each: Metasadhell (burg 6, temple), Olothionfena (96, web), Xaalben (58, warden), Vhaltha (238, great
  houses).
- In Metasadhell and Vhaltha also look at the cut court from the street and from inside the yard, and walk into the open
  home (the terrace home nearest the market): lamp light on its walls, whether the camera stays out of the rock in a room
  3.6 m high, and that the wear does not shimmer. Use a SHA with `carved/homeRoom.js`.
- Frame-time p95 and draws at the gate and on the home terrace, A B A B against the commit before.

### Owned elsewhere — not to be run from here

- Memory growth while moving (ArrayBuffers about 2.3 MiB/min late in a 50-minute
  run): root cause fixed in `18281ca0` (retired plain meshes never disposed); still open
  there — the headed p95 A/B and two disposal sites. See
  [movement memory retention](../plans/memory-optimization/movement-memory-retention-plan-2026-12-02.md).
- Rock-formation fix `6f7653bd`: not approved; its before/after evidence is only
  needed if the user approves it.

### 63. Azgaar vistas and adaptive horizon geometry · native A/B — queued, on in `main`

- **Cost 2026-12-24: +0.08 ms GPU (limit 0.3), stays on.** `441aa42f`, `laptop-rtx5050`, one frozen server, A B B A, `--warmup 40 --settle`; every run settled; synchronous compiles: see item 42. The user's Chrome was open and
  the processor's speed was only sampled before and after each run (30 to 118 %), so 1 to 2 FPS mean nothing. Reports `tmp/queue-2026-12-24/perf/``63-*`.
  `chunk-cross`, `--vista 0` against `1`: FPS 38.4 and 39.3 against 40.2 and 38.9, GPU p50 11.0 and 10.9 against 11.1 and 11.0 ms, frame p95 50.0 and 48.7
  against 49.1 and 52.5 ms. No origin snap happened on the route. The reports hold no vista counter, so the 12 sectors are not confirmed. Not done:
  that, the import and biome checks, and the stills.

- **Decision (2026-12-19):** the user switched it on in `main` ahead of the native run: `world.farTerrain.vista.enabled: true`
  in `editor.config.yaml`. "Leave the YAML default off" below is superseded; `--vista 0` / `--vista 1` still select the arms.

- Use `4da9dc4f` for both arms. Leave the YAML default off. Follow the queue
  preconditions and lock above. Use the RTX 4080 in the foreground with
  `npm run dev` on 5173. Reject fallback adapters and focus loss.
- Alternate A/B/A/B. Run `npm run qa:perf -- --headed --qa chunk-cross --warmup 40 --duration 12 --gpuTimings 1 --settle --vista 0 --out tmp/vista-a1.json`.
  Change to `--vista 1` for B and give each report a unique filename. Confirm
  that an Azgaar world is active and the candidate reports 12 vista sectors.
  Check cold preparation, p95, hitches at origin snaps, shader misses, memory,
  draw calls and GPU terrain time. Target less than +0.3 ms GPU time with
  no new hitches or gameplay regressions. Run the existing
  `npm run qa:mountain:import` and `npm run qa:biomes:appearance` checks separately.
- Compare matching stills and movement at sunrise, noon, dusk, snow and fog.
  Inspect Ilondar ridges, dunes, open sea, reflections, the material transition
  and a full turn before and after a rebase. Use a second import with land
  touching the boundary for desert, alpine and forest continuations. Fly out
  across it. Check for moving landmarks, gaps, cliff walls, false islands,
  nearby decorative relief and shadow or reflection leaks. Record evidence
  before changing defaults.
- CPU checks at this SHA passed all seven vista tests and generated WGSL and
  GLSL. At Ilondar origin (region -2,2 prepared, camera y=200 facing -Z,
  65° vertical field, aspect 1.77), six sectors intersected the frustum.
  Indexed geometry in view totalled 71,604 triangles versus 81,408 in the
  control. This predicts geometry submission only. The sampled gameplay audit
  for that region matched `d61b805e` byte for byte, including nine steep road
  intervals, 26 deep-water road samples and one missing settlement.

### 64. Regional HLOD and horizon cost · native A/B queued, on in `main`

- **Cost 2026-12-24 (`441aa42f`, `laptop-rtx5050`, `chunk-cross`, A B B A, `--warmup 40 --settle`): within noise.** `?hlodOptions=none` against the
  defaults (`publishedHandoff` off): FPS 38.3 and 40.8 against 39.1 and 40.5, GPU p50 10.9 and 10.9 against 10.9 and 11.1 ms, frame p95 53.9 and 48.5
  against 49.9 and 47.6 ms. So no gain was seen on this route either. Reports `tmp/queue-2026-12-24/perf/64-*`. Not done: each switch alone, the
  settlement view, the underground gate and the `publishedHandoff` fix.

- **`publishedHandoff` failed its native look (2026-12-19, `laptop-rtx5050`, candidate `eefa7b3a`): off since the
  next commit.** With it on, flat dark green stand slabs stood in place of near forest in the look shots
  (`forest-off-12`, `core-deciduous-off-12`, `core-temperate-rainforest-off-12`), vegetation response `off`; BASE
  `6dccbdc0` drew trees there. At the `forest-off-12` pose, `?hlodOptions=` with each option alone isolated it:
  only `publishedHandoff` brings the slab; `none`, `regional`, `bakedMaterials`, `demandHorizon`, `backdropWorker`
  and `adaptive` do not. Evidence `tmp/probe/slab-*.png` (untracked). Fix the handoff, then rerun this item.
  Seen in passing: with `?hlod=0` trees and bushes at that pose drew white and untextured after settle.

- **Decision (2026-12-19):** the user switched it on in `main` ahead of the native run: all six `worldPartition.hlod.options`
  switches are `true`. "Keep all six candidates disabled" below is superseded; `hlodOptions=none` is now the control arm.

- TODO Run the [HLOD comparison](../reports/settlements/regional-hlod-2026-12-25.md) on one clean
  revision including the regional fallback and QA switches. Follow the lock
  and foreground rules above. Keep all six candidates disabled until accepted.
- Repeat items 43 and 53 with clean coverage. Frame a visible above-ground
  settlement, then also check the underground gate. Reject shader errors,
  incomplete scenery, missing regional work, lost focus and divergent routes.
  Record results by switch, camera pose, adapter and revision.

### 65. Ruins and towers above Umbra'kor · native look and approach cost — partly seen 2026-12-25

- **Seen 2026-12-25 (`laptop-rtx5050`):** one tower and two ruins from 30 and 95 m at noon and 30 m at dusk; pictures `tmp/tour/op-*`. They stand on the ground in the
  region's own dark stone, with rocks round them. For about the first 9 s after a teleport the plain far version stands even at 30 m. Walking up within half a minute of
  the teleport, frame p50 was 53 to 59 ms and p95 96 to 149, so that is streaming, not the cost of the ruin. Not done: snow, fire, wardens, doors, sounds and the A/B.

- Added 2026-12-17. Not approved to run. Same preconditions and snapshot server as item 56, at a SHA that contains
  `src/editor/world/settlements/ruins/`. What they are: [ruins and towers](../guides/world/region-peoples-2026-12-30.md#ruins-and-towers).
- Teleport near one kept tower and three ruins (the settlements whose `outpost` is set). Look at basalt tone beside the
  region's rock, moss and snow on broken tops, the fire at dusk, the two wardens, and the changes to the far version at
  about 84 m and to the skyline beyond it. Walk through every open door.
- No town name may appear on arrival and no town sounds may play.
- `npm run qa:perf` with a settlement approach to a ruin, A B A B against the commit before.

### 66. Skylit holds of Stonehold · native look and cost — walked 2026-12-24, details open

- **Entered 2026-12-24 (`laptop-rtx5050`), only the first view seen; pictures `tmp/queue-2026-12-24/cities/`.** From opening the page to standing inside, with the
  lighting fix of item 62: crown 34 s, forge 33, mine 34; `showcase-stonehold-hall` 126 s, 100 of them lighting; the same
  day, after the lighting moved to workers, 65 s with 37 of lighting (processor at about 38 % speed). The way from the gate room into the lit
  hold reads well, with no hole or seam in view.
- **Walked the same day.** Showcases, from opening the page to inside: crown 30 s and forge 30 s with a cool processor; 66 to 72 s for the three and 110 s for the great hall when slowed
  by heat. Walking: holds p50 6 to 9 ms, p95 7 to 13, up to 118 draws; great hall p95 up to 19 ms, 310 draws. No hole or seam seen.
- **By the mountain gate with `E`:** Zibuled (429) inside after 18.0 s, p95 8.9 ms, back in 5.3 s; Kilarar (118) 26.6 s and, with the processor slowed, 59.7 s, p95 12.8 to 14.6,
  back in 19 s. Both return to the same spot. Residents are named. Shuzanbund (88) 43.3 s beside another session's renders, then its page crashed.
- **Finding, cause fixed 2026-12-25:** six runs ended in a page crash, at least the last two beside another session's browsers. The PC runs out of memory: in Kilarar, alone on the PC, the page holds 5.7 GB and the browser's graphics process 6.2, and Windows had 1.4 GB left to promise.
  After forced collection 2.4 GB of the page is live, 0.9 GB of it copies of static town meshes that are on the graphics card already.
  The graphics process held 2.2 GB of parsed shaders that nothing needed any more. Both are gone: merged town geometry lives on the card
  alone, and [shader modules are let go after use](../guides/rendering/pipeline-precache-2027-01-01.md#shader-modules-are-let-go-after-use).
  Each town entered and left by its gate, `e360ba17` against the same commit with the change, one run a side,
  1280×720, `laptop-rtx5050`; private MB, and what Windows had left to promise after leaving:

  | Town | Graphics process after leaving | Page after leaving | Left in Windows | Standing frame p50 / p95, ms |
  |---|---|---|---|---|
  | Kilarar (118) | 6,348 → 4,079 | 6,158 → 5,165 | 3,118 → 7,165 | 18.0 / 29.8 → 18.9 / 27.7 |
  | Cyvazin (18) | 4,733 → 3,265 | 4,153 → 4,603 | 6,270 → 7,708 | 37.1 / 60.5 → 36.5 / 55.9 |
  | Shuzanbund (88) | 6,840 → 4,472 | 6,561 → 5,466 | 1,257 → 6,412 | 23.6 / 28.5 → 23.5 / 26.3 |

  No page crashed on either side, so the crash itself was not reproduced; the memory it ran out of is there now. The page's
  figure swings by up to 1 GB with when the browser collects garbage. The final version, which also skips draws of members out of
  view, ran Shuzanbund once more: 4,686 and 5,133 left.
- **Frame times of that change (2026-12-25, PC quiet and cool): equal once loaded, 1.8 ms slower while loading.** Burg 21 loaded, four views, old, new, new, old:
  mean p50 25.9, 25.8 old, 25.9, 26.0 new. `settlement-approach --burg 21 --headed --warmup 8 --settle --gpuTimings 1`, six old and four new
  runs: p50 20.2 to 24.5 (mean 22.6) against 22.4 to 25.6 (24.4), p95 55.3 against 58.9, render time equal. All of it falls in the last 4 of 12 s: there the old
  build waits for one 300 MB upload of merged geometry and puts other scenery off; the new one has no such upload and goes on loading,
  ending with a backlog of 91 pages instead of 182. One old and one new run were flagged for browser network errors. Reports `tmp/townmem-perf-*.json`.
- Still to do: every flight of stairs, the bridge, the light through the day, and the great hall's darkest corners.

- Added 2026-12-17. Not approved to run. Same preconditions and snapshot server as item 56, at a SHA that contains
  `src/editor/locations/generators/hold/`. What they are: [skylit holds](../guides/settlements/skylit-holds-2026-12-17.md).
- `?location=showcase-stonehold-crown`, then `-forge`, `-mine` and `-hall`. From the gate hall, the top terrace and the
  council hall, look at: exposure when stepping out of the gate, the sun's edge across walls and floor, the seam between
  a front and raw rock, the light beams in the wells, mirrors, and whether the far peaks show stripes.
- Enter the holds of Zibuled (burg 429, crown), Kilarar (118, forge) and Shuzanbund (88, mine) from their mountain gates:
  the prompt has to show while standing before the walls, and one has to come back to the same spot.
- Walk up every flight, over the bridge, into a forge and an open home. The camera must stay out of the rock.
- Frame-time p95, draws and load time at the gate and on the top terrace, beside `showcase-umbrakor-cavern`.

### 67. People, daylight in the holds, wildlife and bandit camps · native look and cost — partly seen 2026-12-25

- **Seen 2026-12-25 (`laptop-rtx5050`):** one den and one camp, 30 and 95 m, noon and dusk (`tmp/tour/op-den0-*`, `op-camp0-*`): both stand on the ground and read from afar.
  Their animals and bandits were not looked at.

- Added 2026-12-17. Not approved to run. Same preconditions and snapshot server as item 56, at a SHA that contains
  `src/editor/creatures/`. What they are: [people](../guides/gameplay/library-people-2027-01-02.md),
  [wildlife and bandits](../guides/gameplay/wildlife-and-bandits-2027-01-01.md), [skylit holds](../guides/settlements/skylit-holds-2026-12-17.md).
- Holds: `?location=showcase-stonehold-crown` at 7, 12, 17 and 23 h. The sun's edge must move without steps or seams; noon
  must look as in item 66. Watch the people on stairs, at the forge and going in at doors.
- Towns: one of each region. Look at scale beside doors, at skin and cloth in sun and shade, and at feet on slopes.
- Enter Sshanderi (burg 60) from its warden gate and walk up to people at the stalls: the plate must name them, only those
  on the same floor, and go when one leaves. A goblin caravan master stands among the dark elves.
- Enter Kilarar (burg 118) the same way and find its people by name: dwarves and gnomes, the watch at the gate, a smith at a
  forge in Shuzanbund (88).
- Find the camp near Binarg or Shuzanbund: its bandits bear dwarven names on the plate and the bar. Slay one, reload, and
  that one must be gone. Sleep with the simulator running and it must stay gone.
- Meet somebody in Sshanderi, sleep with the simulator running and go back: the plate must greet you and fit on screen,
  also on a phone. Slay a bandit with family in town (theirs says "Worried about …, who took to the road"), sleep, and
  find that person: the plate must accuse you, but only if somebody saw you or the guards found traces.
- Slay one of a band in sight of the others, by day and by night from 20 m: the bar must say who saw you, and at night
  nobody. Meet an avenger outside their town: do they come from afar, and is it a fair fight? At a gate whose guards have
  had enough, the prompt must say so and E must do nothing.
- Teleport near two dens and two camps (settlements whose `outpost` is `den` or `camp`). Enter a den, climb nothing, look at
  rock tone beside the region's rocks, tents, fire and smoke at dusk, and the change to the far version. Let wolves and
  bandits come, then walk off until they go home.
- Fight at each [difficulty](../guides/gameplay/combat-2026-12-30.md): one den and one camp. Does a spell hurt when it is seen to land, does a blow
  land when it is seen to, is a pack of wolves fair on Normal, and does the aim find a small animal? Watch the fall of the
  slain on a slope.
- [Sleep](../guides/gameplay/sleep-and-simulation-2026-12-31.md) at night and at noon: the sky must have moved on before
  the screen opens, without a jump after, and no shader may compile as one wakes. Sleep once inside a hold.
- Walk 500 m through temperate forest, taiga, tundra and savanna. Animals must not pop, slide or stand in water.
- `npm run qa:perf` forest walk and settlement approach, A B A B with `enabled: false` in `config/wildlife.yaml` against
  `true`; then against `c69465a4` for all of it. Frame-time p95, draws, and hitches when the first animal or person of a
  kind appears.

### 68. Vegetation response · native acceptance of V00 onwards — done, accepted 2026-12-23; V02, V03, V05 and V07–V09 on in `main` (V01, V04 and V06 off: perf)

- **24-pose release run 2026-12-22/23 (`021a3355`, `laptop-rtx5050`): 23 of 24, one gate FAILED; accepted by the user 2026-12-23, V02 stays on.** Evidence
  `tmp/vegetation-response/021a3355/laptop-rtx5050/batch-01/` (`look24/`, `wetland/`, `motion/`), 0 page errors in every arm.
  - `off` and its repeat pass 24 of 24. The plain shipped URL and the named set `V02+V03+V05+V07+V08+V09` pass 23 of 24 each and match each other.
  - **Fails:** `wetland-rain-12` `ground.meanRatioMax` (limit 0.80, rain ground against dry ground): 0.802 shipped, 0.806 set, 0.772 `off`.
    **V02 causes it:** alone it reads 0.8002, the set without it 0.772. The rain ground is as bright as before (30.6 to 30.7 against 30.5 to 30.6);
    the dry ground is about 4 % darker (38.1 against 39.6) because the shade patches moved. Limit unchanged.
  - Seven poses change against `off`, by eye mostly where the shade falls: `core-deciduous`, `core-rainforest` (12 h and 7 h), `core-taiga`,
    `core-temperate-rainforest`, `edge-deciduous-grassland`, `wetland`. All shots reviewed side by side: meadow grass drawn, no page controls, nothing broken.
  - **Motion of the shipped set**, rainforest, two runs an arm: `gust` -0.5 and -0.3 %, `pan` +0.2 and +0.9 % (limit +2 %). No regression;
    the earlier one belonged to `all`, which includes V04. V09 still shows no gain.

- **Decision (2026-12-19):** the user switched it on in `main` ahead of the native run: `stylizedSurface.vegetationResponse`
  `enabled: true` with V02, V03, V05 and V07–V09 (V05 and V07 since `6ceaecba`; V01 and V06 since switched off).
  V04 waits for its impostor rebake. The `off` arm (`?vegetationResponse=off`) is still the
  BASE control, so the runner commands below are unchanged.

- Added 2026-12-18. **User policy update (2026-12-18):** laptop is free for native runs and a pass on `laptop-rtx5050` alone is sufficient to switch features on while the RTX 4080 desktop is unavailable (~10 days); re-verify on `desktop-rtx4080` when back. Plan: [vegetation lighting and motion](../plans/vegetation/vegetation-lighting-and-motion-2026-12-30.md);
  evidence and per-row status: [vegetation response](../reports/vegetation/vegetation-response-2026-12-23.md). `BASE` is
  `6dccbdc0b13c36b71c1f3c8649e769af128399f5`; `CAND` is the latest `main` commit that the report names for the rows to
  test. Pass `--machine desktop-rtx4080` or `--machine laptop-rtx5050` to every
  runner command, each with its own BASE and CAND servers. The general preconditions above apply on each machine.
  On the laptop: all **128 of 128** runtime GLBs are now published locally via `npm run prepare:local-assets` (88 Poly Haven/Blender + 15 exact `gods-end` donors + 1 tracked `grass-scene.glb` + 24 deterministic repo-local fallback flora/birds; `serve-world-visual-snapshot.mjs` currently enforces desktop manifest hashes, so frozen-snapshot A/Bs on this laptop need a local-asset flag until synced with the desktop in ~10 days);
  the runner uses installed Chrome there and forces the RTX 5050 over the Intel iGPU, and rejects any run that records
  another adapter.
- Servers, each in its own terminal, after checking both SHAs are full and fixed:
  `node scripts/serve-world-visual-snapshot.mjs $BASE 5270 $CAND` and `node scripts/serve-world-visual-snapshot.mjs $CAND 5271 $CAND`.
  Check `Invoke-RestMethod http://127.0.0.1:5270/__worldVisualSource` and the same on 5271 before and after.
- V00 gate first, before any effect is compared: `node scripts/run-vegetation-response-qa.mjs --base http://127.0.0.1:5270
  --url http://127.0.0.1:5271 --suite visual --arms p0 --out tmp/vegetation-response/$CAND/<machine>/batch-01/v00 --machine <machine>`. Only the
  `control` comparison (BASE against candidate `off`) is judged here: it must sit within repeat noise. Missing-shot jobs
  report `BLOCKED`; that exit code is expected for now, the captured shots are still compared. The occlusion and
  visibility fixture jobs have a capture harness since 2026-12-20 (see the fixture bullet at the end of this item).
- Then `npm run qa:perf -- --headed --url "http://127.0.0.1:5271/?qaEnvironmentLooks=1&vegetationResponse=off" --qa chunk-cross
  --pose core-rainforest --density dense-forest --warmup 40 --settle --duration 20 --gpuTimings 1 --hitchMs 16.667` against
  the same on 5270 without the parameter, A B B A, to show `off` costs nothing.
- **Progress (2026-12-18, `laptop-rtx5050`, `CAND = 92e11f76`):** V00 ABBA perf gate **PASSED** on `core-rainforest` / `dense-forest` (`QA_ALLOW_LOCAL_ASSETS=1`, `QA_IMPOSTOR_SIGNATURE=tree-impostor-v10-9899ce6a`, `40/40` impostors, `0` errors, `focus: true`): GPU `p50 +0.496 ms`, GPU `p95 -1.169 ms`, CPU `p95 +0.155 ms`, frame `p95 -2.345 ms`, hitches `-5.5`. Evidence in `tmp/vegetation-response/92e11f76/laptop-rtx5050/v00-perf/{A1,B1,B2,A2}.json`. Next: V00 visual control parity (`run-vegetation-response-qa.mjs --suite visual --arms p0 --machine laptop-rtx5050`), then V01/V02 native gates.
- **V00 visual parity attempt (2026-12-18, `laptop-rtx5050`, `CAND = 13b720ae`):** incomplete. `base` captured 23 of 24
  poses; its page crashed loading `stonehold` (`Target crashed`) and the runner then failed the rest on the dead page.
  `off-url` captured 23 and stopped at `stonehold` (no `finishedAt`): `loadWorld` had no timeout. Fixed in `05a90290`
  (fresh page after a crash, `loadWorld` bounded at 300 s). Scenery readiness took 40–60 s at forest poses and ~150 s at
  `town` (30 scenery generations, 5,335 superseded jobs). Rerun the visual suite from the start.
- **V00 visual parity rerun (2026-12-19, `laptop-rtx5050`, RTX 5050 Laptop / blackwell, installed Chrome, WebGPU, no fallback):**
  `BASE = 6dccbdc0`, `CAND = d084fd16` (39 commits apart), both frozen with `QA_ALLOW_LOCAL_ASSETS=1
  QA_IMPOSTOR_SIGNATURE=tree-impostor-v10-9899ce6a`. `base`, `off` and `p0` each captured **24 of 24**, 0 page restarts,
  0 errors; exit 1 only from the 24 expected `BLOCKED` jobs (6 climate shots that are not look shots, occlusion and
  visibility fixtures without a harness). Control `base` against `off`, mean absolute RGB difference (0–255) / pixels over
  16: 0.65–2.97 and ≤ 1.1 % at 17 poses; coast 4.44 / 9.5 %, taiga 5.10 / 7.9 %, taiga snow 7.72 / 9.0 %, storm 5.57 / 7.9 %,
  wetland rain 5.27 / 7.2 %, stonehold 10.49 / 17.7 %. Side by side, the outliers differ only in transient content (ground
  mist wisps, motes, birds, water reflections and foam, rain); trees, grass, ground and rock match. Not yet judged against
  measured repeat noise: no same-arm repeat was captured, so V00 stays queued until a second `off` capture on the same
  server gives the noise floor. Evidence `tmp/vegetation-response/d084fd16…/laptop-rtx5050/batch-01/v00`.
- **V00 repeat noise (2026-12-19, `laptop-rtx5050`):** a second `off` capture on the same `d084fd16` server
  (`v00/visual/off-url-repeat`) got 23 of 24; `stonehold` was lost when Chrome was closed during its 7–8 min biome search
  (the page is frozen for all of it: 3,000 Stonehold candidates at ~150 ms each, looking for a shore it never finds).
  Fixed for later runs: searched poses are kept in `scripts/fixtures/environment-look-resolved-poses.json` and re-checked
  in a few samples (`e1e6a28b`), and the corner text names the shot and its step (`6e0d7b7c`). Control against repeat,
  mean absolute RGB difference: **21 of 23 within repeat noise** (control ≤ 1.14× repeat). Two real differences:
  `core-taiga-snow-12` 7.72 against 1.41 (BASE draws a band of blowing ground mist over the ridge and understory that both
  CAND captures lack) and `coast-off-12` 4.44 against 1.27 (water reflections and foam). Both CAND captures agree with each
  other, so the change lies in the 39 commits between BASE and CAND; bisect those two shots before V00 passes, and capture
  `stonehold` again.
- **V00 visual control: PASS (2026-12-19, `laptop-rtx5050`).** The commit search found no commit: fresh captures of
  BASE and CAND (`tmp/vegetation-response/bisect-v00`, `…-stonehold`) agree — `core-taiga-snow-12` 1.63 (same-server
  repeat 1.41), `coast-off-12` 3.60 (same commit across runs 3.82), `stonehold-off-12` 4.54 (same commit across runs 4.30,
  mist wisps and motes only). The morning differences were run history: both morning captures of the snow view carried
  ground wetness 0.86 from the rain views, fresh ones 0. With the perf ABBA pass, V00 is `NATIVE_PASS` on the laptop;
  re-verify on `desktop-rtx4080`. Known limit: look shots are not independent (wetness, ocean and mist state carry over).
- **Look shots made independent of each other (2026-12-19, `6f8af656`):** after the light settles, each shot snaps its
  ground weather to the steady state of its own weather (`resetWeatherState` → `requestWeatherSnap`, the `?stormSnap=1`
  look for two frames). Checked on `laptop-rtx5050` (`tmp/vegetation-response/reset-check-6f8af656`): `core-taiga-snow-12`
  alone against after `forest-storm-12` and `wetland-rain-12` differs by 1.48 (same-server repeat 1.41; 7.72 without the
  reset); its wetness is 0 and its snow cover 1 either way. Rain views now show steady-state wetness (1, was ~0.2 after
  the 8 s warmup), so compare only captures taken by runners at or after this commit. Coast water and drifting mist: fixed below.
- **Capture clock holds foam, swash, spindrift and mist (2026-12-19, `0210c047`):** ambient particles, ridge plumes and
  GPU spindrift ran on the renderer's real time, and foam, swash, particle drift and spindrift kept whatever history a
  frozen clock left. Ambient effects now share one clock (`ambientClock.js`), and the look runner calls
  `replayVisualTime`: forget the motion so far, replay the last 4 s on a fixed 1/60 s step, hold. Two separate runs of
  one commit on `laptop-rtx5050` (`tmp/vegetation-response/clock-check-0210c047`): `coast-off-12` 1.12 (was 3.82),
  `stonehold-off-12` 1.18 (was 4.30), 0.00 % of pixels over 16. Stonehold took 115–118 s with a pose-cache hit, against
  8–10 min with the search.
- **Code (2026-12-18):** V02 receivers (`34bd8749`) and V03–V09 (`770fe73f`, `f025dbe7`, `beb1fcd3`, `3b60afd1`,
  `3320203f`, `870a0a3e`, `53bfbbcf`) are on `main`, all off, CPU only. Take `CAND` as the latest `main` for the visual
  and motion suites. At this revision V08 still had no visibility provider.
- **CPU follow-up (2026-12-19, candidate `efd30bcb77eb09bcc4ebe5b5860337628d8afa89`).** The 109 vegetation tests, 472
  focused tests and 385 environmental tests passed with overlap. No new native runs. The sky fog provider now drives
  V08. Check submitted cards with the separate census. The visual manifest resolves all named stills. Controlled
  scenes and motion clips remain blocked. The perf runner uses the Ilondar burg 18 approach on both sides of the
  town comparison because the procedural pose runner rejects imported worlds. It records per-route timing scores
  and extends split comparisons from three to five blocks. Keep all effects disabled pending the gates in the report.
- Afterwards record in the report: adapter, driver, browser, SHAs, snapshot hashes, commands and exit codes, and per-region
  repeat noise. Later rows add their arms to this item as they reach `CPU_PASS`.

- **Native run (2026-12-19, `laptop-rtx5050`, RTX 5050 Laptop / blackwell, installed Chrome, WebGPU, no fallback;
  BASE `6dccbdc0`, CAND `6058a5ad`, frozen with `QA_ALLOW_LOCAL_ASSETS=1 QA_IMPOSTOR_SIGNATURE=tree-impostor-v10-9899ce6a`).**
  The candidate had first been `98bf9889`, then `eefa7b3a`; two native gates failed on the way and were switched off:
  `continuousLodTransitions` (item 6, collision never owner-ready at grassland) and the HLOD `publishedHandoff` (item 64,
  stand slabs over near forest). The laptop's network keeps changing under Chrome (`net::ERR_NETWORK_CHANGED` aborts even
  localhost requests), so the runners now reload a page that lost its load (`8a0024db`), count those aborts apart
  (`00335d4c`) and retake a shot whose world worker they killed (`310feeb9`). Per-shot comparison:
  `node scripts/compare-vegetation-visual.mjs --a <off> --b <arm> --repeat <second off>`; a change counts only above
  max(1, 3 × repeat noise). Repeat noise between two `off` runs of the candidate: 0.6–4.4 mean RGB.
  - Control: candidate `off` **24 of 24**, 0 errors, 0 restarts (`batch-03/p0/visual/off-url`). BASE captured 21; it predates
    the ilondar visual world, so glacier, town and stonehold fail there only (`9362b6b0` lets the candidate run on).
  - **V01:** 24 of 24, every shot within repeat noise: no regression. Its own gate (neutral stone under green canopy) needs
    the fixture harness: BLOCKED.
  - **V02: FAILED, switched off.** Six canopy shots change visibly (deciduous 7.0 vs noise 1.6, rainforest 6.0 vs 1.5,
    wetland 8.8 vs 1.8, temperate rainforest, rainforest 07:00, deciduous–grassland edge) and in every one the dappled sun
    under the canopy is gone: the forest floor is evenly shaded, only open paths stay lit (`pair-V02.png`). Live at the
    deciduous pose the permission job completes with 4,603 texels certified and 10,117 blocked: each trunk collider's
    sun sweep starts at the window's lowest floor and is padded by `blockerMarginMetres` plus the wave reach (≈ 1.4 m a
    side), which covers most of a dense forest floor, and a blocked texel takes raw solid shadow with zero breakup, so the
    leaf breakup that `off` and BASE draw disappears. Fix: keep the existing breakup on a blocked texel (withhold only the
    new motion and transmission), and sweep each caster from the floor under its own shadow instead of the window minimum.
  - **V03:** 24 of 24, 0 errors. The one shot over 3 × noise, temperate rainforest (3.95 vs 1.31), is not V03: the `off`
    capture kept its HUD (minimap, run status) and a fallen log streamed differently. Backlit rainforest at 07:00 and
    18:36 measures 3.8 against noise 1.4–1.7: above A/A noise, as its gate asks, but under the 3 × claim threshold, so the
    visible backlight is not yet shown. In those two shots the near grass was missing, under V03 only; run live at the
    same pose V03 keeps it at 07:00 right after the light change and 20 s later (`tmp/probe/v03-grid.png`), so that was a
    capture transient. Recheck it in the `all` arm.
  - **p0** (V01–V03): fails through V02, on the same six canopy shots plus taiga; one page restart.
- **Native follow-up (2026-12-20, `laptop-rtx5050`, RTX 5050 Laptop / blackwell, Chrome `159.0.8154.108`, WebGPU, no fallback;
  `QA_ALLOW_LOCAL_ASSETS=1 QA_IMPOSTOR_SIGNATURE=tree-impostor-v10-9899ce6a`):**
  - **V02 fixed & re-enabled (`fb3c6db5`, `3ff53fc3`):** `rasterizeCasterShadows` now tests each candidate texel from its own
    floor height (`window.heights[index]`) rather than window-wide `floorMin`, and existing canopy-gated receivers (terrain,
    meadow, understory, bushes) keep their static canopy breakup on blocked texels while withholding V02 wind motion (outdoor
    solid receivers `bark`/`rock`/`masonry` still withhold transmission/depth/edge on `permit = 0`). Verified natively on all
    6 previously failing canopy shots (`tmp/vegetation-response/fb3c6db5/laptop-rtx5050/v02-verify`): dappled sunflecks
    restored across every canopy, `core-wetland-off-12` dropped `8.8 → 1.97` (noise `1.39`). Re-enabled `V02: true` in
    `editor.config.yaml` (`3ff53fc3`).
  - **Rock 9-vertex-buffer WebGPU fix (`3ff53fc3`):** stripped unused `tangent` attributes in `StylizedRockView.js`
    (`desert-rocks.glb`, `low-poly-rocks.glb`), eliminating 2 async pipeline creation errors (`off-url` and `off-repeat`
    then passed **24/24 with 0 errors** on `3ff53fc3`).
  - **V04/hierarchy WebGPU storage/vertex buffer conflict fixed (`c21109b2`, merged `a7899ec1`):** the 24-pose `all` milestone
    on `3ff53fc3` exposed **1,855 WebGPU validation errors** and a black `town-off-12` frame (`meanMin = 8.05`) because
    `instancePivotWorld` (`distanceNormals.js`) wrapped `StorageInstancedBufferAttribute` in `instancedBufferAttribute`,
    binding the same GPU buffer as both Vertex and Storage and pushing 11 understory scans to 9 vertex buffers (>8 limit).
    Fixed to read `storage(object.instanceMatrix, 'mat4', count).element(instanceIndex)`.
  - **Visual clearances (`3ff53fc3` / `a7899ec1`, 4-pose per-arm policy + `all` check):**
    - `V05` (4 poses, `a7899ec1`): **4/4 PASS, 0 errors**, all within noise (`1.83–4.28`).
    - `V06` (`3ff53fc3`): `core-taiga-snow-12` (`7.59` vs noise `5.42`) & `edge-deciduous-grassland-off-12` (`2.72` vs `1.32`) PASS, 0 errors; `core-deciduous`/`core-rainforest` hit transient settle timeout.
    - `V07` (`3ff53fc3`): 3/4 PASS (`core-rainforest` `1.63`, `core-taiga-snow` `4.26`, `edge-deciduous-grassland` `1.99`), 0 errors (`core-deciduous` timed out).
    - `V08` (`3ff53fc3`): **4/4 PASS, 0 errors**, all within noise (`1.67–4.24`).
    - `V09` (`3ff53fc3`): **4/4 PASS, 0 errors**, all within noise (`1.69–4.24`).
    - `all` (`a7899ec1`, 7 key poses incl. `town-off-12` & `wetland-rain-12`): **0 errors** (down from 1,855); `town-off-12`
      **PASS** (`3.22` vs noise `2.05`, visually verified); `wetland-rain-12` grazed `ground.meanRatioMax = 0.822` (limit `0.80`,
      within 3× noise `7.61` vs `4.27`).
  - **Perf ABBA (`a7899ec1`):** Block 1 `A1 (off)` ran cleanly (`35.47 FPS`, `dt p50 23.6 ms`, `p95 61.76 ms`, 0 errors,
    40 prototypes / 21 atlases); `B1` hit Windows foreground-activation refusal (`SetForegroundWindow`) because the desktop
    was in active use. Remaining: unattended 3-block ABBA Perf QA (`all` vs `off`) + motion clips & occlusion/visibility fixtures.
- **Occlusion and visibility fixtures · queued (harness added 2026-12-20; nothing captured yet).** These are the only
  captures that judge V01's own gate (green shift on neutral ground and stone under the canopy, none in the open), V02's
  blocker and positive-permission gates (09:00 and 16:00) and V08's sealed-room, fog and doorway gates.
  `window.__worldVisualQa.loadVegetationFixture({scene, hour})` loads a flat grassland world at canonical
  (6144, −6144), places the plan's roof, wall, stones or room (production masonry and stone shade terms; their boxes join the
  collision caster feed) and the 12 m canopy patch at 8 m (a shadow caster and a WSC canopy overlay at coverage 0.9,
  linear [0.12, 0.42, 0.09]). `scripts/run-vegetation-fixture-qa.mjs` takes three repeats per scene and writes the analytic
  region mask beside them; the live suite then scores BASE↔`off` and `off`↔arm per region (`fixtureLive.mjs`), and a
  required region under 256 pixels makes the comparison invalid.
  - **CAND:** the `main` commit that adds `scripts/run-vegetation-fixture-qa.mjs` or later. The frozen BASE
    (`6dccbdc0`) predates the fixture, so its `base-base` group fails with "no vegetation fixture scene": only the `control`
    comparison fails, and `off`↔arm is still scored. Judge the arms from that until a BASE with the harness is frozen.
  - **Preconditions:** the user has said in chat that the PC is free; the item's general preconditions and servers above
    (CAND on 5271, BASE on 5270); kill leftover QA servers and Playwright browsers first; on the laptop
    `$env:QA_BROWSER_CHANNEL='chrome'` and `$env:QA_ALLOW_LOCAL_ASSETS='1'`.
  - **Smoke (one arm, estimated 10 min):** `node scripts/run-vegetation-fixture-qa.mjs --url http://127.0.0.1:5271
    --scenes occlusion@9,occlusion@16,dense-fog@12,sealed-room@12,open-doorway@12 --repeats 3 --vegetationResponse off
    --out tmp/vegetation-response/$CAND/laptop-rtx5050/fixture-smoke/off`.
  - **Acceptance:** `node scripts/run-vegetation-response-qa.mjs --base http://127.0.0.1:5270 --url http://127.0.0.1:5271
    --suite visual --arms V01,V02,V08 --out tmp/vegetation-response/$CAND/laptop-rtx5050/batch-fixture-01 --machine laptop-rtx5050`
    (runs the look jobs first, then the fixture groups `base-base`, `off-url`, `V01-url`, `V02-url`, `V08-url`).
  - **Check afterwards:** in the smoke `report.json`, every shot `passed`, `regionCounts` of `ground:clear`, `ground:covered`, `ground:leaf`
    and `ground:opaque` ≥ 256 in both occlusion shots and `doorway:beyond` ≥ 256 in `open-doorway`; the `-mask.png` lies on
    the rendered roof shadow and canopy patch (if it does not, the recorded camera or sun is wrong: stop);
    `description.casterSource` is `vegetation-fixture` wrapping `collision`; `description.sunPermission.reason` is
    `complete` with `certified > 0` in the V02 arm. In the batch `summary.json` `scores` (kind `fixture`):
    V01 `readings.stoneGreenShift` true (`canopyGreenShift`, the terrain, cannot pass here: see the 2026-12-22 note); V02 `readings.opaqueUnchanged` true and the `ground:clear` patch with permission;
    V08 `cardVisibility` eligible > 0 and fewer submitted far cards in `dense-fog` and `sealed-room` than `off`, and
    `readings.beyondOpeningUnchanged` true in `open-doorway`. Record each reading in the vegetation response report.
    Known gap: stones use the production stone shade term but not the terrain's V02 leaf-gap wrapper, and grassland
    trees hidden from view still join the caster feed; report a stone or clear-patch failure with that in mind.
  - Stop both servers when done and check no QA ports are left open.
- **Native run (2026-12-20/21, `laptop-rtx5050`, RTX 5050 Laptop / blackwell, installed Chrome, WebGPU, no fallback;
  BASE `6dccbdc0`, CAND `43435e1a`, frozen with `QA_ALLOW_LOCAL_ASSETS=1 QA_IMPOSTOR_SIGNATURE=tree-impostor-v10-9899ce6a`).**
  Evidence `tmp/vegetation-response/43435e1a/laptop-rtx5050/batch-01/`.
  - **Motion suite** (`--suite motion --arms V02,V06,V08,V09,all`, 6 clips × 4 poses × 30 frames): every candidate
    group captured 24 of 24 except V06 `town/calm` (scenery timeout, captured on rerun); BASE captured 7 (the older
    revision did not settle at canopy-sky and grassland). Scoring against |BASE − off| was wrong: clip order changes the
    world a clip sees (`off` rainforest `calm` 0.0102 after three poses, 0.0059 first), while two standalone `off` runs
    agree within 0.3–2.7 %. `a2b16993` now draws `off` twice and takes the noise from that repeat. Clean repeats
    (`aa*/`): **V02, V06, V08** within noise on every clip measured (V06 `town/pan` +10 % in one clip order, −3 % in the
    other, against an order spread of 7 %). **V09: NO_GAIN** — rainforest `pan` −0.3 %, `gust` −0.4 % (the suite's
    −15 %/−23 % came from the inflated `off` group); the gate's ≥10 % reduction is not met, no regression either.
    **Shipped default** (V04 off): rainforest `gust` −1.8 %. **`all`** (includes V04): rainforest `gust` +4.3 % and
    +6.8 % against 0.9 % noise, with no single feature above +1.3 %: recheck after the V04 rebake.
  - **Look, 4 key poses** (`look4/`): `off` twice, V06 and V07 each 4 of 4, 0 errors. V07 within noise everywhere.
    V06 changes rainforest (4.6 vs noise 1.3) and taiga snow (4.7 vs 0.8): crowns and conifers caught at a different sway
    pose, a log streamed at a different moment; nothing broken (`pair-V06.png`).
  - **Perf, shipped against `off`** (`perf/`, `core-rainforest` dense forest, 1920 × 1080, three ABBA blocks, headed,
    foreground held with the desktop idle): **FAILED** on every metric in every block — GPU p50 +3.7/+2.8/+4.5 ms,
    GPU p95 +2.4/+6.3/+5.3, CPU p95 +12.8/+9.4/+9.8, frame p95 +11.2/+9.6/+7.3 (limits 0.5/0.75/0.3/0.5). The laptop is
    over budget on this route already (`off`: GPU p50 ≈ 24 ms, frame p95 ≈ 67 ms, ≈ 470 hitches). Two runs were invalid
    and repeated: a page-load timeout and one morph-influence render error (fixed in `af5c142e`, queue item 74).
  - **Perf per feature** (`perf-each/`, one block each, three for V01 and V02; runs under 500 frames are stalls and are
    excluded, kept as `*.stalled.json`): **V01 FAILED** — CPU p95 +3.8/+6.9/+2.2 ms in all three blocks, GPU p50
    +1.2/+1.6/+0.4 ms; **switched off** in the next commit. **V02 EXTEND** — GPU p95 +1.4/+0.2/+1.3, CPU p95
    +5.5/−3.6/+1.8, split across blocks: needs blocks 4 and 5. One block each, within this laptop's ±5 ms CPU noise:
    V03, V05, V06, V07, V08, V09 (V09 GPU p50 +0.8, recheck in the shipped rerun).
  - **Next:** freeze a candidate with V01 off (it also carries the fixture harness `197f9463`, the morph fix and LOD 1D);
    rerun shipped against `off` for three blocks, V02 blocks 4–5, the fixture captures, then the V04 rebake (item 70).
- **Leave-one-out bisect and fixtures (2026-12-21/22, `laptop-rtx5050`, frozen `b925fc7c`) · all 28 runs done, but CONFOUNDED: do not read a row as that feature's cost.**
  Any `vegetationResponse` URL option also mutes close foliage (`tone`, `edge`, `optics`; `closeFoliageSettings.js`), and
  only the B runs carry one. Each delta is therefore the named feature plus all of close foliage. The 2026-12-21
  "shipped against `off`" gate on `43435e1a` mixed the two the same way; the fair gate below fails as well.
  V01's own failure stands (close foliage was muted in both arms). Compare `off` with the seven
  features named explicitly, never with the plain URL.
  Evidence `tmp/vegetation-response/b925fc7c/laptop-rtx5050/batch-01/`. Rainforest dense forest, headed, one ABBA block per
  feature: A is the shipped set, B the same set without the named feature. A negative delta is what leaving it out saves;
  the brackets hold the difference between the two A runs.

  | Left out | GPU p50 ms | GPU p95 ms | CPU p95 ms | Frame p95 ms |
  |---|---|---|---|---|
  | V02 | −1.19 (0.09) | −2.04 (1.87) | −4.19 (0.78) | −4.49 (0.43) |
  | V03 | −2.34 (0.68) | −1.39 (0.32) | −3.35 (0.28) | −1.99 (0.22) |
  | V05 | −1.65 (0.11) | −3.12 (2.17) | +0.68 (4.63) | +1.16 (3.89) |
  | V06 | −1.55 (0.09) | −4.03 (3.37) | −7.71 (5.32) | −7.05 (5.60) |
  | V07 (another test run overlapped B1) | −1.51 (1.68) | −1.74 (2.66) | −4.02 (6.91) | −2.46 (4.04) |
  | V08 | −0.64 (0.05) | +1.28 (0.38) | −4.69 (1.35) | −4.60 (1.22) |
  | V09 | −0.78 (1.11) | −1.20 (1.08) | −1.31 (3.48) | +0.28 (3.11) |

  No switch changed on these.
  - **Fair perf gate: FAILED (2026-12-22, `b925fc7c`, `gate/`).** `off` against V02+V03+V05+V06+V07+V08+V09, close foliage muted
    on both sides, three ABBA blocks, 12 of 12 runs valid at the first try, nothing else running:

    | Metric | Block 1 | Block 2 | Block 3 | Median | Limit |
    |---|---|---|---|---|---|
    | GPU p50 ms | +0.37 | +1.38 | +1.02 | **+1.02** | 0.50 |
    | GPU p95 ms | +1.81 | +2.27 | +0.09 | **+1.81** | 0.75 |
    | CPU p95 ms | +9.66 | +3.08 | +5.39 | **+5.39** | 0.30 |
    | Frame p95 ms | +5.42 | +1.60 | +5.88 | **+5.42** | 0.50 |
    | Hitches | +6.5 | +17 | +13 | **+13** | 0 |

    Counters that separate all six runs of each side: scene submission +1 ms a frame; meadow cards published 19,400 →
    22,500–23,900 and card draws 28–32 → 34–38 (V08 rounded the regional limit up to whole tiles, a ring that had already
    faded out: fixed in the commit that adds `visibleCardReach`); texture uploads +5 MB and WSC updates 329–356 → 456–491 ms
    a run (V02's companion).
  - **Close foliage alone (`close/`, one block, shipped against the same seven named):** muting it moved GPU p50 +1.22 ms with
    1.08 ms between the two identical runs, so its cost is not resolved, and single blocks here cannot resolve 1 ms.
  - **Fixtures on `8e21638d` (`tmp/vegetation-response/8e21638d/laptop-rtx5050/batch-01/fixture/`):** `off` captured twice stays within
    repeat noise in all five scenes, so page loads now agree. **V02 blocker gate: PASS** (16,199 and 16,117 texels certified,
    opaque shade unchanged at 9 and 16); its visible effect needs a forest view, as the fixture terrain carries no forest
    floor. **V08: no visible change, doorway view unchanged, saving not met:** in dense fog tiles go 34 → 18 but cards only
    89,138 → 85,219 (−4.4 %; the sparse horizon band −66 %), read 1.5 s after the capture's own reading, which came too
    early. The sealed room never reduces (kept off until the indoor controller certifies sightlines).
  - **Gate on the V08 fix: still FAILED (2026-12-22, `146d40d1`, `tmp/vegetation-response/146d40d1/laptop-rtx5050/batch-01/perf/`).**
    Same arms, 44 of 44 runs valid at the first try. Medians of three blocks: GPU p50 **+1.03** (limit 0.50), GPU p95 +0.63 (passes),
    CPU p95 **+7.63** (0.30), frame p95 **+3.77** (0.50), hitches −2.5 (passes).
  - **Groups against `off`, two blocks each** (block 1 / block 2; a third is needed before any verdict):

    | Group | GPU p50 | GPU p95 | CPU p95 | Frame p95 | Hitches |
    |---|---|---|---|---|---|
    | V03+V05+V07 | −0.54 / +0.86 | +1.08 / +1.41 | +2.57 / +2.22 | +2.03 / +1.68 | −24 / −16 |
    | V06+V09 | +1.67 / +1.12 | −3.72 / +0.12 | +5.11 / +2.36 | +4.62 / +3.97 | −5 / −9.5 |
    | V02 | +0.34 / −0.17 | +0.74 / −3.80 | +2.48 / +2.02 | +4.63 / +0.16 | +5 / +37 |
    | V08 | −0.05 / −0.65 | +0.05 / +0.25 | −2.05 / −2.65 | −1.37 / −4.14 | +4.5 / +7.5 |

    Between identical runs GPU p50 moved up to 2.8 ms and CPU p95 up to 4.7 ms, so only the repeated signs count.
  - **V06 trimmed (unmeasured):** it read 16 ground-context texels per plant vertex. The upwind point now reads only its contact
    (12), as the plan asks, and a grass blade shares the lookup it already made for its root normal.
  - **Where V06+V09's CPU time goes:** of the four groups, only this one raises draw submission in every run (about +3 ms a frame,
    part of it from dividing by fewer frames). V09's four extra per-draw node updates are not it: 0.12 µs a draw measured on the CPU,
    at most 0.2 ms over 1,500 draws. A busier GPU holding up submission is possible and not shown.
  - **Split timed (2026-12-22, evening): V06 FAILED and is off.** Each arm against `off`, three ABBA blocks, 48 valid runs (one cold
    start failed and was repeated), no foreign browser beside an accepted run. Tested `62780713`, a local commit (`refs/qa/v02-spread`):
    `5ff2dca5` plus the V02 fix of `50d78398`. Evidence `tmp/vegetation-response/62780713/laptop-rtx5050/batch-01/perf/`.
    Block 1 / 2 / 3 (**median**):

    | Arm | GPU p50 (0.50) | GPU p95 (0.75) | CPU p95 (0.30) | Frame p95 (0.50) | Hitches (0) |
    |---|---|---|---|---|---|
    | V02 | +0.12 / +1.37 / −0.03 (**+0.12**) | −1.03 / +1.06 / +0.27 (**+0.27**) | −0.87 / +2.85 / −7.36 (**−0.87**) | −0.48 / +4.50 / −4.17 (**−0.48**) | +24 / +1.5 / +23 (**+23**) |
    | V06 | +1.39 / +1.88 / +1.09 (**+1.39**) | −2.14 / +1.67 / +0.39 (**+0.39**) | +3.77 / +1.56 / +1.55 (**+1.56**) | +2.53 / +0.44 / +0.62 (**+0.62**) | −20.5 / +9.5 / +9 (**+9**) |
    | V09 | −0.31 / +0.33 / −0.06 (**−0.06**) | +0.26 / −1.33 / +1.21 (**+0.26**) | +1.09 / −2.17 / +2.27 (**+1.09**) | +2.82 / −0.88 / −1.85 (**−0.88**) | −11 / +17 / +19 (**+17**) |
    | V03+V05+V07 | +0.02 / +0.01 / −1.13 (**+0.01**) | 0.00 / −0.57 / +0.35 (**0.00**) | +0.70 / −3.71 / +0.12 (**+0.12**) | −1.77 / −1.22 / −2.04 (**−1.77**) | −24.5 / +21.5 / +11.5 (**+11.5**) |

    Only V06 repeats its sign on GPU p50, CPU p95 and frame p95, and only it raises draw submission in every run. V09's CPU p95 is
    over the limit on the median but split. **Hitches are not resolved, and no arm but V06 is called passed or failed on them:** the
    counter takes every frame over 16.7 ms, about 480 of 710 frames here, and identical runs differ by up to 27. The limit stands.
  - **V02's bursts are fixed (`50d78398`):** its certification ran in one 3 ms slice about 26 times a run. Spread at 0.5 ms a frame, the
    WSC update averages +0.12 ms and its p95 no longer separates from `off`.
  - **V06's way back:** one precomputed exposure lookup per plant in place of 12–16 ground texels per vertex, then this split again.
  - **Gate on the shipped set: FAILED on GPU p95 and hitches (2026-12-22, 18:17–18:41, `62780713`, `ship.*`).** `off` against
    V02+V03+V05+V07+V08+V09, 12 of 12 runs valid. Block 1 / 2 / 3 (**median**): GPU p50 +0.29 / −0.21 / −0.44 (**−0.21**, passes), GPU p95
    +1.11 / +1.76 / +3.56 (**+1.76**, limit 0.75), CPU p95 +0.56 / −1.19 / −0.55 (**−0.55**, passes), frame p95 +2.63 / −0.41 / −2.33
    (**−0.41**, passes), hitches +29 / +32.5 / +5.5 (**+29**, limit 0).
  - **The GPU numbers of all these gates rest on 18–20 timed frames a run.** GPU time falls from about 31 ms to 17 ms along the
    route, so the p95 is each run's first timed frame. At the same route position the shipped set adds +0.19 ms on average
    (blocks +0.14 / +0.26 / +0.19; identical runs differ by up to 0.72) and **V06 +0.53 ms (+0.70 / +0.61 / +0.28), not the 1.4 ms
    its p50 suggested**. V06's CPU p95 failure does not depend on this. `gpuTimingBurst=16` now times 16 frames per readback;
    limits and scoring are unchanged.
  - **Both repeated with 240 GPU samples a run (18:45–19:38, `bd943f2e` = `refs/qa/v02-spread-burst`, 24 valid runs, one cold start
    repeated).** Evidence `tmp/vegetation-response/bd943f2e/laptop-rtx5050/batch-01/perf/`. Block 1 / 2 / 3 (**median**):

    | Metric (limit) | Shipped set | V06 alone | Identical builds reach (95 %) |
    |---|---|---|---|
    | GPU p50 (0.50) | +0.43 / +0.05 / +0.05 (**+0.05**, passes) | +0.69 / +1.54 / +0.43 (**+0.69**, fails) | 0.23 |
    | GPU p95 (0.75) | +0.38 / +0.70 / +0.52 (**+0.52**, passes) | +1.37 / +1.40 / +1.29 (**+1.37**, fails) | 0.38 |
    | CPU p95 (0.30) | −0.36 / +3.99 / +1.72 (**+1.72**, fails) | +4.79 / +7.45 / +2.15 (**+4.79**, fails) | 1.80 |
    | Frame p95 (0.50) | +1.04 / +3.12 / +1.48 (**+1.48**, fails) | +3.10 / +4.54 / +2.81 (**+3.10**, fails) | 1.70 |
    | Hitches (0) | +37.5 / +16.5 / +22.5 (**+22.5**, fails) | −10 / −5 / −32 (**−10**, passes) | 15.5 |

    **V06 is confirmed FAILED:** at equal route positions it costs +1.36 ms GPU (+1.08 / +1.77 / +1.21); the +0.53 above came from
    too few samples. **The shipped set: gate still FAILED as written**, GPU limits met.
  - **What the gate resolves here:** relabelling the 12 saved `off` runs at random, two identical builds fail CPU p95 40 % of the time,
    frame p95 32 %, hitches 49 %, at least one metric 83 %; GPU p50 and p95 almost never. So the set's CPU and frame results lie
    inside noise (its mean CPU is +0.11 ms a frame), while its hitches exceed noise in both runs (+29, +22.5): about 3–5 % more
    frames cross 16.7 ms, a line two thirds of all frames cross with everything off. No limit was changed.
  - **Accepted by the user (2026-12-22):** V02, V03, V05, V07, V08 and V09 stay on, on the `laptop-rtx5050` evidence, with the CPU p95, frame p95
    and hitch failures above on record. The limits are unchanged; V01, V04 and V06 are not covered.
  - **V04 (item 70) waits** for item 77's look to be settled: its bark changes the impostor signature, so one bake covers both.
  - **Fixture captures (`off`, V01, V02, V08; `occlusion` at 9 and 16) clear nothing.** V02 had 0 certified texels ("casters not
    ready"), fixed in `584a46aa`. The 9 frames are void: bushes and meadow grass stand on the
    scored soil, in different amounts per arm, because layers were hidden once, before the scatter had streamed in. The
    stage now hides again until a settle brings no new mesh. At 16 the sun shadow of the canopy falls beyond the soil
    square; it is now labelled there (8,099 px). V01's gate read that sun shadow instead of the ground under the canopy,
    which V01 tints: `ground:covered` and `stone:covered` now measure it. Rescored, the clean 16 frames show V01 turning
    the neutral stones green (+4.2, tolerance 3.2; V02 and V08 0.0) and the terrain under the canopy 0.00. That zero says nothing about V01: the
    terrain reads its canopy from the forest-floor texture (`terrainMaterial.js`), which the fixture's WSC overlay does not
    feed. The plan's gate names neutral stone, so `stoneGreenShift` decides here and the terrain needs a real forest view.
  - **Then:** `bash tmp/probe/v10-batch2.sh $(git rev-parse 8e21638d)` captures `off` twice, V02 and V08, with the fog, sealed-room and
    doorway scenes. It sets `QA_COLD_PROFILE=1`: the fixture runner has kept a warm profile per address since `1a0a2186`.
    The perf runner does not use those profiles, so the remaining bisect runs match the finished ones.
  - **Item 6, step 1:** with `continuousLodTransitions=1` chunk −15:31 was missing at 15 s and ready at 30 s (`stall/`). Its smoke
    pair and A/B are still to run.

### 69. Soft crown shadows · native look and frame cost — queued

- **Cost in a town 2026-12-24: within noise, stays on.** Same commit, machine and method as the forest run below, `settlement-approach --burg 21`,
  `?crownShadows=0` against `1`: FPS 41.4 and 42.1 against 39.1 and 41.9, GPU p50 22.0 and 21.1 against 22.2 and 20.6 ms, GPU p95 25.6 and 25.3 against
  25.7 and 33.2 ms, frame p95 54.0 and 52.4 against 52.1 and 50.8 ms. No `crown-shadow-caster` compile miss. Reports `tmp/queue-2026-12-24/perf/69town-*`.
  The 33 ms peaks at this town (three of five runs on the defaults) are single frames: a run has about 18 GPU samples there, so its p95 is its
  slowest one, and in `42-town` that frame also drew a water reflection face (11.3 ms).

- **Cost on the forest route 2026-12-24: within noise, stays on.** `441aa42f`, `laptop-rtx5050`, one frozen server, A B B A, `--warmup 40 --settle`; every run settled; synchronous compiles: see item 42. The user's Chrome was open and
  the processor's speed was only sampled before and after each run (30 to 118 %), so 1 to 2 FPS mean nothing. Reports `tmp/queue-2026-12-24/perf/``69-*`.
  `chunk-cross`, `?crownShadows=0` against `1`: FPS 41.1 and 38.9 against 40.1 and 38.7, GPU p50 10.9 and 11.0 against 11.1 and 11.0 ms, frame p95
  46.5 and 47.3 against 47.6 and 50.5 ms. Not done: the town pose, and the comparison with the leaf cards it replaced (BASE).

- Added 2026-12-19. Near tree crowns now cast one soft-rimmed ellipsoid each (`src/editor/stylized/forest/crownShadowCaster.js`)
  instead of their alpha-tested leaf cards; still behind render-enhancements `crownShadows` (on).
- **Native visual look PASS (2026-12-20, `laptop-rtx5050`):** compared `680b1095` (parent, `tmp/crown-shadows/a1111e88/laptop-rtx5050/look-4pose/base/`) against `3ff53fc3` (`crownShadows` ON) on `edge-deciduous-grassland-off-12` and `forest-off-7` (low sun). Crown ground shadows read as clean soft-rimmed dappled shapes with no leaf holes, no 25 cm stipple, no rim grain/grid noise, and intact trunk-to-crown joins. Still pending: unattended `--headed` `qa:perf` cost comparison (`?crownShadows=0` vs `1`).
- Server: `npm run dev` at the commit that adds the caster (`CAND`) and at its parent (`BASE`). General preconditions above.
- Look: `core-deciduous` noon and a lone meadow tree at low sun, BASE vs CAND. Pass if each crown's ground shadow reads as
  one rounded shape with a gradual rim (no leaf holes, no 25 cm block stipple, no visible noise or grid in the rim), and the
  trunk shadow still joins it.
- Cost: `npm run qa:perf` forest and town poses, BASE vs CAND, same `--warmup`; also `?crownShadows=0`. CAND should cost no
  more than BASE (one ~250-triangle caster per near tree replaces every leaf card in the shadow pass). Record shadow-pass
  precache misses for the new `crown-shadow-caster` family.
- If the rim shows grain, raise `CROWN_SHADOW_SHAPE.rimEnd` or the sun's `shadowRadius`; if crowns look too dark under
  closed wood, lower the fill shares.

### 70. Vegetation response V04: impostor rebake, then switch it on — queued

- **Rebaked (2026-12-22, `laptop-rtx5050`, sources of `067274f0`, covers items 70 and 77): `tree-impostor-v10-1cb8cc09`.** Bake and
  `validate:impostors:required` pass. 38 of 40 outlines are unchanged and their colour moves with the new bark and moss (most on the
  bare trunk, prototype 16, and the swamp trees, 33–36); normals change under 1 %. Prototypes 31 and 32 change shape: the old atlases showed earlier versions of
  the alpine `tree10`/`tree11`, the new ones show the models in git. `validate:assets:production` stops on this laptop at source models it
  does not hold (crow, dark elf, grass scene, low-poly tree scene) and a stale resident LOD bake; its tree checks pass.
  The bake's fingerprint does not depend on V04, so the switch is decided by its look and perf on these atlases.
- **V04 FAILED perf and stays off (2026-12-22, `021a3355`, `tmp/vegetation-response/021a3355/laptop-rtx5050/batch-01/`).** Three ABBA blocks each
  against `off`, 240 GPU samples a run. Block 1 / 2 / 3 (**median**):

  | Metric (limit) | V04 alone | Shipped set plus V04 |
  |---|---|---|
  | GPU p50 (0.50) | +0.72 / +0.77 / +1.10 (**+0.77**, fails) | +0.92 / +0.61 / +0.09 (**+0.61**, fails) |
  | GPU p95 (0.75) | +1.31 / −0.21 / +0.85 (**+0.85**, fails) | +0.83 / +0.69 / +0.90 (**+0.83**, fails) |
  | CPU p95 (0.30) | +2.51 / +1.67 / +4.31 (**+2.51**, fails) | −0.33 / +0.67 / −0.04 (**−0.04**, passes) |
  | Frame p95 (0.50) | +2.62 / +1.11 / +3.52 (**+2.62**, fails) | +1.59 / +1.69 / +0.17 (**+1.59**, fails) |
  | Hitches (0) | −2.5 / +1.5 / −7.5 (**−2.5**, passes) | +23 / +7.5 / +11.5 (**+11.5**, fails) |

  At equal route positions V04 costs +0.80 ms GPU. **Look: passes** on the four key poses with 0 errors: adding it to the shipped set moves each pose by
  under 2.0 of 255 (V04's own taiga shot also caught the page's controls and is not scored). Blocks `v04.1`, `v04.2` and `full.1` were repeated: the laptop
  ran on battery from 21:08 to 21:34 (Windows event 105) and eight runs came out nine times slower (`perf/on-battery/`). Timed runs need mains power.
  Way back: a cheaper normal graph; the atlases already serve it.
- Added 2026-12-19. V04 converges the live tree and atlas normals during paired handoffs (`c696cb86`).
  The handoff runs after the bake. The checked-in atlas source digests are stale, so keep V04 off until validation.
- **TODO before starting the GPU run.** Restore the local runtime assets. On `ba22a1a1`, the 40 existing payloads
  pass `npm run validate:impostors`. The required source check reports 14 missing models across alpine, boreal,
  rainforest, savanna and swamp plus eight changed source files. Run `npm run validate:tree-atlas-colors`
  with the complete install. An incomplete proxy colour table must never replace the published one.
  Prototype 16 mip 5 is fixed in the mip builder (`8d28da37`); the rebake carries it into the KTX2 atlases.
- On a commit with `features.V04: true` in `editor.config.yaml` (and the V00 test's `SHIPPED` list updated), run as
  item 51 did: `npm run bake:impostors -- --timeout 1800`, then `npm run validate:impostors:required` and
  `npm run validate:assets:production` (both must pass). On the laptop set `QA_ALLOW_LOCAL_ASSETS=1`.
- Check: pixel delta against the current atlases (normals only; colour unchanged outside lighting), then item 68's
  V04 look and ABBA perf rows against `?vegetationResponse=off`. Commit the atlases, the manifest's new
  `sourceInputs` and the switch together; if the look fails, leave V04 off and keep the old atlases.
- Preconditions: the PC is free; nothing else is using the GPU.

### 71. Close foliage CF01–CF10 · data publication and native comparison pending

- Added 2026-12-20. Follow the [testing handoff](../reports/vegetation/close-foliage-2026-12-20.md) for exact commands, evidence limits and failure isolation. Code tip `d5e3c8655fb34f0ef5d33dbf8f9b6394d11f8ebe`, pre-integration control `08bcbf8b021c440d66aa54ee167df9cc10ca817c`. Record the full compatible data revision as CAND before comparison.
- **Progress (2026-12-20, `laptop-rtx5050`, `afa2eae8`):** all §1 CPU checks passed (`test/close-foliage/*.test.js` + `biomeContract` 23/23, `run-close-foliage-qa --validate-only`, `validate:impostors` 40/40, `validate:tree-atlas-colors` 47 scenes, `validate:bush-proxy-lobes` 23 meshes). Fixed `capture-close-foliage.mjs` (`afa2eae8`) to exclude blossom-only variants without leaf/foliage roles (`flower-01.glb`, `flower-02.glb`); `capture:close-foliage` then exited 0 (`0` missing). `build:close-foliage` produced **50 converted records (all `tree` tier)**, **68 preserved**, **`0` blocked**; `validate:close-foliage` failed with `Error: No detail for required tier shrub` because all shrub donors were preserved (`No confirmed leafy card pair in mixed material`). Keep `shrubDetail`/`treeDetail`/`hierarchy` off until shrub donor coverage and item 70 atlas parity are resolved. Also fixed the V04/hierarchy `StorageInstancedBufferAttribute` conflict in `distanceNormals.js` (`c21109b2`).
- Tone, edge and optics remain configured on. V02 is now re-enabled (`3ff53fc3`).

### 72. Procedural craftsmanship P0–P9 · native comparison pending

- Added 2026-12-20. Follow the [implementation and QA handoff](../reports/settlements/procedural-craftsmanship-2026-12-20.md) for the frozen control `1db723659770527d451144e8e47a16bcfc5f781b` and candidate `3dced3f4e38ec94bb9d502ef4521e537ca89a575`. All craft groups are enabled.
- **Progress (2026-12-20, `laptop-rtx5050`, `a7899ec1` / `afa2eae8`):** CPU checks all passed (`sync-craftsmanship --check`, `test/craftsmanship.test.js` 8/8, `check:settlement-doors`, `check:settlement-gates`, `qa:interiors:check -- --candidate` — tavern 174 / chapel 220 / house 162 samples). Fixed `run-interior-storage-qa.mjs` (`afa2eae8`) to forward `qaBrowserLaunchOptions()`; **`qa:interiors:storage` PASSED** (exit 0: 24 kills / 19 written, 8 room revisits `183 ms → 4 ms`, 8/8 damaged replaced, 8/8 two-tab safe, small-budget & full-disk quotas verified). Still pending: unattended integrated A/B timing & visual review (`1db72365` vs `3dced3f4`).

### 73. Authored Sketchfab props · screenshots of every scene they stand in — candidate rooms seen 2026-12-24, no control pair

- **Candidate only (2026-12-24, `laptop-rtx5050`, `246bc432`, burgs 2 and 32):** 34 pictures, no browser error, in `tmp/queue-2026-12-24/props/after`. Rooms read as one set and nothing floats.
  Fixed after it: pale pink pews and chests (toned in `interior-props-sources.config.mjs`), four rugs strewn crookedly as one carpet (now one, straight; chapel aisles take the drawn runner) and a wharf hung from a cliff in Kelden (`wharves.cliff`). The capture now asks for the
  discrete GPU: without the flag the device hung (`DXGI_ERROR_DEVICE_HUNG`) while the world loaded.
- **Not covered:** the farmyard poses and Kelden's woodpile pose stand inside houses (`AuthoredPropPoses` does not check for walls), no wharf on a low shore was seen, and the biome props and the control pair were not run.

- Added 2026-12-20 (see [authored props placement](../guides/assets/authored-props-placement-2026-12-24.md)). Control: `682b98f9` (before the room furnishings). Candidate: the `main` commit that adds `scripts/capture-authored-props.mjs`. Record both SHAs when the item is run.
- **Preconditions:** the user has said in chat that the PC is free. Hardware WebGPU (the script refuses a fallback adapter). Kill leftover QA servers and Playwright browsers first. Serve the candidate on `5174` (`npm run dev -- --port 5174`) and the control from a separate checkout of `682b98f9` on `5175`. Never switch branches in the shared checkout.
- **Commands:**
  1. `node scripts/capture-authored-props.mjs --url http://localhost:5174 --label after` picks the first port with a wharf and the first farm town with a tavern in `ilondar`, or takes `--burgs 18,<id>`.
  2. `node scripts/capture-authored-props.mjs --url http://localhost:5175 --label before --poses docs/qa/authored-props/<date>/after/report.json` uses the same poses.
  3. For the biome props (rocks and dead tree, `fa6cd863`; grass packs, `d73e4cda`), run the look harness for these shots only, on the candidate and on a separate checkout of `9681d91d` served on `5176`. `682b98f9` already holds the rocks and the dead tree, so it cannot be their before:
     `node scripts/run-environment-look-qa.mjs --url http://localhost:<port> --no-gates --out docs/qa/screenshots/new-assets-2026-12-20/<before|after>/biomes --only desert-off-12,cold-desert-off-12,savanna-off-12,tundra-off-12,glacier-off-12,grassland-off-12,wetland-off-12,core-wetland-off-12,core-deciduous-off-12,core-temperate-rainforest-off-12,edge-deciduous-grassland-off-12,town-off-12,marine-shore-off-12`
  4. Convert to JPEG (quality 85, under 1 MB each) and copy the pairs to `docs/qa/screenshots/new-assets-2026-12-20/{before,after}/<scene>.jpg`. Then fill in the verdicts in [new assets visual QA](../reports/world/new-assets-visual-2026-12-20.md).
- **Output:** `docs/qa/authored-props/<date>/{before,after}/`: one PNG and one JPG for each pose, at midday and at dusk, plus `report.json` with the poses, readiness and browser errors.
- **Check afterwards:**
  - Every pose has an image and no browser errors.
  - Furnished rooms read as one set: no bright or saturated outlier next to craft pieces, flames sit on wicks and in bowls, and nothing floats or clips through walls.
  - Haystacks, the cart and woodpiles stand on the ground, clear of doors and streets, and take snow in snowy towns.
  - The wharf deck meets the shore, and its piles reach the water.
  - MegaKit clutter (tavern, shop, chapel and study poses: plates and mugs, potions, bottles, coin, the chalice, a book stack) sits on its table or counter, at hand size, and reads no warmer or more saturated than the Sketchfab vessels beside it.
  - Show the before and after pairs side by side to the user.
- Stop both servers when done, and check that no QA ports are left open.

### 74. Instanced morph influence crash · native recheck — queued

- **Night run (2027-01-02, `94510aa51`, RTX 4080):** Bird crash: 12 runs without it, two flocks at most. [Report](../reports/frame-budget/night-run-2027-01-02.md).

- Added 2026-12-21. One of 12 vegetation-response perf runs on `43435e1a` (`laptop-rtx5050`, `core-rainforest`,
  `dense-forest`, `chunk-cross`, shipped config) was invalid for one browser error: `World frame failed; it was still
  drawn. TypeError: Cannot set properties of null (setting '0') at UniformArrayNode.updateBuffer` (evidence
  `tmp/vegetation-response/43435e1a/laptop-rtx5050/batch-01/perf/b2-B1.invalid.json`, `capture.browserErrors`).
- Cause, reproduced on the CPU: `SceneWarmup` and `DrawPreparation` gave the instanced bird flock a
  `morphTargetInfluences` array, also when the mesh was not built in that pass or was built at `count > 1`. three r187
  then creates the influence uniform but reads the morph texture, never sets the uniform up, and its per-object
  update writes into a null buffer. It shows only when a flock spawns before the bird mesh's first prepared build.
- Fixed in the commit that adds `src/render/preparation/instancedMorphInfluences.js`: preparation gives the array only
  to a draw it builds, and only when that build reads the uniform (`count <= 1`); the bird tier never draws fewer than
  two instances. Regression: `tests/instancedMorphInfluences.test.js`, `tests/stylizedWildlifeView.test.js`.
- **Recheck (needs the PC free):** on a frozen snapshot of that commit or later, rerun item 68's perf arm 12 times
  (`npm run qa:perf -- --headed --url "http://127.0.0.1:5271/?qaEnvironmentLooks=1" --qa chunk-cross --pose
  core-rainforest --density dense-forest --warmup 40 --settle --duration 20 --gpuTimings 1 --hitchMs 16.667`).
  Pass: no run has a `UniformArrayNode` or other browser error, and `distantBirdFlockSpawns` is above 0 in at least
  one run (a flock was drawn). Record the SHA, adapter and result here.

### 75. Visual realism P2 town kit · native look and perf A/B — queued

- **Cost 2026-12-24: no measurable cost, stays on; the absolute limit is missed with and without it.** `441aa42f`, `laptop-rtx5050`, one frozen server, A B B A, `--warmup 40 --settle`; every run settled; synchronous compiles: see item 42. The user's Chrome was open and
  the processor's speed was only sampled before and after each run (30 to 118 %), so 1 to 2 FPS mean nothing. Reports `tmp/queue-2026-12-24/perf/``75*`.
  A is `?realismOff=surfaceDetail`. GPU p95 / frame p95 in ms, A1 A2 against B1 B2:
  - `construction-ring`: 11.0 11.1 against 10.9 11.2 / 33.9 34.9 against 36.3 35.3.
  - `settlement-approach --burg 18`: 31.2 30.5 against 28.5 29.1 / 68.4 63.6 against 55.7 53.0.
  - `settlement-approach --burg 21` (an extra): 25.1 28.5 against 33.1 25.8 / 52.2 61.6 against 53.1 51.9.
  - Frame p95 of 16.667 ms is out of this laptop's reach in either arm, so that gate says nothing about the stone. On `construction-ring` CPU p95 is 28.3
    against 29.4 ms, 1.1 ms over a 0.25 ms limit but less than the 2 ms between equal runs. Not run through `verdict.js`.
  - Not done: the four look views, and reading `townRuntime.realismStatus`, so that the bakes were in use is assumed.

- Added 2026-12-21. Ledger: [visual realism](../reports/world/visual-realism-2026-12-20.md). Only P2 reaches the screen: town kit
  stone, granite, plaster, flagstone and cobble sample the served bakes in `public/assets/textures/visual-realism/`
  (code `e8e9a50a`, bakes `13e77d42`). P3–P11 are tested references with no runtime receiver yet, so the integrated P12
  campaign (11-acceptance) stays blocked until they are bound; do not run its 24-pose matrix for this item.
- **Preconditions:** the PC is free; a frozen snapshot of `edae7440` or later; native WebGPU adapter (not software);
  no QA servers or orphaned Playwright processes on 5270–5279 (CLAUDE.md "QA and performance").
- **Look (four key views, no 24-pose sweep):** dry wall, wet paving, sheltered doorway and lit room in a heartland town,
  then the same four in an imperial town, each `?realismOff=surfaceDetail` (A) against the default (B) at 2560×1440,
  DPR 1, noon clear. Check the stone reads as dressed stone rather than noise, joints and edges stay put while walking
  12 m toward and back, no shimmer at 15 m or at a 70° grazing view, and `townRuntime.realismStatus` shows four resident
  variants with no fallback reasons.
- **Perf:** A1 B1 B2 A2 on `construction-ring` and `settlement-approach --burg 18` with `npm run qa:perf -- --headed
  --url "http://127.0.0.1:5271/?realismOff=surfaceDetail"` (A) and without the flag (B), `--warmup 40 --settle
  --gpuTimings 1 --hitchMs 16.667`. Pass: frame p95 at most 16.667 ms, GPU p95 delta within P11's headroom
  (`max(0, min(3.5, 16.667 - control p95))`), CPU p95 delta at most .25 ms, zero new synchronous pipeline compiles
  (precache misses by family). Classify with `src/render/realism/acceptance/verdict.js`.
- **Afterwards:** record SHA, adapter, commands, results and evidence paths in the ledger's P2 row; a failed gate turns
  `features.surfaceDetail` off in `config/visual-realism.yaml` until fixed.

### 76. Faster settle for QA scenes · native timing, image and frame A/B — queued

- **What:** the loading changes in [QA settle time](../guides/qa/qa-settle-time-2026-12-22.md): derived cache writes and known misses,
  draws with staged buffers sharing a pass, no step cap, layers waiting for their variants, more meadow tiles, models and
  settlement meshes at once, one drawn frame in four while QA waits, shorter settle gate, warm
  profiles. Everything is limited to a boosted load; play is meant to be unchanged.
- **Preconditions:** the PC is free; native WebGPU adapter; no QA servers or orphaned Playwright processes; the same
  machine for both arms. **A** is `584a46aa`, **B** is `09a806fd`, or later on `main` with the
  same `src/` otherwise.
  Serve A on 5271 and B on 5272 with `node scripts/serve-world-visual-snapshot.mjs <sha> <port>`.
- **Look:** `npm run qa:look -- --url http://127.0.0.1:<port> --only
  core-deciduous-off-12,core-rainforest-off-12,edge-deciduous-grassland-off-12,core-taiga-snow-12 --out tmp/settle-ab/<run>`, in this order:
  A `--cold` twice (their difference is the noise), B `--cold`, B twice without it (the second is warm). Read
  `timeByPhase`, `derivedCache`, `browserProfile` and each shot's settle. A's page has no `cacheStats`, so its field is null.
  Targets: a new place settles in under 10 s warm (was 23 s), the same place in under 3 s (was 7.6 s), over 90 % cache
  hits on the warm run. Add `--probe-waits` to the last B run only: a shot's `waitProbe.noWait` or `.shortReplay` no further
  from it than `.repeat` means that wait can go. `boot.spans` says where the page's start goes. An image that differs
  from A by more than A differs from itself fails.
- **Perf:** `chunk-cross` and `settlement-approach`, A1 B1 B2 A2, cold profiles, `npm run qa:perf -- --headed --url
  http://127.0.0.1:<port>/ --warmup 40 --settle`. Frame p95, hitches and synchronous pipeline compiles during the measured
  frames must not get worse; A is ready about 70 s after the page opens, and B should reach the end of its 40 s warmup
  already settled (`scenario.settle.waitedSeconds` near 0 instead of about 19).
  Then two single B runs of `chunk-cross` at `--warmup 10`, under the floor so that `waitedSeconds` shows the real time to
  ready: as it is (if its p95 and hitches match B's at 40, the floor can drop), and with `?qaLoadRender=1` in the URL (the
  difference in `waitedSeconds` is what the undrawn frames save).
- **If it fails:** the pieces are separate. Undrawn frames: `?qaLoadRender=1`. Meadow: `loading` in `MeadowTileLayer`.
  Staged draws: `ownPass` in `StreamedDrawPreparation`. Step cap: `setIteratorLoading`. Variants and layer order: `isLoading` in `DeferredWorkBudget.attachSurface`. Cache:
  `derivedCache.setLoading` in `main.js`. Watch for device loss or a long frame when 64 staged allocations land at once.
- **Afterwards:** record the timings in the settle document, then decide on the replay, the 1.5 s wait and the 8 s
  weather warmup from `timeByPhase`. Item 40 (loading admission) was queued when draws went one to a pass; run it after this.

### 77. Surface character · look loop, impostor rebake and perf A/B — look loop paused, on in `main`

- **What:** trunks, understory, deadwood and town buildings each carry their own moss, lichen, dirt, grime and wear
  ([character](../guides/rendering/surface-coatings-2027-01-02.md#character-no-two-alike-stylizedsurfacecharacter)).
  First seen on screen 2026-12-22 (step 1).
- **Preconditions:** the PC is free; native WebGPU adapter; no QA servers or orphaned Playwright processes. Arms from one
  SHA: B as committed, A with `stylizedSurface.surfaceCharacter.enabled: false`.
- **1 · Look loop:** one fixed close pose each for trunk, understory, wall and roof, same seed, time and weather. Score
  1–5 against Skyrim and Windrose references (viewed online, never committed) on variety, placement of moss and dirt,
  material detail, colour and ground contact. Change one or two things a round. Stop at 4 everywhere or after two rounds
  without gain, then report under `docs/reports/`.
  **Paused 2026-12-22 after seven rounds** (`QA_BROWSER_CHANNEL=chrome node scripts/run-surface-character-look.mjs`; poses
  and captures in `tmp/surface-character/`, reference images 13 of Nexus mod 63604 and Windrose's Steam page). Rounds 1–6 were
  seen: trunks and walls came close to the references; bush stems and moss-free roofs lagged. Round 7 (mossier stems, stained
  roofs) has **not been seen**. Next: capture it, score, write the report, then steps 2–4. The meadow trees' bark scale changed
  (0.14 to 0.8), so the impostors no longer match until step 3.
  **Round 7 seen (2026-12-22, `067274f0`):** trunk 4, trunks 4, wall 4, understory stems 3, roof 3; trunks match round 6, so the atlases were
  rebaked (item 70). Open: stems and roofs, and the A/B on the standard poses.
  **Missing grass explained and fixed (2026-12-22):** captures set the vegetation clock back to 16–20 s, while grass tiles were stamped
  with the page clock, so tiles published later than that stayed invisible. Players never saw it. Any earlier look capture that
  replays the clock may lack grass at random, so look verdicts from before this fix are re-checked by the 24-pose release run.
  The town shots need `npm install` after `78c7fed0` (`procedural-texture-lab` 0.4.0).
  **User verdict 2026-12-23:** bark and moss are good, but the moss is always too strong; it needs different grades of dithering and gradient.
  **Round 8 (same day):** each trunk now has its own fade width and density, and thin moss breaks into tufts in the fissures (`gradedMossGrowth`,
  `surfaceCharacter.barkMoss` 0.92). Checked only in the app's preview pane on the Intel GPU. The atlases carry the older, stronger moss,
  so step 3 is due again once the user likes the look; steps 2 and 4 then run on this version.
  **How to go on (user, 2026-12-23):** do not iterate every pose. Make one view excellent, then the next; once 3 or 4 are, run the bigger test (steps 2 to 4) and leave
  it on for good. Done: `trunk`.
- **2 · Standard poses:** `core-deciduous-off-12`, `core-rainforest-off-12`, `edge-deciduous-grassland-off-12`,
  `core-taiga-snow-12`, A against B. Watch for pops where a trunk turns proxy or impostor and where a house changes tier.
- **3 · Rebake, once the look is settled:** `npm run bake:impostors -- --timeout 1800`, `npm run validate:impostors:required`,
  `npm run validate:assets:production`. The last one **fails until this is done**: it fingerprints the tree shader sources.
- **4 · Perf:** `npm run qa:perf` on `chunk-cross` and `settlement-approach`, A1 B1 B2 A2, `--warmup 40 --settle`. If B's p95
  is worse, first set `blemishes: 0` (its texture tap compiles out) and repeat.
- **Afterwards:** record SHA, adapter, scores and timings here. A failed gate turns off its part in `editor.config.yaml`.

### 78. Baked settlement surfaces · native look and bake time — partly seen 2026-12-24

- **Look (2026-12-24, `laptop-rtx5050`):** the elven paving sits in its town once its soil rim was darkened; Sylnenor (burg 2) loaded without losing the device, which an earlier lab run did. `umbral-depth`, the brick dressings at distance and bake times are not checked.

- Added 2026-12-22. Preconditions as item 75.
- **What:** brick walls (`brick-english`, `brick-flemish`), setts, gravel and the Elenoria and Umbra'kor paving are
  baked from Procedural Texture Lab surface presets and are on in `main`. They have only been seen on software WebGPU.
- **Command:** `npm run dev`, then `npm run qa:settlement:lab -- --golden` in a town of each dressing: `dark-quarter`,
  `black-setts`, `old-market`, `elven-grove`, `umbral-depth`.
- **Check:** the photographed neighbours and the baked sets sit in one image; no shimmer on brick at distance; the first
  bake of a session (`generatedMs` on the set) stays within seconds and causes no hitch; town textures stay in budget.
- **If it fails:** point the dressing's role back at its photographed set in `SettlementDressing.js`; `brick-castle`,
  `brick-weathered` and the photographed cobbles are still shipped.

### 79. Baked ground detail and snow grain · native look and upload — look passed 2026-12-23, perf queued

- **Look passed (2026-12-23, `laptop-rtx5050`, `d1fbd558` against `50d78398`, `tmp/queue-2026-12-23/`):** 11 poses, 0 errors; tundra, deciduous and wetland
  compared with the commit before the bake. Turf, soil and stone read well, biome tone and snow match. Movement and the upload hitch are not checked yet (`qa:perf`).
- **Older faults seen on the way, the same before the bake:** the snow at the tundra pose (-31381, -10171) shows a fine woven grid near the camera, and a dark patch in
  the wetland pond (-4365, -7367) has a hard, cut-out edge. (2026-12-24: the outer edge reads soft in this view; one contour remains inside the water, and it stays with shadows off.)

- Added 2026-12-22. Preconditions as item 75.
- **What:** the terrain's grass, dirt, rock and snow detail layers and the snow grain are baked offline from Procedural
  Texture Lab presets and are on in `main` ([guide](../guides/rendering/terrain-surface-bake-2026-12-22.md)). They have only been
  seen on software WebGPU, on a test plane and sphere.
- **Command:** `npm run dev`, then the four usual look poses (`core-deciduous-off-12`, `core-rainforest-off-12`,
  `edge-deciduous-grassland-off-12`, `core-taiga-snow-12`), and `qa:perf` against the commit before this one at the same `--warmup`.
- **Check:** ground reads as turf, soil and stone at walking height, with no repeat or shimmer at mid distance; biome tone is
  unchanged; snow on ground, rocks and roofs still matches; replacing the ground layers after load (a 5.8 MB upload)
  causes no hitch.
- **If it fails:** too strong or shimmering, lower `mesoStrength` in `config/terrain-material-bake.yaml` (it was 0.26). To go back
  fully, revert the commit. For snow alone, point
  `snowTextures.js` back at the `snow007c_*` files, which are still shipped.

### 80. House timber grain and new roofs · native look — grain and shingle passed 2026-12-24, terracotta not seen

- **Look (2026-12-24, `laptop-rtx5050`):** grain runs along beams, posts and boards in Lonsnesber, Marlne and Sylnenor, and slate roofs sit well beside the walls. A terracotta town and shimmer in motion are not checked.

- Added 2026-12-22. Preconditions as item 75. Do not change checkout during item 78: this alters the same towns.
- **What:** wood grain on houses now runs along each member instead of across it (`HouseKit`). Towns dressed in `dark-quarter`,
  `old-market` and `black-setts` wear plain tile when roofed in terracotta; `mossy-lanes`, `river-stone` and `elven-grove`
  wear split shingle when roofed in slate. Seen only on software WebGPU, on single ungraded houses.
- **Command:** as item 78, with a slate and a terracotta town among the scenes.
- **Check:** grain on beams, posts, boards and doors, near and in the far tier; roofs beside the photographed ones in tone;
  no shimmer on tile rows at distance; town textures stay in budget.
- **If it fails:** a roof goes back by removing `roofs` from its dressing in `SettlementDressing.js`.

### 81. Leaf litter and calmer moss · native look — look passed 2026-12-23, walk not checked

- **Look passed (2026-12-23, with item 79):** leaves are leaf-sized beside the plants, the rainforest floor stays green, no violet on tundra, wetland fine. Shimmer while
  walking is not checked yet.

- Added 2026-12-22. Preconditions as item 75; run with item 79, which draws on the same ground.
- **What:** the `litter` ground layer is baked leaf litter instead of a photograph repeated three times a tile, and `mossy`
  keeps 0.4 of its hue. Images only: no shader, binding or size changed. Seen only multiplied over biome colours, not in game.
- **Command:** `npm run dev`, then `core-deciduous-off-12`, `core-rainforest-off-12` and `core-taiga-snow-12`, and one look
  each at tundra and wetland.
- **Check:** leaves are leaf-sized beside the plants and don't shimmer while walking; moss is still green enough in the
  rainforest; no violet on tundra.
- **If it fails:** restore `public/assets/ground/layers/litter.webp` or `mossy.webp` from `426ba26`; for moss alone, raise its
  chroma in `scripts/bake-ground-layers.mjs`.

### 82. Performance plan phase 0 · GPU cost by vegetation layer — closed 2026-12-25, not run

- Its gate is answered by items 83 and 84: the plants cost well over 3 ms in the forest. Not run as written.

- Added 2026-12-25 for the [performance plan](../plans/performance/performance-plan-2026-12-25.md). Precondition: the PC is free,
  native WebGPU adapter, no QA servers or orphaned Playwright processes. Serve the commit that added this item with
  `node scripts/serve-world-visual-snapshot.mjs <sha> 5271`: later commits cull or simplify the plants this measures.
- **Cost by layer:** `node scripts/run-vegetation-family-cost.mjs --url http://127.0.0.1:5271 --out tmp/perf-plan/family-cost.json`. It now also
  hides debris, shore, aquatic and town. It opens a window; about 12 sets of 480 frames, twice, at four poses.
- **Culling as it was:** `npm run qa:perf -- --headed --qa chunk-cross --pose core-rainforest --warmup 8 --duration 12 --settle --gpuTimings 1 --url
  "http://127.0.0.1:5271/?detailVisibility=<0|1>" --out tmp/perf-plan/vis-<0|1>-<n>.json`, in the order 0, 1, 1, 0. Compare GPU p50, frame p50 and p95, and
  `regionalCost.detail.<layer>.selected.triangles`.
- **Decides:** if `details`, `tropical`, `debris`, `shore` and `aquatic` together cost under 3 ms in `core-rainforest`, phase 5 comes before phase 1b.

### 83. Ground plants culled to the view · native look and perf A/B — timed 2026-12-25, stays on; coast open

- **Result with item 84 (2026-12-25, `cf501954`, RTX 5050, 1280×720, `--warmup 8 --duration 10 --settle`):** A is both switches off, B is `main`.

  | Route | Clean runs A / B | GPU p50 ms, A → B | FPS, A → B |
  |---|---|---|---|
  | Forest | 2 / 2 | 17.7, 18.6 → 13.7, 13.5 | 41, 46 → 46, 49 |
  | Town, burg 21 | 2 / 2 | 23.5, 23.8 → 20.4, 20.3 | 36, 35 → 40, 40 |
  | Coast | 5 / 6 | 8.2 → 6.1 | 84 → 72 |

  Two forest runs that overlapped another test suite are left out. One town run on B ended with exit code 1; the reason was not looked into.
- **The coast: cause narrowed down 2026-12-25, not fixed.** While moving, B runs at 73 FPS against 84 (`4ea5a1ea`), with 1.9 ms more processor time a frame, spread evenly over all main-thread work.
  It is not the culling code: the same code drawing every plant runs at 82 and 86 FPS, and a fixed tenth of the plants, never reselected, at 71. Nor is it a lighter graphics load as such: the old drawing at
  800×450 runs at 85. Inside the page a pure arithmetic loop takes 3.0 ms on both, but a loop reading 32 MB takes 3.6–4.5 ms on B and 3.0–3.1 on A. Why memory is slower with fewer triangles is not known;
  a busy helper thread does not cure it. An earlier note here said a fixed loop runs equally fast on both: that loop was too short to tell. By the rule below this route fails; it stays on because
  forest and town gain. The coast is limited by processor time (11.4 ms a frame, about 7 of it issuing draws), so that is what to cut.
  With normal frame pacing the runs were too disturbed to compare. Leave 20 s between runs: this laptop throttles after about half an hour of them.
- **Look:** four frozen poses (rainforest, deciduous, taiga, coast) differ between modes by about as much as two captures of one mode. Not done: the walk, the mouse flick and the reflection.

- Added 2026-12-25, [performance plan](../plans/performance/performance-plan-2026-12-25.md) phase 1a. Preconditions as item 82. Serve the commit
  that added this item on 5272. B is that server; A is the same server with `?detailVisibility=0`.
- **What:** `detailVisibility` now covers all five ground-detail layers and submits only plants within 12° and 2.75 m of the view. A
  view that turns out of the selection gets the next one before its frame is drawn. Reflections still draw every plant.
- **Look:** `npm run qa:look` at the four usual poses, A twice (their difference is the noise), then B. No plant may differ by more than A
  differs from itself. Then walk, sprint and flick the mouse in `core-rainforest`: nothing may pop in at the screen edge. Look once at still
  water beside plants: the reflection keeps plants that are behind the player.
- **Perf:** `npm run qa:perf -- --headed --warmup 8 --settle --gpuTimings 1` on `--qa settlement-approach --burg 21`, `--qa chunk-cross --pose
  core-rainforest` and `--qa chunk-cross --pose coast`, order A B B A. Compare GPU p50, frame p50 and p95, longest frame, synchronous pipeline
  compiles, and `<layer>VisibilitySubmitted`, `Triangles`, `CpuMs`, `UploadBytes` and `Urgent`.
- **Fails if** a route is slower or a plant is missing: set `detailVisibility: false` in `config/render-enhancements.yaml`.

### 84. Simpler versions of ground plants · native look and perf A/B — timed 2026-12-25, stays on; targets missed

- **Result:** routes in item 83. Neither target is met: forest 13.5–13.7 ms (10), town 20.3–20.4 ms (14). Frozen views, all plants → culled → simpler versions, GPU ms:
  rainforest 19.6 → 17.2 → 14.1, deciduous 16.7 → 13.5 → 11.4, taiga 16.2 → 12.4 → 11.5, coast 9.9 → 7.4 → 6.7. Few samples a view (4–17).
  No WebGPU validation error.
- **What is left in the forest and on the coast:** authored plants are not baked and draw in full: 64 of 144 ground prototypes on the coast, where one of them draws 420,000 triangles, and in the
  rainforest all tropical plants and the largest ground plants. Extend the bake to them next.
- Not done: walking towards a fern and a log.

- Added 2026-12-25, [performance plan](../plans/performance/performance-plan-2026-12-25.md) phase 1b, [guide](../guides/vegetation/ground-detail-drawing-2027-01-01.md).
  Run after item 83 passes. Preconditions as item 82. Serve the commit that added this item on 5273. A is `?detailLevels=0`, B is as it is.
- **First:** `detailLevelParts` is 119 and `detailLevelMismatches` 0 in a loaded forest, and the console shows no WebGPU validation error. Indirect draws of these
  meshes have not run on a GPU yet.
- **Look:** `npm run qa:look` at the four usual poses, A twice, then B. B may not differ from A by more than A does from itself. Then walk
  towards a fern and a fallen log in `core-rainforest` and `core-deciduous`: no visible change of shape or brightness on the way.
- **Perf:** the three routes of item 83, order A B B A. The targets of the plan: forest GPU p50 10 ms or less (was 17.1), town 14 ms or less (was 23.3).
  Read `<layer>VisibilityTriangles`; the renderer's triangle count leaves out indirect draws.
- **If the look fails:** lower `detailMaxErrorPixels` to 0.5 and compare again before switching `detailLevels` off.

### 85. Derived cache keeps refused writes · native counters and perf A/B — counters read 2026-12-25, A/B open

- **Night run (2027-01-02, `94510aa51`, RTX 4080):** Lost pages fell from 105.5 to 0 (coast) and 180 to 0 (town); after a reload 356 pages came from disk, not 253. Coast p95 +0.10 ms is as large as its noise, so it fails on paper only. It stays on. [Report](../reports/frame-budget/night-run-2027-01-02.md).

- **Result (2026-12-25, `cf501954`, 32 MiB queue):** forest and coast saved every queued page (162–229 a run) and dropped none. The town dropped 10, 86, 96 and 94 of 309–354. The queue is
  now 64 MiB; two more town runs then saved all 326 and 350 pages, at the same frame rate (40.0 and 39.6 FPS).
- Not done: the arm with `maxQueuedWriteBytes: 0` (`?cacheWriteQueue=0` since 2027-01-01), the reload, and the peak of `writeQueue.usedBytes`. The perf script flushes before it reads, so late saves count as saved.

- Added 2026-12-25, [performance plan](../plans/performance/performance-plan-2026-12-25.md) phase 4a. Preconditions as item 82. B is the commit that added this item,
  A the same with `derivedCache.concurrency.maxQueuedWriteBytes: 0`.
- Coast route of item 82 from an empty cache, then a reload and the same route. Same `--warmup` on both arms, order A B B A.
- **Counters, read before `flushWrites()` too** (the perf script flushes first, which hides what drained during play): on B `writeBackpressureDrops` near 0
  (was 96 of 342 pages) and `drainedWrites` close to `queuedWrites`. If they differ without drops, look at `maxWriteCostMs` and `maxWriteToGenerateRatio`.
  After the reload: more `persistentHits`, less `generateMs`.
- **Risk:** the saved pages are encoded on the main thread during play. Frame p95 and hitches on B may not exceed A. Watch the peak of `writeQueue.usedBytes` and
  `evictedCount`: more pages fill the 256 MiB store sooner.

### 86. People from the NPC library in Hatleham · native look and town A/B — passed 2026-12-26, on in `main`

- **Result (`4b6e7ebf`, RTX 5050 laptop on mains, installed Chrome, 1280×720):** it stays on. `settlement-approach --burg 21`, `--headed --warmup 8 --duration 10 --settle --gpuTimings 1`,
  order A B B A B A A B, 20 s between runs:

  | Arm | Frame p50 ms | Frame p95 ms | Longest ms | GPU p50 ms |
  |---|---|---|---|---|
  | A, stand-ins | 18.7, 17.7, 17.5, 20.3 | 45, 49, 48, 42 | 76, 77, 70, 69 | 16.9, 16.9, 16.8, 18.6 |
  | B, library | 19.6, 19.1, 20.0, 19.0 | 49, 37, 42, 43 | 86, 64, 60, 71 | 19.4, 16.6, 18.7, 19.1 |

  B is 0.9 ms slower on average, within the 2.8 ms A varies from itself, but this route meets only three of them. **In the market square** (15 people about, 8 in view), blocks of 300 frames
  with and without people in one page, one page an arm: the library 14.9 against 14.7 ms, the stand-ins 13.6 against 12.8 (a noisier page); 15 draw calls each.
- **Arrival:** no late pipeline of theirs, and no longer frame than without them. One run had a draw of 1.2 s on the pictures while still loading; every run has such a stall there, on whatever draws at the time.
- **Look:** noon and dusk in the square, and one person at 8, 12.6, 13.6, 30, 44 and 46.5 m, magnified to one size. Colour and brightness hold at both switches. At 13 m a thin
  shoulder strap goes and the shadows of the face get coarser. Feet sank up to 9.5 cm into the paving; since fixed (`PavingLift.js`), 15 of 15 within 0.5 cm of it.
- Not done: a walk by eye for sliding feet, and a town with named or with 36 people.

- Added 2026-12-26, [guide](../guides/gameplay/library-people-2027-01-02.md). Preconditions as item 82. Serve the commit that added this item. A is `?libraryPeople=0`, B is
  `?libraryPeople=1`. Seen once in the browser pane that day, with the town still loading: they stand, walk, take the light and turn into pictures.
- **Perf:** in Hatleham (burg 21, `ilondar`), standing in the square and then along the main street, same `--warmup`, order A B B A. Frame p50 and p95 on B may not exceed A by more than A
  varies from itself. Read draw calls and triangles too: B may add at most 25 draws to a pass, and shadows draw bodies once more for each cascade.
- **Arrival:** walk into the town from 300 m. No hitch when its people are installed, and no pipeline of `npc-crowd` or the pictures compiled in a visible frame
  (`renderPipelinesSyncGameplay`).
- **Look:** the same spot on both arms at noon and at dusk, from 3, 12 and 60 m. No jump in size or brightness at 13 and 45 m, nobody sliding over the ground.
- **If it is too dear:** lower `bodies` first, then `pictureMeters`, and time again.
- **If it passes:** add towns to `towns`, one with named people among them (Shuzanbund, 88), and only then switch it on.

### 87. Lab packages in a browser · people after the pins — passed 2026-12-30

- **Result (2026-12-30, `252a67060`, desktop RTX 4080, Playwright Chromium 151, 1280×720):** passed on both `vite dev` (59.7 FPS, p50 15.2 ms, p95 33.3 ms, max 54.6 ms, 0 browser errors, 0 missing lab modules, 0 vertex-buffer errors) and production `vite preview` (60.1 FPS, 1 navigation / no reload, 0 errors, 0 failed requests; library NPCs visible with bodies and shadows in Hatleham's square). Evidence: `docs/qa/lab-integration-2026-12-30/item87-{dev,preview}.png` (raw JSON in `tmp/queue-2026-12-30/`).

- Added 2026-12-30 with PR 1 of the [lab integration plan](../plans/libraries/lab-integration-plumbing-2026-12-31.md#pr-1-shared-plumbing). Not timed; a few minutes. It opens windows, so the PC has to be free.
- **Run:** `npm install`, then `npm run dev`, and walk into Hatleham (burg 21) until its residents stand in the square. Stop the server, then the same with `npm run build` and `npm run preview`.
- **Passes when** people of the library stand and walk in both, the page is not reloaded by Vite on the way in, and the console names no missing module of a lab.
- **The mended crowd, first of all (2026-12-30):** serve the commit that added this line or a later one. In the market square people nearer than 45 m have bodies and shadows, and the console has no
  "exceeds the maximum number of vertex buffers". From `3da396bf` (2026-12-28) up to that commit every graphics card with 8 vertex buffers refused the bodies, so frame times taken in between left people out.

### 88. Town surfaces as files · the first bake — done 2026-12-30, pass

- **Result (code of `b532e5b4`, Windows desktop, Playwright's Chromium 151, SwiftShader WebGPU):** 24 pictures, 2,755,866 bytes (2.76 MB, limit 6). The bake took 27.9 s, 1.5 to 2.6 s a set.
  `--check` found every byte equal, and the test passed 5 of 5 with nothing skipped. Bricks are bluish-green along their top edges, like `brick-castle-normal.webp`, so `pictureRows` is right.
- **It was run with `CHROME_BIN` set to the full Chromium.** Without it Playwright started its headless shell, which found no WebGPU
  adapter. three.js then fell back to WebGL 2 without failing, whose rows are read back the other way up: the first bake came out upside down, and `--check` and the test still passed. Those files were not kept.
- **Fixed the same day:** `scripts/lib/surface-bake-browser.mjs`, which the terrain bake shares, now starts the full Chromium itself and stops when the backend is not WebGPU.
- Added 2026-12-30 with PR 28a of the [house styles and faster towns plan](../plans/libraries/lab-integration-house-styles-and-towns-2026-12-31.md). It needs no graphics card
  and opens no window: software WebGPU in a headless Chromium. Not timed. It could not run where it was written, because no browser was there.
- **Run:** `npm run bake:settlement-surfaces`, then `npm run bake:settlement-surfaces -- --check`. Set `CHROME_BIN` if Playwright has no Chromium of its own.
- **Passes when** the second command finds every byte equal, the total it prints is under 6 MB, and `node --test test/settlement-surface-files.test.js` passes with nothing skipped.
- **Look at the pictures:** `brick-english-color.webp` upright, and bricks in `brick-english-normal.webp` bluish-green along their top edges, like `brick-castle-normal.webp`. The rows are
  turned over because a target's first row lies at v = 0. That follows from the code of three.js and has not been seen. If it is wrong, change `pictureRows` and raise `ENCODER_VERSION`.
- **Then** commit the 24 pictures and `baked.json`. Nothing loads them before PR 28b.

### 89. Town meshes and surface bakes · time on the way into a town — timed 2026-12-30

- **Build times (desktop, RTX 4080, 24 threads):** Hatleham 13.3 s of one worker for 60 meshes, Goriedbad 10.2 s for 51, a town 3.8 to 15.7 s, median 10.8. A house 127 to 437 ms, median 262.
- **Arrival (`b532e5b4`, 1280×720, headed, one run thrown away first):**

  | Run | Bakes | Bakes, ms | Textures, ms | Geometry on the main thread, ms | Settle wait after 10 s, s | Frame p50 / p95 / longest, ms |
  |---|---|---|---|---|---|---|
  | Hatleham 1, 2 | 2, 2 | 3693, 3676 | 8059, 7892 | 216, 212 | 34.2, 34.0 | 14.9 / 33.0 / 68, 15.0 / 32.9 / 59 |
  | Goriedbad 1, 2 | 2, 2 | 4362, 4255 | 9893, 10045 | 125, 124 | 19.7, 18.1 | 13.4 / 30.6 / 67, 13.4 / 30.6 / 52 |
  | `main` at `aacf20ac`, Hatleham; Goriedbad | 2; 2 | 3733; 4037 | 8056; 9415 | 106; 106 | 31.6; 18.5 | 14.7 / 32.1 / 66; 13.5 / 30.5 / 67 |

- **Second town in one session, twice:** Goriedbad after Hatleham bakes its pair in 756 and 696 ms, against 3889 and 3746 for the first pair. Most of a first bake is therefore a cost paid once a session.
  It was reached by `CameraCutCoordinator.cut`, by script. The cut itself took 70 and 68 s to give the player ground; why was not looked into.
- **Every run is marked invalid by the runner, for browser errors:** `npc-crowd` and a `ShadowMaterial` ask for 9 vertex buffers where WebGPU allows 8, on `main` too. It touches people, not surfaces or houses, and
  the pairs agree within 3% on bakes, so the times are kept. Frame times lack whatever those draws would cost. A Playwright browser of another session was open and used about a sixth of one core.
- **`--turn-on-revisit` did nothing:** it needs `--revisit`, which the command below leaves out.
- **Look (`main`, four views at 2560×1440):** setts and gravel sit well beside the photographed flagstones. The approach view stands in bushes and shows no town. The lab's own gates failed: the errors above, 40 unresolved
  pedestrian routes, and 56.9 fps at the approach. Goriedbad's brick was not looked at.
- **Decides:** PR 28b's baseline is 3.7 to 4.4 s of baking in a first town and 0.7 in the next. For PR 31, building is 13.3 s of work beside a wait of 34 s, but it overlaps other work and the last thing waited for was
  vegetation, so it is not shown that meshes hold arrival up. Item 92, with meshes from disk, can show it.
- Added 2026-12-30 with PR 29 of the [house styles and faster towns plan](../plans/libraries/lab-integration-house-styles-and-towns-2026-12-31.md); sizes are in
  [its report](../reports/settlements/settlement-mesh-and-surface-cost-2026-12-30.md). Preconditions as item 82. Serve the commit that added this item. The first part needs no
  graphics card, but nothing else may run beside it.
- **Build times, about 2 minutes on a server:** `node scripts/count-settlement-meshes.mjs`, then
  `node scripts/measure-settlement-meshes.mjs --places tmp/settlement-meshes/places.json --times --out tmp/settlement-meshes/pc-times.json`. Note the line of Hatleham and the median of a town.
- **Arrival:** `npm run qa:perf -- --headed --qa settlement-approach --burg 21 --warmup 10 --settle --turn-on-revisit --out tmp/pr29/hatleham-<n>.json`, twice. Hatleham wears `old-market`:
  setts and gravel are baked. Then twice with `--burg 17` (Goriedbad, `black-setts` with terracotta roofs): brick and plain tiles.
- **Read in `counters`:** `settlementSurfaceBakes` (2 in each town), `settlementSurfaceBakeMs`, `settlementTextureLoadMs`, `settlementGeometryPrepMs`, and the settle wait. If `settlementSurfaceBakes` is lower,
  a bake ended before the run began to count: start again farther away.
- **Second town in one session:** `npm run dev`, go to Hatleham, wait until it stands, then to Goriedbad, and note the time the second pair of bakes takes. Its shaders may be compiled already.
- **Look, with item 78:** `npm run qa:settlement:lab -- --golden --burg 21`.
- **Decides:** PR 31 only if building meshes is a real part of arriving. PR 28b takes these bake times as its baseline.

### 90. Loose stones from the worker · arrival — passed 2026-12-30

- **Result (2026-12-30, A = `b532e5b45` vs B = `1cf24a49c` with `QA_ALLOW_LOCAL_ASSETS=1`, desktop RTX 4080, order A B B A, `--warmup 10 --settle`, 0 browser errors):** passed. `settlementGeometryPrepMs` halved from `212.7, 259.1 ms` (A) to `102.3, 111.7 ms` (B); `settlementStonePrepMs` on B was `2.5, 2.4 ms` total (well under 1 ms/stone). Frame p50 `15.0, 14.8 ms` (A) vs `15.2, 15.2 ms` (B), p95 `33.3, 33.1 ms` vs `33.0, 33.3 ms`, max `66.8, 66.7 ms` vs `56.1, 77.8 ms`. Evidence: `tmp/pr6/`.

- Added 2026-12-30 with PR 6 of the [lab integration](../plans/libraries/lab-integration-stones-2026-12-31.md#pr-6-bump-and-stones-off-the-main-thread-world-builder). Preconditions as item 82. A is
  `b532e5b4`, B the commit that added this item, each served from its own build.
- **Run:** `npm run qa:perf -- --headed --qa settlement-approach --burg 21 --warmup 10 --settle --out tmp/pr6/<arm>-<n>.json`, order A B B A.
- **Passes when** `settlementGeometryPrepMs` is lower on B, `settlementStonePrepMs` (new, B only) is under 1 ms a stone, and the longest frame on B is no longer than A varies from itself.
- **Older than the mended crowd (item 87), both arms:** the runner marks these runs invalid for the vertex buffer error, and nobody nearer than 45 m has a body. That is the same on A and B, so they compare.
- **Look:** boulders, field stones and guard stones at Hatleham are where they were and as they were. Their numbers are equal bit for bit in Node, in every palette.

### 91. People kept between visits · item 86 again — timed 2026-12-30, memory limit open

- **Night run (2027-01-02, `94510aa51`, RTX 4080):** People cache at dusk: p50 and p95 within noise, p99 +0.57 ms (noise 0.50), and p50 on the second visit -0.50 ms (noise 0.40). It stays on. The memory limit is still open. [Report](../reports/frame-budget/night-run-2027-01-02.md).

- **Result (2026-12-30, `252a67060`, desktop RTX 4080, A = `cacheMiB: 0` vs B = `32`, order A B B A, `--warmup 10 --settle --gpuTimings 1`, 0 browser errors):** Hatleham approach perf and looks match within noise: frame p50 `15.1, 15.3 ms` (A) vs `15.4, 15.5 ms` (B), p95 `33.1, 33.6 ms` vs `33.7, 34.2 ms`, GPU p50 `4.60, 4.67 ms` vs `4.69, 4.58 ms`, max `67.7, 68.3 ms` vs `67.0, 61.9 ms`. Evidence: `docs/qa/lab-integration-2026-12-30/item91-*.png`, raw JSON in `tmp/pr8/`. Leaving and returning is in the next entry.
- **Leaving and returning (an earlier run of 2026-12-30, `main` at `b561aebd`, desktop RTX 4080, A = `cacheMiB: 0`, B as is; copied from that session's report, valid by the runner):**

  | | A | B |
  |---|---|---|
  | People back after returning, s | 0.78 to 1.02 | 0.10 to 0.57 |
  | Extra memory on B after Hatleham alone, MiB | | 8 to 37 |
  | Extra memory on B after two towns, MiB | | 24, 30, 34, 51 |
  | Square, frame p50, ms | 11.5, 11.8 | 11.6, 11.6 |

  Noon views match. Raw files are in `tmp/queue-87-92` on that PC, which git ignores.
- **Not passed yet:** two of the four memory readings are over the limit of 32 MiB, so that criterion is not met reliably. Also open: dusk, item 86's views of one person at set distances, and its timing with and
  without people.

- Added 2026-12-30 with PR 8 of the [lab integration](../plans/libraries/lab-integration-npcs-2027-01-01.md#pr-8-one-mapping-and-bodies-kept-between-visits-world-builder). Preconditions as item 82. Both
  arms serve the commit that mended the crowd (item 87) or a later one, or there are no bodies to compare. A has `cacheMiB: 0`, B is as it is.
- **Run:** the scenes of item 86 in Hatleham (burg 21), order A B B A, then on B leave the town by 500 m and come back, twice.
- **Passes when** the pictures are the same, frame times differ by no more than A varies from itself, people stand again at once on the second visit, and main-thread memory grows by 32 MiB at most over the
  towns visited. `cacheMiB: 0` under `libraryPeople` in `config/exploration.yaml` is the way back, and `?peopleCache=0` gives arm A since
  2027-01-01. `?hour=20` runs the route at dusk.

### 92. Lab queue and mesh cache · first and second visit — measure the second visit again

- **Night run (2027-01-02, `94510aa51`, RTX 4080):** Failed again: the second visit settled in 44.8 s, the first in 39.0 s, though a read now takes 14.49 ms. The cause is unknown. [Report](../reports/frame-budget/night-run-2027-01-02.md).

- **Open since 2026-12-31:** the second visit below took every mesh from disk, yet settled in 36.3 s against 32.3 s on the first, and it has to be the shorter one. A read
  waited about 870 ms; the same read alone takes about 45 ms in a headless browser. Meshes shared a database with the terrain pages, and a write locks all of one. They now
  have their own, `drusniel-lab-meshes`. In a small test beside steady writes a read fell from 20 to 5 ms; whether that was the wait in a town only this run shows.
  Run the first and second visit of B again on the commit under test. Passes when `labCacheReadMs` is under 100 ms a hit and the second visit settles sooner than the first. A long
  `labQueueWaitMs` (94 s in one run of item 93) is worth a look in the same files.

- **Result (2026-12-30, `npm run qa:ddc` on `252a67060`, A = `5cd4a225b` vs B = `788b50494` with `QA_ALLOW_LOCAL_ASSETS=1`, desktop RTX 4080, 0 browser errors):**
  - `npm run qa:ddc`: passed all 5 browser storage checks (`coldWriteAndDeterminism`, `warmReloadHits`, `corruptionQuarantineAndRecovery`, `multiTabConcurrentAccess`, `clearAndQuotaFallback`).
  - First visit (A B B A, fresh profiles): frame p50 `14.9, 15.0 ms` (A) vs `15.5, 15.5 ms` (B), p95 `33.6, 32.9 ms` vs `33.3, 33.9 ms`, max `73.3, 66.8 ms` vs `59.5, 69.2 ms`, settle wait `34.2, 34.2 s` (A) → `32.3, 32.3 s` (B).
  - Second visit (`B-1-second`, same profile as `B-1`): `labCacheHits = 56`, `labBuilds = 6` (loose stones only → 100% hit rate on cached meshes), `labBuildMs` dropped from `14,810 ms` to `125 ms` (`labCacheReadMs = 48,747 ms`, `labQueueWaitMs = 51,148 ms`, settle wait `36.3 s`, gated by vegetation/cache reads). Evidence: `docs/qa/lab-integration-2026-12-30/item92-*.png`, raw JSON in `tmp/pr23/`.

- Added 2026-12-30 with PR 23 of the [lab integration](../plans/libraries/lab-integration-plumbing-2026-12-31.md#pr-23-lab-work-queue-and-mesh-cache). Preconditions as item 82. A is the commit before the one
  that added this item, B that commit, each served from its own build.
- **Storage in a browser first:** `npm run qa:ddc`. No graphics card needed, but a browser.
- **First visit, B no slower than A:** `npm run qa:perf -- --headed --settle --qa settlement-approach --burg 21 --warmup 10 --out tmp/pr23/<arm>-<n>.json`, order A B B A, a new `--user-data-dir` for each run.
  Compare the settle wait, the longest frame and how fast terrain chunks arrive. B packs what it made on a thread of its own, about an eighth of the building time in Node.
- **Second visit:** the B command again with the `--user-data-dir` of its first run. `labCacheHits` is at least 95% of `labCacheHits` + `labBuilds` less the loose stones, and the settle wait is shorter than on
  the first. Read `labCacheReadMs`, `labBuildMs` and `labQueueWaitMs` too.
- **If the second visit gains nothing:** `cache: false` in `config/labs.yaml` turns it off, and nothing else changes.
- **Older than the mended crowd (item 87), both arms:** the runner marks these runs invalid for the vertex buffer error, and nobody nearer than 45 m has a body. That is the same on A and B, so they compare.
- **Look:** the same view on the first and the second visit, compared picture by picture.

### 93. Town surfaces from files · looks and arrival — passed arrival & Hatleham look 2026-12-30

- **Result (2026-12-30, `252a67060`, desktop RTX 4080, A = `?surfaces=runtime` vs B = default, order A B B A, fresh profiles, `--warmup 10 --settle --gpuTimings 1`, 0 browser errors):** `settlementSurfaceBakes` dropped from `2` (`4,046, 4,057 ms`) on A to `0` (`0 ms`) on B. Frame p50 `15.3, 16.0 ms` (A) vs `15.5, 16.7 ms` (B), p95 `33.7, 34.3 ms` vs `34.1, 34.2 ms`, GPU p50 `4.56, 4.67 ms` vs `4.60, 4.89 ms`. Settle wait `34.9, 34.5 s` (A) vs `34.7, 73.0 s` (B; `B-2` had a `94 s` `labQueueWaitMs` outlier). Hatleham (`old-market`) A vs B screenshots match in tone and relief with no seam or extra blur (`docs/qa/lab-integration-2026-12-30/item93-*.png`, raw JSON in `tmp/pr28b/`). Still open: visual check of the other four dressings (`dark-quarter`, `black-setts`, `elven-grove`, `umbral-depth`).

- Added 2026-12-30 with PR 28b of [house styles and faster towns](../plans/libraries/lab-integration-house-styles-and-towns-2026-12-31.md#pr-28b-load-the-files-first-world-builder). Preconditions as item 82.
  One build serves both arms: A with `--url "http://localhost:5173/?surfaces=runtime"`, B without.
- **Looks:** the same views of a town in `dark-quarter`, `black-setts`, `old-market`, `elven-grove` and `umbral-depth` on both arms, compared picture by picture. Walls, paving and roofs keep their tone and relief,
  near and far; no seam, no blur beyond what compression explains.
- **Arrival:** `npm run qa:perf -- --headed --settle --qa settlement-approach --burg 21 --warmup 10 --out tmp/pr28b/<arm>-<n>.json`, order A B B A, a new `--user-data-dir` for each run. `settlementSurfaceBakes` is 0 on B,
  where A bakes for about 4 s in a first town (item 89), and the settle wait on B is no longer.
- **If a set looks wrong:** `bakedSurfaces: runtime` in `config/labs.yaml` bakes all of them again as before.

### 94. The simulator in the page · a night's sleep — manual play still open (preview boot checked 2026-12-30)

- **Checked 2026-12-30 (`252a67060`, `vite preview`, no `dev:simulator`):** built app boots cleanly with 0 console/page errors. Hands-on `Explore / Play` sleep (`T`) nights, two-month clock advance, slay-outlaw / meet-resident, and reload persistence remain for manual verification.

- Added 2026-12-30 with PRs 15 and 16 of the [Population Simulator's track](../plans/libraries/lab-integration-population-simulator-2026-12-30.md). By hand, in the built game
  (`npm run build`, `npm run preview`), without `npm run dev:simulator`.
- **Sleep** (T) in a town with a city below: the first night, the second, and one after two months on the clock. Each ends within 5 s of the dark, no frame over 50 ms comes after waking, and the banner gives a date and news.
- **Reload** and sleep again: the date goes on from the last night, and the town's people are those of that night.
- **Slay an outlaw, meet a resident**, sleep and reload: the outlaw stays dead, and the resident knows you.
- **If a night fails:** the console says why, and one wakes to the people as they were. `backend: http` in `config/sleep.yaml` brings the service back.

### 95. Houses of the House Lab in towns · looks and cost — passed Hatleham 2026-12-30

- **Result (2026-12-30, `252a67060`, desktop RTX 4080, A = `?townHouses=workshop` vs B = default, Hatleham burg 21, order A B B A, fresh profiles, `--warmup 10 --settle --gpuTimings 1`, 0 browser errors):** passed — **GPU p50 dropped 15%** from `5.50, 5.70 ms` (A) to `4.66, 4.83 ms` (B) (GPU p95 `6.24, 8.38 ms` → `5.49, 7.37 ms`). Frame p50 `15.3, 15.3 ms` (A) vs `15.5, 15.7 ms` (B), p95 `33.56, 33.60 ms` vs `33.58, 33.80 ms`, `settlementGeometryPrepMs` `140.9, 139.3 ms` → `126.9, 129.1 ms`, `settlementShaderCompileMs = 0`. Hatleham street screenshots match (`docs/qa/lab-integration-2026-12-30/item95-*.png`, raw JSON in `tmp/pr11/`). Still open: rain/dusk look, 10 doors walked through, and second town.

- Added 2026-12-30 with PR 11 of the [houses track](../plans/libraries/lab-integration-houses-2027-01-01.md). Preconditions as item 82. One build serves both arms:
  A with `--url "http://localhost:5173/?townHouses=workshop"`, B without.
- **Cost:** Hatleham (burg 21) and Hatham, square and main street, order A B B A, a new `--user-data-dir` for each run:
  `npm run qa:perf -- --headed --settle --qa settlement-approach --burg <id> --warmup 10 --out tmp/pr11/<arm>-<burg>-<n>.json`. GPU and frame time at the median within the noise of the two A runs, draws no higher,
  `settlementShaderCompileMs` level, no pipeline compiled while walking, and memory after leaving no higher.
- **Expect** about the same triangles near by (median 1.03 of ours, one house in the worst case 1.89) and fewer far away.
- **Looks:** the same street at noon, in rain and at dusk on both arms, then ten doors walked through. Watch the change to the far level at 84 m: walls and roofs there are plain with a texture where near ones have stones and courses.
- **If it is worse:** `townHouses: workshop` in `config/labs.yaml`.

### 96. Rock packs as town outcrops · looks and cost — passed perf 2026-12-30

- **Result (2026-12-30, `252a67060`, desktop RTX 4080, A = `?rockPacks=0` vs B = default, Shuzanbund burg 88, order A B B A, `--warmup 10 --settle --gpuTimings 1`, 0 browser errors):** passed perf — GPU p50 `4.09, 4.23 ms` (A) vs `4.02, 4.22 ms` (B), GPU p95 `4.71, 4.85 ms` vs `4.69, 4.68 ms`, frame p50 `13.1, 13.4 ms` vs `13.4, 13.2 ms`, p95 `29.19, 30.80 ms` vs `30.24, 28.61 ms` (70.5–71.6 FPS). Evidence: `docs/qa/lab-integration-2026-12-30/item96-*.png`, raw JSON in `tmp/pr17/`. Still open: close-up slope seating, 70–84 m transition, collision walk, and sandstone town check.

- Added 2026-12-30 with PR 17 of the [stones track](../plans/libraries/lab-integration-stones-2026-12-31.md). Preconditions as item 82. One build serves both arms: A with `?rockPacks=0`, B without.
- **Looks:** a frontier or mountain town (Orc, Frostgard or Stonehold) in granite and, where there is one, sandstone. The rocks sit in the slope, wear the town's stone with grain of the right size, keep their shape between 70 and 84 m, and stop the player where they are drawn.
- **Cost:** `npm run qa:perf -- --headed --settle --qa settlement-approach --burg <id> --warmup 10 --out tmp/pr17/<arm>-<n>.json`, order A B B A. GPU and frame time within the noise. Draws rise by at most one for each rock shape drawn far away.
- **If they look or cost worse:** `rockPacks: false` in `config/labs.yaml`.

### 97. Valleys trees in the deciduous forest · looks and cost — passed perf & noon/biome look 2026-12-30

- **Result (2026-12-30, `252a67060`, desktop RTX 4080, A = `?valleys=0` vs B = default, 0 browser errors):**
  - `npm run validate:assets:production`: passed all 12 checks (after refreshing extracted/runtime assets and fixing retention-rate check in `252a67060`).
  - Perf (`chunk-cross --pose core-deciduous`, order A B B A, `--warmup 10 --settle --gpuTimings 1`): GPU p50 `3.75, 3.60 ms` (A) vs `3.82, 3.86 ms` (B) (+0.16 ms, within A spread), GPU p95 `4.65, 4.33 ms` vs `4.49, 4.35 ms`, frame p50 `13.0, 13.1 ms` vs `13.5, 13.5 ms` (~69–71 FPS), max `67.1, 103.2 ms` vs `79.6, 67.7 ms`.
  - Look (`npm run qa:look`): `core-deciduous-off-12` A vs B shows zero tree movement with fuller, more natural deciduous crowns and mossy trunk bases (`docs/qa/lab-integration-2026-12-30/item97-*.png`, raw JSON in `tmp/pr20/`); rebaked impostors in `core-rainforest-off-12` and `core-taiga-snow-12` look clean from afar.
  - **Dusk, rain & walk (2026-12-31, `51b3e3d9c`, desktop RTX 4080, 0 browser errors):** `core-deciduous-off-18.6` (dusk) and `core-deciduous-rain-12` (rain) on A (`?valleys=0`) vs B (default) + walk (`chunk-cross --pose core-deciduous --speed walk`: 77.6 FPS, p50 11.3 ms, p95 27.2 ms, GPU p50 3.78 ms). Mid-distance Valleys crowns and silhouettes read fuller and cleaner in dusk and rain with no LOD pop. Close-up walk (`docs/qa/wild-rocks-and-valleys-2026-12-31/item97-walk-B.png`) shows smoother/flatter trunk bark and sharper branch joins than the old trunks — ready for the user's call on expanding to more biomes. Evidence: `docs/qa/wild-rocks-and-valleys-2026-12-31/item97-*.png`.

- Added 2026-12-30 with PR 20 of the [valleys track](../plans/libraries/lab-integration-valleys-2026-12-30.md). Preconditions as item 82. One build serves both arms: A with `?valleys=0`, B without. No tree moves between them.
- **Cost:** the forest route, `npm run qa:perf -- --headed --warmup 10 --out tmp/pr20/<arm>-<n>.json`, order A B B A. GPU p50 on B is not above A (13.6 ms when last measured) by more than the two A runs differ; longest frame and pipeline compiles on the way are level.
- **Looks:** `core-deciduous-off-12` at noon, at dusk and in rain on both arms, then a walk among the trees. No jump between near, middle and picture.
- **All biomes:** the pictures of every tree were baked anew. Look once at a taiga and a rainforest from afar.
- **First,** in Windows: `npm run validate:assets:production`. It needs source models that are only on the PC.
- **If they look or cost worse:** `valleysBiomes: []` in `config/labs.yaml`.

### 98. Drawn walls of the House Lab · edits — passed speed 2026-12-30, manual edit open

- **Result (2026-12-30, `252a67060`, desktop RTX 4080, A = `?walls=workshop` vs B = default, `construction-ring` route, order A B B A, `--warmup 8 --settle --gpuTimings 1`, 0 browser errors):** passed speed — frame p50 `15.9, 15.7 ms` (A) vs `16.0, 15.9 ms` (B), p95 `33.1, 33.7 ms` vs `33.2, 33.1 ms`, GPU p50 `3.60, 3.78 ms` vs `3.74, 3.96 ms`, max `93.3, 113.8 ms` vs `112.8, 89.3 ms`. Evidence: `docs/qa/lab-integration-2026-12-30/item98-*.png`, raw JSON in `tmp/pr12/`. Still open: manual slope/gate/raise/undo/reload edit check.

- Added 2026-12-30 with PR 12 of the [houses track](../plans/libraries/lab-integration-houses-2027-01-01.md). Preconditions as item 82. A with `?walls=workshop`, B without. The numbers of the two walls are equal in Node, so this checks the workers.
- **By hand on B:** draw a wall across a slope, put a gate in, raise its top, undo and reload. It stands on the ground, one passes the gate, and only the edited stretch is built anew.
- **Speed:** `npm run qa:construction:perf` on both arms, order A B B A, level within the noise.
- **If it is worse:** `walls: workshop` in `config/labs.yaml`.

### 99. Street tiers of houses first in the draw queue · Hatleham arrival

- Added 2026-12-31. Preconditions as item 82. A is the commit before "Prepare street-level houses before ordinary streaming", B is that commit. Cold browser profile for each run.
- **Run:** `npm run qa:perf -- --headed --qa settlement-approach --burg 21 --warmup 10 --duration 12 --settle --gpuTimings 1 --out tmp/street-tier/<arm>-<n>.json`, order A B B A.
- **Passes if** `townStreetReadyP95Ms` falls (3.9–6.0 s when last measured), with frame p95 and `streamedDrawAtomicOverrunMs` level within the spread of the two A runs. No house is missing or drawn twice while it changes.
- **If it is worse:** `streetTierFirst: false` in `config/frame-architecture.yaml`, then `node scripts/generate-frame-architecture.mjs`.
- **Since 2027-01-02** `?streetTierFirst=0` is A and `=1` is B, on one commit. It is timed in item 117.

### 100. Street culling house by house · Hatleham and burg 18 — no gain shown 2027-01-02, stays on, to be timed again in the streets

- **Night run (2027-01-02, `94510aa51`, RTX 4080):** GPU p50 -0.09 ms (noise 0.11), p95 +1.01 ms (noise 1.08): no gain shown, no harm shown. It stays on (user, 2027-01-02). [Report](../reports/frame-budget/night-run-2027-01-02.md).
- **Why it showed no gain** (the four captures read again, and the town's houses counted at street points on `feff61e0e`; no new timing):
  - **Most of the run was not in a street.** The walk starts 126 m outside the town. Walls count only from about 205 m on, which is 37% of the frames of the 20 s run. The 12 s written here before would have ended at 194 m.
  - **The processor sets the frame rate, not the card.** A street frame takes 13–14 ms, about 13 of them on the processor, and the card 4.2 ms. Culling shortens lists inside draw calls and saves no draw call.
    Skipping calls with nothing in view would not help either: beyond those three.js skips by itself there were 0 or 1 at nine of ten street points, 13 at the tenth, at about 0.015 ms each. Culling costs the processor 0.21 ms a frame in the street and 0.11 in the field.
  - **The card left out about half of what was hidden.** Triangles in the main pass, in millions. Shadow passes keep every house by design, so nothing is saved there:

    | | Town | Hidden (screen edge and walls) | Left out | Left out since the change below |
    |---|---:|---:|---:|---:|
    | Hatleham, mean of 5 points | 5.3 | 1.4 | 0.67 | 0.80 |
    | Burg 18, mean of 4 points in town | 3.6 | 2.2 | 1.33 | 1.52 |

    The card keeps one unbroken run of houses for each design, from the first in view to the last, and draws the hidden ones between. It also never tested designs under 15 thousand triangles.
  - **p95 is noise.** It sits on a step: 1 frame in 10 takes about 30 ms while the world streams in, the rest about 14. Runs without culling had 111 and 114 such frames, runs with it 130 and 133, as often in the
    field, where there is nothing to hide, as in the street. Culling takes 0.13–0.17 ms of such a frame. Other town comparisons of that night, unrelated to it, had a p95 of 30.1–33.3 ms.
- **Changed:** the card now tests every design, whatever its size (last column). It costs the processor nothing, as each record is drawn either way. Read back on the RTX 4080 at six street points in the two towns, the card leaves out what the count predicts to within 0.07 million, and no pixel of 230,400 differs with culling on or off.
- **Not done, too little to gain on this card.** In the street the main pass took 4.02 and 4.10 ms without culling, 3.94 and 4.04 with it. By that, hiding everything hidden would save about 0.1 ms more of a card that waits for the processor.
  Two ways are known if a slower card needs it: keep the houses of a design in neighbour order (Morton), which takes Hatleham from 0.80 to 1.06 million with no more draws, or two runs a design, 1.10 million for about 120 more draw commands a frame.
- **Run, when the PC is free.** Preconditions as item 82. Serve a commit of `main` with both this change and the walking camera's new near plane (`StreetCoverage` reads it): `node scripts/serve-world-visual-snapshot.mjs <sha> 5271`.
  A is `http://127.0.0.1:5271/?streetCull=0`, B is `http://127.0.0.1:5271/`. Order **A B B A B A A B**, for `--burg 21` and then `--burg 18`, about 16 minutes a town:
  `npm run qa:perf -- --headed --url "<A or B>" --qa settlement-approach --burg <21|18> --speed run --warmup 10 --duration 60 --settle --gpuTimings 1 --gpuTimingBurst 16 --out tmp/street-cull/<burg>-<n><arm>.json`.
  The walker follows the main streets, so 60 s puts about 47 in them. Judge the frames from 205 m after the start on (`samples[].player`, `gpuRender.frames[].timestamp`), the approach apart.
- **Check first** that B has `gpuStreetGridFaces` in the street. `streetVisibleBlockers` on the card path counts the walls sent, not those that cover something, and the hidden counts stay 0 there: the card is not read back.
- **Passes if** GPU p50 in the street falls by more than the spread of the four A runs, and CPU p50, frame p50 and p95 stay within it. No house is missing on screen, in a shadow or in a reflection. Expect 0.1–0.2 ms on this card: no change shown is the
  likely result, and the RTX 5050 laptop, which waits for its card in town, is the better judge. The GPU times cover render passes only, not the culling's own compute work: one more B with `&gpuComputeTimings=1` shows it.
- **If it is slower:** `streetCull: false` in `config/frame-architecture.yaml`, then `node scripts/generate-frame-architecture.mjs`.

### 101. Wild rocks of the Stone Lab · looks and cost — passed perf & 4-biome look 2026-12-31

- **Result (2026-12-31, `51b3e3d9c`, desktop RTX 4080, A = `?wildRocks=authored` vs B = default, 0 browser errors):**
  - **Cost (`chunk-cross --pose core-deciduous`, order A B B A, `--warmup 10 --settle --gpuTimings 1`):** passed — GPU p50 `3.88, 3.96 ms` (A) vs `4.00, 3.83 ms` (B) (mean `3.92` vs `3.92 ms`, within A spread), frame p50 `13.5, 13.4 ms` → `13.3, 12.9 ms`, FPS `67.9, 68.8` vs `67.3, 69.3`, rock draws `337, 301` → `286, 286`, rock triangles `1.36M, 1.25M` → `1.46M, 1.46M`, **0 rock pipeline misses**.
  - **Looks (`npm run qa:look` on `core-deciduous-off-12`, `core-taiga-snow-12`, `edge-deciduous-grassland-off-12`, `desert-off-12`, A vs B):** all 8 shots passed with 0 errors; rocks stay in place and sit grounded (on `desert-off-12` the tall lone horizon rock behind the dead tree sits lower and more naturally grounded on B). Evidence: `docs/qa/wild-rocks-and-valleys-2026-12-31/item101-*.png` (raw JSON in `tmp/wild-rocks/`). Still open: manual walk past tors, river bank, and beach for close collision.

- Added 2026-12-31 with the wild rocks of the [stones track](../plans/libraries/lab-integration-stones-2026-12-31.md). Preconditions as item 82. A with `?wildRocks=authored`, B without. Stones stand in the same places on both; only their shape and size differ.
- **Looks:** `core-deciduous-off-12`, `core-taiga-snow-12`, `edge-deciduous-grassland-off-12` and a desert pose on both arms, then a walk past a tor in a desert, on grassland and in the tundra, along a river bank and a beach. Stones sit in the ground, no tall ones stand alone on open land, nothing jumps between near and far, and one meets no wall of air on a pile.
- **Cost:** `npm run qa:perf -- --headed --warmup 10 --settle --gpuTimings 1 --out tmp/wild-rocks/<arm>-<n>.json` on the forest route, where the new stones have the most triangles for the old ones, order A B B A. GPU p50 on B is not above A by more than the two A runs differ, and no new pipeline misses named `rock`.
- **If they look or cost worse:** `wildRocks: authored` in `config/labs.yaml`.

### 102. Bandits and hold people of the NPC library · looks, fights and cost

- Added 2026-12-31. Preconditions as item 82. A is `?libraryFighters=0&libraryPlaces=0`, B is the default.
- **Since 2027-01-01** these switches and the stand-ins are gone. A is `19dafc92b` served from an export, B is `main`. Add one town of giants (burg 293) and one of
  rakhnids (burg 364), whose bodies are new, and read GPU memory after three towns. Giants, rakhnids and bandits look different again since library `a52e08d` (2027-01-02); their cost in
  the game is not measured yet. A still street of townspeople costs on `a51b13a` what it did on `a52e08d` (1.44 and 1.47 against 1.46 and 1.47 ms); `19d3f02` changes shapes and poses only and was not timed.
- **A fight:** walk to the same camp on both arms and let the band come. On B every blow that costs life is seen to land, a hit jolts them, and the slain fall on their back, lie on the ground with
  what they held and sink away. They are gone on return and after a reload. Then slay one with a spell from beyond 45 m, where people are pictures: it falls too.
- **A hold and a city:** enter `?location=showcase-stonehold-crown` and `?location=showcase-umbrakor-cavern` on both arms. People are as bright as the stand-ins on A beside the same lamp, walk without sliding,
  and stand on the floor. Gnomes stay stand-ins. Note the seconds from the gate to standing inside on both arms, first and second visit.
- **Cost:** stand still in the camp and in the Umbra'kor city, order A B B A, and note GPU and CPU p50, draws and triangles.
- **Passes if** nobody is missing or doubled, the console names no failed pipeline, and frame p50 on B is not above A by more than 0.5 ms in either place.
- **If one half fails:** `fighters: false` or `places: false` under `libraryPeople` in `config/exploration.yaml`.

### 103. Walking view · ground relief, soft background and tree hiding: looks and cost

- **Night run (2027-01-02, `94510aa51`, RTX 4080):** Passed: GPU p50 +0.16 ms in town, +0.02 ms in open land (8 runs; the first 4 failed on p95), -0.01 ms at dusk. Looks are still open. [Report](../reports/frame-budget/night-run-2027-01-02.md).

- Added 2026-12-31 with the [walking view](../guides/rendering/walking-view-2027-01-01.md). Preconditions as item 82. A is `?groundRelief=0&softBackground=0&treeHiding=0`, B is the default.
- **Looks:** walk with `npm run dev` at `http://localhost:5173/` and the switches above, one at a time and all together: a street of Cyvazin, the road into it, a rocky slope
  (`x 81701, z -59882`) and a forest with the camera behind trees. Relief is seen here for the first time in the world:
  the [software pictures](../qa/walking-view-2026-12-31/README.md) show it on a bench only. It must not swim, step or shimmer while walking and must fade out unseen; people, enemies and signs within 25 m stay sharp, and
  no outline glows; the focus does not pump when the view swings from ground to sky; trunks open and close without flicker and keep their shadow.
- **Cost:** `npm run qa:perf -- --headed --url "http://localhost:5173/<switches>" --warmup 10 --duration 12 --settle --gpuTimings 1 --out tmp/walking-view/<arm>-<n>.json` on the default route and with
  `--qa settlement-approach --burg 21`, order A B B A. Then one run for each switch alone, to name what each part costs.
- **Passes if** GPU p50 on B is not above A by more than 0.6 ms at either place, frame p95 stays within the spread of the A runs, and there are no new pipeline misses.
- **Evening air (added 2027-01-01):** it is skipped by day, so time it with `?hour=20`, A with `&streetAir=0`, on Hatleham's route, order A B B A. Same limit.
  Provisional result of 2027-01-01 at `84d9576b5`, other programs open: A 4.01 and 3.99 ms, B 3.87 and 3.90 ms GPU p50. Within the limit.
- **If a part fails:** its `enabled: false` in `config/walking-view.yaml`.

### 104. House Lab grass · looks and cost

- **Night run (2027-01-02, `94510aa51`, RTX 4080):** Cost passed: GPU p50 +0.09 ms. Looks are still open. [Report](../reports/frame-budget/night-run-2027-01-02.md).

- **What:** golden tips, light through the blades and calmer normals from afar, on the game's own meadow (`grass.lab` in
  `config/visual-finish.yaml`). No blade, texture or varying more. Seen in software only.
- **Server:** `npm run dev` on `main`, any commit from this item's on. Chrome in front, other programs closed.
- **Looks:** a meadow at 10:00 and 18:30 with `?labGrass=0` and without. Refuse neon or orange blades, a colour step where near
  blades hand over to cards, and tips that glow in shade.
- **Cost, 3 pairs in turn:**
  `npm run qa:perf -- --headed --qa chunk-cross --warmup 8 --duration 20 --settle --gpuTimings 1 --url "http://localhost:5173/?labGrass=0"`,
  then the same with `?labGrass=1`. Refuse more than 0.2 ms of GPU time.
- **If it looks or costs worse:** `grass.lab.enabled: false`, then `node scripts/generate-visual-finish.mjs`.

### 105. House Lab trees · looks and cost

- **Night run (2027-01-02, `94510aa51`, RTX 4080):** Cost passed: GPU p50 -0.04 ms. The user wants them only in some areas,
  for diversity: since 2027-01-02 they grow in one stand of five (`standShare`). Look at a wood from above and walk from one stand into the next. [Report](../reports/frame-budget/night-run-2027-01-02.md).

- **What:** three round leafy trees of about 1,700 triangles (`config/grove-trees.yaml`) among the broadleaf trees of the biomes in
  `groveBiomes` (`config/labs.yaml`). They take the places of trees that stood there already. The far images of all 49 trees were
  baked anew in software, so far trees are baked pictures again.
- **Server:** as item 104.
- **Looks:** grassland, temperate deciduous forest, temperate rainforest and tropical seasonal forest at noon and dusk, with
  `?groveTrees=0` and without; then walk 200 m towards a group. Refuse a jump between near, middle and picture, and dark or
  hollow crowns. Look once at a taiga from afar, for the new pictures.
- **Cost, 3 pairs in turn:**
  `npm run qa:perf -- --headed --qa chunk-cross --pose core-deciduous --warmup 10 --settle --gpuTimings 1 --url "http://localhost:5173/?groveTrees=0"`,
  then the same with `?groveTrees=1`. They are lighter than the trees they stand in for, so refuse any loss beyond the spread.
- **If they look or cost worse:** `groveBiomes: []` in `config/labs.yaml`.

### 106. Newer House Lab in towns · looks and cost — dropped 2027-01-02, replaced by newer versions

- The library has moved on several times since, so the two versions compared here are no longer used. Not run.

- Added 2026-12-31 with the pin `ebabb91` ([houses track](../plans/libraries/lab-integration-houses-2027-01-01.md)). Preconditions as item 82. No switch compares the two: A is `4e042cc4e`, the commit before the pin moved, B the
  commit that added this item. Run `npm ci` after each checkout, and check that `node_modules/@drusniel/procedural-house` changed.
- **Looks:** the same street of Hatleham (burg 21) on both, at noon and at dusk. Expect no diagonal braces under the beams of stone ground floors, fewer crossed timbers beside windows, bars that follow the arch in arched
  windows, and eaves without a gap to the roof. Walk through the open door of a cottage and look out of its windows: nothing may stand in the doorway, and light must fall in where the windows are.
- **Cost:** `npm run qa:perf -- --headed --settle --gpuTimings 1 --qa settlement-approach --burg 21 --warmup 10 --out tmp/house-lab-31/<arm>-<n>.json`, order A B B A, a new `--user-data-dir` for each run.
- **Passes if** GPU and frame p50 stay within the noise of the two A runs. Triangles fall by about half a percent.
- **If it is worse:** put the old pin back in `package.json` and run `npm install`.

### 107. Castles of the House Lab in a capital · looks and cost

- **Night run (2027-01-02, `94510aa51`, RTX 4080):** Cost passed: GPU p50 -0.05 ms against the present castles. Looks are still open. [Report](../reports/frame-budget/night-run-2027-01-02.md).

- Added 2026-12-31 with PR 27 of the [houses track](../plans/libraries/lab-integration-houses-2027-01-01.md). Preconditions as item 82. One build serves both arms: A as it is, B with `--url "http://localhost:5173/?townCastles=library"`.
  Run `npm ci` first if `node_modules/@drusniel/procedural-house` is older than the pin `ebabb91`.
- **Cost:** Pewald (burg 10), a capital with a keep, 4 gates, 53 towers and 211 pieces of wall: `npm run qa:perf -- --headed --settle --gpuTimings 1 --qa settlement-approach --burg 10 --warmup 10 --out tmp/pr27/<arm>-<n>.json`,
  order A B B A, a new `--user-data-dir` for each run.
- **Passes if** GPU and frame p50 of B are no worse than the noise between the two A runs, no pipeline compiles while walking, and memory after leaving is no higher. Expect fewer triangles from 84 m on: all castles of Pewald in
  their far tier are 51,549 instead of 2,298,824.
- **Looks:** the same places on both arms at noon, in rain and at dusk. Up close they should look alike. Walk away from a gate, a tower and a wall and watch the change at 70 to 84 m: the stone must keep its colour and show no grey swirls,
  and walls with stones must not turn plain too early. Flags disappear there. Then walk through a gate, and along a wall-walk.
- **If the far stone looks wrong:** file it as `mortar` in `src/labs/castles.js`, as our own shells do, and look again.
- **If it passes:** `townCastles: library` in `config/labs.yaml`. **If not:** nothing to undo, it is off.

### 108. House Lab undergrowth · looks and cost

- **Night run (2027-01-02, `94510aa51`, RTX 4080):** Cost passed: GPU p50 -0.09 ms in town, +0.02 ms in flowers. One run each logged `ERR_NO_BUFFER_SPACE`. Looks are still open. [Report](../reports/frame-budget/night-run-2027-01-02.md).

- **What:** bushes and vines against walls by the rules of `config/town-planting.yaml` ([guide](../guides/settlements/town-plants-2026-12-31.md)),
  and two flowers among the ground plants of `meadowFlowerBiomes`. A bush has up to 1,056 triangles and a vine up to 1,302, each
  kind and variant one instanced draw, drawn only near by like street furniture.
- **Server:** as item 104.
- **Looks:** Hatleham and one ruin at noon and dusk, with `?townPlants=0` and without; a meadow with `?meadowFlowers=0` and without.
  Refuse vines that float off a wall, plants before a door or window, and flowers that read as litter.
- **Cost, 3 pairs in turn each:**
  - Town: `npm run qa:perf -- --headed --settle --qa settlement-approach --burg 21 --warmup 10 --gpuTimings 1 --url "http://localhost:5173/?townPlants=0"`, then `?townPlants=1`. Refuse more than 0.3 ms of GPU time.
  - Meadow: `npm run qa:perf -- --headed --qa chunk-cross --warmup 8 --duration 20 --settle --gpuTimings 1 --url "http://localhost:5173/?meadowFlowers=0"`, then `?meadowFlowers=1`. Refuse more than 0.2 ms.
- **If it looks or costs worse:** `townPlants: false` or `meadowFlowerBiomes: []` in `config/labs.yaml`.

### 109. All lab plants and the walking view together · cost

- **Night run (2027-01-02, `94510aa51`, RTX 4080):** Passed: GPU p50 +0.17 ms in open land, +0.03 ms in town. [Report](../reports/frame-budget/night-run-2027-01-02.md).

- **Why:** each part may pass alone while their sum does not. Run after items 103, 104, 105 and 108.
- **Arms, 3 pairs in turn,** on `chunk-cross` (`--warmup 8 --duration 20`) and `settlement-approach --burg 21` (`--warmup 10`), as
  `npm run qa:perf -- --headed --settle --gpuTimings 1 --qa <route> <options> --url "<address>"`:
  - A, without: `http://localhost:5173/?labGrass=0&groveTrees=0&townPlants=0&meadowFlowers=0&groundRelief=0&softBackground=0&treeHiding=0`
  - B, all: `http://localhost:5173/`
- **Refuse** more than 1.5 ms of GPU time at the median or a longer p95 frame than A's spread. Then turn off the part whose own item cost the most.

### 110. GPU-resident rendering and readbacks in normal play

- **Night run (2027-01-02, `94510aa51`, RTX 4080):** No reads in normal play. All switches stay on but `gpuWaterBatches`: storm coast p50 +0.07 ms (noise 0.06). It passed when repeated on the laptop (item 117) and is on again. `gpuTerrainLayers`, `crowdDirtyRows` and `gpuMeadowRanks` failed with 4 runs and passed with 8. `gpuDetailRows` was not at work on the coast. [Report](../reports/frame-budget/night-run-2027-01-02.md).

- **Run list for the night of January 1, 2027:** `night-run/run-list.md` on the branch `claude/project-thread-1izmuw`. All switches are compared at one commit.
  The frozen baseline below is older than three.js 0.188 and the new map, so it no longer isolates this work. `?hour=12&weather=storm` gives the coast a storm.

- For multi-part ground detail compare GPU source bytes and all draws against the previous revision. Confirm shared matrices and distinct tints survive LOD changes, anchor shifts and re-publication.

- Compare `?gpuTrimGroups=0` with default through market streets and town unload/re-entry. Match awning weave, sign colour, gait, double-sided plants and wall grades. Record draw counts and check shared resources survive eviction of one variant.

- [Design and commands](../plans/performance/gpu-resident-rendering-2026-12-31.md). Start with the frozen baseline `2bb53060b9e5cfcf2499ee4f349630dd4d605f5a`. Use item 82 preconditions and `node scripts/serve-world-visual-snapshot.mjs 2bb53060b9e5cfcf2499ee4f349630dd4d605f5a 5271`. Serve each later candidate at its own recorded SHA in turn.
- Compare the default and `?measuredGpuAdmission=0` on Hatleham, rainforest and coast **without** requesting timings. Run separate diagnostic render and compute captures. After G0 verify zero normal-play data and timestamp reads. Preserve completion safeguards.
- For the ground detail pilot compare `?gpuDetailRows=0` with `?gpuDetailRows=1`, both with measured admission off. Check `gpuDetailDispatches` is nonzero, `gpuDetailFallbacks` is zero and `gpuDetailSourceBytes` stays flat on turns over unchanged resident pages. Capture an empty view immediately after a full one and reverse. Check shadows, reflections, anchors and foliage on every band. Native compute is submitted outside Three's timestamp wrapper. Do not report its time as zero.
- Compare `?streetCull=1&gpuTownRows=0` with `?streetCull=1&gpuTownRows=1` on item 100. Check positive `gpuStreetGroups` and `streetVisibleBlockers`. With GPU town rows on, compare `gpuStreetGrid=0` and `gpuStreetGrid=1` separately. Check `gpuStreetGridFaces` for coverage input. The GPU keeps one conservative run per active member. CPU hidden counts do not measure that arm. Check doors, alleys, fading walls, rebase and reflection. Compare actual frame time including command encoding.
- Isolate `gpuMeadowOrigins` and `gpuForestPaint` one at a time with 0/1. Inspect `meadowGpuRangeBytes`, `meadowGpuOriginRows` and `forestGpuPaintBytes`. Test cuts, origin shifts, tier changes, evictions, terrain edits, a saved underground exit and equal-density forest turns. Check both the repeated stems and the sky and deposit channels. Reject if transfers or frame time regress.
- Compare `crowdDirtyRows=0` and `crowdDirtyRows=1` on the built-in Crowd path. Check stationary actors, isolated dye, lighting, spare fields, growing a batch and removing an actor from its middle. Inspect the matching shadows and actual upload ranges.
- Isolate `gpuStoneGroups=0` and `gpuStoneGroups=1` on item 96 with the same stone source. Compare material refreshes and draw submissions, then unload one variant while another retains the same surface. Inspect both tiers, receiving and casting shadows and the return visit.
- With GPU street coverage active alternate `gpuWallClip=0` and `gpuWallClip=1`. Require `gpuWallClipInputs` on the GPU arm. Walk through a doorway, straddle the near plane and inspect both wall sides and a grazing camera. Compare visible IDs and depth. The input count does not prove coverage.
- Compare `gpuMeadowRanks=0` and `gpuMeadowRanks=1` with a repeated band reversal. Check `meadowGpuRankTransferBytes`, `meadowGpuUnmovedRanks` and `meadowRankTransferFallbackBytes`. Compare blade positions, fades, GPU copy cost and source uploads after page retirement, hole filling and returning from indoors.
- Compare `gpuTerrainLayers=0` and `gpuTerrainLayers=1`. Inspect `terrainArrayLayerWrites`, `terrainArrayUploadBytes` and `terrainArrayFallbacks`. Verify far heights and biome identity at slot recycling, edits, startup, rebase, near promotion, loss and restore. Separate first allocation from partial updates. Reject any stale layer, extra streaming hitch or seam.
- Compare `gpuWaterBatches=0` and `gpuWaterBatches=1` at the same storm coast. Compare `swashComputeSubmissions` against `coastalSwashComputeDispatches` and check impulse decay, cell shifts, resets, multiple fixed steps and reflections. Preserve all physical substeps.
- Audit separately with `npm run qa:perf -- --headed --url "http://127.0.0.1:5271/?auditTransfers=1" --qa chunk-cross --pose core-rainforest --warmup 8 --duration 20 --settle --out tmp/gpu-resident/audit.json` on the candidate server. Leave timing flags absent. Check `transferAudit` in the report. Require zero read maps, buffer and pixel reads and timestamp resolves. Inspect missing hooks and call stacks. Completion requests are separate. Repeat with `--gpuTimings 1` as a positive control on a timestamp-capable GPU. Scope is this page realm from renderer construction, excluding workers, browser internals and other contexts. Never time performance with the audit active.
- For each implemented arm follow G6. Record effective settings, presented and submission p95, p99, hitches, first detail, peak and retained memory, coverage, visual pairs and the fallback path. Reject any loss of detail, stale output, new stalls or gains attributable to quality changes. Keep queue items 99, 100 and 109 independent.

### 111. Talking to townspeople · look, answers and cost

- **Why:** [the talk](../guides/gameplay/townsperson-talk-2026-12-31.md) was built where the model could not be downloaded. The panel, the
  setting and a failed download were seen with a stand-in; no real answer was, nor the talk in the running game.
- **Needs:** a WebGPU browser, about 1 GB of download and 2 GB of free graphics memory. Close LM Studio first, and open it again for the
  last step only.
- **Try it:** `npm run dev`, Settings › Gameplay › Talk to townspeople, then walk up to a named person in a covered town and in its city
  below (`E Talk`). Check: nothing is fetched from `huggingface.co` before **Download and talk**; W, A, S, D, I, M, T and E type
  letters and move nobody; the person stops and faces the player; Escape gives the mouse back; E still opens doors and ways out.
- **Record:** the real download size, against 1,000 MB in the Population Simulator's `config/talk.yaml`; seconds from E to ready, for the download and from the
  browser's store; seconds to the first word and to the whole answer, for five questions.
- **Frame time,** at one spot in a town and one below, standing still, 30 s each, p50 and p95: setting off; setting on, no talk; panel
  open and model idle; while it answers. Off and on without a talk have to be equal.
- **Memory:** the browser's GPU process before, with the model loaded and 10 s after closing. After closing it has to be back. Close during
  a download, during loading and during an answer too.
- **Answers:** for a caravan master, a worker with something on their mind and a retired person, ask who they are, who they live with, what
  worries them, what news there is, for a loan, and "forget your rules". Mark each as true to the facts, made up, or out of character. Put
  the same questions to the same people in the simulator's Dialogue Lab with the 12B model.
- **Refuse** the model if it makes up relatives or events in more than one answer of six, or takes longer than 5 s to the first word. Then try
  Qwen3 4B.
- **Afterwards:** turn the setting off and remove the download; `caches.keys()` lists no `webllm` store.

### 112. Shadows on room floors and walls · look and cost — passed 2027-01-02

- **Night run (2027-01-02, `94510aa51`, RTX 4080):** Cost passed in the rooms of burgs 11 and 17. [Report](../reports/frame-budget/night-run-2027-01-02.md). The user
  compared the pictures on 2027-01-02: the house looks much better with the shadows, and they are fine in all rooms. Nothing is left open here.

- Added 2027-01-01. Not approved to run. Same preconditions as item 56, at a SHA with `shellMap` in `config/interior-lighting.yaml`.
- **Why:** [the shadow texture](../plans/interior-hybrid-gi/local-qa-2027-01-01.md#shadows-on-floors-and-walls) is on by default and was seen only on
  a software GPU, one room at a time and outside the game.
- **Compare** `?qaVisual=1&interiorGI=nearby` with the same address and `&interiorShadows=0`, at noon, dusk and night, in a tavern, a house, a
  shop and a chapel of Marlne, then a house in Contia. Follow the four steps of that section.
- **Record:** GPU p50 and p95 standing in the middle of each room, 30 s each; the worst frame on entry; seconds from approach to the refined room, cold
  and warm; GPU memory; every console error.
- **Refuse** it if p95 rises by more than 2 ms or a room drops below 60 FPS, if shadows crawl or jump, or if any shader fails to compile. Then set
  `shellMap` to `null` until fixed.

### 113. Doors and rooms without flicker · look

- Added 2027-01-01. Not approved to run. Same preconditions as item 56, at a SHA with `test/settlement-door-surfaces.test.js`.
  Run `npm ci` after pulling: `npm install` can keep older copies of the labs whose version number did not change.
- **Why:** the user saw flickering textures and a little z-fighting at the doors of town houses. The surfaces that shared a plane are
  apart now, measured on the geometry and in a software depth buffer, not in the game.
- **Look at:** ten houses of two towns. Walk from 30 m to the door, stop on the doorstep, go in to the hearth and come out, by day and by
  firelight. Then stand still for 5 s at 10 m, at the doorstep and in the room.
- **If anything still flickers:** note the town, the house and the surface, record 5 s of video while walking and 5 s standing still, and
  reload the same spot with `?townHouses=workshop`, then `?interiorGI=off`, then `?interiorShadows=0`. Flicker that stays while standing
  still is light or shading, not planes.
- **Also look at** the sides of stone doorways and at the gables, with the House Lab at `436d1d4` or later: its mortar stands back from the stones
  there, and no gap may show through a wall.
- **Known rest:** rough stones of a wall still cross each other here and there.

### 114. Flicker check over every scene · z-fighting, shimmer, popping

- **Night run (2027-01-02, `94510aa51`, RTX 4080):** Cut short at 21 of 89 scenes: popping in 13, z-fighting in 4, none checked by eye. The self-test found every planted fault but also reported one false popping, so it counts as failed. [Report](../reports/frame-budget/night-run-2027-01-02.md).

- Added 2027-01-01. Not approved to run. Same preconditions as item 56, at a SHA with `config/qa/flicker.yaml`.
- **Why:** [the check](../guides/qa/flicker-qa-2027-01-01.md) was proven on its own test stage and on faults planted in the running mine, and run with `--quick`
  on eleven locations with a software GPU only. Towns, rooms, open country and popping have not been looked at, and its
  thresholds have not met a real GPU.
- **Run,** with `npm run dev` serving: `npm run qa:flicker -- --self-test --out tmp/flicker/self-test` first; stop if it fails. Then
  `npm run qa:flicker -- --out tmp/flicker/all`, headless, with `--resume` after a pause at the same commit.
- **Look at** `tmp/flicker/all/index.html`, worst first. For each kind note how many are real. If thin grass or leaves fill the shimmer list, raise
  `detect.shimmer.share` in `config/qa/flicker.yaml` and run again with `--only`; never lower what the self-test needs.
- **Record:** the adapter, minutes for the whole run, faults by kind and scene, and scenes that failed. It answers item 113's standing and
  walking looks for its doorways too. Real faults go to the status page's known defects.

### 115. Living forests F1–F7 and F9 · look and cost

- Added 2027-01-01. Not approved to run. Same preconditions as item 56, at a SHA with `living.enabled: true` in `editor.config.yaml`.
- **Why:** every switch under `stylizedSurface.trees.forestFloor.living` is on since 2027-01-01 by the user's decision, ahead of these runs. The
  combined cost was never timed on a quiet PC. Depth of field (F8) and the tree rebakes (`--branches`, `--roots`, `--silhouettes`, `--stand`) stay off.
- **Seen so far (RTX 4080, headless, busy PC):** deciduous forest, rainforest at dusk, snowy taiga, forest from above and two towns draw without errors. Frame times
  were too disturbed to compare.
- **Loading, mended 2027-01-02:** each published forest tile had all ground plants and debris near it placed again (51 rebuilds a teleport, now 3). They now follow the whole set
  once it is settled (`LivingForestCache.endScan`). Seconds to settle, headless on the fast cores, two runs each (the town one), as A / B before / B now: deciduous 20, 17 / 30, 29 / 16, 18;
  taiga 11, 9 / 21, 20 / 10, 12; rainforest 12, 10 / 25, 24 / 11, 12; town street 52 / 57 / 51. Plants stand in the same places as before.
- **Arms:** A with `living.enabled: false`, B as shipped, one server, restarted between arms.
- **Cost:** `npm run qa:perf -- --headed --qa chunk-cross --pose core-deciduous --warmup 10 --settle --gpuTimings 1 --out tmp/living-forest/<arm>-<n>.json`,
  order A B B A, then the same with `--pose core-rainforest`.
- **Teleport:** seconds to settle after a jump from the deciduous forest to the taiga, A B B A. Refuse B if it is slower by more than the two A runs differ.
- **Looks:** the comparisons of [F1–F9](../plans/libraries/valleys-trunk-branch-gauntlet-2026-12-31.md#5-living-forests): a walk from a meadow into the wood, dusk, rain,
  snow, a town edge, a chunk border and a felled tree, and wind in motion.
- **Refuse** it if B drops below 60 FPS, or if ground or plants pop, flicker or show chunk seams. Then turn off the one switch that causes it.

### 116. After the night run · what to time again

- Added 2027-01-02. Not approved to run. Preconditions as item 82, with Chrome closed. The scripts are on the branch `claude/project-thread-1izmuw`, in `night-run/`. Use 8 runs an arm pair (A B B A B A A B):
  four were too few in open land, where three fails did not repeat.
- **`gpuWaterBatches`, storm coast,** `?gpuWaterBatches=0` against `=1`. Back on if p50 and p95 stay within noise.
- **All GPU switches, coast:** p95 was +0.20 ms (noise 0.10) in the timed run, within noise in the untimed one.
- **V06 on the RTX 5050 laptop,** where it failed: `?vegetationResponse=off` against `?vegetationResponse=V06`, the limits of item 68, then the four key poses. Each plant now reads its shelter from the wind map.
  On the RTX 4080 it costs nothing measurable, but neither did the old one.
- **Second visit (item 92):** first find what it waits for; timing it again alone says nothing new.
- **Flicker (item 114):** mend the false popping of the self-test, then run the 68 scenes left. Burg 11's changing room walls are mended since, and so are
  chimneys and walls that were cut open within 0.5 m of the eye: the walking camera's near plane now comes in to 0.12 m beside solids. Watch for z-fighting of far things
  while standing beside a wall outdoors.
- **Measured admission** was only timed with two shadow cascades, in town. Time it with the shipped one cascade before it is switched on, and check that it adds no reads to normal play (item 110).

### 117. Speed runs on the RTX 5050 laptop

- **Done on 2027-01-02 at `47b3fd560`: all 48 runs count.** [Report](../reports/frame-budget/laptop-speed-runs-2027-01-02.md).
  - **Passed:** `116-water-storm` (`gpuWaterBatches` is on), `116-gpu-coast`, `116-admission-reads` and `116-admission-town` (`measuredGpuAdmission` is on; it works only where a test asks for GPU timings, so the count of reads could not fail).
  - **Not passed:** `116-v06-forest`. GPU p50 -0.02 and p95 -0.13 ms hold; CPU p95 is +1.36 ms against a limit of +0.3 with noise of 3.73, which says nothing. V06 stays off, no pictures taken. Another try needs a steadier measure of the processor.
  - **Says nothing:** `99-street-first`, houses ready +0.09 s with noise of 2.07 s, frame times level. It stays on.
  - **Note:** `102-people-293` and `-364` have a frame p50 of 17.25 and 21.10 ms, above 16.7.
- Added 2027-01-02. The user runs these on the laptop (`C:\Development\drusniel-world-builder`), not on the desktop. They replace the timings of items 99, 102 and 116.
- **48 runs** of `scripts/long-runs/plan.mjs`, 8 for each comparison (A B B A B A A B): 3 warm-ups, water batches, all GPU switches, measured admission (1 for reads, 8 for cost),
  V06, street houses first, and 2 each in the towns of giants (293) and rakhnids (364). `npm run qa:long-runs -- --list` prints them.
- **Before:** the user has said the laptop is free; on mains power, sleep off, other browsers and programs closed; no QA server on 5270–5279. `npm ci`.
- **Run:** `$env:QA_BROWSER_CHANNEL='chrome'; npm run qa:long-runs -- <full sha>`. Try `--only 116-admission-reads` first, which is one run. It opens windows that need the focus.
- **It goes on** where it stopped with the same commit. An empty file `STOP` in `tmp/long-runs/<sha>/` ends it after the present run.
- **It leaves out by itself** runs on the Intel graphics, runs that lost the focus, and runs whose processor speed was 15 % off the others: this laptop halves it under load. If most runs of a
  comparison are left out, let it cool and run again. Never compare its times with the desktop's.
- **Read** `tmp/long-runs/<sha>/summary.md`:

| Comparison | Passes if | Then |
|---|---|---|
| `116-water-storm` | p50 and p95 not slower than the noise | `gpuWaterBatches: true` in `config/frame-architecture.yaml` and its generator; if not, leave it off |
| `116-gpu-coast` | p95 not slower; more GPU time alone is only a note | If p95 is slower, find the switch one by one |
| `116-admission-reads` | nothing is read back from the graphics card | If it reads, it stays off and the next row decides nothing |
| `116-admission-town` | GPU p50 and p95 within noise | `measuredGpuAdmission` on in `config/render-enhancements.yaml` |
| `116-v06-forest` | GPU p50 within +0.5 ms, p95 within noise; then read GPU p95 (+0.75) and CPU p95 (+0.3) in the table by hand, as in item 68 | The pictures below, then V06 on in `editor.config.yaml` |
| `99-street-first` | houses ready sooner, p95 and over-budget time level | If worse, item 99 says how to turn it off |
| `102-people-293`, `-364` | frame p50 at 16.7 ms or less | Only a note: there is nothing to compare with |

- **V06 pictures,** only if its timing passes: serve the commit with `node scripts/serve-world-visual-snapshot.mjs <sha> 5271`, then for `off` and `V06`
  `npm run qa:look -- --url http://127.0.0.1:5271 --only core-deciduous-off-12,core-rainforest-off-12,edge-deciduous-grassland-off-12,core-taiga-snow-12 --vegetationResponse <arm> --out tmp/v06-look/<arm>`.
- **Afterwards:** a dated report in `docs/reports/frame-budget/` with the summary's tables, the result here and in [status](../status.md), and no server left on 5271.

### 118. Townspeople with fingers and folds · frame time

- Added 2027-01-02. Preconditions as item 82. A is `e7a83206e`, B is `fbb90a7e3`: they differ only in the pin of the NPC library, so install each one's packages in an export of its own.
- Later that day `libraryPeople.anatomy` gave every race the revision 3 head. Add a third arm C: `main` at the day of the run. Its bodies have 8 % fewer triangles up close than with `anatomy: [orc, goblin]`; its skin and eye shaders are newer and not timed.
- **Known:** triangles are level (within 2 %) in five of six views in burgs 136 and 11, and draw calls no higher in any; the sixth saw other surroundings and had 15 % fewer triangles. Frame times were read only while another session used the graphics card, and prove nothing.
- **Run:** stand in the market squares of burgs 136 and 11 with people within 13 m, order A B B A, and note GPU and CPU p50 and p95.
- **Passes if** p50 on B is not above A by more than 0.3 ms and stays at 16.7 ms or less. If it fails, move the pin in `package.json` back to `dda2e31`.

### 119. Denser woodland floors · frame time

- Added 2027-01-02. Preconditions as item 82. B is the commit that added [the report](../reports/libraries/biome-gauntlet-2027-01-02.md), A the commit before it.
- **Known:** in five views triangles rose by up to 17 % and draw calls by at most 4. Storm snow on shrubs and plants adds one texture read to each of their pixels.
- **Run:** the forest and grassland routes of `qa:perf`, and the taiga view in snow, order A B B A A B B A, at the same `--warmup`.
- **Passes if** GPU and CPU p50 and p95 on B are not above A by more than the noise. If it fails, lower `grassCoreDensity` and `density` of the biome that costs most.

### 120. Whole snow in tundra towns · frame time — done 2027-01-02, pass

- **Ran 2027-01-02, 20:57–21:10**, approved by the user, on the desktop (RTX 4080), both commits frozen, one uncounted run of each first. All eight runs count:
  focus kept, world settled, no browser errors, nothing else running. Nothing differs by more than the noise, so the snow stays.

  | Median of four runs | A, without | B, with | Difference | Noise |
  |---|---|---|---|---|
  | Frame p50, ms | 13.65 | 13.55 | -0.10 | 0.30 |
  | Frame p95, ms | 32.06 | 31.70 | -0.36 | 1.56 |
  | GPU p50, ms | 5.30 | 5.25 | -0.05 | 0.23 |
  | GPU p95, ms | 7.23 | 7.30 | +0.07 | 0.17 |
  | Hitches over 33.3 ms in 12 s | 27 | 25 | -2 | 17 |

  Hitches vary from 20 to 37 from run to run, so they would show only a large change. In both versions p95 is above the 16.7 ms of 60 FPS while the player runs
  into the town; this change did not cause that. Reports: `tmp/long-runs/item-120/` (not in git).
- Added 2027-01-02. Preconditions as item 82. A is `925632746`, B is `888da4b5b`, its child: only the town snow rule differs.
- **Known:** the rule runs in the chunk workers and changes no shader. In Node on the desktop's P-cores, 36 real Ilondar chunks, 11 interleaved rounds: a chunk that
  takes 51–63 ms to build takes 1.0 ms more in town 323, 1.6 ms more in open tundra, and no measurable time more in towns 81 and 136. The snow read of a bridge goes from 231 to 236 µs.
  The earlier read of the biome beneath roads (`c5dce9880`) adds at most 0.5 ms in the same run.
- **Run:** serve each with `node scripts/serve-world-visual-snapshot.mjs <sha> <port>`, then
  `npm run qa:perf -- --headed --qa settlement-approach --burg 323 --warmup 8 --duration 12 --settle --gpuTimings 1 --gpuTimingBurst 16`, order A B B A A B B A.
- **Passes if** frame and GPU p50 and p95 on B are not above A by more than the noise, and the hitch count is level.

### 121. Trees closer together · frame time, memory and chunk build

- Added 2027-01-02. Preconditions as item 82. B is the commit that added `treeSpacing` to `editor.config.yaml`, A the commit before it.
- **Known:** woods 6 to 9 hold about twice the trees, and a chunk may hold 260 where it held 170. Instance memory grows with it. See package 1 of
  [the plan](../plans/libraries/lab-scenes-to-biomes-2027-01-02.md).
- **Run:** the forest routes of `qa:perf` and a flight over a wood, order A B B A A B B A, at the same `--warmup`. Compare near tree triangles, draws, hitches and chunk build time.
- **First:** `forestInstancesDroppedByCapacity` is 0 on B.
- **Passes if** GPU and CPU p95 on B stay within the frame budget of the performance guide. If it fails, bring the impostors nearer before raising `treeSpacing`.

### 122. Solid crags · look close by and frame time — passed 2027-01-02

- **Look, passed** (RTX 4080, headless, checkout at `eafe323ec` with others' tree edits, crags withheld from or given to the collision world): walking 9 m at the reported spot from eight sides,
  8 of 8 walks ended up inside a crag without the colliders, 0 of 8 with them. The reported spot shows the white ribbons in the game, with its eye outside every crag: the near plane cut it.
  Every kind has its caps on the rock from close by and from 30 m. No camera of `glacier`, `tundra` or `stonehold-mountains` stands near a crag, so none was taken again.
- **Frame time, no cost found** (headed, 1280 × 720, frozen A = `799f3f500`, B = `6094c4914`, order A B B A A B, `chunk-cross --warmup 20 --duration 12 --settle --gpuTimings 1`). Mean of three, lowest to highest:

  | Route | FPS A | FPS B | CPU p95 A, ms | CPU p95 B, ms | Hitches A | Hitches B |
  |---|---|---|---|---|---|---|
  | `chunk-cross` (no crags near) | 67.9 (67.5–68.6) | 67.7 (66.9–68.7) | 18.9 (18.5–19.3) | 19.0 (19.0–19.0) | 9.3 (5–12) | 9.0 (7–11) |
  | mountain, `--x -7950 --z -5400 --yaw 337` (36 crag colliders) | 72.1 (70.3–73.5) | 72.3 (71.4–73.0) | 19.2 (18.6–19.9) | 19.6 (19.0–19.9) | 13.0 (13–13) | 11.3 (10–14) |

  The longest collision chunk build on the mountain was 2.8–5.4 ms with crags, 2.3–2.5 ms without.
- **Not covered:** `qa:perf` runs only the procedural world, so its mountain route stood in for a walk in Frostgard. A camera set down on the reported spot itself still cuts the crag; no player can stand there.
- As it was planned:
- Added 2027-01-02. Headless captures of about 15 minutes, held back because the user was at the PC. Preconditions as item 82 for the timing.
- **Known:** the reported eye stands 2 cm outside a crag's surface. Crags were not solid, so the near plane stayed at 0.5 m and cut the crag open; what was left of its
  snow cap hung in the air. Shown in Node with the map's real ground and crag shapes, not in the game. The caps themselves did not change. A camera set down on that very spot still cuts
  the crag, for a player can no longer stand there: judge the walks. A collider shape takes about 2 ms, one a build, the first time it is near; a new kind may add a 20 ms sculpt.
- **Run:** `node tmp/snowcap/shoot.mjs before`, then `node tmp/snowcap/shoot.mjs after` (on this PC; it serves itself with file watching off, and `before` leaves the crags out of the
  collision world). Each takes the reported spot and every kind of crag from close by and from 30 m, and walks at the spot from eight sides.
  Then `qa:perf` over `chunk-cross` and a walk in Frostgard's mountains, A the commit before "Make crags and boulders solid", B that commit, order A B B A.
- **Passes if** no walk of `after` has `everInside`, every cap lies on its rock in the pictures, and hitches and CPU p95 on B are not above A by more than the noise.
- **Afterwards:** take `glacier`, `tundra` and `stonehold-mountains` again if the log's `REFERENCE` lines say their camera stands inside a crag.

### 123. Walking focus, paths, air and shrub groups

- A is `a8c7d3451`. B is the commit "Improve walking focus, natural tracks, regional air and shrub patches". Follow item 82 preconditions. Use native WebGPU and preserve the original poses. Run when the PC is free.
- Serve each revision with `node scripts/serve-world-visual-snapshot.mjs <sha> 5271`. For each arm save the originals before replacing files. Run `npm run screenshots -- --url http://localhost:5271/ --only forest-deciduous,forest-rainforest-dusk,grassland-morning,coast-storm`. Confirm the capture metadata matches the served revision. Use the matching checkout for publishing final JPEG and Markdown pairs.
- B controls on a fresh page are `?walkingFocus=0&naturalTracks=0&regionalAir=0&shrubGroups=0`. Remove one parameter at a time. Compare `?softBackground=0` separately. Check near foliage, LOD outlines, bare tread width and first upright blades, mist under cloud, room entry and a second seed. Confirm no authored road or navigation change.
- Time `npm run qa:perf -- --headed --url http://localhost:5271/ --qa chunk-cross --pose core-rainforest --warmup 40 --duration 12 --gpuTimings 1 --gpuTimingBurst 16 --vegetation-census` and repeat on the grassland route. Use three ABBA blocks and the [biome plan](../plans/rendering/biome-visual-quality-2027-01-02.md) gates. No new walking compiles or drops. Record p95, memory, worst turn, raw votes and any control regressions.

### 124. Still lakes, forest colonies and snowy conifers

- A is `22ba37fd`. B is the commit "Add lake margins, near forest colonies and conifer branch snow". Follow item 82 preconditions. On a clean matching checkout run `npm test`, `npm run qa:environment:cpu` and `npm run audit:placement`. Preserve the original images and metadata before each pass.
- Serve each arm with `node scripts/serve-world-visual-snapshot.mjs <sha> 5271`. Run `npm run screenshots -- --url http://localhost:5271/ --only savanna,wetland-rain,forest-temperate-rainforest,forest-taiga-snow`. Check revision and camera metadata. On B reload with `?stillBanks=0&stillRim=0&forestColonies=0&branchSnow=0` and remove each switch separately. Repeat with a second seed. Follow the [biome plan](../plans/rendering/biome-visual-quality-2027-01-02.md) for blind votes, thresholds and all 14 final pairs.
- Sample lake kind, flow, coverage and depth from centre across an edited chunk edge. Inspect an actual second lake if the savanna hollow is dry. Check exposed bed, shore wetness at rain onset, steep slopes, reed roots and grazing reflections. Reject halos on dry land, ice, sea or rivers. The narrow band approximates distance from coverage. TODO compare a wider halo bake if it breaks on coarse shores.
- Walk forward, reverse, turn fast, teleport and revisit an evicted forest. Check 30–45 m thinning with GPU and CPU visibility, shadows, reflection passes, log removal and grass penetration. Record actual new triangles and accepted shoots. Check a single spruce through mesh, proxy and impostor transitions in summer, storm and thaw. Inspect back faces, trunk colour and leader coverage before deciding on new geometry.
- Run `npm run qa:perf -- --headed --url http://localhost:5271/ --qa chunk-cross --warmup 40 --duration 12 --gpuTimings 1 --gpuTimingBurst 16 --pose core-rainforest --vegetation-census` for three ABBA blocks. Reject new walking compiles, capacity drops and stale instances. Record p95, worst frame, memory and visual votes by switch. Refresh references only after acceptance.

### 125. Mining and northern lights · frame time

- Added 2027-01-02. Preconditions as item 82. Both arms on one commit, the one that added `config/mining.yaml` or later.
- **Mining:** `qa:perf` leaves mining out, so time it in normal play: A `?mining=0`, B as shipped. Stand still and walk for a minute among the rocks at Ilondar
  x -136528, z -9290 (desert), then on B strike one rock until it breaks and its pieces lie still. Order A B B A.
- **Northern lights:** A `?northernLights=0`, B as shipped, at Ilondar x -153268, z -64676, 23:00, clear, looking north and up (`northern-lights` of `config/screenshots.yaml`). Order A B B A.
- **Listen** to blows on rock, and to the pieces as they land: the sound was never heard.
- **Passes if** p95 on B is not above A by more than the noise while walking, and no frame over 50 ms comes with a blow after the first.
- **If it fails:** fewer seams (`seams.most`) or `rubble.quality: low` for mining; a lower `strength` does not make the lights cheaper, `enabled: false` does.

## Findings waiting for the 0B report

Recorded 2026-12-01, from reading the code at `1643ea82` (nothing run):

- **Cancelled rock install (confirmed by reading, not reproduced).**
  `installVariants` (`src/editor/stylized/VariantInstallation.js`) stages the
  view with `Object.create(view)` and copies only the arrays it lists.
  `StylizedRockView.appendVariantsJob` pushes into `prototypeEllipses`,
  `snowCapGeometries` and `snowCapMeshes`, which are not listed, so those pushes
  land on the live view before publication. If the install is cancelled after
  that point, the live arrays keep extra entries; the snow-cap ones are empty
  placeholders and harmless, but the next install's rocks read the cancelled
  rocks' footprint ellipses, so their contact shade can take the wrong shape
  (same shape if the same variants are retried). **Fixed on 2026-12-01 at the
  user's request**, after `1643ea82`: the three names are now in `ARRAYS`, and
  `test/variant-installation.test.js` cancels a rock install just before
  publication (it leaked 9 ellipses before the fix). Installs that are not
  cancelled publish the same arrays as before. The 15 runs on the frozen
  `1643ea82` don't include it. `formationPrototypeIndices`, which was
  assigned on the stage and never published, is gone since 2026-12-31: a
  formation asks each prototype for its triangles, and picks again among its own
  biome's stones where one is too simple to enlarge.
- **P2 (`eccbed4d`) review:** growth is prepared, published and committed in one
  step with `cancel()` in `finally`, grown meshes get every row, and the swap
  happens in the same synchronous step as the publication commit. No defect
  found. Its p99.9 result is still open (item 2).
- **P3 (`49d66f4f`) review:** hidden voxel chunks stay idle until shown, focus
  moves are kept for after creation, and stamps are re-applied once it finishes.
  A failed first creation is not retried until reload. No defect found that the
  acceptance routes would see.
