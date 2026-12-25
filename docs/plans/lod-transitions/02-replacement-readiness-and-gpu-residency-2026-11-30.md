# Phase 2 — Replacement readiness and GPU residency

Status: PLANNED / BLOCKED by accepted Phases 0B and 1. Planning reference main 64c8045e9d846e4797c3ab433f5f640e1f2a2190. This is a design document, not permission to implement early. Re-audit latest main before work; preserve concurrent changes and existing local work. No GitHub Actions.

## 1. Objective

A visible LOD representation must not be retired merely because a more appropriate representation has been requested. Keep the last valid publication until a viable replacement is ready, admitted and atomically published. Coordinate CPU data, GPU uploads, material/pass preparation, compute outputs and resource residency using the existing streaming architecture.

Phase 1 provides continuous reversible transition state and a distinction between requested and published coverage. Phase 2 gives that state machine truthful readiness and lifetime guarantees. Phase 3 handles cost-based admission and overlap scheduling; Phase 4 changes dither noise; later phases address specialized visual representations and render-pass consistency. Do not duplicate these responsibilities or redesign the renderer.

Requirements:
- No premature retirement of valid visible outgoing geometry due to a pending replacement, timeout or failure.
- No publication against a stale renderer, GPU device, resource allocation, material, canonical placement or plan revision.
- No GPU-buffer or texture eviction while a valid publication or pending transaction needs it.
- No unbounded retention, upload queue growth, retries or invisible geometry accumulation.
- No quality downgrade, shader precompile workaround or speculative cache-key sharing solely to make timing results look better.
- Preserve WebGL, legacy feature-disabled behavior, existing budgets, deterministic placement and asset integrity.

Prerequisites: accepted Phase 0B and Phase 1 evidence, exact control SHA, passed full tests and a stable native WebGPU baseline. Verify the cold reflection preparation experiment, existing initial-instance upload slicing and current asset signatures. A successful focused test or headless capture is not hardware acceptance.

## 2. Current code audit and integration map

| Path | Existing responsibility and gap to inspect |
| --- | --- |
| src/render/preparation/InitialInstancePreparation.js | Weak maps bind renderer, direct storage instance meshes and dormant compute draws to streamed preparation; untracked or unsupported meshes return no lease. |
| src/render/preparation/StreamedDrawPreparation.js | Pending draw jobs, staged materials, initial geometry and texture warmup, isolated real-pass rendering, shared frame/upload reservations, cancellation and first-use visibility. Current handoff acquisition and ready predicates require review of bypass, cancellation and allocation replacement semantics. |
| src/editor/stylized/lod/InstanceLodHandoff.js | Sequential leases with a single publication-wide deadline. Timeout returns to the caller without a distinct success outcome; each lease is released immediately after readiness rather than held through final commit. |
| src/editor/stylized/lod/InstancePublicationPlan.js | CPU-only patch pages, spans, replacement draws, finalizers, shared admission, optional sliced GPU upload and final live commit. Currently invokes handoff then proceeds. |
| src/editor/stylized/lod/SlicedInstanceUploads.js | Validates resident CPU-owned float attributes and device/target identity; writes scratch buffer slices then submits GPU copies. Coordinate final identity checks and publication without yielding between irreversible copy submission and commit. |
| src/editor/stylized/StagedViewRebuild.js | Resumable replacement jobs, cancellation on focus/revision/prototype changes, retains previous publication. Integrate ownership and terminal outcomes rather than adding a separate rebuild scheduler. |
| src/editor/stylized/TreeLodAssembler.js | Stages near/proxy/fallback/cluster/understory and prepares CPU/GPU impostor records. Verify whether all dependent outputs participate in the same atomic transaction. |
| src/editor/stylized/StylizedTreeView.js | Prototype pools, regional atlas demand, lazy initialization, retirement and disposal. Existing rebuild checks are conservative but not a general resource lease. |
| src/editor/stylized/impostor/RegionalImpostorResidency.js | Loads demanded atlases with bounded concurrency, releases obsolete results, tracks idle eviction and failures. Demand alone cannot stand in for resources needed by a live outgoing publication. |
| src/editor/stylized/impostor/TreeImpostorBatch.js | Backend abstraction; coordinate preparation, record ownership and commit across CPU and GPU implementations. |
| src/editor/stylized/impostor/CpuTreeImpostorBatch.js | CPU record/instance publication, geometry/material ownership. |
| src/editor/stylized/impostor/GpuTreeImpostorBatch.js | Storage inputs, indirect draw and cull outputs, dormant initial compute preparation, record publication, regeneration and disposal. Check compute ordering and generation validity. |
| src/editor/stylized/StylizedVariantResidency.js | Resumable prototype installation, source leases, cancellation and preparation registration. Reuse source ownership; source residency is not identical to draw residency. |
| src/editor/stylized/StylizedGroundDetailView.js | Existing staged publication support and auxiliary visibility; verify replacement coverage and auxiliary clone ownership. |
| src/editor/stylized/lod/detail/DetailVisibility.js, AuxiliaryDetailMeshes.js | Main-camera selection, and full-resident meshes for reflections that borrow its vertex buffers; avoid retiring/duplicating resources unnoticed. |
| src/editor/ObjectLodController.js and src/editor/stylized/lod/InstanceLodRows.js | Individual object publication and sparse row lifecycle; extend only where actual replacement semantics and ownership are known. |
| src/editor/performance/RegionalResourceBudget.js | Texture accounting and idle pool retirement; active/pending texture protection already exists. Add transition protection to the same eviction decisions, not another independent memory budget. |
| src/editor/locations/LocationGpuImpostorResidency.js | Location-mode GPU impostor reclamation protects pending/staged/compute jobs and nearby batches; coordinate restoration generations and leases. |
| src/editor/performance/DeferredWorkBudget.js | Shared deferred CPU and upload allowance. All new work participates here. |
| src/render/reflections/ReflectionScene.js | Auxiliary camera selection and pending draw guard. Main-pass readiness does not imply every auxiliary context is prepared. |
| src/editor/world/settlements/view/SettlementTierPublication.js | Existing tier publication path; review as a future adapter and preserve its behavior. |
| src/editor/performance/qa/LodBaselineDiagnostics.js | Existing planner, handoff and submission diagnostics; distinguish actual readiness, publication and memory accounting. |
| docs/reports/frame-budget/scenery-lod-handoff-2026-11-27.md | Original experimental handoff contract, flags, timeout and explicit limitations. Historical document, not a substitute for latest implementation. |
| docs/plans/lod-transitions/01-transition-state-correctness-2026-12-19.md | Upstream state machine and publication contract. Use accepted implementation rather than assuming proposed field names. |

Recheck callers of acquireInitialInstanceHandoff, registerInitialInstanceDraw, trackInitialComputeDraw, cancelInitialInstanceDraw, replacementDraws, prepareRecords, retireRegionalPools, retireIdle, texture disposal and GPU buffer removal. Review all renderer recreation, location entry/exit and context-loss paths. Verify latest flag definitions and config schema; do not invent a second configuration subsystem.

## 3. Readiness model

Treat readiness as a versioned dependency result, not a boolean attached permanently to a mesh. Use explicit outcomes such as pending, ready, failed, cancelled, unsupported and invalidated; distinguish a deliberate bypass from verified readiness. Field names are proposed; choose minimal representations consistent with Phase 1.

For each eligible publication capture immutable identity:
- Owner/layer and canonical chunk/object or batch scope.
- Actual accepted plan revision, prototype/material revision, source data version and anchor epoch where relevant.
- Renderer and GPU device generation, geometry/attribute/texture identities and applicable allocation generations.
- Required draw context and dependent compute outputs.

Dependencies are ready only when their relevant preparation contract is satisfied. CPU records alone are insufficient. Resident buffers alone are insufficient when the material pipeline is cold or a compute output is stale. A main-pass warmup cannot establish reflection/shadow readiness without evidence. WebGPU queue ordering may establish that preceding uploads/compute commands are ordered before a draw on the same device; do not equate submission with GPU completion, and do not insert queue.onSubmittedWorkDone into the gameplay frame loop. Use asynchronous fences only where actually needed and validate generation after completion.

State lifecycle (conceptual):
requested -> preparing -> ready -> admitted -> committed -> retiring -> released.
Cancellation or invalidation from any precommit state releases only its own work. Failure or timeout is explicit; the last safe committed publication remains authoritative. Re-entry after retirement obtains a new valid dependency generation. A failed dependency must not leave the state machine believing a replacement is visible.

A transition's active clock is driven by its actual valid publication per Phase 1. A pending incoming representation must not consume the outgoing fade. A culled state has no geometry obligation; initial arrivals with no valid prior draw are reported as pending coverage, not as successful handoffs. Hard-radius cull, teleport, invalid resources/device loss, explicit world disposal and genuine capacity failure are separate cases: allow necessary retirement with explicit reason and safe fallback where possible. No assertion of impossible visibility guarantees.

## 4. Resource protection and bounded retention

Use a small scoped, reference-counted lease/token extension to existing ownership mechanisms only where needed. Do not maintain a competing global scene registry. Tokens are idempotent, generation-bound and released in finally/cancel paths. Shared resources must remain protected until the last dependent owner releases them. Track three distinguishable ownership reasons: committed outgoing/current publication, pending replacement, and active auxiliary/compute work where applicable.

Retain incoming dependencies from acquisition through the actual commit boundary, not only until a ready poll succeeds. Release outgoing protection only after its final committed coverage is zero, the replacement is valid, and no other active consumer needs it. Keep source cache leases separate from GPU draw pins. Do not retain previous entire worlds or removed object references for diagnostics.

Make existing regional/location retirement collectors consult this protection. GPU allocation identity can change despite unchanged mesh/attribute object identity; verify current generation or backend buffer identity at final validation. On eviction, reset affected readiness and compute culling state so revisiting cannot silently publish uninitialized buffers. Dispose scratch/staging resources only through their owner; respect queue submission and existing deferred destruction semantics.

Memory accounting:
- Track unique protected allocation identities, not sum of leases or repeated material references.
- Separate CPU retained bytes, GPU-accounted resident bytes, temporary staging bytes, and estimated bytes where renderer accounting is missing. Do not call renderer accounting physical VRAM usage.
- Track outgoing-only, incoming-only, shared and total protected bytes, with measured/accounted/estimated/unknown coverage clearly labeled.
- Include matrix/custom attributes, index/vertex buffers, atlas textures and mips, impostor storage and indirect buffers, and temporary upload storage where supported. Do not estimate unknown GPU pipelines as zero.
- Enforce a bounded pending transaction count, retained bytes and pending lifetime using existing global budget ownership. Proposed initial experimental retention allowance: 128 MiB of incremental protected resources (not measured, not approved as a production default). Configure using existing validated YAML conventions. Establish actual safe values from Phase 0B/1 evidence and RTX 4080 measurements.
- When pressure prevents safe overlap, defer or coalesce new requests, release superseded preparation, prefer a viable existing lower-cost representation, or use existing idle eviction of unprotected resources. Never forcibly evict an active outgoing dependency to satisfy a soft cap. If already-live mandatory resources exceed a cap, report overcommit and reject new optional retention. Phase 3 will add cost-based overlap prioritization.

## 5. Implementation slices

### 2A — explicit readiness outcomes and lifetime

- Evolve InstanceLodHandoff and StreamedDrawPreparation contracts. Distinguish already-ready, unavailable/unsupported, pending, failed, timeout, invalidated and cancelled. No null lease interpreted as verified GPU readiness.
- Preserve current feature-disabled path. For supported enabled paths, timeout must not implicitly fall through to publishing invalid replacement rows. Define bounded retry/backoff using existing scheduler and configuration. Keep deadline for each transaction; on timeout release failed/superseded pending work, retain valid committed coverage, and reschedule only when relevant prerequisites change or retry policy permits.
- Hold the set of successfully acquired dependencies through admission and commit. Use bounded sequential preparation with explicit retained leases; check memory admission before growing retained work. Do not acquire unbounded requests or duplicate pending jobs.
- Integrate cancellation with StagedViewRebuild and existing draw registration/cancel paths. Ensure shared preparation is not canceled by a single consumer and obsolete requests cannot cancel a newer owner.
- Preserve current 2000 ms handoff timeout as control until validated; do not inflate it as a substitute for fixing starvation.

### 2B — publication transaction and validation

- Integrate readiness outcomes into InstancePublicationPlan. Establish preflight validation for all finalizers, capacity limits, dependencies, device and destination buffers before any irreversible GPU copy or live row/count/anchor changes.
- Distinguish preparation completion from publication commit. On pending/failure, retain the previous committed snapshot. On stale plan or generation, abort/rebuild and release scratch/leases. A staged old plan cannot acknowledge newer desired state.
- Audit SlicedInstanceUploads.stage: it already rechecks target identity, budget, device and optional isCurrent. Pass a meaningful current predicate. Ensure no invalidation gap between the final successful copy submission and CPU publication; avoid yielding or invoking fallible unvalidated callbacks after irreversible writes. If rollback cannot be guaranteed, explicitly mark the publication invalid and retain/recover a valid fallback rather than claim success.
- Preserve sparse updates and existing per-frame upload budgets. Check oversized publication escape hatch and avoid turning a timeout into a giant upload. Do not introduce double upload of detached and live rows unless required by existing fallback, and measure it.
- Handle zero-count replacement, empty manifests, deliberately culled states and partial capacity drops distinctly.

### 2C — CPU/GPU tree impostors and auxiliary dependencies

- Extend the existing TreeImpostorBatch adapters and TreeLodAssembler transaction to cover atlas load/install, material readiness, input record publication and valid output generation.
- CPU impostors: validate record capacity and current material/atlas before switching from proxy. Retain proxy fallback for missing or failed atlas.
- GPU impostors: prepare dormant compute where supported, verify current storage and indirect allocation generations, queue cull/indirect initialization before exposing new nonzero draw. Ensure outputs correspond to the committed record revision, current camera and floating origin where required; reset stale indirect count and culling state during invalidation, not during a live valid publication.
- Never read back GPU counters synchronously to determine each draw's readiness. Use existing compute ordering and asynchronous diagnostic snapshots. Do not pretend indirect/compute GPU-visible counts are known when only input records are known.
- Separate requested atlas demand from committed/pinned atlas demand; use union for safe retention and prioritize latest requested work. Obsolete loads release their own resources; a pending atlas cannot cause an outgoing proxy or atlas to disappear.
- Inspect near/proxy/fallback/canopy/understory pool registration, rock snow caps, ground detail and auxiliary full-resident clones. Bring one-to-one replacements into the same contract where safe; record unsupported many-to-one or specialized paths for later phases. Preserve shadow/reflection guard and actual pass distinctions; full pass consistency is Phase 9.

### 2D — eviction, device loss and location lifecycle

- Reuse RegionalResourceBudget, regional tree/atlas pool retirement and location surface reclamation. Integrate the same lease protection into every eligible collector; don't sweep the entire scene each frame.
- Validate direct and indirect GPU allocation identity, texture ownership, geometry sharing, idle timestamps and generation invalidation. Do not dispose shared materials or geometry merely because one representation becomes idle.
- Audit location enter/exit and restoration, renderer/device loss, fallback renderer, scene teardown and failed preparation; cancel pending work and close tokens exactly once. Never reuse GPU readiness from another device.
- Restore resources in bounded slices and publish only when the required dependencies are current. Ensure compute output regeneration and previous-location references are released.
- Review placed object and settlement tier adapters. Extend only if ownership and atomic commit are supported; preserve legacy for explicitly excluded layers, report coverage rather than silently claiming full integration. Construction/town specialization remains Phase 8; cave/terrain/water continuity remains Phase 10.

### 2E — telemetry and acceptance tooling

- Extend LodBaselineDiagnostics and existing QA reports with publication outcome, pending readiness counts/ages by reason, acquired/released/invalidated leases, timeout/cancel/stale-commit prevention, fallback retained frames, capacity failures, allocation generation changes and restoration latency.
- Expose unique protected CPU/GPU-accounted/estimated/staging bytes, peak protected bytes, unknown allocation counts, budget deferrals and overcommit. Separate whole-renderer accounting from transition protection and actual incremental GPU cost.
- Record ready-to-publish delay separately from upload/compute/pipeline preparation delay and desired-to-visible latency. Identify actual committed pair and revision. Preserve schema compatibility or increment report schema version.
- Track retirement attempts prevented by leases, eviction after final release and repeated region revisit accounting. Use weak diagnostic references and bounded samples; distinguish object collection, accounting removal and device replacement.
- Use existing direct submission diagnostics only in explicitly diagnostic-only runs. Add automated invariant checks and focused captures for visible outgoing retention; actual pixel coverage across nonmatching geometry is not guaranteed by a lease.
- No per-frame global scan or new mandatory readbacks. Compare diagnostic overhead against accepted control.

## 6. Regression coverage

Use actual current test paths and scripts. Existing relevant tests confirmed at planning SHA:
- test/instance-lod-handoff.test.js
- test/scenery-instance-publication.test.js
- test/sliced-instance-publication.test.js
- test/staged-draw-publication.test.js
- tests/streamedMaterialPreparation.test.js
- test/regional-variant-residency.test.js
- test/stylized-variant-residency-cache.test.js
- tests/StylizedVariantResidency.test.js
- test/location-gpu-impostor-residency.test.js
- test/location-surface-residency.test.js
- test/location-scenery-residency.test.js
- test/object-local-lod-publication.test.js
- test/settlement-tier-publication.test.js
- test/lod-baseline-diagnostics.test.js
- test/lod-baseline-motion-routes.test.js

Locate latest initial-instance preparation, staged geometry upload, tree impostor and resource budget tests as well. Add focused pure lifecycle tests and renderer integration fixtures; mocks do not prove GPU validity. Preserve legacy golden fixtures.

Mandatory cases:
1. A ready outgoing representation remains at committed coverage while incoming data, texture, pipeline, upload or compute work is pending; incoming publishes only when its supported dependencies are valid.
2. Multiple dependencies: early-ready lease retained through late dependency, admission wait and commit; shared resource has exactly one unique-byte charge and stays protected until the last release.
3. Timeout/failure/unsupported/bypass: truthful outcome, no false ready, no premature publish, bounded retry and no permanently stranded slot; feature-disabled behavior unchanged.
4. Cancel and retarget at each yield point, including after scratch allocation and before final copy; obsolete jobs cannot mutate rows, anchor, counts, manifest demand or newer publication state.
5. Material, prototype, atlas, renderer/device, attribute allocation, record generation and origin changes before commit invalidate the right dependencies. Stale async completion cannot resurrect retired state.
6. GPU impostor zero records, first nonzero records, culled outputs, changed record count, compute regeneration, failed atlas and capacity overflow; CPU and GPU fallback behavior tested independently.
7. Lease protection prevents eviction while pending/committed/shared; final release restores idle eligibility. Pressure at/above cap defers optional work without deleting active resources; accounting handles unknown bytes and never double counts shared allocations.
8. Location entry/exit, rapid teleport/revisit, device loss, renderer replacement, disposal during load/preparation and repeated cancellation; no leaked scratch, references or jobs.
9. Explicit cull and new chunk without fallback; report missing initial coverage rather than falsely passing. Near hard-radius protection and existing regional geometry budgets preserved.
10. Budget flags off, WebGL, unsupported backend and existing fallback behavior; no unconditional new shader variants, staging allocations or resource pins.

Run npm ci, npm run lint, npm test, npm run build and npm run validate:assets:production, plus focused tests and existing vegetation gallery/LOD QA. Fix confirmed regressions; never weaken tests or bypass signatures. Do not change impostor bake source inputs unless required and then regenerate with existing pipeline.

## 7. Hardware acceptance

Use accepted Phase 1 SHA as control and candidate pinned SHA. Keep existing Phase 0B/1 route coordinates, seed, quality, viewport, browser/cache conditions and native foreground RTX 4080 WebGPU. Start with one short comparable before/after affected-route pair; reject bad candidates before a full matrix.

Test arms: legacy accepted control; candidate disabled (compatibility); supported combined initialInstanceUploadSlicing and regionalInstancePublicationBudget; supported combined slicing and renderer admission; new readiness/residency candidate enabled on the corresponding accepted flags. Check actual parser and YAML settings; avoid testing nonsensical combinations. Keep production defaults unchanged until separately approved. Forced low timeout, pressure and injected failure are correctness/diagnostic arms, not clean pacing comparisons. Longer settle timeout only for failed standard runs, explicitly recorded. Run three valid alternating repetitions per required comparable arm on final candidate, following accepted gate definitions; do not repeat redundant variants.

Routes: cold forest near/proxy/impostor boundaries, repeated approach/retreat, multi-band rapid flight, grassland rocks and bushes, snow mountain, coastline/reflection, ground-detail-heavy region, origin rebase, teleport/cold revisit and location enter/exit with restoration. Confirm actual transition and retirement events; route name alone is insufficient. Add memory pressure stress and prolonged idle/return. Record separate motion footage and diagnostic captures, not during official timing.

Acceptance:
- Full static suite and production assets pass; zero new browser/GPU validation errors; no stale commits, premature outgoing retirement or invalid resource usage on supported transitions.
- All terminal transactions release owned resources exactly once; bounded outstanding work/retention; no sustained resource growth over repeated equivalent cycles after idle cleanup. Unknown memory accounting cannot substantiate a memory gate.
- No visible holes caused by pending replacement, no unexpected fade jump, no persistent missing impostor/auxiliary geometry. Explicit hard exits and unsupported layers documented separately.
- Timeout, fallback, capacity and budget pressure are observable and do not masquerade as successful readiness. Measure time to valid replacement and readiness P50/P95/P99/max.
- Compare CPU/GPU frame P50/P95/P99/P99.9/max, hitches, first-use stalls, draw/triangle submissions, upload bytes, protected memory peak, restoration time and settle time against accepted control. Phase 1's proposed CPU <=0.25 ms/frame, steady GPU regression <=2% and transition GPU regression <=5% are investigation thresholds, not new measured claims. Establish Phase 2's retention and latency budgets from control and candidate evidence; do not claim exact incremental GPU cost when unavailable.
- Verify cold reflection/terrain stall fixes remain intact. No GPU readiness claim based solely on headless runs, no driver memory claim from estimates, no performance improvement inferred from counters alone.

If mandatory supported coverage or evidence is missing, mark PARTIAL/BLOCKED and keep the experimental path disabled. Phase 3 may be planned but not started before accepted Phase 2.

## 8. Deliverables

Small reviewable commits for 2A through 2E after prerequisites pass. Use existing validated enhancement configuration, documented off-by-default candidate switch only if needed (proposed name lodReplacementReadiness; verify against latest conventions). No separate renderer scheduler, no new dependencies unless justified, no force pushes or GitHub Actions.

Commit new evidence to docs/qa/lod-transitions/phase-02/README.md, metrics.json, runs/, captures/. Record exact tested SHA/control SHA, feature flags, hardware/driver/browser, command lines, accepted/rejected runs, per-layer readiness coverage, timeout/failure reasons, memory accounting coverage, visual results, regression outcomes and explicit gate verdict. Store large raw traces and video locally under tmp/lod-phase-02/ with paths and hashes. Preserve historical Phase 0B/1 reports. Document unresolved gaps with clear TODOs and ownership; do not silently promote experimental defaults.

## 9. Handoff to Phase 3

Provide the verified committed/desired representation pair, readiness outcomes, lease ownership and resource estimates that the existing regional geometry and renderer admission budgets can consume. Phase 3 should decide when a viable overlap is affordable; Phase 2 must decide whether it is safe to publish at all. Do not use a resource readiness gate as a proxy for GPU triangle/draw cost.
