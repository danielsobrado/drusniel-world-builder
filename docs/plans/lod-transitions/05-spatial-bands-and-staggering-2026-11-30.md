# Phase 5 — Spatial LOD bands and staggered transitions

**Status: PLANNED / NOT IMPLEMENTED / BLOCKED.** Planning reference main `5312f4151a3213991cbc82cd647188117d2b32a5`, 2026-11-30. Documentation only. No GitHub Actions.

**Entry gate:** Phase 0B and Phases 1–4 must have explicit PASS verdicts at immutable tested SHAs. Phase 1 owns reversible committed state; Phase 2 readiness and resource leases; Phase 3 cost-based admission; Phase 4 complementary coverage. Re-audit latest main and actual accepted interfaces before implementation. Preserve concurrent work. Do not hide unresolved readiness, shader stalls or mask defects through spatial staggering.

## 1. Objectives and boundaries

Reduce visible chunk-wide LOD boundaries, correlated transition bursts, publication churn and frame-tail stalls during walking, flying and zooming. Separate continuous projected-size quality selection from discrete streaming/residency limits. Spread optional starts across available capacity without sacrificing steady detail or adding unconditional per-instance work.

Invariants:
- Preserve mandatory near, interactive/collision and hard-radius requirements; no artificial quality reduction.
- Keep valid outgoing representation until the replacement is ready, admitted and atomically published; only then start active fade time.
- Preserve Phase 4 pair membership, complementary coverage, stable seed and reversal behavior. Stagger pair starts, never individual pair members.
- Bound pending work, retain sparse updates and canonical identities, and avoid persistent checkerboard quality, excessive latency and scheduler starvation.
- Maintain WebGL, renderer/CPU/upload/memory budgets, deterministic placement, floating origin, editor/player modes and disabled-path behavior.

Not in scope: changes to streaming chunk size, broad per-instance scatter LOD, asset geometry or shading, tree clusters (Phase 6), rock/bush geometry (7), settlement/PBR continuity (8), cross-pass policy (9), grass/terrain/cave/water (10). No separate global scheduler or asset cache.

## 2. Current code audit

Paths and behaviors checked against planning reference; recheck following upstream phases.

| Path | Existing behavior / integration |
| --- | --- |
| `src/editor/stylized/lod/StylizedLodRuntime.js` | buildChunkLodPlan selects one target band per chunk, iterates a square window row-major, projects representative anchor/center, applies regional factors and radius clamp, produces whole-window signature and cost alternatives. |
| `src/editor/stylized/lod/projectedLod.js` | Perspective estimate uses Euclidean camera-to-point distance; orthographic uses projection and zoom. Per-boundary hysteresis and integer radius clamp, including forceNearWithinMeshRadius. Preserve control. |
| `src/editor/stylized/lod/chunkLodDistance.js` | Floors canonical camera X/Z to chunk coordinates, returns Chebyshev ring distance; discrete at chunk crossings. |
| `src/editor/stylized/StylizedTreeView.js` | Manifest anchor, grounded camera distance adapter, cached planner, reactive notifications and manifest demand. |
| `src/editor/stylized/StylizedRockView.js`, `StylizedBushView.js` | Shared planner with focus-ring distance in current calls, cached refresh transitionMs/8; bush manifest depends on rock blockers. |
| `src/editor/stylized/lod/CachedLodPlan.js`, `chunkLodSignature.js` | Key/time cache and quantized representation signatures. Preserve unchanged keys, audit camera/projection/anchor/protection invalidation. |
| `src/editor/stylized/StagedViewRebuild.js`, `PendingScatterWindow.js` | Existing staged work and obsolete manifest cleanup. Avoid repeated cancellations of still-useful work. |
| `src/editor/stylized/lod/InstancePublicationPlan.js`, `InstanceLodRows.js`, `SlicedInstanceUploads.js` | Actual sparse updates, atomic publication, upload budget and batch/page boundaries. Measure whether whole-layer rebuild limits stagger benefits. |
| `src/editor/stylized/TreeLodAssembler.js` and manifest stores | Representation mapping and placement dependencies. No new placement sampling solely for stagger. |
| `src/editor/performance/RegionalDensityBudget.js` | Protects union of streaming-focus and actual camera rings; modifies thresholds under pressure. |
| `src/editor/performance/RegionalAdmission.js`, `RendererAdmission.js`, `RegionalRenderCost.js` | Local and renderer-wide cost admission and alternatives. Extend Phase 3 inputs, no competing quota. |
| `src/editor/performance/DeferredWorkBudget.js`, `FrameSlack.js`, `WorkPriorityHeap.js` | Existing scheduling, bounded CPU and upload allowance. |
| `src/editor/ObjectLodController.js`, `src/editor/stylized/lod/ObjectLodHierarchy.js` | Existing object-local LOD; preserve independent semantics. |
| `src/editor/performance/qa/LodBaselineDiagnostics.js`, `src/render/LodDirectSubmissionDiagnostics.js` | Existing planner/submission observations; distinguish intent from actual committed work. |
| `editor.config.yaml`, `src/config/validateStylizedLodConfig.js` | Existing validated config conventions. |

Confirmed architectural facts: tree, rock and bush use shared chunk-based selection, similar evaluation cadences, and different camera/focus distance adapters. Integer rings change discretely. These facts suggest potential correlation but do not prove the source of visible seams or measured hitches. Instrument actual commits, uploads and hard-clamp events before choosing a remedy.

## 3. Spatial selection

Distinguish canonical world coordinates, streaming focus, actual physical camera/player focus and projected-size selection. Streaming controls demand/resident windows, physical protection controls essential near geometry, and continuous projected metric controls optional visual quality. Do not replace Chebyshev residency rings just to get circular visuals. Preserve layer-specific grounded behavior, near/cull constraints and Phase 2 hard exits.

Canonical fallback anchor is ((chunkX+0.5)*size, -(chunkZ+0.5)*size). Respect manifest anchors/elevation/heightScale, negative coordinates and floating-origin conventions. An unavailable anchor is pending data, not proof of zero projected size. Rebase with unchanged canonical camera/scene should preserve selection within documented precision.

Evaluate incrementally:

| Candidate | Purpose / constraints |
| --- | --- |
| Control | Current representative anchor projection and discrete clamp. |
| A — continuous anchor | Audit camera-relative projection and focus separation; no extra groups. Keep global projection consumers unchanged unless reviewed. |
| B — footprint-aware proxy | Approximate nearest/relevant occupied point or projected bounds using existing metadata. Can over-promote geometry; compare measured visible height, cap degenerate distances, avoid loading new manifests. |
| C — stable subchunk cohorts | Only if visible whole-chunk seams persist after A/B and scheduling. Reuse existing spatial grouping/placement IDs. Bound groups, state, batch count and row moves; avoid one draw per cell or per-instance CPU selection. |

Use same metric and physical normalization for live band and all regional/admission alternatives. Orthographic size depends on zoom/extent, not distance. Validate perspective off-axis, slope, height, aerial views, close and wide-FOV poses against reference projected bounds. Preserve invalid-camera safety, hard radius/near rules and terminal cull. No per-frame global traversal or repeated Box3 allocations.

### 3.1 Optional soft threshold dispersion

Start with zero offset. If evidence justifies it, derive stable bounded e from canonical group ID/world seed and separate namespace; scale optional interior projected thresholds by (1+e), preserving strict order, hysteresis and disabled bands. Never perturb mandatory near, hard radii or terminal cull. Do not use camera position/time, render origin, transient index, placement or dither seed. Compare independent hash offsets against spatially coherent variation: independent values may create checkerboard quality, smooth offsets may correlate too many neighbors. Choose smallest acceptable amplitude from visual and workload evidence, not arbitrary production defaults.

Recheck composition with regional factors and recovery; no double pressure application. Compare steady detail and density at matched poses to ensure improvement is not a permanent downgrade. Noise/coverage shader remains Phase 4.

## 4. Staggered scheduling

Reuse accepted Phase 3 scheduler and Phase 2 leases. Introduce stable spatial ordering only where needed:

1. Detect changed desired physical band in cached planner; key by canonical chunk/cohort, layer and revision; coalesce superseded requests. Logical bands resolving to same physical draw do not create transitions.
2. Prioritize mandatory near/interactive recovery, visible approaching/high-impact work, active completion, then age-adjusted optional upgrade/retreat. Stable spatial/layer tie ordering should distribute work without starvation or row-major bias.
3. Prepare replacement under existing deferred-work budgets; no extra overlap until verified readiness. No speculative loads outside resident demand.
4. Admit via existing Phase 3 local and renderer-wide cost, overlap, CPU, upload and unique-resource limits. Count actual active published overlaps through completion, not planned duration.
5. If deterministic ordering alone is insufficient, experiment with bounded earliest-start offset for optional candidates, derived from canonical group/layer/boundary. Never reset delay on cache lookup; bypass for mandatory coverage and allow unused capacity to serve aging requests. No hard-coded sleep or fixed FPS assumptions.
6. Commit both masks atomically; start/resume Phase 1 clock only at actual publication. Reversal preserves same pair/pixel mask, retarget cancels stale requests and reconciles tickets. Readiness/admission wait preserves outgoing coverage.
7. Clear obsolete intents/tokens on teleport, invalidation, teardown or window exit; respect Phase 2 hard cull/restore behavior. Do not retain old worlds or delay urgent recovery.

Use actual cost, not only number of starts: one dense tree publication may cost more than many bushes. Track planned starts, actual commits, active overlap, uploads and fade writes. Staggering intents without reducing actual burst costs is not success. If whole-layer publication aggregates work, first exploit existing sparse rows and page/batch boundaries. Only introduce finer commit units after verifying ownership, readiness, blocker dependencies and memory cost. No partial irreversible GPU writes.

### 4.1 Optional look-ahead

Only if repeatedly late preparation is measured: prioritize already-demanded adjacent cells along bounded canonical camera velocity prediction. Smooth/clamp horizon; cancel on camera cut, teleport, rebase discontinuity, invalid velocity or suspension. No expanded residency, speculative cache or forward-facing-only visibility. Compare wasted preparation, cancellation, startup/settling and retained bytes; drop if no benefit.

### 4.2 Cache and revisions

Inspect existing keys (focus, revision, viewport, FOV/zoom, prototype/impostor version) and periodic refresh. Audit camera identity/mode, ortho bounds, physical protection ring, canonical displacement, chunk size, anchors, admission/readiness revisions. Invalidate promptly for correctness, not each floating-point camera change. Stable committed signatures/rows must not change because queue age or optional intent changed. Preserve quantization, sparse writes, canonical pruning and upstream ownership. Coalesce useful staged rebuilds; rebase must not reset stable spatial identity or order.

## 5. Implementation slices

### 5A — instrument and baseline
- [ ] Verify accepted immutable Phase 0B–4 SHAs and inspect integrated current code/config.
- [ ] Record bounded desired changes, clamp reason, camera/focus ring, readiness, admitted/committed starts, active overlap, retirement and fade writes.
- [ ] Compare walking across edges/diagonals, stationary threshold, fixed camera moving focus and vice versa, zoom and rapid flight.
- [ ] Separate planner/signature cost from staging, upload, nonpreemptible commit and shader preparation. Record actual spatial seams and burst correlation; do not presume causality.

### 5B — metric and protection
- [ ] Audit layer camera/focus/radius semantics and both protected rings.
- [ ] Implement A as needed; evaluate B only if center metric errors justify it, using shared projectedLod/chunkLodDistance helpers.
- [ ] Ensure cost alternatives use identical metric/normalization. Preserve cull, disabled bands, near and collision.
- [ ] Correct bounded cache invalidation and test canonical rebase/editor.

### 5C — spatial dispersion
- [ ] Evaluate optional stable small offsets against zero-offset control; maintain threshold ordering and protected/cull guarantees.
- [ ] Compare seam, adjacent quality discontinuity and steady workload. Reject checkerboard/striping.
- [ ] Evaluate stable subchunk cohorts only if unresolved visual evidence demands it; specify max group count and batch/page ownership.

### 5D — scheduling integration
- [ ] Extend Phase 3 priority with deterministic spatial ordering and age; bounded optional delay only if necessary.
- [ ] Keep readiness, leases, upload reservations and atomic commit; no duplicate tickets or stale publish.
- [ ] Reuse tree/rock/bush manifest and dirty-row paths, preserve blockers and dependencies, prevent cancellation thrash.
- [ ] Test optional look-ahead independently and bound all retained work.

### 5E — QA and acceptance
- [ ] Add focused tests and spatial/temporal route fixtures; capture actual events.
- [ ] Compare metric-only, stagger-only, dispersion-only if needed and selected combination; no other phase changes.
- [ ] Full static tests, assets, gallery, native foreground hardware and WebGL; record gate verdict and rollback policy.

## 6. Configuration and rollback

Use existing validated YAML/URL enhancement resolution. Proposed flag `lodSpatialTransitions` false by default; verify actual naming/dependencies. Optional diagnostic sub-options for metric, dispersion and order; avoid permanent proliferation of settings. Validate finite bounded offsets, optional wait and group count where applicable. Derive tuning from accepted native control; no invented production distances/latency. Reuse existing durations, fadeSteps, hysteresis, radii, protected radius, regional and renderer limits. No new shader attributes, variants, textures or per-frame uniform work.

Disabled path must match accepted Phase 4 with no extra scans, queues, uploads or pins. Rollback only new spatial policy, retain accepted prior correctness. No density reduction, render-scale changes, fade-duration inflation or blanket radius enlargement to improve numbers.

## 7. Regression tests

Verify current paths and prior phase tests. Existing relevant tests: `tests/projectedLod.test.js`, `tests/chunkLodPlanGolden.test.js`, `tests/treeLodCameraDistance.test.js`, `tests/stylizedLodReadiness.test.js`, `tests/bushManifestStreaming.test.js`, `test/regional-optimization.test.js`, `test/regional-admission.test.js`, `test/regional-render-cost.test.js`, `test/stylized-lod-upload-stability.test.js`, `test/scenery-instance-publication.test.js`, `test/lod-baseline-diagnostics.test.js`, `test/lod-baseline-motion-routes.test.js`.

Mandatory new cases:
1. Canonical group and metric unchanged by rebase/equivalent anchor republication; negative coordinates, boundaries and diagonal routes.
2. Camera/focus independent movement and physical/streaming protection maintained despite budget and optional offsets; hard exits explicitly classified.
3. Perspective/orthographic, slope/height, FOV/zoom, camera mode change and invalid/missing anchor, no NaN/false-ready.
4. Stable bounded threshold offset, monotonic order, hysteresis, unchanged terminal cull and disabled band; live and alternatives identical.
5. Many simultaneous candidates: bounded actual cost, mandatory priority, deterministic ties, fair feasible progress and no optional delay for urgent recovery.
6. Cross-layer requests/shared resources/rock blockers: no stale placement or duplicate charge.
7. Threshold oscillation, rapid reversal and third-band retarget: no age reset, stale commit or Phase 4 mask discontinuity.
8. Wait for readiness/admission preserves committed coverage and clock; invalidation releases own ticket/lease.
9. Teleport/rebase/context loss/resize/window exit and repeated revisit: no retained obsolete state, unbounded queue or missing mandatory geometry.
10. Stable signatures and sparse rows unaffected by age/intent; actual changes trigger appropriate publication only.
11. Dense chunks and narrow quota stress; report unavoidable atomic overruns; no scheduler leak or hidden quality downgrade.
12. Flags off and WebGL, collision/interactive geometry, source asset integrity and vertex limits.

Suggested commands (verify package scripts):
```sh
npm ci
node --test tests/projectedLod.test.js tests/chunkLodPlanGolden.test.js tests/treeLodCameraDistance.test.js tests/stylizedLodReadiness.test.js tests/bushManifestStreaming.test.js test/regional-admission.test.js test/stylized-lod-upload-stability.test.js test/scenery-instance-publication.test.js
npm run lint
npm test
npm run build
npm run validate:assets:production
npm run qa:vegetation:lod -- --headed
```
Use accepted Phase 0B–4 routes and harness, not a competing QA system. Pure simulations do not prove visual or GPU correctness.

## 8. Native hardware acceptance

Use accepted Phase 4 control and final candidate immutable SHA, RTX 4080 16 GiB native headed foreground WebGPU with verified adapter, stable focus, same browser/driver, seed, assets, quality, viewport/DPR, time/weather, route, cache and settle/warmup. Separate cold/warm; reject focus loss, missing actual transitions, asset mismatch and incomplete settle. Short initial A/B then at least three valid alternating runs per required control/candidate-off/candidate-on arm. Separate WebGL correctness. Screenshots, overlay and video are separate diagnostic runs.

Routes: chunk edge straight/diagonal, slow threshold oscillation, fixed camera moving focus and vice versa; dense broadleaf/conifer forest, grassland rocks/bushes, snow/mountains, coast/reflection, settlement edge and construction focus; high-speed flight, rapid retreat/reversal, zoom and orthographic; teleport, rebase, repeated cold revisit and regional pressure. Capture matched neighboring cells with large crowns crossing boundaries. Verify real transitions occurred.

Metrics:
- Desired, ready, admitted and actually committed starts/completions per frame; P95/P99/max burst and neighboring/cross-layer correlation; actual active overlaps, mandatory vs optional, hard exits, ready-to-commit and intent-to-visible delay.
- Planner/cache/signature/stage/commit CPU and allocations, canceled rebuilds, unchanged-row churn, upload bytes, actual draws/triangles, GPU pass timings, unique retained/accounted bytes, queue peak/age. Unknowns are null, not zero.
- CPU/GPU P50/P95/P99/P99.9/max frame time, hitches >16.667/33.3 ms, cold preparation, start/settle/recovery. Preserve accepted 0B fixes.
- Requested and steady selected bands/density, protected violations, neighboring band discontinuity and boundary-aligned visual changes; lossless screenshots and motion footage at canonical poses. Distinguish asset mismatch from scheduling artifacts.
- If actual correlated work does not cause stalls, report that finding. Never claim measured speedup from fewer planner events.

Acceptance:
- All tests/lint/build/assets/gallery pass, zero new browser/GPU errors, WebGL correctness.
- No persistent checkerboard/stripes, new holes/pops, missing near/collision coverage, stale commits or Phase 4 mask regressions.
- Measurable reduction in problematic correlated committed starts or boundary artifacts on affected routes without permanent quality loss, excessive optional latency, queue/memory growth or repeatable frame-tail regressions. Quantify variance. Prefer simpler or no-op candidate if evidence does not justify complexity.
- Feasible optional work progresses under representative pressure; mandatory recovery bypasses delay; impossible capacity reported explicitly.
- Prior <=0.25 ms amortized CPU bookkeeping, <=2% steady GPU regression, <=5% transition GPU regression are investigation triggers, not measured guarantees. Establish actual accepted thresholds and optional wait bounds from native baseline.
- Missing evidence or unresolved critical defect: PARTIAL/BLOCKED/FAIL; keep flag off and do not implement Phase 6.

## 9. Deliverables and handoff

Small reviewable commits 5A–5E after entry gates. No GitHub Actions, force pushes or large binary commits. Evidence in `docs/qa/lod-transitions/phase-05/README.md`, `metrics.json`, `runs/`, `captures/`: exact SHAs, flags, hardware, commands, canonical camera/focus routes, selected metric, scheduling policy, ablations, rejected runs, coverage, unknowns, explicit verdict. Large traces and video locally in `tmp/lod-phase-05/` with paths and hashes. Preserve previous evidence.

Phase 6 consumes accepted spatial identity, metric, scheduling, and measured forest silhouette/cost evidence; Phase 8 owns city material transitions; Phase 9 owns pass policy. Spatial scheduling cannot replace good representations.

## 10. TODOs

- TODO: Verify accepted upstream gates before implementation.
- TODO: Measure which boundary/hitch correlates with discrete radius, center projection, synchronized refresh or actual publication.
- TODO: Confirm camera/focus/grounded distance semantics for each layer before changing constraints.
- TODO: Calibrate offsets and optional wait on native evidence; start with metric/order only.
- TODO: Establish whether finer cohorts reuse existing batch/page ownership without increasing draw/upload pressure; skip if chunk granularity suffices.
- TODO: Document unsupported layers, hard exits, unknown cost/visibility and measured wait bounds.
