# Close foliage · testing handoff for the next AI

**20 December 2026 · CPU CHECKS & DONOR CAPTURE COMPLETE (`afa2eae8`) · shrub tier coverage & native A/B pending**

- **2026-12-20 update (`laptop-rtx5050`, `afa2eae8`):**
  - All §1 CPU checks passed: `test/close-foliage/*.test.js` + `tests/biomeContract.test.js` (23/23), `run-close-foliage-qa.mjs --validate-only`, `validate:impostors` (40/40), `validate:tree-atlas-colors` (47 scenes), `validate:bush-proxy-lobes` (23 meshes).
  - Fixed `distanceNormals.js` (`c21109b2`, shared with `hierarchy`) so `instancePivotWorld` reads `StorageInstancedBufferAttribute` via storage instead of vertex buffer, and fixed `capture-close-foliage.mjs` (`afa2eae8`) to exclude blossom-only variants (`flower-01.glb`, `flower-02.glb`).
  - `capture:close-foliage` exited 0 (`0` missing). `build:close-foliage` produced **50 converted records (all `tree` tier)**, **68 preserved**, and **`0` blocked**. `validate:close-foliage` failed with `Error: No detail for required tier shrub` because every bush/shrub donor was preserved (`No confirmed leafy card pair in mixed material`). Keep `shrubDetail`, `treeDetail`, and `hierarchy` off until shrub donor coverage and item 70 atlas parity are resolved.

Read the [implementation plan](../../plans/vegetation/close-foliage-geometry-and-lighting-2026-12-19.md), [queue items 68–70](../../queue/long-run-queue-2026-12-26.md) and repository instructions first. The objective is to remove hard lighting seams at arm’s length, keep leaf structure and gaps against the sky, and preserve the original placements, distant forest and near-to-far transitions. Run the integrated comparison once. Do extra work only on a demonstrated failure or missing measurement. Do not start GitHub Actions.

## What is actually on main

- Enabled in the code candidate are `tone`, `edge` and `optics`. Check daylight, nighttime and wet highlights first. No visual result has been observed yet.
- `hierarchy` and V04 are off pending the matching tree atlas. `shrubDetail` (includes leafy ground cover) and `treeDetail` are off pending the close packs. Leave the separate V02 change intact. No source GLBs, atlases, pack files or synthetic results were committed here.
- Six focused CPU tests passed on the earlier implementation. Syntax checks also passed at that point. CF09–10, including new donor tests, capture, residency changes and the review runner, have not been executed. No integrated build, production asset validation, browser, GPU or performance claim. The first run below is required for the final revision.
- Conversion grows blades and twigs on generated tree lobes with attachment points. It bends disconnected planar card pairs and keeps their UVs. Mixed cards must clear the leaf test on both triangles. Unsupported donor anatomy stays in place. Do not count preservation as new geometry. A fern helper exists, but production ground sources do not yet supply generated frond scaffolds. The code does not infer a rosette, cane or several woody stems from arbitrary GLBs. Report actual coverage per family. Use the existing placement seed fallback for exposure when interpreting results.

The first parent of CF01 is `ae831bd10499eb39ae71540f98b562940ff398b8`. Each following row uses the preceding commit as its first parent. CF09 also incorporates concurrent QA load retries from `08bcbf8b021c440d66aa54ee167df9cc10ca817c`. Compare against that latter main revision to keep unrelated changes out of the comparison. No revision has received native acceptance.

| Phase | Implementation | Scope |
|---|---|---|
| CF01 | [`21f64ba265915f880e686f7a0eacb0ceaa1010ef`](https://github.com/danielsobrado/drusniel-world-builder/commit/21f64ba265915f880e686f7a0eacb0ceaa1010ef) | Settings, QA selectors, snapshots |
| CF02 | [`fa0aedf449e6c8aadb618bb53c2bafc305457010`](https://github.com/danielsobrado/drusniel-world-builder/commit/fa0aedf449e6c8aadb618bb53c2bafc305457010) | Pigment, height grading and sky edge |
| CF03 | [`b4cb4fe80908bb4e535ee400f12cb920ee410c32`](https://github.com/danielsobrado/drusniel-world-builder/commit/b4cb4fe80908bb4e535ee400f12cb920ee410c32) | Distance normals and atlas handoff |
| CF04 | [`f072fdb8724b74f5d8df7ca1e1b98ad987770aeb`](https://github.com/danielsobrado/drusniel-world-builder/commit/f072fdb8724b74f5d8df7ca1e1b98ad987770aeb) | Transmission and wet highlights |
| CF05 | [`0ee3473f441203da994bc4e595e1d76141d688e9`](https://github.com/danielsobrado/drusniel-world-builder/commit/0ee3473f441203da994bc4e595e1d76141d688e9) | Source anatomy and seeded growth |
| CF06 | [`fc99c5bd96d2c8fee9353982b210b3d031512dfc`](https://github.com/danielsobrado/drusniel-world-builder/commit/fc99c5bd96d2c8fee9353982b210b3d031512dfc) | Blades, bent cards, coverage and binary packs |
| CF07 | [`b914266d204701f36966ea82bf7efba75984ad67`](https://github.com/danielsobrado/drusniel-world-builder/commit/b914266d204701f36966ea82bf7efba75984ad67) | Residency, instancing, transitions and limits |
| CF08 | [`71a0fe1dc9dff5fba206c2130a73de7c2c633eb1`](https://github.com/danielsobrado/drusniel-world-builder/commit/71a0fe1dc9dff5fba206c2130a73de7c2c633eb1) | Paired stills, motion and timing runner |
| CF09 | [`98bcd8fd075a388d2ef0e614258c92f67fcffb2d`](https://github.com/danielsobrado/drusniel-world-builder/commit/98bcd8fd075a388d2ef0e614258c92f67fcffb2d) | Source verification, mixed cards and publication safeguards |
| CF10 | [`d5e3c8655fb34f0ef5d33dbf8f9b6394d11f8ebe`](https://github.com/danielsobrado/drusniel-world-builder/commit/d5e3c8655fb34f0ef5d33dbf8f9b6394d11f8ebe) | Placement verification, approach and paired review sheet |

## 1. Run the small checks first

Use a complete local checkout on main with the pinned Node and package lock. Keep concurrent work. Check `git status --short --branch`, fetch origin and fast-forward only in a clean checkout. For a dirty checkout use a separate worktree. Check that CF10 is an ancestor. Record HEAD, machine, browser, adapter, driver and local asset state. Use PowerShell from the repository root. Set the same variables in each terminal.

```powershell
$BASE = '08bcbf8b021c440d66aa54ee167df9cc10ca817c'
git merge-base --is-ancestor d5e3c8655fb34f0ef5d33dbf8f9b6394d11f8ebe HEAD
git diff --check "$BASE..HEAD"
node --test "test/close-foliage/*.test.js" "test/vegetation-response/*.test.js" tests/biomeContract.test.js
node scripts/run-close-foliage-qa.mjs --validate-only
node scripts/run-vegetation-response-qa.mjs --validate-only
npm run validate:impostors
npm run validate:tree-atlas-colors
npm run validate:bush-proxy-lobes
```

Stop a failing command and fix its narrowest cause. Recheck that command only. Confirm that the dry runner lists both `townControl` and `town`, all motion cases and six feature groups. Also run the pinned ESLint on changed JS/MJS. Confirm the production material builder and both render backends compile after asset preparation. Do not use the code-only candidate as an integrated release comparison. Inactive groups must fail that comparison.

## 2. Prepare the real inputs once

Use an authorized quiet GPU window for the browser, baking and native checks. Recheck the latest queue first. On the laptop only, use `$env:QA_ALLOW_LOCAL_ASSETS='1'` if item 68 requires it. Record every common asset hash. Never override the impostor signature, QA feature arm, edge calibration or renderer. Keep an untouched copy of the old published data in a separate worktree. Run the existing prototype 16 mip 5 frozen-camera check with temporal AA off before changing any cutouts. Retain the 95% threshold.

Start the first command in a dedicated terminal. Use another terminal for the rest. The capture opens a disposable production-loader page on the local dev server. It pins variants and writes the source inventory to `tmp/close-foliage/sources`.

```powershell
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

```powershell
npm run capture:close-foliage -- --url http://127.0.0.1:5173
npm run build:close-foliage
npm run validate:close-foliage
npm run build:close-foliage -- --stage tmp/close-foliage/repeat
git diff --no-index --exit-code tmp/close-foliage/stage/manifest.json tmp/close-foliage/repeat/manifest.json
```

The second offline build checks determinism against the same source inventory. Each build validates content hashes. Inspect both manifests and the inventory. Reject missing sources, duplicate keys, blocked records, stale source or generator digests, absent variants, invalid alpha planes, digest drift and unsupported bindings. Check KTX2 readback orientation, alpha cutoff and mixed leaf classification against the source. Check 16 projections per record, median coverage change ≤5%, every view ≤10%, no lost occupied quadrant, and attachment ≤1 mm. Verify license and material provenance against the source asset records. Count eligible, preserved, converted and blocked per family. A single record in a tier does not prove complete family coverage. If an intended family has no converted geometry, record the donor key, extend its extraction using section 5 of the plan, and repeat only the affected preparation checks.

## 3. Stage one compatible release

Only after the above checks pass, run `npm run build:close-foliage -- --publish`. This copies geometry under `public/assets/close-foliage` and replaces its manifest last. It does not publish to GitHub. Include only referenced binaries, verify the tracked paths and keep raw capture inputs in tmp. Archive or remove unreferenced files from the staged change only.

In the local candidate set `stylizedSurface.vegetationResponse.features.V04` and `stylizedSurface.closeFoliage.{hierarchy,shrubDetail,treeDetail}` true. Add V04 to the V00 SHIPPED expectation in `test/vegetation-response/V00.test.js`. Preserve the other shipped values. Recheck the atlas donors, normal encoding, visibility alpha, colour and coverage against the old bake. Do not hand-edit a signature.

```powershell
npm run bake:impostors -- --timeout 1800
npm run validate:impostors:required
npm run validate:assets:production
npm run validate:close-foliage
npm run qa:environment:cpu
npm test
npm run build
git diff --check
```

Run the grouped CPU/build checks once at integration. If blocked, retain the previous working data and leave dependent switches off. Record the exact command, error and missing inputs. Otherwise commit the reviewed generated data, manifests, sourceInputs, switches and expectation together locally. Use that clean commit as CAND. Keep both revisions immutable for the comparison. If unrelated rendering changes have landed, prepare a matched control with only CF changes absent and record both full SHAs before measuring.

## 4. One integrated native pass

Select `desktop-rtx4080` if available, otherwise `laptop-rtx5050`. Use the same physical GPU, foreground, resolution, settings and driver for both sides. A laptop result applies to that laptop. Reject a software adapter, iGPU, lost focus, hidden tab, stale sources, partial downloads or device loss. Run each server in its own terminal with the variables defined. Use a third for the checks and runner.

```powershell
$BASE = '08bcbf8b021c440d66aa54ee167df9cc10ca817c'
$CAND = (git rev-parse HEAD).Trim()
$MACHINE = 'desktop-rtx4080'
$OUT = "tmp/close-foliage/$CAND/$MACHINE"
node scripts/serve-world-visual-snapshot.mjs $BASE 5270 $CAND
# Separate terminal
node scripts/serve-world-visual-snapshot.mjs $CAND 5271 $CAND
# Runner terminal
Invoke-RestMethod http://127.0.0.1:5270/__worldVisualSource
Invoke-RestMethod http://127.0.0.1:5271/__worldVisualSource
node scripts/run-close-foliage-qa.mjs --base http://127.0.0.1:5270 --url http://127.0.0.1:5271 --suite integrated --machine $MACHINE --out "$OUT/integrated"
```

Use a new output directory. Review `summary.json`, `index.html`, full images, absolute RGB differences, `approach-A.json`, `approach-B.json`, motion reports and per-route files. A clean runner returns REVIEW_REQUIRED. Verify the pinned shrub is actually replaced, no shader errors or unexpected fallback, all six groups effective, all tiers published, no detached geometry, exposed card rectangles, flashing highlights, white sky rims, loss of interior shade or drift on a rebase. Check the peak counts against the YAML budgets during transitions. Compare the 20-second approach and reverse against the same plant. Its browser frame intervals are a diagnostic. Use timestamped GPU measurements for GPU cost.

### Evidence that still needs separate checks in the same window

- The runner’s neutral case is a real forest view. Add the isolated grey wall, sky, occluder, opposing-card patch, both variants of each family, opposite-sun view and sealed room from section 8 before accepting. Verify fern and needle identity visually. The nearest eligible ground plant may be another family.
- Screen-derived seam scores use common foliage, shadow and albedo masks. Verify the linear pre-tone light, object IDs, depth, cutout coverage, fringe errors and temporal noise gates independently. A score alone cannot prove the plane artifact is gone. Require ≥15% reduction on both affected subjects and check all section 8 gates.
- Run the V04 control and handoff check in queue item 70. Inspect both directions through all LOD thresholds, an origin shift, rain, snow, gusts and nighttime. Check renderer fallback, corrupted/missing sidecars and disposal over ten world changes. Confirm no retained growth, extra persistent textures, passes or shadow draws. Check the counters against actual submissions. Verify per-family work, per-tier uploads, overdraw and pipeline misses separately.
- The five existing timing routes use 3 ABBA blocks, extending to 5 only for a straddling limit. Obtain the same instrumented near-walk timing and five matched cold profiles per build using fresh temporary browser profiles. Record startup, longest compile and worst ten frames. Reject increases above GPU p50/p95 0.50/0.75 ms, CPU p95 0.30 ms, frame p95 0.50 ms, median hitches or visible synchronous misses above zero delta, or startup/compile above 2%. Preserve the 16.667 ms target wherever A meets it. No GPU timestamps means BLOCKED.

## 5. Isolate only a failed case

Use one failing case and a fresh output directory for each probe. The ordered groups are tone, edge, hierarchy, optics, shrubDetail and treeDetail. Prefix 0 disables all, 3 includes the first three and 6 includes all. Bisect 0–6, then remove the suspect group alone. Keep the candidate assets fixed. Never publish an isolation result as release evidence.

```powershell
node scripts/run-close-foliage-qa.mjs --base http://127.0.0.1:5270 --url http://127.0.0.1:5271 --suite isolate --case shrub --prefix 3 --machine $MACHINE --out "$OUT/shrub-p3"
node scripts/run-close-foliage-qa.mjs --base http://127.0.0.1:5270 --url http://127.0.0.1:5271 --suite isolate --case core-rainforest --omit optics --machine $MACHINE --out "$OUT/rainforest-no-optics"
```

Append dated evidence here with exact BASE/CAND, real flags, device, command exits, counts, before/after crops, raw artifact locations, frame deltas and remaining blockers. Keep existing failures in the vegetation report and queue. Mark PASS only for measured hardware after every required gate. Commit the validated release as one compatible change to main, fast-forward only, and verify origin/main. If acceptance is blocked, retain the prior data and report the precise missing evidence.
