# Vegetation response · evidence report

**22 December 2026 · V06 off on perf, V02's CPU bursts fixed (`laptop-rtx5050`, `62780713`).**
- **V06 FAILED:** alone against `off`, GPU p50 +1.39/+1.88/+1.09 ms and CPU p95 +3.77/+1.56/+1.55 ms (limits 0.50 and 0.30). It reads 12–16 ground texels per plant vertex. Off until its exposure comes from one precomputed lookup.
- **V02:** the 3 ms certification bursts are spread over frames (`50d78398`); its GPU, CPU and frame medians are within limits. Its blocker fixture passed on `8e21638d`.
- **V03+V05+V07:** GPU, CPU and frame medians within limits. **V09:** CPU p95 median +1.09 ms with split signs, inconclusive.
- **Repeated with 240 GPU samples a run (`bd943f2e`), same limits:** V06 fails GPU p50 (+0.69), GPU p95 (+1.37), CPU p95 (+4.79) and frame p95 (+3.10); at equal route positions it costs +1.36 ms GPU. The shipped set passes GPU p50 (+0.05) and p95 (+0.52) and **fails** CPU p95 (+1.72), frame p95 (+1.48) and hitches (+22.5).
- **Gate resolution on this laptop:** two identical builds fail at least one metric 83 % of the time, never through GPU. The set's CPU and frame deltas are inside that noise; its hitch count is above it. **The user accepted the set on 2026-12-22** with those failures on record; limits unchanged.
- **Hitches unresolved** for the single arms: identical runs differ by up to 27 and the limit is 0.
- **V04 (`021a3355`, rebaked atlases):** look passes on four poses; perf **FAILED** (GPU p50 +0.77, GPU p95 +0.85, CPU p95 +2.51, frame p95 +2.62). It stays off, so the shipped set is final.
- **24-pose release run (`021a3355`):** 23 of 24, 0 errors. `wetland-rain-12` **FAILED** its rain-to-dry ground ratio (0.802, limit 0.80; `off` 0.772). V02 causes it by moving the shade in the dry view; the rain view is unchanged.
- **Motion of the shipped set:** within 1 % of `off` on rainforest gust and pan, no regression.
- **V10 closed:** the user accepted the wetland result on 2026-12-23. V02 stays on, the failure stays on record and the limit is unchanged. Tables: [queue item 68](../../queue/long-run-queue-2026-12-24.md).

**21 December 2026 (later) · V09 mip blocker fixed, V01 failure located (CPU, `8d28da37`).**
- **V09 release blocker 2 (prototype 16 mip 5):** fixed in `8d28da37`. A coarse mip's alpha scale moves whole bins, and two texels tied at 125 let mip 5 reach only 11 or 13 of 11.59 covered texels; the builder took 11 (94.90 %). It now lifts tied texels one at a time (ties by index, same 8× gain cap) when a level ends more than half a texel from its coverage. The 40 albedo mip chains are rebaked: lowest practical-mip coverage 98.76 % of level zero, `test/exploration-runtime.test.js` passes. Level zero and colour are unchanged; the KTX2 atlases pick it up at the item 70 rebake. V09's remaining blocker is its motion gate (`NO_GAIN`).
- **V01 perf failure located:** in the three `perf-each` blocks the extra CPU is render submission (p95 +2.6 to +8 ms against the A runs), while scenery update stays within 0.3 ms and CPU update p50 within 1.6 ms. The canopy build and WSC work are not the cost. The suspect is the companion texture binding V01 adds to every outdoor receiver material. Next: profile render submission with and without that binding before retrying V01. V01 stays off; status `FAILED`.

**21 December 2026 · motion suite, remaining look poses and perf (`laptop-rtx5050`, `43435e1a`); V01 off on perf.**
- **Motion:** V02, V06 and V08 within noise on every clip measured; shipped default within noise. V09 `NO_GAIN` (−0.3 %/−0.4 % on rainforest pan/gust; the gate's ≥10 % is not met). `all` regresses rainforest gust +4–7 %, recheck after the V04 rebake. Noise now comes from a repeat of `off` (`a2b16993`).
- **Look:** V06 and V07 4 of 4, 0 errors; V07 within noise, V06's differences are sway pose only.
- **Perf:** shipped against `off` **FAILED** in all three blocks (GPU p50 +2.8–4.5 ms, CPU p95 +9–13 ms, frame p95 +7–11 ms). Per feature: **V01 FAILED** (CPU p95 over the limit in all three blocks, GPU p50 +1.1 ms mean) and switched off; V02 needs two more blocks; the others sit within single-block noise. Details and evidence paths: [long-run item 68](../../queue/long-run-queue-2026-12-24.md#68-vegetation-response--native-acceptance-of-v00-onwards--done-accepted-2026-12-23-v02-v03-v05-and-v07v09-on-in-main-v01-v04-and-v06-off-perf).
- **Not cleared yet:** shipped rerun without V01, V02 blocks 4–5, the fixture captures (harness `197f9463`), the V04 rebake.

**20 December 2026 · V02 fixed & re-enabled, V04 WebGPU storage conflict fixed, native visual clearances (`laptop-rtx5050`).**
- **V02 (`fb3c6db5`, `3ff53fc3`):** fixed per-texel floor height caster sweeps in `sunPermission.js` and preserved existing canopy sunfleck breakup on blocked texels for ground/understory/meadow receivers (while outdoor solid receivers still withhold transmission/depth/edge on `permit = 0`). Verified natively on RTX 5050 across all 6 previously failing canopy poses (`tmp/vegetation-response/fb3c6db5/laptop-rtx5050/v02-verify`); re-enabled `V02: true` in `editor.config.yaml`.
- **V04/all WebGPU fix (`c21109b2`, merged `a7899ec1`):** fixed `instancePivotWorld` (`distanceNormals.js`) binding `StorageInstancedBufferAttribute` as a vertex attribute (which caused 1,855 WebGPU validation errors and a black `town-off-12` frame under `all`). Also stripped rock `tangent` attributes in `StylizedRockView.js` (`3ff53fc3`) for WebGPU's 8-vertex-buffer limit.
- **Visual clearances (`3ff53fc3` / `a7899ec1`, RTX 5050):** `off-url` & `off-repeat` **24/24 PASS, 0 errors**; `V05` (4/4), `V08` (4/4), `V09` (4/4) PASS with 0 errors and all within noise; `V06` (2/4) & `V07` (3/4) PASS with 0 errors on completed poses; `all` (7 key poses incl. `town-off-12`) **0 errors** and `town-off-12` restored (`3.22` vs noise `2.05`). Unattended `--headed` Perf ABBA blocks, motion clips, and occlusion/visibility fixtures remain open. See [CF ledger](close-foliage-2026-12-20.md) and [queue item 68](../../queue/long-run-queue-2026-12-24.md).

**Updated** 2026-12-23 · **Plan** [vegetation lighting and motion](../../plans/vegetation/vegetation-lighting-and-motion-2026-12-18.md) ·
**Machine-readable status** [vegetation-response-status.json](vegetation-response-status.json) · **Native runs** queued as
[long-run item 68](../../queue/long-run-queue-2026-12-24.md#68-vegetation-response--native-acceptance-of-v00-onwards--done-accepted-2026-12-23-v02-v03-v05-and-v07v09-on-in-main-v01-v04-and-v06-off-perf)

`BASE` = `6dccbdc0b13c36b71c1f3c8649e769af128399f5` (the `main` this work started from).
Latest native-tested code: `a7899ec163603e3a0080136bd39cb3e5afadd5db`.
V02, V03, V05 and V07–V09 are enabled in the shipped configuration. V01, V04 and V06 are off on perf.
Use `?vegetationResponse=off` for the control.

| ID | Status | Implementation | Blocked by / next |
|---|---|---|---|
| V00 | NATIVE_PASS (`laptop-rtx5050`) | controls, selector, runner, release fixture | perf ABBA pass (`92e11f76`); visual `off` against BASE within noise at all 24 views (`d084fd16`); re-verify on `desktop-rtx4080` |
| V01 | FAILED (perf, `laptop-rtx5050`), off | field, filter, palette, receiver routing and seasonal updates (`e862b403`, `e4f05bc2`, `b2302123`) | CPU p95 +2.2–6.9 ms in render submission; profile the companion binding |
| V02 | ACCEPTED in the set (`laptop-rtx5050`) | gap field, certifier, wrapper routing (`8c63ce7e`), collision caster feed and WSC job (`ab16d7f7`), receivers (`34bd8749`) | blocker fixture passed (`8e21638d`), motion within noise; wetland rain gate failed and accepted; a late collider clears permission in the same frame (CPU test in V02.test.js, not captured on the GPU) |
| V03 | ACCEPTED in the set (`laptop-rtx5050`) | directional transmission by response class (`770fe73f`) | look 24 of 24 (`6058a5ad`), GPU within limits |
| V04 | FAILED (perf, `laptop-rtx5050`), off | leaf/cluster/crown normals by distance (`f025dbe7`) | look passes; GPU p50 +0.77 ms on rebaked atlases, needs a cheaper normal graph |
| V05 | ACCEPTED in the set (`laptop-rtx5050`) | soil pigment from cover, wet-shade moss (`beb1fcd3`) | look 4 of 4 (`a7899ec1`), GPU within limits |
| V06 | FAILED (perf, `laptop-rtx5050`), off | sheltered motion including flowers and card sheen (`3b60afd1`, `09b03ea9`) | motion and look within noise; GPU p50 +1.39 ms, needs one precomputed exposure lookup |
| V07 | ACCEPTED in the set (`laptop-rtx5050`) | understory stops toward biome body (`3320203f`) | look 4 of 4 (`43435e1a`), GPU within limits; proxy colour table unverified (missing source models) |
| V08 | ACCEPTED in the set (`laptop-rtx5050`) | sky fog and quantized reach (`870a0a3e`, `149565e3`) | look and motion within noise; fog fixture: no visible change, saving not met; sealed rooms never reduce (by design) |
| V09 | ACCEPTED in the set (`laptop-rtx5050`) | flutter and arriving meadow ranks (`53bfbbcf`, `09b03ea9`) | motion gate `NO_GAIN`, no regression; kept on by the user's acceptance of the set |
| V10 | ACCEPTED, one gate failure on record | effective selection and paired route scoring (`fe22f9c8`) | 24-pose run 23 of 24 on `021a3355`; the wetland rain gate failed (V02) and was accepted by the user 2026-12-23 |

## Final-test readiness on 2026-12-19

- **Cache and scheduling** (`3bbc1f98`). Restore canopy bytes and validate the seasonal and soil inputs before reuse. Check the sun-shadow budget between caster batches and invalidate unfinished work when terrain changes.
- **V04** (`c696cb86`). Paired live crowns and cards converge across the complementary fade. The existing per-instance channel carries the overlap flag and snow. Both shader backends build. The bake material omits the live handoff node.
- **V05** (`296d98b9`, `80bc3c73`). Near, mid, provisional and baked far terrain share the live meadow pigment. Paths, rock, snow and water reduce the available soil. Only the incoming pigment receives the far layer's existing height and wetness shading. No additional texture sample was observed in the test graphs.
- **V07** (`ef71538f`, `30d9a88f`). A canopy body calibrated toward itself is unchanged. The live instance tint carries that body to the card. Tests compare it with fill and distant lobes for custom IDs 32 and 254. Cache keys now include colour, aridity and snow. Resident placements survive sliced generation without contaminating synthetic entries.
- **V10** (`92a2ac6d`, `31ceb732`). Each controlled scene, hour, clip and LOD direction gets a separate output key. Invalid noise and zero baseline contrast cannot pass. The temporal percentile uses fixed histogram scratch space. A synthetic 1600 × 900 × 120 sequence returned the expected p95 over 171,360,000 adjacent-pixel comparisons. This reused input buffers and measured no renderer performance.

### Release blockers

1. **TODO · Rebake for item 70.** The 40 existing impostor payloads passed validation. Required provenance no longer lists missing inputs (2026-12-19, `laptop-rtx5050`): 12 of the 14 tree GLBs match the desktop runtime manifest hashes, and only `alpine/tree10.glb` and `tree11.glb` differ (re-exported from repo-local donors), alongside eight changed source files. A rebake resolves those; no CC0 replacement trees were needed. `toktx` 4.4.2 is unpacked without admin rights at `%USERPROFILE%\tools\ktx-software-4.4.2\bin\toktx.exe` (pass it as `TOKTX`). `dd3f6045` reports them together. `ba22a1a1` stops a partial install from overwriting the proxy colour table. Restore the complete runtime pack, check the proxy colours, then rebake and validate on the acceptance machine. The tracked atlases are unchanged.
2. **DONE (`8d28da37`) · Prototype 16 at mip 5.** Per-texel coverage settling, rebaked mips at ≥ 98.76 %. Was: The 32 × 8 fallback mip has 11 covered texels against 11.59082 expected, or 94.90% of level-zero coverage. The test requires 95%. The next two alpha values are tied at 125 below cutoff 128. Follow V09's frozen-camera sweep with temporal AA disabled before changing assets. No threshold was relaxed.
3. **Done · Complete native evidence.** The fixture layout, analytic masks, clip schedules and scoring exist. The browser motion driver exists (`scripts/run-vegetation-motion-clips.mjs`, `--suite motion`, `8155d257`) and passed its grassland smoke on `eefa7b3a` (calm 0.0075 and rebase 0.0134 error against the converged reference); the motion arms ran in full on `43435e1a` (6 clips × 4 poses an arm) and the occlusion and visibility fixtures were captured on `8e21638d` (queue item 68). Town and sealed-room sightlines remain unproven. No hardware run or rollout decision was made here.

## 2026-12-19 implementation and verification

- **V01 and V02** (`b2302123`, `efd30bcb`). The canopy field follows whole simulation days and uses the meadow growth profiles. Palette changes invalidate pending reuse. Upload admission includes the 65,536-byte companion. A blocked corner vetoes the entire four-tap footprint even when its interpolation weight is tiny. Night, a replacement feed, edited margins or terrain invalidate permission. The terrain march tests each interval against the lowest ray height in that interval. A cached bound on the slope of a bilinear heightfield can clear the first interval inside one page. Corrupt or incomplete pages fail closed. Inspect the positive-work gate on slopes and page seams because conservative bounds can suppress visible gaps.
- **V06 and V09** (`09b03ea9`). Flower sway and flex use shelter at the unwrapped root. The distant card highlight follows the gust while its silhouette stays fixed. Newly published blade and card ranks start with the maximum reactive weight and return to the motion response over the publication fade. Retained ranks keep their prior response. Matching a numeric mask alone no longer qualifies a material as foliage. Shader tests generate WGSL and GLSL with the production multiple-render-target layout. They do not execute GPU draws.
- **V08** (`149565e3`). The first live provider uses the sky's own exponential fog. The bound covers the start of the proposed fade, card extent and the longest camera corner ray. An unsupported projection, missing fog, an underwater swap, active interior budget or clearing fog restores normal regional reach. The CPU fixture moved the fade end from 240 m to 156 m, with 160 m tile membership, and restored it in one update. Those are synthetic distances. The published-card counter measures batch publication. Use a separate vegetation census for submitted work and the 10% gate.
- **V00 and V10** (`fe22f9c8`). The manifest now pairs wetland with rain, taiga with snow and forest with storm, each with a clear control. The original Cartesian product added six nonexistent looks. Validation resolves all named visual jobs against the release matrix. Captures check the effective flags, providers, consumer registration, overrides and look verdict. Registered consumers do not establish nonzero visual impact. Performance summaries retain source hashes, ABBA deltas and control deficits by route. A split metric triggers two more blocks on its route. Fewer than four passing blocks on a split five-block metric is inconclusive. The runner stops at a failed or inconclusive verdict.
- **Town route decision.** The look fixture places `town` in Ilondar. The procedural `chunk-cross --pose town` command fails before launch. The runner now uses the existing `settlement-approach --burg 18` route for both sides, verifies the reported burg and keeps the normal town look for visual checks. Treat this as a separate approach measurement. It cannot be compared directly with a static town capture or pooled with procedural routes.

### Reproduce the CPU checks

All four commands exited 0 with no test failures or skips. The first 133 tests are included in the 664 focused tests. The environmental suite overlaps the focused tests.

```sh
node --test --test-reporter=spec test/vegetation-response/*.test.js
node --test --test-reporter=spec test/vegetation-response/*.test.js tests/worldSurfaceContextPr3.test.js test/meadow*.test.js test/postprocessing/*.test.js test/understory-shadow-transmittance.test.js tests/foliageCalibration.test.js tests/biomeContract.test.js test/biome-looks.test.js test/plant-motion.test.js test/perf-qa-*.test.js test/perf-vegetation-census.test.js test/*look*test.js test/ground-contact-*.test.js test/exact-visual-cache.test.js test/tree-{surface-quality,impostor-bark-light,crown-harmony,surface-effects}.test.js tests/treeImpostorRuntime.test.js test/instance-pool-growth.test.js test/terrain-material-*.test.js test/terrain-provisional-far-color.test.js tests/forestLeafTint.test.js test/{stylized-cluster-hlod,sliced-hlod-builds,derived-cache-hlod,tree-impostor-source-inputs,continuous-lod-integration}.test.js tests/continuousLodTransition.test.js test/tree-atlas-{colors-output,publication}.test.js test/exploration-alpha-coverage.test.js
npm run qa:environment:cpu
node scripts/run-vegetation-response-qa.mjs --validate-only
```

The environmental suite passed 385 tests. Validation planned 416 visual entries, 364 motion entries and 180 initial timing runs. It accepted 780 synthetic reports and rejected 3,120 negative controls. Forest recipes (90), bush proxy meshes (23), changed-file ESLint and whitespace checks passed.

The broader fast suite did not complete at `workshop-procedural-shapes`. Separate runs exposed missing rock assets, the mip failure above, asset registry and trail grading failures. No repository-wide pass is claimed.

### Next execution order

1. **Captured on `8e21638d`; the late collider is covered by a CPU test (`V02.test.js`) · V02/V08.** Original task: build the controlled occlusion and visibility scenes from the plan with production materials, WSC, collision readiness, region masks and submitted-card census. Test a late collider, a clearing fog bank and a reopened doorway. Keep the sealed-room reduction disabled until the indoor controller can certify every sightline.
2. **Run on `43435e1a`: `NO_GAIN` · V09.** Original task: record the six deterministic motion clips with the reference jitter sequence. Exercise the missing sun-facing cameras and border traversals. The live motion suite and the two controlled scene jobs still return a blocking failure.
3. **Done 2026-12-23 · V10.** Original task: follow queue item 68 with a fresh frozen candidate. Recheck control parity, then V01, V02, V03 and p0. Record positive work, noise, grounding and blocking masks, then run timings, cold starts, resource and compile checks. A passing timing summary alone cannot approve rollout. Keep V04 off until the item 70 bake is verified.

## V00 · Controls, baseline and evidence

**What landed.**

- `stylizedSurface.vegetationResponse` originally landed in `editor.config.yaml` with `enabled: false` and every
  feature off. Parsed by `src/editor/stylized/forest/vegetationResponseSettings.js`: unknown keys, non-finite and
  out-of-range numbers, wrong ordering (sky canopy pair, sun-height pair, history pixels, normal distances, the wind
  chain `min ≤ floor ≤ edge ≤ crown ≤ exposed ≤ max`) and normal rows not summing to 1 fail with the full YAML path. The
  whole block is validated even while disabled, at the editor configuration boundary (`validateEditorConfig`) and again
  where `trees.foliageCalibration` is configured (`StylizedSurfaceViewBase`). Absence disables everything.
- `vegetationResponseSelection.js`: `vegetationResponse=off|V01…V09|p0|all`. One ID enables that effect and only the data
  providers it reads (`canopyColourField` for V01/V02, `sunPermission` for V02); a provider never enables another visual
  effect. Malformed selections throw. Honoured only in development builds and only with a QA entry parameter
  (`qaVisual=1`, `qaEnvironmentLooks=1`, `vegetationLodQa=1` or a perf `qa=` route); otherwise ignored and reported.
- `vegetationResponse.js`: resolved once in the `StylizedSurfaceViewBase` constructor, before any vegetation material.
  The report gives the requested arm, effective effects and providers, configured defaults, a 64-bit digest of the parsed
  block, the active path (`legacy` or `vegetation-response`) and the fallback reason. Numeric controls become frame
  uniforms only when a graph asks for one, so a disabled effect binds nothing. Lab overrides are absolute, validated as a
  whole, and reset on `null` or reconfiguration. Graphs record themselves with `markVegetationResponseConsumer`, which
  refuses a disabled effect. Exposed to QA as `__worldVisualQa.vegetationResponse()` / `setVegetationResponseParameters()`
  and `__editor.vegetationResponse()`.
- `config/qa/vegetation-response.yaml`: frozen capture settings (seed 4217, 1600 × 900, DPR 1), the plan's thresholds and
  the eight capture jobs plus the perf routes.
- `scripts/run-vegetation-response-qa.mjs` with `scripts/lib/vegetation-response/` (`cli`, `manifest`, `plan`, `report`,
  `live`, `url`, `release`). `--validate-only` checks the manifest, expands every suite with every arm and runs synthetic
  reports plus four negative controls per capture; it imports no browser code. Live `visual` drives
  `run-environment-look-qa.mjs` per server and arm, BASE-without-override against candidate `off` first; live `perf`
  drives `run-perf-qa.mjs` in ABBA blocks for `p0`, `all` and the release comparison. Both refuse non-frozen servers,
  a reused output directory and source drift, and exit nonzero on any missing output.
- `--vegetationResponse` on `qa:look`, `qa:vegetation:lod`, `qa:vegetation:lab`, `qa:vegetation:matrix` (forwarded to
  every child sweep), `run-shade-breakdown-qa.mjs` (arm `B` only) and `qa:perf`, set on the page navigation and logged
  with the effective arm after startup.
- `serve-world-visual-snapshot.mjs`: `QA_VEGETATION_RELEASE_IDS=V01,…` rewrites only the `enabled` and `features` lines of
  the archived block before hashing, records `vegetationReleaseIds` in `/__worldVisualSource`, and rejects duplicate or
  unknown IDs.

**Known limits, recorded rather than hidden.**

- The deterministic occlusion/visibility fixture scene and the motion clip harness are not built yet. Live runs report
  those jobs as `BLOCKED` and exit nonzero; they land with V02/V08 (fixture) and V09 (clips).
- All named stills resolve. The extra backlight facings and border traversals still need a dedicated driver.
- Diagnostic exports (item 6 of V00: sky fill before/after, gap UV/weight, shelter, card reach, reactive weight) arrive
  with the effect that produces each quantity; V00 has no effect to export.

**Historical V00 CPU evidence before the capture-plan fixes.**

| Command | Result |
|---|---|
| `node --test "test/vegetation-response/*.test.js"` | 17 pass, 0 fail |
| `node scripts/run-vegetation-response-qa.mjs --validate-only` | `VALID`: 9 jobs; 455 visual, 52 motion, 180 perf captures planned; 507 synthetic reports accepted, 2,028 negative controls rejected |
| focused suites (`understory-shadow-transmittance`, `foliageCalibration`, `biomeContract`, `biome-looks`, `plant-motion`, `taa-reference`) | 58 pass, 0 fail |
| `npm run qa:environment:cpu` | 384/384 pass after `ac4488ac` fixed the pre-existing `test/gpu-compute-budget.test.js:60` typo (previously 1 fail on BASE) |
| `npm test` | stopped part-way at the user's request to free memory: 3,837 passed, 10 failed, none in files this row touches (impostor cull If/Else body, asset and town exports, GPU pressure, renderer bindings). Rerun the full suite before the combined V01–V03 candidate |

```yaml
id: V00
status: NATIVE_PASS
baseSha: 6dccbdc0b13c36b71c1f3c8649e769af128399f5
candidateSha: d084fd1618072c967221351f9daecde5f57668b9
perfCandidateSha: 92e11f76d2aefe19848c9616a32cada353f803c0
blockedBy: []
nextCommand: run-vegetation-response-qa.mjs --suite visual --arms p0 --machine laptop-rtx5050 (on 5270/5271)
reviewerVerdict: PENDING
```

**V00 native perf gate (`laptop-rtx5050`, 2026-12-18 — PASS):**
- Frozen `BASE` (`6dccbdc0b13c36b71c1f3c8649e769af128399f5`, `harnessSha: 92e11f76`, `sha256: 50c6c0ea...`, port `5270`) vs frozen `CAND` (`92e11f76d2aefe19848c9616a32cada353f803c0`, `sha256: d826255e...`, port `5271`), both with `QA_ALLOW_LOCAL_ASSETS=1` and `QA_IMPOSTOR_SIGNATURE=tree-impostor-v10-9899ce6a` (`40/40` impostors loaded from asset on every arm).
- Adapter: `NVIDIA GeForce RTX 5050 Laptop GPU` (`nvidia blackwell`, driver `32.0.16.2147`), Chrome `159.0.8154.108` (`QA_BROWSER_CHANNEL=chrome`), `0` browser errors, `focus: true` on all 4 arms.
- Route: `chunk-cross`, `core-rainforest`, `dense-forest`, `--warmup 40 --settle --duration 20 --gpuTimings 1 --hitchMs 16.667`.
- Evidence: `tmp/vegetation-response/92e11f76/laptop-rtx5050/v00-perf/{A1,B1,B2,A2}.json`.
- Results (ABBA delta `(B1 + B2 - A1 - A2) / 2`):
  - `A1`: `23.42 FPS`, frame `p50 41.05 / p95 70.36 ms`, GPU `p50 15.508 / p95 30.564 ms`, CPU `p95 62.16 ms`, `468` hitches
  - `B1` (`off`): `23.80 FPS`, frame `p50 39.45 / p95 69.50 ms`, GPU `p50 15.936 / p95 26.141 ms`, CPU `p95 62.00 ms`, `474` hitches
  - `B2` (`off`): `23.57 FPS`, frame `p50 39.80 / p95 71.85 ms`, GPU `p50 15.753 / p95 23.231 ms`, CPU `p95 63.30 ms`, `467` hitches
  - `A2`: `24.41 FPS`, frame `p50 38.70 / p95 75.68 ms`, GPU `p50 15.189 / p95 21.147 ms`, CPU `p95 62.83 ms`, `484` hitches
  - **Deltas:** GPU `p50 +0.496 ms` (limit `≤ 0.50 ms`, PASS), GPU `p95 -1.169 ms` (limit `≤ 0.75 ms`, PASS), CPU `p95 +0.155 ms` (limit `≤ 0.30 ms`, PASS), frame `p95 -2.345 ms` (limit `≤ 0.50 ms`, PASS), hitches `-5.5` (PASS). This historical single block met the delta limits. It cannot establish zero overhead or performance on the current candidate.

## V01 · Canopy-coloured indirect light

**What landed.**

- `forest/canopyFill.js`: the plan's formula as a pure reference and a matching TSL graph.
- `forest/canopyFillPalette.js`: a 256-entry linear table per terrain ID (`vegetationRamp.body`, then `biomeLooks.canopy`, else neutral grey), with a revision. The meadow calendar now supplies its seasonal transform.
- `worldSurfaceContext/WscCanopyCompanion.js` + `groundContact/wscCanopyBuild.js`: the RGBA8 linear companion (RGB canopy colour, A reserved for V02 at 0). Built row by row with the WSC window, copied on reuse, published by the rebuild cache's store (the texture's own data is the reuse source: one build buffer, one published buffer, one GPU texture, 65,536 bytes). A palette revision change invalidates reuse. Field disposal clears it; a world without the provider frees it.
- `forest/canopySkyFill.js`: the one receiver entry point. Returns a per-channel factor on the shared sky colour (the filter scales with S, so this equals filtering the full irradiance), with the canopy weight masked by the WSC window. Overcast is the eased storm level, snow the laid storm snow. Returns null while V01 is off, so the graph is the original one.
- Routed through `foliageLight.js`: `groundFillLight` (terrain near, medium and far; meadow blades and cards, which also tint their own sky term; contact caps, which call it), `treeBarkEmission` (trunks, debris, proxies, impostor bark), `rockShadeEmission`, `understorySurfaceEmission` (both the per-vertex and the passed-in WSC sample paths), `buildingShadeEmission` (town kit, paving, settlement buildings; far stand-ins with `ambient: false` stay untouched). Scattered receivers add one vertex varying when V01 is on; terrain and meadow read the field in the fragment, where their canopy already lives.
- Shoreline: the exposed bank is terrain and takes the terrain path; water materials do not call these functions, so the water BRDF, reflections and underwater are untouched.

**Not routed, recorded.** Outdoor characters and crowd people are lit by the scene hemisphere light, not by this fill (`character/materials`, `people/worldPersonMaterial.js`); there is no shared fill to filter without adding a path. `BLOCKED` for actors until one exists.

**CPU evidence.** `node --test "test/vegetation-response/*.test.js"`: V00 17/17, V01 15/15. V01 covers luminance error ≤ 0.5 %, channel shift ≤ 18 %, identity ≤ 1e-6 for zero coupling (no canopy, no sun, full snow, indoor, share 0), neutral/black/missing/invalid inputs, overcast scaling, monotone border fade, TSL against the reference, palette precedence and linear decoding, companion allocation only with the provider, reuse invalidation on a palette change, and graph walks proving `off` reads no companion texture while `V01` reaches ground, bark, rock, understory and building receivers; negative controls for swapped inputs and another effect.

**Laptop check (Vite dev server on 5174, Claude browser pane), 2026-12-18.** Correction: this pane's WebGPU adapter is the laptop's **Intel gen-12lp integrated GPU**, not the RTX 5050, so these notes are a functional check on the iGPU, not an RTX 5050 result. Not acceptance.

- With `?qaVisual=1&vegetationResponse=V01` the app starts, reports the `vegetation-response` path, and records live consumers `barkAmbient`, `ground`, `meadowBlade`, `meadowCard`, `terrain`, `understory`, `understoryAmbient`. No shader, pipeline or binding error in the console.
- The laptop checkout had no optimized runtime models (`public/assets/**.glb` are build outputs), so trees and ground cover did not load and the WSC canopy read 0 at the `core-deciduous` pose: nothing to tint, no visual comparison possible there.
- `npm run optimize:runtime-assets` cannot rebuild them here: the unoptimized sources are absent too (first missing: `/assets/grass-scene.glb`).
- Playwright's Chromium is not installed here, so the look and perf runners could not start. `run-environment-look-qa.mjs` exits 0 with `passed: false` when the browser fails to launch; the vegetation response runner still fails such a run because its report has none of the requested shots.

## V02 · One moving field of sunlight

**What landed (`8c63ce7e`).**

- `forest/sunGapField.js`: the plan's chain. The receiver point is projected along the sun to the floor (height in world metres, clamped to `maxReceiverMetres`, sunY floored at 0.25). It is displaced along and across the prevailing wind with `branch`/`leaf` amplitudes and phases, scaled by the normalised wind strength, and faded by `smoothstep(minSunY, fullSunY, sunY) · (1 − overcast)`. The floating-origin share of each phase is reduced modulo 2π once a frame on the CPU in doubles (`updateSunGapField`, from `vegetationVisualTime`, so QA freezes it), and its share of the sample point is reduced modulo the noise wrap, so shaders only see render-space metres. `sunGapSampleCpu` is the double-precision reference.
- `forest/sunPermission.js`: the conservative certifier. For a texel it requires known canopy, a finite floor, a known caster list and a clear terrain upper bound. Casters are tested against the bin's centre ray, inflated by `blockerMarginMetres` plus distance × tan(half the bin's diagonal), so the whole 2° bin is covered, not sampled rays. Terrain is marched along the bin's lowest ray with a radius-aware upper bound. Anything unknown gives 0.
- `forest/sunGapShadow.js` + `understoryShadowTransmittance.js`: when V02 is on and a receiver has a canopy gate, the wrapper reads the gap noise at the moving sample point and multiplies the gap by the motion fade. It reads permission at the projected point without the offset, using the minimum of all four permission taps and a validity check. Zero permission gives the raw solid shadow: no transmission, no depth, no edge breakup. Families: terrain, meadowBlade, meadowCard, understory, winterPlant. V02 off builds the original graph.

The later caster feed and receiver commits below supersede the initial field-only implementation.

- The motion gate (≥ 2 % of gap-mask pixels change by > 0.02 in 2 s) and the 09:00/16:00 adjacent-shadow and wall-branch inspections need the native capture.

**CPU evidence.** `node --test "test/vegetation-response/*.test.js"`: 46/46, V02 14/14.

- Co-linear rays at 0, 0.5, 2 and 5 m agree within 0.01 m, including after a 1.2 Mm rebase through the TSL graph.
- Calm holds still at the input point; a frozen clock reproduces; wind moves the sample within the two amplitudes; a low sun or overcast stops the motion.
- Flat fixture (24 m soil, roof at 3 m, wall): no certified texel in solid shadow, ≥ 20 % of the clear canopy patch certified, zero when casters, canopy, floor or terrain are unknown, an up-sun hill blocks, a caster off the centre ray but inside the bin blocks.
- Graph walks: `off` reads neither the gap phase nor the companion; V02 reads both in terrain, meadow and understory wrappers; an ungated receiver is untouched; V01 alone does not move the gaps.

Related suites (shadow, meadow, terrain, foliage, understory, winter, TSL rules): 412/414. The two failures do not touch V02 files: `ImpostorCullNodes.js:13` in `tsl-conditional-bodies` (also fails on BASE) and `forestLeafTint` "biomes outside the table stay untinted" (leaf-tint table, not touched here).

### V02 · Caster feed (`ab16d7f7`)

- **Feed.** `forest/sunCasterFeed.js` holds one registered source. `CollisionP2Bootstrap` registers the collision world when it creates the runtime and releases it on dispose. The source vouches for a region only when trees, rocks, objects, constructions and settlements (or kit towns) all have collision components, and `checkAabbReadiness` says every owner chunk under it is built. It returns the AABBs of blocking and walkable colliders. Triggers are excluded, and crowns have no collider. The runtime now lists its `components`.
- **Region.** It covers the window plus, for each bin corner, the up-sun reach of a solid standing up to `MAX_SOLID_CASTER_METRES` (60 m) above the highest resident terrain. The 60 m limit is the assumption; a taller solid outside that reach would be missed. At low sun the reach leaves the collision ring (radius 1 chunk), so nothing is certified there.
- **Shadows.** `rasterizeCasterShadows` sweeps each box down-sun for each bin corner, from the box itself to where its top meets the window's lowest floor. It is grown by `blockerMarginMetres`, half a texel and the arc bulge (sweep × bin spread), and marked row by row. A test checks that every exact shadow point of an 18 m box over the whole bin is marked. With 9 m trunks at 8 m spacing, 48 % of the floor is marked.
- **Terrain.** `wscTerrainUpperBound.js` bounds the terrain by the highest vertex of every cell touching the queried square (a cell never rises above its corners). It returns NaN where any of that terrain is not resident, and tracks changes to resident buffers, chunk coordinates and page revisions.
- **Job.** `wscSunPermission.js` keys certification on window generation, sun bin, feed revision and terrain revision. Any change clears alpha in that frame. Certification runs row by row under the WSC slice deadline into scratch and is published whole through the publication budget. A new WSC window zeroes alpha in its build buffer, so reused texels never carry old permission. Counter `wscSunPermissionTexels`.
- **Residual risk for the native blocker test.** A solid whose mesh draws (and casts) before its collider is committed is not in the feed for those frames. The test must cover a building streamed in late.

CPU: V02 18/18 (job: certifies open ground, clears in the frame a wall arrives, recertifies when it leaves, clears without a feed or with V02 off; family completeness). Collision suites 256/256.

**Laptop finding, fixed in `af58755a`.** On this laptop, walk mode showed "Preparing the ground… 1 chunk left" forever. `public/assets/rocks/donor/rocks.glb` is absent (git-ignored, built by `scripts/prepare-donor-rock-assets.mjs` from `F:/Development/grass-test`, which is not here). The rock blockers raise "Required rock assets failed", so every tree manifest fails and no trees draw; this is also why the V01 laptop check saw none. Tree and rock collision deferred each chunk forever instead of failing. They now raise the same error, and the HUD shows "Collision failed in 0:-1: Required rock assets failed: …". A rock layer that settled with no rock models builds empty.

### V02 · Receivers (`34bd8749`)

Blade and card shadows take height from the blade or card root, not the terrain under each vertex. Bark, rocks, exterior settlement masonry and town kits take the gap field through `applySunGapSolidReceiver` (interiors never do). CPU: V02 21/21.

## V03–V09 · Implementation history

Each row builds no new node while it is off, so `off` stays the BASE graph; each has its own `test/vegetation-response/Vnn.test.js` with a negative control (another row alone changes nothing). `node --test "test/vegetation-response/*.test.js"`: 93/93. Related suites, run per row: V03 189/189, V04 134/134, V05 230/230, V06 129/129, V07 183/183, V08 142/142, V09 278/278.

- **V03** `forest/leafTransmissionResponse.js`. Response class (broadleaf, needle, fern) from an explicit species key or the family. The gain is from growth, dryness, wetness and snow, and the increment is reserved from direct diffuse. Wired to crowns and impostors (`TreeFoliageSurface`), meadow blades and cards, and understory. Tests cover class order, gain order, zero light, and energy within 2 % over 64 directions.
- **V04** `forest/distanceNormals.js`. Crowns keep the leaf and puffed cluster normals and gain an unpuffed envelope; shrubs use their lobe normal for both. Rows `normals.near/mid/far` apply by camera distance to the instance pivot (read from the instance matrix). The calibrated blend scales cluster and crown once, and the rest returns to the leaf. Normalized, with a leaf fallback. The live impostor handoff is described above.
- **V05** `forest/vegetationSoilPigment.js` applies body then litter using the same masked coverage as the terrain evaluator. Rock and bark moss use the existing rain and canopy coverage once.
- **V06** `weather/wind/windExposure.js` (re-exported by `worldWindState`). The gate values hold: 1/0.65/0.22 at the root, 1.08 crown, 0.45 lee. Applied after stiffness and before each existing clamp, so bounds hold. Covers trunk and crown (shared), the branch and leaf layers (never re-multiplying the sway), rigid plants, tufts and blades. Flower motion and card sheen now use the same exposure field.
- **V07** `forest/biomePaletteResponse.js`. Green understory stops of biomes without an authored ramp lean toward the biome body. Luminance is kept, saturation change is at most 0.08, and the correction fades with ground snow.
- **V08** `meadow/cardVisibilityReach.js` and `cardVisibility.js`. Per-reason proof, hysteresis, immediate restore on a cut, teleport or fast turn, and the minimum with the regional limit. Tile membership is quantized and the fade continuous. The fog provider is connected. The forest proof landed in `ec04c2a3`. Town and indoor certification remain open.
- **V09** `forest/foliageReactive.js`. Grass blades, crowns, bushes and understory write their own MRT `material` output with a flutter-aware reactive value. The TAA resolve is unchanged. Meadow publication now changes history locally. The cutout mip sweep and per-species flutter remain open.

## Acceptance machines (2026-12-18)

At the user's request, native acceptance tracks every machine in `config/qa/vegetation-response.yaml` `acceptance.machines` (RTX 4080 desktop and RTX 5050 laptop). **Interim rule (user decision, 2026-12-18):** while the desktop is unavailable (~10 days), a pass on `laptop-rtx5050` alone (against its own BASE run on the laptop, with unchanged thresholds) is sufficient to switch features on; re-verify on `desktop-rtx4080` when available. Plan: [acceptance machines](../../plans/vegetation/vegetation-lighting-and-motion-2026-12-18.md#acceptance-machines); queue item 68 updated.

- `run-vegetation-response-qa.mjs` requires `--machine`, records it in `summary.json`, and rejects any look or perf capture whose recorded WebGPU adapter is not that machine's (vendor and architecture), is a fallback, or is missing.
- **Hybrid laptop GPU.** Without a flag, Chrome on this laptop gives WebGPU the Intel gen-12lp; with `--force_high_performance_gpu` it gives `nvidia blackwell` (the RTX 5050). Measured with installed Chrome 2026-12-18. The flag is now in `PERF_CHROMIUM_GPU_ARGS` and the look runner. It has no effect on a single-GPU desktop.
- **Browser.** Playwright's Chromium 151 (`chromium-1234`) is installed. Its headless shell runs but gets no WebGPU adapter. Its headed `chrome.exe` will not start on this laptop: Windows reports an incorrect side-by-side configuration (Smart App Control is in evaluation mode). The laptop row sets `browserChannel: chrome` (installed Chrome), passed to the runners as `QA_BROWSER_CHANNEL`.
- **Assets.** Initially 95 of the 128 runtime models were absent on the laptop. After rebuilding the Poly Haven scans and trees in Blender 5.3, rebuilding the 15 repo-local donor models directly from `public/assets/gods-end/Assets/` and donor rocks (all 8 rigged characters, alpine `tree10`/`tree11`, all 4 tropical groundcover models, and `pebbles.glb`), generating deterministic repo-local fallback GLBs for the remaining 22 Sketchfab flora plants and 2 rigged flying birds (`scripts/build-fallback-assets.mjs`), and publishing via `npm run prepare:local-assets`, **all 128 of 128** runtime GLBs are now on disk (`validate-assets.mjs` passes with 0 missing models). Note that the 24 generated fallback GLBs and Windows-rebuilt GLBs differ in SHA-256 from the desktop `assets/runtime-asset-manifest.json`; when the desktop is accessible again (~10 days), `public/assets` can be synced if desktop hash parity is needed.
- `desktop-rtx4080` assumes Dawn reports Ada as `lovelace`; the first desktop run confirms it or fails with the recorded value.
