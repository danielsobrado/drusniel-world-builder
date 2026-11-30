# Phase 4 — Dither noise, complementary coverage and temporal stability

**Status: PLANNED / NOT IMPLEMENTED / BLOCKED.** Planning reference: main at `a0d354d21ff0170fb3d8a497573b590e6f99e41a` (2026-11-30). Documentation only. No GitHub Actions. Re-audit latest main and preserve concurrent changes.

**Entry gates:** Phase 0B hardware acceptance and Phases 1, 2 and 3 must have explicit PASS verdicts on immutable tested SHAs. Phase 1 supplies stable physical pairs, reversible progress and actual committed coverage; Phase 2 supplies verified readiness and lifetime; Phase 3 supplies affordable overlap scheduling. Do not implement a visual crossfade that hides incomplete publication, budget starvation or cold pipeline stalls. Planning later phases is allowed; implementation is not.

## 1. Objective and non-goals

Make LOD crossfades visually unobtrusive, deterministic and numerically complementary for matching opaque/cutout fragments. Reduce visible grid/noise patterns, flicker, double coverage and discontinuities at fade endpoints, reversals and quantized updates. Retain the current opaque depth-writing cutout path, material response, source alpha, wind, tint, lighting, wetness and snow. Target native WebGPU and preserve WebGL fallback. Avoid another texture, additional vertex/storage attributes or frame-varying shader cost unless measured evidence justifies them.

A complementary binary mask is not a guarantee of complete scene coverage: different silhouettes, alpha-tested texels, depth, occlusion and many-to-one clusters can leave a visible difference even when masks are algebraically perfect. Distinguish those defects and carry them to the correct phase. Do not mask a poor proxy with wider fades, fog or lower resolution.

Out of scope: changing LOD distances, hysteresis and durations to disguise defects (Phase 5); tree/proxy/cluster fidelity and canopy/understory shading (Phase 6); rock/bush geometry fidelity (Phase 7); building tier PBR, lot and material continuity (Phase 8); full main/depth/shadow/reflection pass consistency (Phase 9); grass/terrain/water/cave-specific transitions (Phase 10). No new global scheduler, no change to accepted Phase 1–3 contracts beyond a necessary and explicitly reviewed mask encoding fix.

## 2. Existing code and confirmed behavior

The following paths and behaviors were checked at the planning reference. Re-read actual implementations and generated WGSL/GLSL, not just this description.

| Existing path | Responsibility / review |
| --- | --- |
| `src/editor/stylized/lod/screenDither.js` | Shared threshold uses fract(sin(dot(vec3(screenCoordinate, seed * 4096), vector)) * 43758.5453). Incoming uses h; outgoing uses 1-h via mix and step. This is deterministic for fixed inputs but finite precision, threshold ties, spectral quality and cross-backend behavior remain to measure. |
| `src/editor/stylized/lod/StylizedDitheredMaterial.js` | Reads packed instanceDither.x signed fade, y seed, z color variation. Both orientations use inclusive step(threshold, abs(fade)). Existing source opacity is multiplied by binary fade mask; material remains opaque, depthWrite true, with alpha test. Preserve authored texture transform, source alpha map/scalar opacity, leaf snow, tint, emission and wind. |
| `src/editor/stylized/impostor/TreeImpostorMaterial.js` | Shared CPU/GPU material factory; parameters.y signed fade and .z seed; identical inclusive mask formula. Multiplies albedo atlas alpha by the mask, alphaTest 0.5. Verify both record paths and GPU visibility-index indirection retain identical per-object seed and coverage. |
| `src/editor/stylized/lod/projectedLod.js`, `StylizedLodRuntime.js`, `CachedLodPlan.js`, `chunkLodSignature.js` | Phase 1 fixed orientations, pair progress, cache cadence and quantized values. Mask direction means pair membership, not travel direction. |
| `src/editor/stylized/lod/InstanceLodRows.js`, `src/editor/stylized/TreeLodAssembler.js`, `src/editor/ObjectLodController.js` | Track actual packed rows, seed identity and sparse updates; validate equality of paired seeds and thresholds across material/prototype transitions. |
| `src/editor/stylized/impostor/CpuTreeImpostorBatch.js`, `GpuTreeImpostorBatch.js` | CPU/GPU storage layouts, canonical identity and record publication. Keep representation seeds stable through compaction and revisit. |
| `src/editor/stylized/surfaceCoatings/CoatCoverage.js` | Existing source coat coverage inheritance; do not replace unrelated masks with LOD coverage. |
| `src/editor/character/CharacterOcclusion.js` | Character visibility is a separate leaf mask. Preserve view-only occlusion and avoid carrying it into shadow coverage. |
| `src/render/postprocessing/PostProcessingFrameState.js`, `PostProcessingHistory.js`, `PostProcessingInvalidation.js`, `PostProcessingGraph.js` | Inspect actual temporal jitter, history, render scales and reset rules; establish which presets have temporal AA. No blanket history resets on every fade update. |
| `src/render/LodDirectSubmissionDiagnostics.js`, `src/editor/performance/qa/LodBaselineDiagnostics.js` | Existing sampled/diagnostic submitted state, not pixel coverage or exact indirect counts; extend only where needed. |
| `scripts/fixtures/vegetation-gallery-scene.mjs`, `src/editor/stylized/impostor/TreeImpostorBaker.js` | Fixtures/baking use neutral full-fade inputs. Validate that fully visible sources do not change, including asset signatures and atlas integrity. |
| `editor.config.yaml`, `src/config/validateStylizedLodConfig.js` | Existing validated configuration conventions; inspect accepted feature flag schema rather than introducing another one. |

Repository search found the shared oriented threshold used by the two material modules above. Re-search all callers at implementation time, including other independent screen-door fades, construction, town materials, coatings and grass. Do not automatically migrate different coverage systems. Existing `instanceDither.y` is also used by bark/rock weathering, plant and tree sway, settlement material variation and other consumers. Do **not** reassign that seed or change its meaning globally.

Confirmed issue in current formula: at h=p, incoming step(h,p) and outgoing step(1-h,1-p) can both keep the fragment (assuming equal arithmetic). Float rounding can also affect complement reconstruction. At zero fade, a zero threshold can theoretically survive the inclusive test; signed zero cannot reliably encode orientation. Actual frequency/visual effect is **not yet measured**. Full-fade alpha is already kept separate from the stochastic threshold to avoid foliage shimmering; preserve that fix.

For leaf materials, current view mask includes character occlusion and alive state, while shadow mask uses alive state and porous crown cells. The crown porosity hash is prototype-space and independent of LOD dither. Audit actual renderer opacity/alphaTest/mask composition in each pass; do not infer that setting maskShadowNode alone defines every shadow discard.

## 3. Coverage contract

### 3.1 Canonical pair

Let A and B be the fixed physical representations of the accepted Phase 1 pair, and p in [0,1] the **committed** B coverage. Define a single deterministic threshold h in [0,1) per canonical object seed and integer pixel in the same target/pass/viewport coordinate domain. For fragments eligible under their own source alpha/depth/material masks:

- B: keep when h < p.
- A: keep when h >= p.
- At p=0 A is fully eligible and B is empty; at p=1 B is fully eligible and A is empty. No floating-point epsilon workaround and no stochastic endpoint.
- A and B must evaluate the same h and exactly the same p, including a threshold tie. Use one comparison and its logical complement in the shared mask implementation; avoid independent inclusive comparisons of h and 1-h.
- Reversal changes progress velocity, not membership, seed or pattern. At an identical committed p and camera state, all pixels keep the same orientation mask.
- Each representation's existing source alpha and semantic masks apply independently after/beside LOD selection. Keep the original alpha-test comparator and cutoff. Do not feed atlas alpha into the noise threshold or substitute transparency blending.

### 3.2 Encoding and precision

Retain existing packed instanceDither and impostor parameter layout if possible; Phase 0B had shader/vertex attribute pressure, and an extra attribute is not a harmless change. Audit accepted Phase 1 encoding: current signed magnitudes encode separate coverage values, so reconstructing p from 1-abs(fade) may differ from directly stored p after float32 conversion. Merely switching one inclusive step to exclusive is not sufficient.

Prototype with the accepted quantization grid and reconstruct a shared integer coverage index q in [0,N] using exactly the same rounding on CPU/GPU; compare a threshold/rank to the canonical q/N or an equivalent integer rank. For 1-q/N on the outgoing side, prove the reconstruction returns the same q at every supported fade step and across actual attribute/storage representations. Do not assume N or a hardcoded 16-step grid is common to all callers. If that encoding cannot be proved, propose the minimal compatible representation of common p plus fixed orientation using the existing packed scalar or spare bits only after auditing all readers and float precision. Explicitly handle signed zero by publishing no zero-coverage draw or by endpoint logic independent of zero sign; do not rely on negative zero surviving storage, shader conversion or sign().

Quantization must remain compatible with actual published rows, signatures and upload stability. No per-frame rebuild merely to change the noise pattern. Test every representable value, adjacent float32 boundaries, all configured steps, endpoint/cull handling, invalid inputs and seed changes. Keep unrelated seed, tint and wind exactly intact.

### 3.3 Pixel domain and temporal behavior

Inspect how current Three.js TSL screenCoordinate is emitted into actual WGSL and GLSL, including target pixel center, viewport origin, render-target dimensions, DPR, render scale, Y orientation, reflection/cube cameras and orthographic/perspective. Normalize to a documented integer pixel domain using the minimum arithmetic. Do not normalize to UV then assume stable integer ranks under resizing.

Fixed camera, static scene, fixed committed q and fixed viewport must produce identical raw masks across frames. The default candidate must be frame-independent; no time uniform, random per frame, changing seed, or reliance on TAA to hide flicker. Camera motion naturally changes which pixels intersect the surface with screen-space masks; distinguish this from unstable threshold values. Do not claim screen-space noise is world-locked.

Handle TAA jitter, upscaling, dynamic resolution, viewport resize and camera cuts explicitly: pair uses identical sampling domain for a given pass. Compare pre-TAA raw coverage separately from resolved output. History invalidation stays with existing mechanisms and is only used for documented camera/target changes where necessary. No per-transition full-screen TAA reset. A frame-varying sequence is an optional separate experiment only after static candidates fail and both TAA-on and TAA-off results prove value. Do not depend on temporal accumulation for correctness.

## 4. Noise alternatives and selection experiment

Start with the corrected existing hash as the first candidate; this isolates coverage math from noise changes. Test each candidate with identical committed q and seed, before adding a new production dependency.

| Arm | Technique | Expected tradeoffs (hypotheses, not measurements) |
| --- | --- | --- |
| Control | Existing sine/fract hash, original step masks | Existing appearance/cost; equality and endpoint defects possible. |
| A | Existing hash, strict complementary contract | Minimal scope, isolates mask correctness; same hash quality and transcendental cost. |
| B | Low-cost integer hash or interleaved gradient noise on pixel/seed | May reduce ALU/special-function cost or improve distribution; verify WebGPU/WebGL precision, diagonal patterns, seed decorrelation and generated code. |
| C | Small ranked blue-noise tile, nearest/no mips | Potentially improved spatial distribution; extra texture binding/sample, residency, tile repetition, filtering and asset provenance cost. Only if B/A cannot meet visual gates. |
| Diagnostic | Ordered Bayer pattern | Useful deterministic distribution/reference; visible grid risk; not preferred production candidate. |

For integer/hash/gradient candidates, explicitly define unsigned operations, seed mapping, floor and modulo semantics. Use TSL supported operations and validate generated WGSL/GLSL. Do not use backend-specific shader patches without a proven portable fallback. A ranked texture must contain verified threshold ranks with stable distribution; sample without color-space transform, linear filtering or mipmapping. Use pixel modulo, a deterministic seed-derived tile offset/rotation if beneficial, matching paired sampling, correct texture lifetime/format and existing asset/preparation pipeline. No third-party asset or dependency without license/provenance. Avoid pattern seams across chunk and tile boundaries; test many seed offsets and high-density neighboring instances. Do not modify atlas bake inputs merely to ship the noise tile.

Measure threshold histogram/CDF, mean coverage vs p, duplicate/hole rate on matching fixtures, local window variance and spatial autocorrelation/spectral peaks (offline), seed correlation and pattern tiling. Compare moving-camera flicker, thin silhouettes, vegetation alpha edges, grassland rocks and snow under different exposures. Choose the cheapest technique that meets correctness and visual/performance requirements; keeping the corrected existing hash is acceptable. Do not assert blue noise is inherently fastest or automatically best.

## 5. Implementation slices (blocked until entry gates)

### 4A — reference fixtures and current shader audit

- [ ] Pin accepted Phase 3 SHA and reproduce existing hash and shader comparison on WebGPU/WebGL. Audit seed generation, actual fade quantization, packed float attributes, storage layouts and per-pass alpha-test behavior.
- [ ] Add a minimal deterministic CPU oracle for canonical pair masks and a small render fixture with overlapping, depth-separated but identically projected opaque surfaces. Render isolated A/B masks with the same coordinates and compare binary masks before postprocessing.
- [ ] Add alpha-cutout matched/different silhouette, multiple seed, different draw order, geometry split, perspective/orthographic and floating-origin fixtures. Establish expected union/intersection reference separately from complementary mask coverage.
- [ ] Establish baseline GPU shader size, instructions where accessible, pipeline preparation events, cold/warm frame cost and visible motion artifacts. Diagnostic modes off in official timing.

### 4B — shared complementary coverage helper

- [ ] Implement the strict shared coverage helper in/alongside screenDither.js using current TSL conventions. Keep legacy helper under opt-in comparison if necessary.
- [ ] Route both material factories through the same helper; ensure paired CPU and GPU impostor records encode identical seed, p and orientation. Preserve source-opacity, alphaTest, depthWrite, opaque material and all unrelated material nodes.
- [ ] Validate all q values and full endpoints under actual float32 storage and shader code. If necessary make a small encoding change with Phase 1/2/3 contract review. No new attribute without evidence.
- [ ] Ensure existing staged publication, signatures, sparse fade writes, culling and rollback still work. No fade update during readiness/admission wait or stale publication.

### 4C — noise candidate evaluation

- [ ] Implement A first. Prototype B and only then C if visual deficiencies justify it. Use isolated experiments, existing configuration and shared shader builder; do not ship all alternatives permanently.
- [ ] Verify no new per-frame resource allocation, compilation or upload from changing q. Avoid per-instance shader graphs and per-object material cloning for noise selection.
- [ ] Inspect shader complexity, variant count, vertex-buffer/attribute pressure and shader cold preparation. Verify material/pipeline cache identity and resource readiness are not invalidated every frame.
- [ ] Record candidate selection rationale with rejected experiments. Remove experimental dead code before acceptance unless necessary as a documented control.

### 4D — integration and temporal regressions

- [ ] Cover tree mesh/proxy/impostor, eligible rock/bush and supported placed objects; verify CPU/GPU parity, batching, rebase, streamed revisit, reversal and third-band coalescing.
- [ ] Validate source texture transforms, transparent foliage texels, snow/wetness, canopy and trunk tint, emission, wind, character occlusion, coating masks, alpha cutoff and existing shadow crown porosity.
- [ ] Audit depth/main/auxiliary render paths for new regressions. Different pass cameras use different pixel coordinates; do not require main screen pixels to match shadow-map pixels. Preserve current auxiliary policy and record unsupported paths explicitly for Phase 9.
- [ ] Exercise TAA on/off, supported presets, jitter, resizing, render-scale change, camera cut and context restoration. No persistent ghosting, flashes, shader errors or avoidable history resets.
- [ ] Keep unsupported many-to-one clusters, blade/card and building material differences as clearly labeled future phase work. Do not claim all LOD snapping is resolved.

### 4E — evidence and feature gate

- [ ] Extend existing diagnostics minimally: candidate algorithm, pair identity, committed q, seed provenance, mask sample confidence, mismatch/tie/endpoint counts in fixtures. No GPU readback in ordinary frame loop; fixture readbacks are asynchronous/offline.
- [ ] Capture raw mask and final shaded reference sequences; compare temporal stability, spatial artifacts, CPU/GPU frame costs and actual overlap/ready/commit event counts.
- [ ] Run full suite, gallery, asset integrity, native foreground acceptance and separate WebGL correctness. Keep new production behavior off until gate passes and rollout approved.
- [ ] Record all measured values, unknowns, accepted/rejected runs and remaining TODOs.

## 6. Configuration and material lifecycle

Use existing validated enhancement YAML, resolver and URL parsing. Proposed experimental flag `lodComplementaryDither` default false; confirm accepted names at implementation. Prefer one production mask implementation after acceptance; noise variant selector is diagnostic-only if needed, not a permanent user-facing graphics option. Keep phase dependencies explicit, legacy path unchanged when disabled, and rollback to accepted Phase 3 mask without altering state/readiness/residency/admission. If switching changes material/pipeline or texture bindings, prepare replacement through existing Phase 2 mechanisms; do not compile or load during active gameplay without budget. Preserve existing resource ownership and no new per-frame shader variants.

Do not change fade duration, quantization steps, LOD thresholds, shadow density or alpha cutoff merely to improve a metric. New constants use the existing constants/configuration conventions; mathematical constants remain named and documented. No new dependencies unless justified. If generated shader fingerprints legitimately change, update tests only after reviewing exact generated changes and validating visual/asset integrity; never suppress a regression or regenerate unrelated atlases.

## 7. Automated regression and measurement

Locate actual current test files; at planning reference relevant tests include:

- `tests/projectedLod.test.js`, `tests/chunkLodPlanGolden.test.js`, `test/stylized-lod-upload-stability.test.js`, `test/scatter-instance-rows.test.js`
- `tests/treeImpostorRuntime.test.js`, `tests/treeVisualLodRegression.test.js`, `tests/stylizedInstanceVertexBudget.test.js`
- `test/scenery-instance-publication.test.js`, `test/object-local-lod-publication.test.js`, `test/lod-direct-submission-diagnostics.test.js`, `test/lod-baseline-diagnostics.test.js`
- `test/tree-surface-effects.test.js`, `test/shader-material-response.test.js`; locate existing shader fingerprint and foliage alpha tests.

Mandatory additions:
1. Exhaustive representable coverage q and threshold edge/tie cases; exact exclusive complement and endpoints; invalid/signed-zero handling.
2. Fixed seed + q + pixel yields reproducible mask; reversal at same q never changes it, pair members share seed after compaction, row replacement, rebuild, rebase and reload.
3. Monotonic B coverage and reverse progression at fixed pixel. No jump except accepted discrete quantization, hard cull or changed camera geometry.
4. Raw opaque matched fixture: XOR equals 1 at every eligible pixel, zero holes and zero double coverage. Render each representation separately; combined opaque depth testing alone can hide overlaps. Also test render order/depth differences and real CPU/GPU material factories.
5. Matched cutout fixture: zero additional coverage error relative to common source-alpha mask. Distinct alpha and silhouettes: report natural mismatch relative to each representation's individually rendered eligible pixels, not an impossible universal zero-hole requirement.
6. Fully visible/cull endpoints: match undithered original source alpha, opacity, geometry and material response; no rare speckles at zero.
7. Seed distribution and pattern repetition over multiple tile sizes, viewports, resolutions, DPR, render targets and both backends. Test local density across different q values, not only global 50%.
8. Preserve vertex attribute limits, sparse writes, unchanged stable state, material readiness and shader pipeline count across many fade updates. No new GPU validation error.
9. Reversal/retarget, delayed publication, cold revisit and device restoration do not silently restart or desynchronize patterns.
10. TAA on/off, history invalidation, viewport resize, editor orthographic and player perspective, reflection/shadow observations; no new pass inconsistencies.
11. Flags off reproduces accepted control; no candidate noise assets or work allocated by the disabled path.
12. Leaf/trunk and atlas alpha, character visibility, coatings, snow, wind, and material response are unchanged at full coverage; no asset bake regressions.

Suggested local commands (verify actual package scripts and paths):
```sh
npm ci
node --test tests/projectedLod.test.js tests/chunkLodPlanGolden.test.js tests/treeImpostorRuntime.test.js tests/treeVisualLodRegression.test.js tests/stylizedInstanceVertexBudget.test.js test/stylized-lod-upload-stability.test.js test/scatter-instance-rows.test.js
npm run lint
npm test
npm run build
npm run validate:assets:production
npm run qa:vegetation:lod -- --headed
```
Add focused new fixture/test commands to the evidence README. Use existing browser/QA fixture architecture rather than a second harness if possible. CPU oracle and mocked render tests alone cannot prove shader behavior.

## 8. Native hardware and visual acceptance

Use immutable accepted Phase 3 control and final candidate SHAs on RTX 4080 16 GiB, native headed foreground WebGPU, identical seed, exact routes/poses, browser/driver, graphics preset, exposure, time/weather, viewport/DPR/render scale, assets and warmup/settle settings. No competing foreground browsers or focus changes. Separate cold and warm results; record all rejections and verify actual transitions occurred. Compare control, candidate disabled and selected candidate enabled with at least three valid alternating repetitions per required comparable arm; screen recordings/readbacks/overlays are separate diagnostics, not clean performance runs.

Routes/fixtures: stationary p sweep; subpixel slow pan and rapid camera motion; fixed-camera reversal at mid-fade; third-band retarget and high-speed flight; broadleaf/conifer near-proxy-impostor; dense leaf edges against bright sky; snow/mountain; rock and bush clusters; forest edge/settlement approach; coast/reflection; orthographic editor; rebase, teleport and cold revisit. Test TAA and non-TAA paths and at least existing supported low/high preset render scales. Use current `qa:perf` route and vegetation harness, accepted prior routes and exact existing CLI options. Save canonical pose and actual q sequence for manual captures.

Measure:
- Raw masks: complement errors, endpoints, coverage vs q, stable frame differences, local spatial distribution, autocorrelation and seed variation. Keep pixel eligibility/visibility masks separate from final shading.
- Shaded images: fixed-p static frame differences with wind/weather/exposure controlled, temporal edge flicker and disocclusion, visible stipple/tiling, silhouette mismatch, sudden changes on reversal. Use matched poses and lossless images; use motion video plus paired reference frames for human review. If motion compensation is unavailable, label temporal difference as mixed motion/coverage rather than pure flicker.
- Performance: CPU/GPU P50/P95/P99/P99.9/max, hitches >16.667 and >33.3 ms, pass timings where supported, actual draw/triangle totals, shader/pipeline preparation time, variants, generated shader size, upload bytes, retained/accounted texture/geometry memory and diagnostic overhead. Do not equate shader source length with GPU cost or renderer accounting with physical VRAM.
- Preserve accepted Phase 0B cold reflection, shadow and startup improvements; no new cold shader stalls from noise choice.

**Proposed acceptance gates (calibrate quality/performance thresholds with control evidence before implementation):**
- Exact XOR/endpoint correctness for matching synthetic eligible fragments, all supported q values and backend fixtures; zero unintended mismatch on these fixtures. Fixed raw masks with unchanged inputs are bit-identical. Any mismatch blocks release.
- Full coverage returns the existing source material/alpha semantics. No new visible holes, flicker, persistent ghosting or pattern banding in comparable motion footage. Existing asset silhouette differences separately recorded and assigned to later phases.
- Selected candidate has an observable visual/correctness benefit over original control and no material regression in foreground frame pacing, upload churn, cold preparation or memory. Prior investigation thresholds of <=0.25 ms CPU/frame bookkeeping, <=2% steady GPU regression and <=5% transition GPU regression remain investigation triggers, not automatic passing tolerances; quantify variance. A new texture or shader complexity needs a demonstrated benefit.
- Full unit/lint/build/production assets/gallery pass, zero new browser/GPU validation errors, separate WebGL correctness, no new vertex-attribute pressure or false readiness.
- Missing coverage evidence, unresolved critical visual defect or unsupported required backend means PARTIAL/BLOCKED/FAIL; keep feature disabled. No Phase 5 implementation before accepted Phase 4.

## 9. Deliverables and handoff

Use small reviewable commits 4A–4E only after entry gates. No force pushes, no CI/GitHub Actions. Commit `docs/qa/lod-transitions/phase-04/README.md`, `metrics.json`, `runs/` and `captures/` with exact tested SHA, flags, hardware, script commands, expected/actual eligible pixel masks, noise selection rationale, candidate exclusions, image provenance, supported layer/pass/backend table and explicit PASS/PARTIAL/BLOCKED/FAIL verdict. Large raw sequences, shader dumps, traces and video stay under `tmp/lod-phase-04/` with paths/hashes; do not commit giant binaries. Preserve previous phase evidence and report unavailable metrics as null with reasons.

Phase 5 consumes the verified shared mask/coverage contract and stable quantized pair progression, then addresses spatial bands, staggering and correlated transitions without changing noise again. Phase 6 consumes measured silhouette gaps, Phase 8 handles flat building tiers and PBR discontinuity, Phase 9 owns cross-pass policy. Do not treat a successful mask fixture as acceptance of those visual issues.

## 10. Explicit TODOs

- TODO: Record accepted Phase 0B/1/2/3 immutable hardware verdicts before implementing.
- TODO: Confirm actual packed encoding/quantization and prove complementary p reconstruction in float32 for every supported producer.
- TODO: Verify screenCoordinate and alphaTest/mask lowering in actual WebGPU and WebGL shader paths, including auxiliary targets and TAA jitter.
- TODO: Establish actual tie/zero frequency and temporal artifacts for current hash; choose noise candidate only from measured data.
- TODO: If ranked blue-noise texture proves necessary, document deterministic generation/license, texture format, binding/VRAM cost, preparation and disposal.
- TODO: Identify remaining many-to-one silhouette and pass mismatches with clear phase ownership, rather than weakening the matching-fixture gate.
