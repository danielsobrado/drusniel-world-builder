# Vegetation visual laboratory — local acceptance

Status: **not accepted as a complete laboratory**. Production C2 was approved after the exploratory 22-session matrix; timed A/B and static LOD galleries are reported complete for 7fa3e298 vs 85da2fe6 (see docs/guides/vegetation/foliage-lighting-2026-12-01.md, section 8). Building-shadow and moving-camera LOD checks remain queued; full laboratory acceptance is still open. Run on the native NVIDIA WebGPU target; use a clean checkout of the exact candidate and record its commit. No GitHub Actions. This document is a test procedure, not a record of completed tests.

## Gate 0 — preflight

1. Install the pinned dependencies (npm ci). Record Node, browser, adapter, operating system and viewport.
2. Run npm run lint, npm test and npm run build. Fix actual regressions on main; report failing commands and logs. Do not suppress failing assertions.
3. Run npm run validate:assets:production. Source changes in the foliage/calibration/profile and canopy files may legitimately invalidate committed impostor provenance. Use the existing npm run bake:impostors workflow to regenerate appropriate assets, review the resulting textures and then rerun validation. Never update hashes to hide stale atlases. Use the same approved baseline configuration for all acceptance bakes.
4. Review the latest source and ensure there are no uncommitted or concurrent edits in the candidate. Archive the actual commit via node scripts/serve-world-visual-snapshot.mjs <commit-sha> 5248. Check the snapshot response and environment provenance.

## Gate 1 — single-site capture

Run the default smoke sweep on B05/C01 with a fresh output directory, using npm run qa:vegetation:lab -- --url http://localhost:5248 --site B05/C01 --out tmp/veg-lab/smoke. Inspect report.json and all PNGs. Require native hardware, fixed source, zero browser errors, stable pose and placement identities, requested and restored uniform values, valid temporal histories and settled shadow maps. Compare the A/A repeats and baseline restoration. If noise is too high to distinguish an experiment, diagnose rather than relax the evidence checks. Try an isolated sweep with captureMode: render-frame; reject blank, missing, incorrect-size or unexpected-frame captures. Compare color and alpha with compositor output before switching defaults.

## Gate 2 — cold/warm caches

Use the same immutable source, pose, lighting and sweep for each run. With separate fresh cache directories, run each of --candidate-cache, --terrain-cache, --placement-cache and --surface-cache in isolation. Repeat with the same directory, then run all four together. Record loaded and accepted entries, actual hit counts, rejected entries, preparation.wallMs, encoded bytes, CPU/GPU resident memory, and upload/build counters. A cache with no observed hits is not verified. Require exact decoded inputs/outputs and equivalent final placements; compare images against the measured A/A noise. Verify invalidation with geometry, terrain/halo edits, species configuration, material channels, world noise and corrupted records. Test the documented shader-only candidate reuse mode independently; other source changes must miss. Do not enable slow or unverified stores by default.

## Gate 3 — optics and structural variants

For historical A01–A11 results use the frozen c7aa777d source, not current C2. On current C2 run the verification matrix:
npm run qa:vegetation:matrix -- --url http://localhost:5248 --sweep config/qa/foliage-c2-verification.yaml --cache tmp/veg-lab/cache --out tmp/veg-lab/c2-matrix

Review each gallery, with the matrix JSON identifying source, adapter, A/A noise, restoration and timings. The default is 22 separate warm sessions, not a single seconds-scale experiment. Use the single-site lab for rapid iterations. Include the existing tree target pose manifests for species and near/proxy/impostor comparisons; do not treat a wide biome image as isolated species evidence.

Run config/qa/vegetation-graph-sweep.yaml using a fresh output directory. Prove the targeted modes change the intended resident shader programs, restore original node references, do not rebuild geometry, and do not trigger unrelated material recompilation or persistent GPU resource growth. Compare stable GPU timing separately from capture and initial shader-build timing. Arbitrary edited TSL source hot replacement is outside the supported graph transaction.

Use npm run qa:vegetation:analyze -- --report <report.json> --regions <visually-verified-regions.yaml> --out <new-analysis.json> to measure crown and understory regions. Use existing D01/D02/D26/D27 visual diagnostic paths for albedo, normal and visibility attribution. Assess transitions, interior depth, foliage/ground hue harmony, clipping, pigment appearance and motion at near, proxy and impostor distances. A larger numerical image delta is not proof of visual improvement.

## Gate 4 — promotion and performance

C2 is already the approved production lighting baseline. Only after review, select any additional candidate species and biome-specialist profiles and absolute calibration values. Keep rejected variants and evidence; do not promote the provisional A11 by default. Rebake affected impostors and re-run asset validation, the full matrix, and motion/LOD comparisons. No new vertex attributes or arbitrary per-instance biome coefficients should be introduced without a separate GPU budget/packing review.

Original lab targets are goals, not demonstrated results: visible uniform feedback <=100 ms, warm capture <=1 s, ten variants <=15 s excluding preparation. Record actual capture, fence, preparation and total times, as well as first/steady frame timing and repeatability. Compare same hardware/settings with caches disabled and enabled. Document reasons for any missed target, including compile or readback overhead.

## Deliverables

Commit a dated acceptance report to docs/qa containing exact candidate SHA, commands and exit codes, pass/fail/blocked per gate, source and adapter identity, cold/warm measurements, cache parity evidence, image gallery paths, selected and rejected optics, atlas bake/validation evidence, and remaining defects. Keep large binary captures outside Git unless already required by the project's asset policy. Do not claim acceptance until all applicable gates pass; distinguish exploratory data from formal hardware evidence.

## Evidence integrity and cache memory

Matrix child reports must contain the complete ordered capture sequence, matching requested parameters and graph modes, site, hour and expected biome. PNG hashes are checked before each child run is included as captured. The candidate cache now also enforces the configured byte budget in browser memory using conservative encoded-size accounting (not a measured JS heap size), includes keys in that accounting, and stores detached immutable records. Check encodedBudgetBytes in candidateCache.stats. These changes do not establish native cache parity or speedups. The C2 A/B evidence predates these harness changes; do not attribute those performance measurements to this revision.

## Proxy crown atlas validation

The proxy shading correction at 8c9b5a0 uses offline KTX2 atlas quartile colors and near-crown visibility. The reported static gallery improved proxy/near brightness ratios from 1.10–2.57 to 0.79–1.52 (most 0.94–1.22). This is prior local evidence, not acceptance of the current revision. Pine crown silhouette and moving-camera validation remain queued.

After changing or optimizing tree GLBs, run npm run generate:tree-atlas-colors, review the generated table, then npm run validate:tree-atlas-colors. The latter recomputes the colors from actual optimized assets and fails without rewriting stale data. It is also part of validate:assets:production. KTX2 measurement failures and conflicting material-name measurements now fail explicitly. The shared authored crown shading module participates in offline impostor provenance; refresh stale impostor assets through the normal local bake rather than editing hashes. No proxy color measurements or atlas pixels were modified in this validation-only change. Native execution of the new check is required.
