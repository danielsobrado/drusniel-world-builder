# Phase 3 — Transition admission and frame-budget scheduling

**Status: PLANNED / NOT IMPLEMENTED / BLOCKED.** Planning reference: `main` at `95d1bf62f238c479abab692f9748aa71ef76636c` (2026-11-30). Documentation-only work; no Phase 3 implementation authorized. No GitHub Actions.

**Entry gates:** Phase 0B native foreground hardware acceptance and subsequent Phase 1 and Phase 2 implementation/acceptance must be recorded as PASS, each against an immutable tested SHA. Before implementation, re-audit the actual latest main and the accepted phase outputs. Do not infer acceptance from a diagnostic headless run, unit tests, or improvements quoted in a status update. Do not weaken existing QA to satisfy this gate.

## 1. Goal, boundaries, and invariants

Schedule only safe and affordable LOD transitions across tree, rock, bush and card scenery, using the verified continuous transition state from Phase 1 and replacement readiness/resource ownership from Phase 2. Avoid correlated upload/compile/commit spikes from many chunks entering a band at the same moment, especially settlement approaches, rock-heavy grasslands, fast flight and cold revisits. Admission means permission to begin or advance an overlapping published representation; it is **not** readiness and does **not** guarantee physical VRAM or GPU milliseconds.

- Keep last valid committed coverage while a requested replacement is pending (except documented hard cull/disposal/device-loss conditions). No budget rejection can be reported as success or fade completion.
- Preserve near/interactive/collision and protected-radius requirements; never hide or thin mandatory geometry to make a frame-time target.
- Never start a fade until its incoming representation is valid, publication succeeds, and the transition owns its required leases. Track desired, ready, admitted, published, active and released separately.
- Bound admission work and pending queue size; coalesce superseded requests by canonical identity/revision, make progress for continuously eligible items, and release all terminal reservations.
- Never assume estimated GPU cost is measured GPU time, observed renderer triangles are unique triangles, or renderer-accounted bytes equal physical VRAM.
- Preserve existing regional/renderer budgets, common deferred work allowance, deterministic placement, per-pass material correctness, WebGL fallback, world-edit changes, device restoration and feature-disabled behavior.
- No blocking GPU readbacks, mandatory shader recompilation, synchronous full-scene scans, new independent scheduler or speculative eager loading.

**Out of scope:** Phase 4 dither/noise and coverage; Phase 5 spatial band geometry; Phase 6 canopy/cluster fidelity; Phase 7 rock/bush detail; Phase 8 building/settlement LOD design; Phase 9 shadow/reflection consistency; Phase 10 grass/terrain/cave/water algorithms; Phase 11 final rollout. Phase 3 must not use new fading heuristics as a workaround for inaccurate readiness.

## 2. Existing implementation — inspect and reuse

These paths existed at the planning reference; recheck current content and call sites before editing.

| Path | Role / required investigation |
| --- | --- |
| `src/editor/performance/RendererAdmission.js` | **Existing** renderer-wide greedy estimates, current/active costs, overlap reserve, max changes, contended/busy throttling, priority and local limits. Verify cost dimension semantics, current-vs-active provenance, unknown cost and delayed publication; **extend rather than replace**. |
| `src/editor/performance/RegionalAdmission.js` | Existing per-chunk mandatory reserve, adaptive choices, protected rings, tree/rock/bush/card alternatives and stable tie ordering. Ensure the two admission stages do not double-account or produce conflicting limits. |
| `src/editor/performance/RegionalRenderCost.js` | Effective triangle/draw-group model, main/shadow/reflection weighted estimates; keep cost confidence and pass visibility explicit. |
| `src/editor/performance/DeferredWorkBudget.js` | Frame slack, deferred CPU and upload byte allowance, warmup-only behavior, shared reservations. Integrate admission with this existing owner; normal gameplay must never receive warmup caps. |
| `src/editor/performance/FrameSlack.js`, `PreparationPressure.js`, `WorkPriorityHeap.js` | Reuse measured scheduling and bounded queue primitives; profile sorting/reprioritization. |
| `src/editor/performance/RegionalResourceBudget.js` | Existing tracked-texture/renderer accounting and retirement; consult Phase 2 leases for marginal retention, not a duplicate global memory manager. |
| `src/editor/stylized/lod/StylizedLodRuntime.js`, `CachedLodPlan.js`, `projectedLod.js` | Phase 1 desired-versus-committed state, retarget, hysteresis, fade clocks and accepted-plan revisions. |
| `src/editor/stylized/lod/InstancePublicationPlan.js`, `InstanceLodHandoff.js`, `SlicedInstanceUploads.js` | Phase 2 readiness, atomic commit, GPU upload slices, cancellation and scoped lease lifetime. Admission cannot hold a resource indefinitely or acknowledge a stale finalizer. |
| `src/editor/stylized/StagedViewRebuild.js`, `TreeLodAssembler.js` | Stage existing candidate work without letting stale jobs overwrite recent intent. Do not add a second rebuild queue. |
| `src/editor/performance/qa/LodBaselineDiagnostics.js` | Record actual decisions, wait causes and publication rather than planner-only estimates. |
| `src/editor/world/settlements/view/SettlementTierPublication.js` | Validate effects on fixed town reserve and settle/cold-start load; Phase 8 will own settlement-specific transitions. |

Read `docs/reports/frame-budget/regional-admission-budget-2026-11-26.md`, any renderer-wide admission documentation, `docs/plans/lod-transitions/01-transition-state-correctness-2026-12-19.md`, `02-replacement-readiness-and-gpu-residency-2026-11-30.md`, and actual current YAML and validation schema. Regional admission already has non-atomic sampling and conservative estimated costs. Renderer admission already considers overlap, so do not claim transition scheduling is entirely absent. Document the **measured remaining deficiency** before changing anything.

## 3. Data contract and admission costs

Produce one light immutable transition request or adapter to the accepted Phase 1/2 structures (names below conceptual, not mandatory): canonical owner/chunk/object ID, latest desired and committed physical representation IDs, plan/source/material/renderer/allocation generation, protected-near/priority class, actual readiness result, resource lease identifier, requested/published fade state, enqueue reason/time and cancellation token.

Create a per-transition cost record with **separate units and provenance**:
- **Steady GPU submission:** estimated triangles and draw groups after transition; main, shadow and reflection estimates where measured/membership known, with unknown markers.
- **Transient overlap:** `cost(outgoing + incoming) - cost(outgoing)` under actual pass participation, deduplicating shared batches. Bound crossfade lifetime; multiple transitions sharing a batch must not each claim an independent draw reduction without evidence.
- **CPU:** measured or calibrated preparation/commit cost and expected next bounded slice; distinguish worst observed non-preemptible step.
- **Uploads:** staged and committed attribute/texture/storage bytes, shared reservations and potential first-use costs; avoid double counting `DeferredWorkBudget` counters.
- **Residency:** marginal unique protected bytes, retained outgoing/incoming/shared bytes, staging bytes, and unknown/estimated GPU allocation coverage from Phase 2.
- **Shader preparation:** explicit ready/cold/unsupported and relevant pass identities. Unknown pipeline preparation is a blocker to *safe publication* when Phase 2 requires it, not a zero-cost ready item.

Costs are not automatically comparable across different render passes or hardware. Begin with conservative triangles/draws, bytes and CPU reservations. Add measured GPU-time calibration only after reliable native timestamp/trace support and baseline variance are known; do not sum asynchronous timestamps or infer a per-object GPU cost from whole-frame elapsed time. Treat unavailable estimates as **unknown**, never zero. An unknown optional expensive transition should defer or follow an explicitly proven safe bounded fallback policy; a mandatory near-state transition must be serviced with the safest available representation and report budget pressure.

## 4. Admission algorithm

At the established plan-evaluation or publication scheduling point (not by traversing every instance every frame):

1. Collect only changed, requested and ready transition intents; deduplicate by canonical scope + revision. Preserve live active transitions and reserve mandatory fixed work before considering new overlaps. Bound candidate collection with the existing yielded regional window.
2. Evaluate necessity: forced protected-near behavior, newly visible with no prior representation, user/editor focus, ongoing valid transition, normal approach, retreat and optional quality recovery. Hard culls and device loss use the upstream safety contract, not a normal optional admission ticket.
3. Validate Phase 2 readiness and live generations; if pending or invalidated, do **not** consume an overlap slot or begin fade. Retain valid outgoing coverage and use the established backoff/failure path.
4. Calculate marginal steady and overlap triangles/draws, unique resource retention, CPU slice and upload reservation. Compare against **existing** local and renderer-wide quotas, plus current live overlap. Include ongoing transitions until their **actual** published completion, not until planned fade timeout.
5. Admit bounded work into existing publication/rebuild scheduler. Use `DeferredWorkBudget` reserve APIs and actual consumed bytes before invoking nonpreemptible publish. Admission holds a scoped token tied to plan/revision; acquire and release in `finally` and on every abort. Never hold a token after stale cancellation.
6. Prefer deterministic high-impact work: mandated near/visible recovery, foreground focus, already-started valid transitions nearing completion, then age-adjusted normal quality requests. Use camera distance/projection only as a priority signal, not an absolute promise. Introduce age/fairness without allowing optional work to starve mandatory work.
7. If insufficient capacity: defer, preserve current committed coverage, coalesce newer intent and show wait reason. Allow lower cost compatible representation only under existing accepted selector and full readiness rules; never invent a replacement or quietly switch mesh bands.
8. On successful **atomic** commit, start/resume Phase 1's transition clock and transfer the appropriate Phase 2 leases; on failure, rollback/recover and release ticket; on end/reversal/teleport, reconcile actual live overlap immediately with no negative counters.
9. Distinguish **admission of a transition** from **admission of its next upload/compute slice**. Large transactions must yield according to existing budget and commit guarantees; atomic publication remains atomic. Over-budget nonpreemptible operations require evidence and a separate remediation path, not an artificial estimate.

Use bounded stable ordering; no starvation due to perpetual camera motion or constantly reentering high-priority cells. Record deferred age P50/P95/P99/max; classify genuine capacity deadlock. To avoid oscillations reuse the accepted regional recovery ratio and hysteresis rather than introducing a competing LOD selector. Preserve existing `rendererAdmissionTransitionReserve`/max-change semantics unless an A/B test proves a needed change.

## 5. Implementation slices (execute only after all entry gates)

### 3A — baseline and contract verification

- [ ] Rebase knowledge on current `main`, pin accepted Phase 0B/1/2 SHAs and inspect the actual integrated budget flags, YAML, callers and history.
- [ ] Trace one tree mesh-to-proxy and proxy-to-impostor transition end to end, then rock/bush, including draw preparation, pass-specific cost, upload, lease, commit and fade completion. Record a call graph and identities.
- [ ] Measure existing renderer admission behavior with flags off/on, and classify rejected, pending, admitted-but-not-published and actively-overlapping work. Confirm true gaps before changing code.
- [ ] Document baseline steady and transition frame-tail/memory/settlement metrics; unknown metrics remain null.

### 3B — explicit transition cost and ownership accounting

- [ ] Add a small compatible cost adapter around current render-cost and Phase 2 lease data. Reuse existing counters, keep units and estimate confidence.
- [ ] Audit overlapping tiers, pass membership, shared tree/rock/bush batches, zero/cull transitions, multiple instances per draw and cached plans. Avoid double accounting for shared geometry.
- [ ] Track live transition tickets by canonical owner/revision and final committed state; stale generations cannot reserve or complete work.
- [ ] Provide unique marginal memory accounting with null/unknown support rather than fabricated GPU VRAM numbers.

### 3C — fairness and bounded scheduling

- [ ] Extend `RendererAdmission` instead of adding an allocator; retain `RegionalAdmission` for local alternatives and fixed reserve.
- [ ] Implement bounded deterministic priority + age handling, supersession, cancellation, and no duplicate tickets.
- [ ] Integrate shared CPU/upload budget and Phase 2 lease lifetime; verify priority inversion cannot strand required near geometry.
- [ ] On pressure, defer optional transitions with visible reason; preserve existing completed visuals. Cap queue and scope/cost recalculation per frame; avoid repeated full sorts unless measured cheaper than an indexed heap.
- [ ] Ensure ongoing overlap resources are accounted through committed fade completion; no double-charge on reversal, no leak after teardown.

### 3D — integration and failure modes

- [ ] Wire opt-in scenery transitions to accepted Phase 1/2 publication boundary; update only truly supported adapters. Existing settlement/building-specific modes remain Phase 8.
- [ ] Test device generation replacement, GPU eviction/reacquisition, context loss, WebGL, out-of-order async readiness, plan cancellation between budget reservation and final commit, renderer switch and teleports.
- [ ] Ensure narrow or unknown cost budgets do not create deadlock, exploding retry loops, unbounded memory or phantom successful transition counters.
- [ ] Preserve independent foreground, reflection, shadow and world/editor pass readiness; Phase 9 owns visual pass policy.

### 3E — diagnostics and local QA

- [ ] Extend existing baseline diagnostics and spatial overlay to show requested/ready/admitted/published/active/completed counts and bytes with precise provenance.
- [ ] Counters: transitionAdmissionCandidates, admitted, deferredByReason (steady, overlap, bytes, CPU, readiness, unknown, generation), cancelled, superseded, starvationAge, activeOverlapEstimatedTriangles/Draws, measured or unknown GPU allocation bytes, queue high-water, committed fade delay and per-frame sampler CPU.
- [ ] Clearly label per-cell estimates versus renderer-wide totals and actual submitted GPU statistics; null for unsupported metrics. Record unexpected nonpreemptible overrun.
- [ ] Export reproducible JSON evidence and named screenshots, not inflated headline improvements.

## 6. Configuration and rollback

Use current validated YAML enhancement and config/URL parsing conventions; **do not** create a second settings subsystem. Proposed opt-in `lodTransitionAdmission` (name subject to latest audit) defaults to **false** until accepted. Do not silently enable it with preexisting `rendererAdmissionBudget` or `regionalAdmissionBudget`. Preserve existing per-chunk/renderer budget settings, recovery ratio, maximum changes and upload caps as controls; any new constants belong in the existing configuration/constants layer and must be validated. Do not hardcode runtime tuning numbers. Explicitly document precedence and invalid combinations. The flag-off path must reproduce control behavior without extra allocations, shader variants, queue scans or altered render signatures.

Rollback: disable only the new candidate flag. No downgrade of accepted Phase 1/2 readiness, state or safety behavior. Keep schema migrations explicit and preserve historical metrics files.

## 7. Tests and reproducible native hardware acceptance

First inspect current test paths and match existing harness conventions. At planning reference `test/regional-admission.test.js`, `test/regional-render-cost.test.js`, `test/regional-spatial-budget.test.js`, `test/instance-lod-handoff.test.js`, `test/scenery-instance-publication.test.js`, `test/sliced-instance-publication.test.js`, `test/settlement-tier-publication.test.js`, `test/lod-baseline-diagnostics.test.js`, `tests/projectedLod.test.js` are relevant starting points. Add isolated admission/accounting tests and deterministic simulated frame streams; **do not** pretend mocks prove GPU timing or pixel coverage.

Required cases:
1. Under budget, one ready transition admits and fades exactly once; disable flag matches accepted control.
2. At budget, many simultaneous tree/rock/bush changes across chunks are staged, no capacity oversubscription and eventually publish when capacity releases.
3. Unknown and mixed-cost candidates preserve committed coverage; no false zero or success; mandatory near case does not silently disappear.
4. Priority/fairness: old valid requests eventually progress under churn, while mandatory foreground remains ahead of optional work.
5. Rapid reversal, third-band retarget and camera teleport cancel stale tickets without changing visible coverage; no duplicate overlapping costs.
6. Multiple instances sharing one batch/resource are not double charged; overlapping passes and separate main/reflection costs remain labeled.
7. Preparation fails or times out, atlas absent, renderer/device changes, capacity overflow and GPU restoration: safe fallback, no leak or stale commit.
8. Upload slicing and shader pipeline readiness differ from transition admission; reservation release and actual byte accounting agree.
9. Zero-cost/zero-draw culls are legitimate only under documented hard-cull rules, not inferred from missing metadata.
10. Dense town at tree edge and snow/coast/grass routes retain near scene and shadows; flags off and WebGL unchanged.
11. 10+ repeated movement/revisit cycles and prolonged idle return reach stable queue and resource levels; sample all peak/retained deltas.
12. Test stable camera and highly dynamic camera with equal seeds and frozen scene config; no frame-long queue sorting or planner thrash.

Run, against a clean immutable candidate and control:

```sh
npm ci
node --test test/regional-admission.test.js test/regional-render-cost.test.js test/instance-lod-handoff.test.js test/scenery-instance-publication.test.js test/sliced-instance-publication.test.js test/lod-baseline-diagnostics.test.js
npm run lint
npm test
npm run build
npm run validate:assets:production
```

Use **native RTX 4080 16 GiB**, foreground headed WebGPU with verified adapter, stable focus and driver, comparable viewport/resolution/seed/settings, single controlled foreground browser, cache state and identical route timing. Repeat alternating accepted control/candidate-disabled/candidate-enabled arms at least three **valid** times each for applicable cases; reject focus loss, wrong GPU/backend, missing actual transitions, mismatched assets and incomplete settle. Maintain separate WebGL correctness runs. Do not mix cold and warm cache samples or compare different candidate code snapshots. Existing `npm run qa:perf`, `qa:vegetation:lod` and free-flight routes are starting points; reuse actual current script options.

Record forest near/proxy/impostor, rock-heavy grassland, snow conifers, settlements, coastline/reflection, construction focus, fast flight/retarget, stationary threshold, teleport/revisit, rebase and resource pressure. Record P50/P95/P99/P99.9/max frame CPU and GPU where supported, hitch counts (>16.667 ms and >33.3 ms), observed transition throughput and delay, upload bytes, actual draw/triangle totals, shadow/reflection cost, estimated overlap, sampler overhead, unique retained bytes, unknown memory coverage, queue high-water and readiness/commit failures. Include comparable screenshots/video around band boundaries. Observe startup and grassland settle independently: Phase 3 should not conceal unfinished Phase 0B bottlenecks.

**Acceptance conditions:**
- All required tests, lint, build, production assets and graphical correctness pass; no new browser/WebGPU validation errors.
- No new holes/pops, premature outgoing disposal, stale publish, cross-pass inconsistency or regression in near mandatory coverage.
- Bounded queue, finite outstanding tickets and resources; no leaks or unbounded starvation in representative stress tests. Unknown-cost transitions explicitly reported.
- No materially worse foreground P95/P99/P99.9 CPU/GPU frame time, start/settle duration or memory than accepted baseline. Quantify run-to-run variance; improvements must be measurable to claim benefit.
- Proposed *investigation thresholds*, **not established guarantees**: admission bookkeeping <=0.25 ms CPU/frame amortized; <=2% steady GPU regression and <=5% transition GPU regression; investigate any repeatable P99/P99.9 regression or >33.3 ms new stalls. Establish actual acceptance budgets from baseline hardware variance, not arbitrary pass assertions.
- All comparable runs use final candidate and control immutable SHAs; invalid/rejected runs remain in evidence but never counted as passes.

Gate verdict must be PASS, PARTIAL, BLOCKED or FAIL with explicit rationale. **If evidence is missing, do not switch defaults or begin Phase 4 implementation.**

## 8. Deliverables and sequencing

Commit small reviewable implementation slices 3A–3E **only after entry acceptance**. No CI/GitHub Actions; use local automated tests and recorded hardware runs.

Evidence path: `docs/qa/lod-transitions/phase-03/README.md`, `metrics.json`, `runs/` and `captures/`. Store large raw traces under `tmp/lod-phase-03/` and record full local path, hashes and reproduction commands, without committing giant binaries. README must include exact baseline/candidate SHA, hardware, flags, date, rejected/accepted captures, confidence, unresolved TODOs and per-layer coverage. Follow the Phase 0–2 evidence schema unless versioned intentionally.

Handoff to Phase 4: verified, bounded transitions with a stable pair/sign/coverage contract and actual publication state, ready for dither/coverage work. Phase 3 does not change noise, mask semantics or asset silhouettes.

## 9. Explicit TODO / unresolved research

- TODO: Verify accepted Phase 0B/1/2 native foreground gates; no Phase 3 implementation before these pass.
- TODO: Verify current renderer admission, cost model, toggles and YAML schema after planning reference; record any already-implemented functions to avoid duplication.
- TODO: Establish whether live per-pass draw membership and actual transition-only GPU cost can be observed reliably on the current WebGPU backend; otherwise retain unknown/estimated labels.
- TODO: Quantify shader preparation and cold upload overrun contribution separately from overlap cost.
- TODO: Calibrate optional retention, upload and fair-wait thresholds on native hardware before setting any production default.
- TODO: Verify Phase 8 settlement and Phase 10 terrain/grass adapters before claiming universal admission coverage.
