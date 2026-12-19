# Phase 1 — LOD transition state correctness

Status: PLANNED; Phase 0B accepted by the user 2026-12-19, so this phase may start. Planning reference main e97f5ce53026d79464d102c567cb479493275fe0. This is a reconstructed and expanded standalone version of the original LOD roadmap Phase 1, not authorization to start implementation. Recheck latest main before implementation; preserve concurrent changes. No GitHub Actions.

## 1. Objective and prerequisites

Make transitions continuous and deterministic under reversal, retargeting, streaming and camera movement. Retain the existing screen-space dither implementation, physical LOD bands, hysteresis, geometry, materials and budget architecture. Do not solve a hitch by hiding scenery or reducing quality. Complete Phase 0B and record its accepted SHA and comparable hardware evidence first. In particular, review the cold reflection/terrain submissions, rock reflection preparation experiment, conifer silhouettes, outstanding readiness and telemetry gates. A local passing focused test is not hardware acceptance. Establish the accepted baseline before enabling any new behavior. Do not merge an unmeasured change to default reflection capture policy as part of this phase.

## 2. Current code audit

| Existing path | Responsibility and required review |
| --- | --- |
| src/editor/stylized/lod/projectedLod.js | advanceLodTransition chooses a dominant representation on retarget, potentially snaps a partial fade to 0 or 1. Keep selector and radii functions unchanged. |
| src/editor/stylized/lod/StylizedLodRuntime.js | buildChunkLodPlan owns per-chunk state, logical-to-physical mapping, waitingForData, WAITING_FADE and plan signatures. Distinguish intent from actual publication. |
| src/editor/stylized/lod/CachedLodPlan.js | Cached plans sample on fade intervals; handle time changes and invalidation without introducing per-frame rebuilds. |
| src/editor/stylized/lod/chunkLodSignature.js | Quantized fade/sign signatures; ensure a direction change alone does not dirty equivalent masks. |
| src/editor/ObjectLodController.js | Shares advanceLodTransition, tracks transitionIds, maps object bands and quantizes fades. Preserve stable object IDs, local hierarchy and sparse writes. |
| src/editor/stylized/lod/InstanceLodRows.js | Sparse row update semantics and stable seeds. |
| src/editor/stylized/TreeLodAssembler.js | Tree meshes, proxies, impostors and cluster publication; not all are one-to-one. |
| src/editor/stylized/StagedViewRebuild.js | Retains an older complete or staging publication while a newer plan arrives; must not acknowledge the newer plan when the old one commits. |
| src/editor/stylized/lod/InstancePublicationPlan.js | Atomic CPU publication, optional sliced GPU copies and initial draw handoff. Use existing finalizers/commit boundary. |
| src/editor/stylized/lod/InstanceLodHandoff.js | Single deadline and lease lifecycle; GPU readiness coverage is incomplete. Phase 2 will expand readiness and residency, not Phase 1. |
| src/editor/stylized/lod/screenDither.js | Stable per-pixel threshold and orientation. Keep the existing hash and packed dither layout. |
| src/editor/stylized/lod/StylizedDitheredMaterial.js | Signed fade, seed and color variation; cutout and shadow paths. |
| src/editor/stylized/impostor/TreeImpostorMaterial.js | Oriented masks for atlas samples. |
| src/editor/stylized/lod/ObjectLodHierarchy.js | Stable-subtree skip, active transition evaluation. |
| src/config/validateStylizedLodConfig.js | Existing duration and band validation. |
| src/editor/performance/qa/LodBaselineDiagnostics.js | Existing planner observations; extend only where needed and maintain schema compatibility or version explicitly. |

Review all actual consumers of state.from, state.target, state.complete, state.startedAt and state.representations with repository search; do not assume these are private. Inspect exact latest implementations and tests rather than relying on line numbers from the planning SHA.

## 3. State model and invariants

Extend the existing transition primitive, not a second scheduler. The canonical state must distinguish desiredBand (latest normalized intent), a fixed physical pair (A/B), coverage of B in [0,1], travel goal (toward A or B), time anchor, and completion. Published snapshots belong to their actual commit boundary and revision; a desired plan is not proof of a submitted draw. Names/shape are proposed; retain compatibility where practical and explicitly migrate every reader. Stable states have one representation at fade 1. Initial appearance may use culled as the non-rendering partner; deliberate cull may fade out. Unavailable data is a separate condition, not a physical representation.

For an active pair, A has signed outgoing mask and fade 1-p; B has signed incoming mask and fade p. These orientations stay fixed while reversing. Reversing changes travel goal and time anchor only; do not swap the orientation of each band. If threshold h is used in the current shader, B keeps h <= p and A keeps 1-h <= 1-p. At the exact boundary the current inclusive step can keep both; Phase 1 preserves the same masks and documents the equality case; Phase 4 handles any strict tie-break or noise change. Pair weights sum to 1, but this does not prove geometry coverage for silhouettes, occlusion, differing alpha, or many-to-one representations.

Advance progress using elapsed active time and the existing per-layer duration, at constant normalized speed. A reversal at p=.3 must remain at .3 at the reversal timestamp, reach A after .3 * duration when unpaused, and preserve each band's prior per-pixel mask. Do not restart a full duration or invert the per-band mask. Handle repeated timestamp, nonmonotonic clock and invalid input explicitly (no negative advancement, NaN, infinite loops or resurrection of retired state). Duration changes preserve current coverage and apply the new velocity prospectively. Document pause/elapsed semantics for renderer suspension, disabled settings and cached plans.

Third-band retarget: never introduce a third overlapping render representation. For A/B transitioning toward B with latest desired C, retain the current pair until a chosen endpoint is reached, then start a new pair toward the latest normalized desired band. Proposed endpoint: nearest coverage endpoint, with a deterministic tie choosing current travel goal; verify that this bounds latency without creating oscillation. If desired changes again while bridging, coalesce to latest intent and reverse only if it is one of the active pair. Do not queue a backlog of stale bands. A forced physical-radius or safety cull is distinct from ordinary retarget: preserve existing hard residency/protected-near guarantees, and explicitly document any unavoidable discontinuity caused by hard limits. Never claim that a physically impossible near representation is retained indefinitely.

Logical bands that resolve to the same physical mesh must be deduplicated before blending. Preserve existing physical-radius normalization and regional protection. Do not change tree cluster mapping or pretend a many-to-one cluster is pixel complementary; record those as Phase 6. All steady-state paths remain allocation-conscious; completed state identity should remain stable when inputs do not change.

## 4. Implementation slices

### 1A — deterministic transition core

- Add pure state evolution and tests in/alongside projectedLod.js. Preserve legacy path behind an opt-in candidate switch; use existing render-enhancement YAML/config resolution and validation conventions, no new independent configuration system. Proposed flag name continuousLodTransitions, disabled until accepted; confirm naming and defaults against latest config. Preserve old behavior for control and unrelated consumers.
- Keep projected size, thresholds, hysteresis and radii independent from the transition state.
- Expose clear requested vs active endpoint semantics. Stable masks and stable seeds remain unchanged.
- Test both perspective/orthographic callers, no elapsed movement at same timestamp, exact endpoint completion and no unnecessary allocations. Update all direct API consumers and tests.

### 1B — chunk planner and cache integration

- Wire tree, rock and bush chunk plans to the opt-in core through buildChunkLodPlan. Read desired intent for hysteresis deliberately; distinguish active pair from desired selection and the snapshot actually published.
- Do not turn a transient unavailable data sample into a new fade from culled if a valid outgoing publication still exists. Keep outgoing snapshot until replacement can be represented; waiting states must not look ready in diagnostics. For new chunks with no previous draw, preserve demand signaling and explicit waiting state.
- Ensure entry.band, onTransition events, baselineBand/admissionOptions, representations and signatures accurately express their documented meanings. Avoid duplicate transition events on every cached plan evaluation.
- Retain quantization and compare actual packed fade/sign rows; phase completion and meaningful readiness/retarget changes invalidate caches even if quantized weight is unchanged. Never move phase clocks due to cache lookup alone.
- Preserve state-map pruning and canonical chunk keys across floating-origin rebases. Do not retain infinite abandoned state.
- Ensure new tree demand cannot be removed by an older staged publication. Acknowledge only the matching publication key/revision and the weights actually committed; if newer intent exists, reschedule without a false completion.

### 1C — object LOD integration

- Integrate opt-in evolution with ObjectLodController and its existing object-to-source-band mapping. Preserve object ID/seed, transitionIds and hierarchy pruning. Verify stable objects are not evaluated or uploaded every frame.
- Preserve 16-step default quantization for objects and existing chunk fadeSteps, durations and evaluation cadence. Map stable endpoint and culled semantics explicitly.
- Review instance row deletion, cancellation, capacity limits, active transition sets and transform/origin changes. Do not add new construction/town representation types; those integrations belong to Phase 8.

### 1D — publication consistency and diagnostics

- Use existing publication finalizers/commit hooks to associate a published snapshot with the matching job. Track intent/published divergence and pending age without conflating CPU data-ready, GPU-ready or actually drawn.
- During budget wait, old committed masks remain unchanged. Start/resume time from the actual admitted publication rather than spending the entire transition duration while the replacement is not visible. For staged multi-chunk rebuilds, record which plan/version was committed and avoid a time jump on first publication. Coalesce subsequent intent without writing partial rows. If the current architecture cannot establish a reliable commit boundary for a layer, keep that layer on legacy mode and document it; no invented readiness.
- No new GPU resource lifetime manager in Phase 1. Use the existing handoff where available; defer comprehensive readiness/residency to Phase 2. A timeout is not successful readiness and must remain visible in evidence.
- Extend existing QA with desired retarget count, pair reversals, third-band coalescing, forced exits, maximum active representations, pending-publication time, actual published transitions and quantized fade updates, only for supported layers. Clearly label unavailable measurements null. Keep diagnostics opt-in and bounded. Do not scan the full scene every frame.

## 5. Tests and acceptance

Add deterministic unit tests and extend the existing tests/projectedLod.test.js, tests/chunkLodPlanGolden.test.js, test/lod-baseline-diagnostics.test.js and relevant object/publication tests found in latest main. Keep legacy golden fixtures for control. Test:
- A->B at p=.1,.49,.5,.51,.9 reversed to A, with identical masks at the same timestamp across a grid of thresholds, including the old equality behavior.
- A->B->A->B repeated reversals, progress monotonic toward current goal and final stable identity.
- Third-band retarget before/after halfway, exact tie, multiple retargets and cull/near physical constraints; maximum two distinct physical bands throughout; no obsolete queued destination.
- Equal-radius normalization; initial arrival from culled and intended cull; no false availability from waiting epsilon.
- Data unavailable mid-transition and recovery, deferred commit, superseded commit, cancellation/disposal, stale revision, capacity overflow and handoff timeout; preserve old publication where supported and report exceptions.
- Clock repeat/backwards/long gaps, duration changes, camera zoom, canonical rebase and stable seed; no NaN, negative fade or unbounded states.
- Quantized fade changes cause only intended attribute updates; unchanged settled objects/chunks do not create new plans or upload rows; existing sparse writes and hierarchy savings retained.
- Existing dither/cutout/shadow tests remain green; no new material variants, buffers or shader changes in Phase 1.

Run npm ci, npm run lint, npm test, npm run build and npm run validate:assets:production. No fake fixture repairs or weakened acceptance tests. Verify current supported scripts and flags against package.json and QA parser. Run a single frozen before/after smoke pair first; reject regressions before a full matrix. Then use the accepted Phase 0B route definitions, identical seed, pose, quality, native RTX 4080 WebGPU, foreground browser and cache conditions. Include real reversal, rapid zoom/turn, cross-band fast flight, cold and revisited chunks, forest, grassland, mountains and settlement-adjacent objects. Confirm the route actually crosses the intended boundaries. Separate diagnostic-only and video runs from clean timing runs. Three valid alternating repetitions per comparable arm unless a documented accepted gate explicitly requires otherwise. Record invalid runs and reasons. Avoid duplicate settle timeout arms when both settle within the shorter timeout; longer timeout is a retry, not an optimization or a substitute for a gate.

Acceptance gates: all static/regression checks pass; zero new errors, no visible missing geometry or abrupt mask change attributable to ordinary reversal, no triple overlap, no stale acknowledged publication, no unbounded maps or new leaks; stable draws retain existing quality. Use Phase 0B baseline and existing measured gates; proposed investigation thresholds (not measured improvements or approved default targets): amortized additional CPU <=0.25 ms/frame, steady GPU regression <=2%, transition GPU regression <=5% where comparable measured GPU data exists. Record P50/P95/P99/P99.9/max frame times, hitches, CPU/GPU, draws/triangles, retained bytes, readiness latency and observed transitions. Do not invent GPU incremental transition costs; distinguish direct logical submissions, whole-renderer gauges and unavailable values. Use visual comparisons with fixed seed and captured camera path, including frame-by-frame reversals. Report blockers explicitly.

## 6. Delivery

Commit implementation slices in small reviewable commits only after Phase 0B is accepted. Keep experimental flag off by default until separate measured approval. Evidence path: docs/qa/lod-transitions/phase-01/README.md, metrics.json, runs/, captures/. Record exact tested SHA, command lines, flags, device/browser, comparison SHA, raw frame evidence, failed/rejected runs, remaining limitations and acceptance decision. Keep large raw files locally under tmp/lod-phase-01/ and document hashes/paths. Preserve prior evidence. No force pushes, no unrelated modifications, no GitHub Actions.

## 7. Roadmap boundaries

Phase 0/0B: baseline, remediation and acceptance (currently blocked).
Phase 1: continuous state and publication correctness (this plan).
Phase 2: comprehensive replacement readiness and GPU residency.
Phase 3: transition admission integrated with existing budgets.
Phase 4: complementary dither/noise and coverage experiments.
Phase 5: deterministic staggering and spatial bands; investigate GPU timing versus CPU fade uploads.
Phase 6: trees, impostors and canopy clusters, group identity and silhouette continuity.
Phase 7: rocks, bushes, ground details and snow/wetness consistency.
Phase 8: placed objects, construction, towns and settlements integration.
Phase 9: depth, shadow, reflections, AO, motion vectors, TAA and picking consistency.
Phase 10: specialized grass, terrain, caves and water continuity.
Phase 11: final RTX 4080 hardware acceptance and rollout.

Later phases are roadmap scope, not detailed implementation plans or permission to start. Do not duplicate Phase 0B fixes or change shader assets under Phase 1.
