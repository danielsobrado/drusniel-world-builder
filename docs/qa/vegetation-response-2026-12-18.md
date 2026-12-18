# Vegetation response · evidence report

**Updated** 2026-12-18 · **Plan** [vegetation lighting and motion](../plans/vegetation-lighting-and-motion-2026-12-17.md) ·
**Machine-readable status** [vegetation-response-status.json](vegetation-response-status.json) · **Native runs** queued as
[long-run item 68](../long-run-queue-2026-12-18.md#68-vegetation-response--native-acceptance-of-v00-onwards--queued)

`BASE` = `6dccbdc0b13c36b71c1f3c8649e769af128399f5` (the `main` this work started from). Every effect stays off in
`editor.config.yaml`. Nothing here is native GPU acceptance: CPU tests, source checks and synthetic reports only. Status
moves `PLANNED → CPU_PASS → NATIVE_QUEUED → NATIVE_PASS → REVIEWED → ENABLED`; none of the outcomes below permits enabling a
default.

| ID | Status | Implementation | Blocked by / next |
|---|---|---|---|
| V00 | NATIVE_QUEUED | controls, selector, runner, release fixture | `off` parity against BASE on native hardware (queue item 68) |
| V01–V09 | PLANNED | — | V00 |
| V10 | PLANNED | — | V00–V09 |

## V00 · Controls, baseline and evidence

**What landed.**

- `stylizedSurface.vegetationResponse` in `editor.config.yaml` with the plan's proposed values, `enabled: false` and every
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
- Looks jobs whose shots the look fixture lacks (for example `core-rainforest` at 7 h, `stonehold` at 12 h) are reported
  as `BLOCKED` by the live runner until they are added to `scripts/fixtures/environment-look-shots.json`.
- Diagnostic exports (item 6 of V00: sky fill before/after, gap UV/weight, shelter, card reach, reactive weight) arrive
  with the effect that produces each quantity; V00 has no effect to export.

**CPU evidence.**

| Command | Result |
|---|---|
| `node --test "test/vegetation-response/*.test.js"` | 17 pass, 0 fail |
| `node scripts/run-vegetation-response-qa.mjs --validate-only` | `VALID`: 9 jobs; 455 visual, 52 motion, 180 perf captures planned; 507 synthetic reports accepted, 2,028 negative controls rejected |
| focused suites (`understory-shadow-transmittance`, `foliageCalibration`, `biomeContract`, `biome-looks`, `plant-motion`, `taa-reference`) | 58 pass, 0 fail |
| `npm run qa:environment:cpu` | 1 fail, `test/gpu-compute-budget.test.js` "renderer bindings do not affect standalones or another renderer"; fails identically on BASE without these changes (pre-existing) |
| `npm test` | stopped part-way at the user's request to free memory: 3,837 passed, 10 failed, none in files this row touches (impostor cull If/Else body, asset and town exports, GPU pressure, renderer bindings). Rerun the full suite before the combined V01–V03 candidate |

```yaml
id: V00
status: NATIVE_QUEUED
baseSha: 6dccbdc0b13c36b71c1f3c8649e769af128399f5
candidateSha: null
blockedBy: []
nextCommand: long-run queue item 68 (BASE vs candidate off, native)
reviewerVerdict: PENDING
```
