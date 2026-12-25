# Shared GPU environmental optimization — engineering programme

**Updated:** 2026-12-13  
**Status:** proposed roadmap; implementation and hardware acceptance tracked separately.  
**Reviewed main:** `c905c30749d249bde77458b34aea2b64a605c6b9`  
**Reference platform:** Three.js r187 WebGPU, RTX 4080, 1440p; lower-tier and WebGL fallback must remain functional.  
**Scope:** world rendering, weather, snow, sand, mud, vegetation, particles, terrain, cloud shadows, reflections, shadows, and later visual crowd scaling.

## 0. Executive decision

Transfer the successful *patterns* from ocean work, not the ocean FFT itself, into
the systems that actually have matching workloads. The ocean candidates are not
yet hardware accepted. Do not equate theoretical reductions in dispatch count,
storage access or atomics with frame-time or visual improvements.

The programme has three equal goals:

1. Make Drusniel's weather and environments visually coherent at player height
   and world scale: wind, trees, grass, clouds, snow and sand should belong to
   the same scene, not independent effects.
2. Eliminate repeated expensive calculations, unnecessary dispatches, cold
   pipeline stalls, allocation churn and redundant CPU/GPU data transfers.
3. Preserve deterministic Azgaar terrain, existing gameplay and CPU queries,
   material ownership, loading readiness and lower-quality fallbacks.

Start with measurement and small reusable contracts, then prove two real
consumers before extracting additional abstractions. Prefer removal of work to
optimizing work that should not happen. Keep all experimental candidates off by
default until independently accepted. No GitHub Actions, new dependencies,
engine replacement or unrelated refactoring. Commit directly to main; follow
AGENTS.md and CLAUDE.md. Use YAML for author-tunable settings, small modules,
strict validation, appropriate logging and bounded resource ownership.

### Required reading / existing ownership

- [Ocean GPU acceptance TODO](../../queue/ocean-gpu-acceptance-todo-2026-12-25.md):
  hardware gate for the source techniques; do not promote them by association.
- [Ocean phase II](../water/ocean-storm-phase-ii-2026-12-12.md).
- [Player movement performance QA](../../guides/qa/perf-qa-2026-12-22.md).
- [Compute admission](../../reports/frame-budget/gpu-compute-admission-2026-11-27.md).
- [Measured GPU admission](../../reports/frame-budget/measured-gpu-admission-2026-11-27.md) and
  [measured auxiliary admission](../../reports/frame-budget/measured-auxiliary-gpu-admission-2026-11-27.md).
- [Environmental particle admission](../../reports/frame-budget/environmental-particle-admission-2026-11-26.md),
  [environmental fragment admission](../../reports/frame-budget/environmental-fragment-admission-2026-11-26.md),
  [atmospheric admission](../../reports/frame-budget/atmospheric-pass-admission-2026-11-26.md),
  [auxiliary admission](../../reports/frame-budget/auxiliary-pass-admission-2026-11-26.md).
- [Pipeline precache](../../guides/rendering/pipeline-precache-2026-12-25.md).
- [Surface coatings](../../guides/rendering/surface-coatings-2026-12-23.md).
- [Long-run queue](../../queue/long-run-queue-2026-12-25.md): native runs require explicit
  user permission for this run, quiet GPU and no other checkout edits.
- Read relevant canonical .agents skills before touching shaders, art or QA.

## 1. Code-grounded opportunity inventory

This is a review of the named files on the reviewed main, not a profiling result.
Each execution task must recheck current code before changes.

| Existing implementation | Already solved | Candidate opportunity / limitation |
| --- | --- | --- |
| src/render/preparation/AsyncComputePipelines.js | Compile-only adapter using r187 and backend readiness check | Safe integration with current preparation queue and more owners |
| src/render/preparation/AsyncRenderPipelines.js, StreamedDrawPreparation.js | Pass-specific real render pipeline preparation | Reuse for invisible optional effects; no global backend rewrite |
| src/editor/performance/gpu/GpuComputeBudget.js | Weighted admission credits, deadlines and mandatory bypass | Credits are not time; add measured compute evidence without double counting |
| src/editor/performance/EnvironmentalPassScheduler.js | Visual pass cadence, CPU reservation and bounded wait | Centralize feedback inputs, not a second scheduler |
| src/editor/performance/qa/GpuPassProfiler.js | Render-context timestamp sampling | Extend existing owner to compute where backend attribution is reliable |
| src/editor/weather/wind/WorldWindPass.js, windFieldModel.js, worldWindState.js | 128² camera-following canonical wind field, CPU twin, periodic gusts | Audit consumers, field sampling, near/far scales and interpolation |
| src/editor/weather/storm/snowField/SnowFieldPass.js | Shared snow/sand pass (sand alpha), slope/lee/hollow reuse | Avoid recomputing static topography across compatible fields |
| src/editor/weather/wetness/WetnessFieldPass.js | Dirty/change-gated 128² wetness pass, own ground patch | Reuse compatible ground source/derivatives; preserve different footprint |
| src/editor/stylized/ambient/LocalGroundHeight.js | Deferred CPU height patch, relative FP16 heights and rebasing | Share only when extent, spacing, origin, revision and consumers match |
| src/editor/stylized/deformation/GpuSnowDeformSim.js | 512² RGBA16F toroidal field, neighbour diffusion, wind infill, brushes, copy-back | Eliminate copy-back, tile stencil loads, bin brushes, dirty tiles |
| src/editor/stylized/snow/GpuSnowComputeField.js | 16,384 storage-buffer particles, GPU init/step, compute admission | Lifecycle, compile readiness, distance/density/overdraw and alive compaction |
| src/editor/stylized/impostor/GpuTreeImpostorBatch.js | GPU frustum culling + indirect draw, global atomic per survivor | Workgroup-local range reservation and scan, batch safety |
| src/editor/stylized/meadow/meadowGrassCompaction.js | Resumable CPU placement compaction, stable rank/prefix, recycled arrays | Profile first; keep placement on CPU unless GPU candidate actually wins |
| src/editor/stylized/CloudShadow.js | Shared cloud time, sun projection and periodic origin; per-surface noise | Shared shadow texture or lower-cost hybrid, sampler pressure gate |
| src/editor/materials/TerrainMaterialBakeGpu.js, TerrainMaterialAnalysisTexture.js | Packed terrain channels; shared analysis texture; no unnecessary mips | Further selective derived-data reuse and upload locality |
| src/editor/world/EnvironmentalField.js | 8-byte packed cell data, separable CPU tent blur, deterministic climate | Preserve authority; visual GPU filters only where measured |
| src/editor/vfx/particles/ParticleSimulator.js, ParticleRenderer.js | CPU VFX simulation and batched rendering | GPU visual-only particle candidate, stable seed/state and fallback |
| src/editor/performance/EnvironmentalParticleBudget.js | Existing environmental particle limits | Coordinate with existing budget, not a second particle manager |
| src/render/reflections/ReflectionAdmission.js, src/render/shadows/FarCascadeAdmission.js | Existing adaptive auxiliary pass logic | Extend evidence and invalidation, not another reflection/shadow engine |
| src/editor/stylized/surfaceCoatings/{SnowCoat,MossCoat,WetCoat,CoatCoverage}.js | Surface-owned coverage masks | Maintain layering; no duplicate snow/moisture ownership |

### Transfer matrix

| Ocean pattern | Direct target | What not to do |
| --- | --- | --- |
| Workgroup-local FFT memory | Stencils, reductions, visibility scan | No generic FFT for local weather or particles |
| Shared spectral evolution | Shared wind and terrain derivatives | Do not merge unrelated update rates or formats |
| Packed real fields | Compatible channels, packed stencil fields | Do not force Hermitian packing on non-spectral data |
| Twiddle lookup | Repeated stable curves, expensive fixed coefficients | Don't replace cheap hardware math blindly; account for sampling |
| Async compute warmup | Snow, impostor culling, particle kernels | Do not use computeAsync as proof of async compilation |
| Adaptive cadence | Visual field refresh, distant particles, auxiliary passes | Never freeze near physics or use frame cadence as measured GPU cost |
| Device lifecycle, publication guards | All GPU resources | No stale texture/indirect buffer reuse after loss |
| Sparse geometry/contact work | Dirty tiles, cached brushes, inactive biome effects | No dropping mandatory collision or terrain queries |

## 2. Architectural contracts and boundaries

### 2.1 Preserve existing owners

Authoritative: world pages, Azgaar biome IDs, terrain height, collision, NPC
state, weather state and gameplay clock. CPU remains authoritative for gameplay.
Visual derived fields may live on GPU without readback. A GPU simulation that
changes physical footing, damage, pathfinding or persistent terrain is a separate
gameplay contract requiring explicit approval. Do not silently add it here.

Use existing environmental pass scheduler for CPU preparation and refresh,
compute budget for GPU work admission, streamed draw preparation for render
pipelines and regional residency for allocations. Extend these owners in
place. The new shared pieces should be narrow helpers under the existing
directories, not a new engine-wide manager or independent per-frame budget.

### 2.2 Publication protocol

Every asynchronous or incremental GPU producer must distinguish:

- requested descriptor (canonical origin, extent, spacing, source revision,
  world/session ID, format, seed and clock contract);
- preparing allocation and pipeline generation;
- last valid published state (descriptor, texture/buffer, sample clock,
  generation, device identity);
- retired resources with outstanding compile/use, then disposed;
- disabled/unsupported/failed state and known fallback.

Publish only when dependencies and output are complete, at a synchronous frame
boundary before all consumers. Never bind a disposed texture or draw partially
compacted data. Preserve old compatible output while optional preparation
runs; if invalidated, choose existing CPU/analytic/coarse fallback. No GPU
readback awaited in animation loop. No per-frame object churn in hot paths.

### 2.3 Coordinate, clock and resource contracts

Use canonical metres and double-precision origin wrapping on CPU; pass small
relative coordinates to shaders. Snapped windows retain exact identity across
floating-origin rebase; a camera move/rebase is not necessarily a data change.
Use absolute time for analytic fields and fixed/bounded integration steps for
history fields. Split rendering cadence from state integration; prevent huge
catch-up bursts on return. Time seek, camera cut, teleport, world reload,
device change and terrain edit have explicit reset/restore rules.

Validate format capabilities, workgroup dimensions, shared memory size,
storage binding limits, array layer limits, indirect draw support and sampler
limits before creating candidates. All barrier participants must execute
uniformly; inactive tail lanes contribute neutral values, not early return.
No reliance on subgroup size or cross-workgroup barrier. For optional subgroup
experiments require feature detection and portable fallback.

### 2.4 Configuration and instrumentation

Use existing render-enhancement, weather, biome, water and visual settings
schemas. Proposed opt-in names (not current config or URL flags):

| Proposed group | Owner | Default |
| --- | --- | --- |
| computePrecompile | renderer preparation | off |
| impostorWorkgroupCompaction | vegetation GPU culling | off |
| sharedGroundAnalysis | environmental field owners | off |
| snowDeformationPingPong / tiledStencil / sparseTiles | snow deformation | off, independently |
| surfaceDeformationMaterials | snow/sand/mud profiles | off |
| windFieldScales | weather wind field | authored control |
| cloudShadowField | cloud shadow owner | off |
| measuredEnvironmentalCompute | existing timing/admission | off |
| gpuVisualParticles | existing VFX/particle owner | off |

Names are suggestions; adopt existing naming conventions when executing. Use
strict YAML range/unknown-key validation, independent control/candidate switches,
and config fingerprint in reports. Never ship all enabled by a meta flag.

Each pass reports requested/eligible/issued/skipped/forced/deferred counts,
bytes, CPU prepare/submit time, async/sync compile misses, GPU timestamp
coverage/duration, generation and fallback reason. Report update age and
invalidation reason for persistent fields. Distinguish workload credits,
estimates, CPU timings and GPU timings. Bound telemetry history; turn costly
instrumentation off outside QA.

## 3. P0 — Establish evidence and baseline

**Dependencies:** none. CPU/source work can proceed now. Native work waits for
explicit user approval and hardware availability.

### P0.1 Source and test audit

- [ ] Read current agent rules, ocean TODO, current code and active LOD/streaming
  acceptance blockers. Reconcile already implemented techniques; no duplicate
  implementation.
- [ ] Verify r187 APIs from pinned lockfile and source. Audit ocean adapter for
  actual pipeline cache/error flags, overlapping compile hazards, disposal and
  device replacement. Correct any invalid tests or harness imports before reuse.
- [ ] Inventory every relevant pass, call site, per-frame invocation,
  texture/storage allocation, producer/consumer, current flags and known
  existing tests. Create a compact table per family with cold/steady/hidden
  paths and dependencies.
- [ ] Run targeted CPU tests, npm test, npm run lint, npm run build when local
  resources allow. Keep old evidence separate from newly executed tests.
- [ ] Add baseline smoke fixtures and counters where missing, but do not change
  default rendering. Missing instrumentation is a blocker for timing claims.

### P0.2 Reference scenes

Freeze world/map, seed, weather/time, camera pose/path, viewport/DPR, lighting,
quality, renderer version, source snapshot and config. Use existing manifests;
choose actual coordinates from the repository, not invented scene IDs.

| Fixture family | Required scenes |
| --- | --- |
| Vegetation | Grassland dense crossing, forest edge, deciduous, taiga, tropical/temperate rainforest, wetland, sparse and dense aerial |
| Winter | Alpine ridge, snow ground contact, forest snow canopy, blizzard, calm thaw, snow/non-snow transition |
| Desert | Dunes, rock lee, windy sand, still desert, desert/grass border |
| Weather | Clear, gust front, rain onset/stop, storm, snow onset/thaw, sun behind clouds, sunset and lightning |
| Water | Offshore/coast/lake/river/underwater, return after inland |
| Settlement | Road approach, town roofs/trees, moving residents, player height |
| Stress | First spawn, 360 turn, flight, teleport, rapid reversal, floating origin, save/reload, renderer recovery, long movement |

Collect native baseline on exact SHA. Store raw captures under tmp, and dated
reports/manifests under docs/qa. Do not run headed, timed or long captures before
the PC-free approval. Existing ocean TODO is an independent priority; use it
to establish actual FFT results, not this plan's theoretical assumptions.

**Exit gate:** each selected pass has a control profile, reproducible scene,
valid correctness oracle, measurable bottleneck or explicit research question.
Do not start a GPU migration solely because a technique is interesting.

## 4. P1 — Shared compute precompilation and lifecycle (first implementation)

**Goal:** move expensive first-use compute pipeline builds off visible gameplay,
without warming every biome at startup.

**Existing anchors:** AsyncComputePipelines.js, AsyncRenderPipelines.js,
StreamedDrawPreparation.js, InitialInstancePreparation.js, GpuComputeBudget.js,
OceanFftPrecompile.js and ocean runtime/controller.

### P1.1 Stabilize and isolate the adapter

- [ ] Verify r187 Renderer.compileComputeAsync actually invokes asynchronous
  pipeline creation; use backend readiness/error check after resolution.
  Renderer.computeAsync alone is not compile-only. Keep pinned private API
  access in one narrow adapter and test on unsupported backend/version.
- [ ] Identify compile job key by renderer/device, node identity and generation;
  deduplicate jobs for shared nodes. Serialize competing render compilation
  operations if the renderer's shared state is not reentrant.
- [ ] Ensure a pending compile prevents dependent dispatch, but never blocks
  visible rendering; keep old content/analytic fallback. Track failed vs pending
  vs ready, not a boolean marked ready just because a promise resolved.
- [ ] Bound compile jobs and node construction per deferred slice using existing
  streamed preparation. Limit GPU compile concurrency; no long error scope
  across yields, no promise waiting inside render, no global monkey patch.
- [ ] Invalidate stale jobs on device/world generation, defer destruction
  only while compiler uses resources, reclaim exactly once. Allow cancellation
  of speculative jobs and avoid unbounded retired allocations.

### P1.2 Two real pilot consumers

1. GpuTreeImpostorBatch: warm reset and cull nodes when the existing streamed
   batch becomes a likely resident, before mandatory indirect draw; maintain
   CPU/old draw fallback and separate render-pipeline readiness.
2. GpuSnowComputeField: precompile init/step only on approach to snowy active
   regions, retain authored snow effect until ready; deallocate on long absence
   only if budget pressure justifies it.

After both pass, extend to GpuSnowDeformSim, optional visual particles and
other measured cold nodes. Integrate accepted ocean precompile when its own
hardware gate passes. Treat actual render output/mipmap/foam pipeline warmup
separately, using the existing real-pass preparation path.

**Tests:** fake renderer/deferred promise, duplicate/shared jobs, error flag,
reject, cancellation, stale generation, disposal, unsupported device, concurrent
requests, budget denied, scene rebase. Native cold/warm first entry and return;
verify actual async compute counts >0 for cold candidate, zero compile-only
dispatches, zero new sync compute pipelines on first eligible use, no missing
draws, no resource leak. Record shader node-build CPU cost separately because
async GPU compilation does not eliminate main-thread shader construction.
Reject candidates that increase startup critical path or gameplay p99 hitches.

## 5. P2 — Vegetation visibility and GPU compaction

**Goal:** reduce atomics and culling overhead while keeping stable vegetation
density and transitions. High-priority candidate due to scale of instancing.

**Anchor:** src/editor/stylized/impostor/GpuTreeImpostorBatch.js uses one global
atomic increment per visible instance. meadowGrassCompaction.js is a separate
CPU placement pipeline, not the same problem.

### P2.1 Hierarchical workgroup compaction

Control = existing reset + per-instance atomic cull. Candidate (initial 64 lanes,
evaluate 32/64/128 under device limits):

1. reset indirect counter in ordered dispatch;
2. each lane loads record and frustum planes, computes visibility;
3. workgroup inclusive/exclusive scan over 0/1 visibility flags in shared
   memory; out-of-range lanes use 0 and still reach every barrier;
4. one lane reserves visibleCount entries via global atomicAdd; broadcast base;
5. survivors write original record IDs at base + local exclusive offset;
6. issue indirect draw only after dispatch completion/order; no readback.

No assumption about ordering between workgroups. If render behaviour requires
stable order (transparent sorting or rank-sensitive consumers), use hierarchical
two-pass scan with deterministic global offsets or retain old algorithm.
Never change stable source IDs, transform/appearance indexing or LOD rank.
Ensure capacity, unsigned index bounds, zero-visible groups, partial last groups
and zero records. Validate the TSL computeKernel/dispatch API; use explicit
group dispatch when implicit bounds guards would violate barrier uniformity.
Optional subgroup operations are a later candidate, not required.

At 65,536 survivors and 64 lanes, global reservations are at most 1,024 rather
than 65,536 in the fully visible example. This is a theoretical atomic count,
not a performance target; low visibility and barriers can make control faster.

### P2.2 Harness and integration

- [ ] CPU reference visibility and compaction; compare sorted visible ID sets,
  indirect count and absence of duplicate/out-of-range IDs. Test all/none,
  sparse/dense, one lane, tail, max capacity, randomized frusta, far origin,
  edited records, camera cut and stale generation.
- [ ] Native QA-only readback for visible IDs and indirect counter; production
  remains entirely GPU-resident. Capture actual kernel pipeline validity.
- [ ] Benchmark counts 1k/16k/65k/representative real batch capacity and
  visibility 0/1/10/50/100%, same geometry and camera. Include reset, compaction,
  queue submissions, indirect draw and total frame cost. Sweep group widths.
- [ ] Integrate with current initial-instance preparation, regional residency,
  and existing LOD transitions. No stale visibility after a camera cut,
  projection change, terrain origin shift, appearance edit, reflection/shadow
  pass view change, or device recovery. Aged optional work cannot starve visible
  dependencies. No extra cull per pass unless required by that pass.
- [ ] Add QA route for first entry, dense forest turn and aerial movement.
  Confirm no missing trees, flickering/LOD snaps, silhouette changes or memory
  growth. Use existing vegetation LOD perceptual checks.

### P2.3 Grass, bushes and settlements (conditional extension)

Profile meadow CPU sample/compaction cost and upload bandwidth first. Existing
stable rank, height/mask and prefix reuse are non-negotiable. Only if placement
is a measured bottleneck, prototype GPU visual-only compaction against exact
CPU sample inputs. Preserve deterministic tile distribution, paths, density,
source IDs, band retirement, bounds, editing locality and shadow participation.
Do not move gameplay placement or deterministic world pages into GPU-only
state. Extend proven visibility compaction to bushes/rocks/HLOD and settlement
instances only where batch layout supports it; no per-object culling rewrite.

**Exit gate:** correctness sets match exactly; no overflow/missing visible
geometry or extra compilation hitches. Real high-density cases show a
repeatable improvement beyond noise in cull+draw or full frame; retain control
for cases/devices that lose. Do not promote purely on atomic counts.

## 6. P3 — Coherent multiscale wind

**Goal:** one consistent wind direction and moving gust front across water,
grass, trees, cloth, rain, snow, sand and particles, without expensive per-vertex
or per-particle procedural turbulence duplication.

**Anchors:** WorldWindPass.js, worldWindState.js, windFieldModel.js, windNoise.js,
forest/foliageWind.js, forest/TreeWindTime.js, meadow/meadowWindNodes.js,
groundDetailWind.js, CharacterWind.js, GpuSnowComputeField.js,
GpuSnowDeformSim.js, weather systems and ocean wind resolver.

### P3.1 Audit and consumer contract

- [ ] Map every existing wind consumer: canonical vs render coordinates,
  direction convention, units (physical m/s vs visual amplitude), clock,
  current texture/CPU sampling, independent noise and gust response.
- [ ] Keep prevailing wind from existing weather state, preserve authored
  calm/strong/storm curves, distinguish visual micro-flutter from physical wind.
  Define shared vector and strength in the current field contract, not a new
  weather authority. Retain CPU reference for gameplay/audio where needed.
- [ ] Remove duplicate low-frequency evaluations only after matching previous
  appearance and verifying all consumers use identical time/origin mapping.
- [ ] Preserve individual plant response through species coefficients, phase
  lag, stiffness, height masks and fine leaf flutter; shared gust envelope
  must not cause all trees to bend identically. Match proxy/impostor motion
  across LOD transitions and keep trunk/root anchored.

### P3.2 Multi-scale candidate (optional)

Control = existing 128² advected periodic field. Compare:

A. improve existing sampler/consumer reuse only;
B. shared coarse field plus analytic local micro-detail;
C. separate near/far field windows with overlap and continuous blend.

Use snapped canonical windows and guard bands, explicit texel footprint and
phase-aligned interpolation between valid generations. Separate sample rates:
near/high-frequency consumer retains required motion; distant field may update
less often. No allocation/rebuild on camera jitter. Teleports publish a valid
new window or use analytic fallback, never smear previous location's gust.
Check edge discontinuities, floating origin, negative coordinates, weather
direction changes, long-running phase wrapping and CPU parity.

Do not sample coarse wind to replace high-frequency local leaf motion. Assess
GPU texture/sampler bandwidth versus eliminated ALU and texture generation
cost. Evaluate analytic lookup for fixed curves only when hotspot measured.

### P3.3 Research: turbulence

FFT spectral turbulence is research, not a prerequisite. Compare existing
periodic advected noise against a seeded band-limited velocity potential/curl
field or spectral field only if visible repeat patterns or unrealistic gusts
remain. Preserve divergence/energy constraints only to extent the chosen
visual model requires, avoid full fluid solver for an open-world visual effect.
No simulation of planetary weather. Use absolute deterministic phase,
independent seeded bands and CPU oracle if gameplay consumes it.
Reject if quality gain is weak or cost exceeds the existing field.

**QA:** calm, gust moving across meadow then trees, storm, rain/snow/sand
coherence, camera motion, high-altitude and proxy transition. Freeze time/pose
and compare CPU wind sampling and GPU field readback at reference texels.
Measure consumer shader costs plus field cost and p95/p99 motion frames.
Acceptance: gust direction/phase coherent, no synchronization of all plants,
no new terrain sampler overflows, no time drift or sudden direction jumps.

## 7. P4 — Snow deformation and spindrift optimization

**Goal:** better near-player snow interaction with less full-field compute.

**Anchors:** GpuSnowDeformSim.js, GpuSnowDeformNodes.js, SnowWakeRecorder.js,
SnowWakeShading.js, snowWakeMath.js, SnowSurfaceShading.js,
GpuSnowComputeField.js, AlpineSnowShellField.js, snow deposition/coatings.

Existing 512² RGBA16F toroidal field packs depression, berm, compaction and ice.
Two textures at level zero cost 512² × 8 × 2 = 4 MiB, excluding overhead.
Current step samples centre, four neighbours, directional upwind and brushes;
then copy-back preserves a fixed published texture. Do not replace current
physics-looking model just to optimize dispatch.

### P4.1 Remove unnecessary copy-back (independent candidate)

- [ ] Trace every consumer of exported fixed texture and active uniform.
  Introduce a stable texture node binding that swaps completed ping/pong
  values without recompilation, or retain control if binding layout prevents it.
- [ ] Build A→B and B→A kernels once; alternate only after successful dispatch.
  No in-place stencil race. Existing reset, toroidal mapping, decay and brush
  semantics unchanged. Publish completed destination and matching origin/time.
- [ ] Verify all materials, shadow/reflection paths and multiple consumers
  see the same generation. Avoid invalidated material cache keys or stale
  texture identity. Handle device loss/reconfiguration and fallback.
- [ ] Native compare full RGBA fields after identical deterministic brush
  sequence, rebase, window shift, refill, repeated steps and weather changes.
  Check copy dispatch removed only where safe; measure whole simulation cost.

### P4.2 Tiled shared-memory stencil

Compare tiled loads to existing direct texture sampling. Initial candidate
8×8 or 16×16 tile, configurable only for QA. Determine halo radius from maximum
actual directional upwind offset as well as four-neighbour stencil; do not
assume radius one. If wind offset exceeds halo, use correct direct fallback
or larger capability-checked halo. Load centre/halo cooperatively, wrap
toroidally, mask invalid previous-window cells exactly as control. All lanes
reach barrier before reading shared storage; final partial tile writes only
valid cells. Use separate input/output textures, no cross-group dependencies.

Preserve order of diffusion, advection, slump, exponential decay, brushes,
clamps and FP16 quantization. Compare edge/impulse/flat cases to direct kernel,
not only visually. Shared memory occupancy and texture cache may favour
control: record real GPU data. No automatic multi-step fusion unless boundary
dependencies and halo growth proven correct.

### P4.3 Brush spatial binning and sparse dirty tiles

Current shader can loop every queued brush per texel. Build bounded canonical
brush bins using conservative radius/elongation; include overlapping tiles and
toroidal seams. Preserve queue order where operation is non-commutative,
deterministic seeds, capacity and overflow behaviour. Use direct path for large
brush or overflow rather than drop contact. Measure CPU binning cost, buffer
upload, GPU shader cost and total interaction latency.

Dirty tiles include brush footprint, advection/diffusion halo, newly exposed
window strips, and regions whose stored deformation still needs relaxation.
No stale data in untouched destination when ping/pong swaps: either keep
per-tile generation, copy unchanged tiles correctly or use a separate sparse
publication design with proof. Do not simply dispatch dirty tiles into an old
ping/pong texture. Track conservative active bounds and value/error threshold;
only stop quiet tiles once decay/infill is below declared visual precision.
Bound history, max tiles/brushes per step and catch-up time; prioritize near
contacts. Compare full-grid, binned-only, tile-only, dirty-only and safe
combinations independently before any promotion.

### P4.4 Spindrift and powder

Reuse P1 compile lifecycle and existing environmental particle budget.
Profile 16,384 GPU particles, overdraw and ground texture sampling. Distinguish
particles needed near player from distant background; adjust spawn rate or
active count gradually, maintain bounded fixed-step catch-up, avoid sudden
pop or frozen visible particles. Use workgroup compaction only if inactive
fraction justifies it. Reuse shared wind and ground data where compatible.
Keep player wake and snow powder response immediate, lower-tier fallback intact.

**Acceptance:** deterministic tracks/berms, no seams at wrap, physically plausible
refill, no old marks after teleport, no NaN or invalid ranges, no visual change
from optimizations beyond existing quantization tolerance, smoother cold
arrival, lower total sim cost. No new gameplay collision deformation.

## 8. P5 — Sand and mud using proven surface techniques

**Dependencies:** P4 control parity and lifecycle verified; shared ground analysis
P6 can proceed independently. Reuse only common mechanisms, not snow parameters.

### P5.1 Sand

Keep existing SnowFieldPass alpha sand coverage, sandFieldConfig.js,
TerrainStormSandNodes.js and SandSurfaceShading.js. Preserve regional sand
ownership and terrain masks. Candidate persistent local visual deformation
supports footprints, displaced berm, wind-driven refill, windward/lee response
and fine ripple direction. Sand differs from snow: dry granular slump and
saltation; no ice channel or snow melt model. Map channels by explicit
material layout, not hidden re-interpretation of snow texture consumers.

Start with same deterministic brush kernel and small profile:
depression/berm, compaction and optional material-specific scalar. Reuse
toroidal window/brush bins/stencil/publish helper only if proven useful.
Directional ripple phase derived from shared wind and canonical coords,
not terrain geometry displacement across chunk boundaries. Test dunes,
rock lee, shore wet sand and biome transitions. Avoid duplicate sand mask,
particle field or geography.

### P5.2 Mud and wet ground

Use WetnessFieldPass.js, surfaceWetness.js, wetnessFieldModel.js, WetCoat.js and
existing terrain/settlement coverage. Deformation eligible only on correct
wet/muddy substrate; use moisture to modulate deformation, recovery and
roughness rather than create independent rainfall truth. No new permanent
puddles or collision depth without gameplay approval. Drying follows the
existing clocks; puddle reflection is optional material behaviour under
existing reflection owner. Preserve paths, stones, snow and shore masks.

### P5.3 Shared contract

After two materials demonstrate same resource/brush mechanics, extract a
narrow surface deformation helper. Keep per-material constitutive behaviour
separate. No global generalized physics solver, no union of all channels
at max size in every biome. Allocate only active material window(s); cap
overlap and transition cost, avoid marks jumping to wrong surface when biome
changes. Persistence across visits is a separate requirement; current local
visual windows may reset according to existing rules.

**Tests:** deterministic contact stamps, wet/dry, cross-material boundary,
weather changes, washout/decay, rebase, teleport, no work in inactive biome,
WebGL/authored fallback, precision/energy/range checks. Compare calm/windy
desert and muddy rain scenes at player height. Visual improvements must not
degrade accepted snow. Quantify memory and worst-case two-material overlap.

## 9. P6 — Shared environmental ground analysis and packed fields

**Goal:** avoid repeating compatible terrain analysis for snow, sand, wetness,
ambient particles, material masks and other local consumers.

**Anchors:** LocalGroundHeight.js, SnowFieldPass.js, WetnessFieldPass.js,
EnvironmentalField.js, EnvironmentalGroundTurn.js, TerrainMaterialBakeGpu.js,
TerrainMaterialAnalysisTexture.js, surface coatings.

Snow/sand already share a pass. Wetness has distinct sampling stencil/extent.
Do not blindly merge textures or cadence. Inventory actual extent, resolution,
sample positions, boundary, precision, revision, owner and requested lifetime
per consumer. Only compatible descriptors share ground texture/derived
features. Static topography keyed separately from dynamic wind, sun and rain.

### P6.1 Shared static derivation candidate

- [ ] Add descriptor-keyed reference-counted ground-patch sharing only where
  two real consumers request the same data. Extend current deferred
  LocalGroundHeight preparation; preserve camera/world canonical mapping.
- [ ] Compute height gradient/slope, curvature/hollow and other repeatedly
  required topographic terms once per terrain revision in a small analysis
  pass when profiling justifies. Compare CPU derived output, direct shader
  samples and tiled GPU stencil. Use explicit boundary/halo and units.
- [ ] Publish immutable versioned field with exact height revision and valid
  domain. Terrain edit invalidates affected patches; no full-world rebuild.
  Old mismatched patch never used for physical contact.
- [ ] Pack channels only if format, precision, filtering, lifetime and update
  cadence are compatible. Document channel layout, byte cost, neutral values
  and decode. Preserve existing terrain analysis packing and 16-sampler
  constraints; avoid accidental extra mip chains or colour-space conversion.

### P6.2 Dynamic fields

Keep snow/sand drift update clocks, wetness redraw conditions and existing
surface coverage masks. Shared static input can be sampled by separate dynamic
passes without forcing unrelated refresh. Combine dynamic outputs only if
end-to-end cost is demonstrably lower and no feature runs when disabled.
Use per-channel precision analysis, worst-case extrema and native readback.
Do not add expensive global readback or duplicate ownership of moisture/
snow/erosion. Add active/inactive regional residency and recovery checks.

**Acceptance:** matching CPU reference/old GPU field within declared existing
precision, no terrain seams or changed ownership, no wrong slope at patch
edge, no duplicate prep for matching descriptors, measured total CPU+GPU
savings including extra analysis storage/texture sampling. Reject incompatible
sharing rather than distort a consumer's resolution.

## 10. P7 — Shared cloud shadows and lighting coherence

**Anchor:** CloudShadow.js, sky/cloudNoise.js, sky/cloudLighting.js,
AtmosphereMotion.js, existing cloud time and sun projection. Current per-surface
noise uses shared uniforms; fine sky noise intentionally differs from shadow
softened noise. Preserve sky/surface alignment and shadow art direction.

### P7.1 Candidate study

A: current procedural cloud shadow.
B: cached world-aligned 2D low-frequency cloud shadow sampled by compatible
materials, generated from the same projected sun/noise/time.
C: hybrid shared texture plus cheap analytic fallback outside valid window.
Do not build a new volumetric cloud renderer; it is a separate scope.

Use world-scale canonical wrapped origins, snapped texel grid, correct
cloud-height/sun geometry, interpolation or advection of valid snapshots,
soft edge filtering, and neutral clear fallback. Sun direction/density/time
change invalidates appropriately. Avoid temporal mismatch when clouds pass
the sun or lightning changes lighting. Use one render target/pass only if
sufficient; choose R8/R16F after precision and sampling capability tests.
Account for added sampler/binding on terrain (already constrained), trees,
buildings, water and location rendering; reject shader layout overflow.
No new viewport*Texture node or full-scene copy.

### P7.2 Calibration

Measure field generation, update cadence, consumer GPU material cost, memory,
full-frame savings and worst-case camera travel. Compare dense forest,
settlement and terrain at matched cloud time, sun angle, weather and exposure.
Test at window edge, rebase, low sun, overhead sun, sudden weather change and
clouds disabled. Preserve sky transmission, shadow penumbra, material contrast,
water glints and existing lighting calibration. No double application of
shadow to foliage or ambient lighting. A lookup can lose to two noise octaves;
retain control if so.

**Acceptance:** no swimming/shimmer/edge seams, sunlight blocking coherent
with sky, no new material variants in visible gameplay, native positive
end-to-end benefit on representative surfaces. Visual quality review at
player eye level and aerial, not screenshot of flat test plane alone.

## 11. P8 — Measured adaptive scheduling and quality

**Goal:** use actual bottleneck evidence to allocate environmental work within
frame budget without destabilizing visual quality or loading.

**Existing owners:** GpuComputeBudget.js, EnvironmentalPassScheduler.js,
EnvironmentalParticleBudget.js, GpuPassProfiler.js, RendererAdmission.js,
RegionalResourceBudget.js, ReflectionAdmission.js, FarCascadeAdmission.js,
AtmosphericPassAdmission.js, FogStepAdmission.js. Measured admission already
exists for render contexts; it explicitly excludes compute/unmeasured work.
Do not create a replacement scheduler.

### P8.1 Timestamp integration

- [ ] Verify pinned backend compute timestamp identifiers and feature support.
  Extend the existing single profiler owner with named compute scopes if
  supported, separately report render/compute and coverage. Avoid competing
  resolve calls, one outstanding async readback, no frame await.
- [ ] Instrument named passes (snow step/copy, impostor cull, wind/ground field,
  particles, ocean), include CPU preparation/submission, allocation and
  queue-drain throughput for offline benchmarks. No guessed pass attribution.
- [ ] Samples carry renderer/device, path (world/location), generation, sample
  frame/time, covered passes and validity. Stale/invalid/unsupported samples
  are unknown, not zero. Don't sum overlapping GPU intervals into wall time;
  separately label exclusive pass durations vs total.
- [ ] Validate timestamp units and overhead, missing samples, resets, async
  failures, renderer recovery, fixed FPS cap and CPU-bound loading. A lower
  frame rate alone doesn't establish GPU pressure.

### P8.2 Admission and adaptive profiles

Reuse existing weighted credits/deadlines for mandatory work. First
publication, missing visible dependencies, player contact, camera cut and
invalidated required fields cannot be indefinitely deferred. Coalesce only
compatible optional refreshes. Do not charge both CPU reservation and GPU
credits as if they were the same time budget.

Use fresh named GPU sample evidence, hysteresis, minimum dwell, consecutive
distinct samples, bounded deferral and protected views. Reduce one controllable
knob per transition, restore when cost recovers. No per-frame reallocations,
material recompiles or simultaneous oscillation across all effects.
Respect authored quality tier ceiling and disabled flags. If timestamps fail,
restore authored quality or existing explicitly accepted cadence fallback.

| Consumer | First adaptive knob | Mandatory protection |
| --- | --- | --- |
| Wind | far-field refresh | near gust timing, camera/window change |
| Snow/sand/wetness | dirty/quiet refresh cadence | contacts, new visible window, invalid source |
| Particles | spawn density / distant update | near player, important gameplay effect |
| Cloud shadow | refresh / low-frequency field | sun change, camera cut, invalid window |
| Reflections | existing cadence/residency | camera/material changes, waterline, stale captures |
| Far shadows | existing cascade admission | near cascade, sun/camera cut, caster changes |
| Ocean | accepted cadence policy only | near water, short-wave geometry, storm, seek |

The ocean adaptive candidate is separately gated in its TODO. For field
cadence, use maximum visual age in wall and relevant simulation time, retained
valid generation and analytic interpolation where appropriate. Avoid freeze
then jump on wind/particles. Never reduce simulation time progression to fit
render cadence. Expose actual effective settings and transition reason.

### P8.3 Combined pressure test

Run representative mixed weather + forest + water + settlement, not only
isolated pass tests. Induce CPU-only load, GPU-only pressure, frame cap and
both; measure which passes are demoted and whether mandatory dependencies
remain timely. Ensure no starvation, no infinite catch-up, bounded memory,
no quality oscillation and no frame spikes on recovery. Use existing
environmental pass and measured admission tests, new deterministic policy tests,
and native A/B. Proposed frame targets calibrated from P0, not hardcoded
assumptions about every machine.

## 12. P9 — Particle engine reuse and GPU visual VFX

**Goal:** reduce CPU loops/uploads and overdraw where particle workload is large.
Keep the existing atlas, materials, budget and effect semantics.

**Anchors:** EnvironmentalParticleBudget.js, AmbientParticleField.js,
ParticleSimulator.js, ParticleBufferWriter.js, ParticleRenderer.js,
ParticleTypeRegistry.js, CinematicRainField.js, SnowfallField.js,
GpuSnowComputeField.js, sandstorm_system.js, OffshoreSpray.js, mistParticles.js.
Existing spell VFX and gameplay damage/collision contracts remain authoritative.

### P9.1 Pilot

Profile CPU emitter updates, upload bytes, GPU draw/overdraw and lifetime
distribution by family. Choose one high-count visual-only family (spindrift
or sand dust if measured), not spells with gameplay. Define packed position/
velocity/age/seed buffers, deterministic spawn IDs, fixed/bounded integration,
capacity and overflow policy. Keep CPU emitter commands and gameplay events,
GPU state only for visual evolution. Reuse shared wind/ground sample and atlas.
Avoid duplicated CPU and GPU simulation on accepted path.

Implement GPU init/step and indirect alive compaction only if beneficial.
Separate translucent and opaque/alpha-test sorting requirements; unordered
compaction cannot be used for effects that require stable blending order
without an appropriate sort/approximation acceptance. No per-particle CPU
readback. Maintain bounded memory, local origin shifts, pool reuse, device
loss and fallback. Test stable visual density, not only high FPS.

### P9.2 Extend after pilot

Apply to other visual rain, snowfall, dust, mist, spray, fire/smoke or magical
ambient VFX if they share mechanics and performance benefit. Preserve style
and response for each type; do not impose one material/physics model. Use
material/atlas variants only when necessary. Prefer LOD, overdraw control and
emission gating before adding more particle simulation. For fire/smoke consider
cheap advected fields rather than full Navier–Stokes; no GPU-authoritative
spell gameplay.

**Acceptance:** emission/lifetime/count and bounds match reference tolerance,
no missing critical effects, no CPU readbacks in frame, fewer measured CPU
loops/uploads or GPU cost, no overdraw regression, zero work outside active
region, bounded return after suspension and low-quality parity.

## 13. P10 — Terrain, ambient occlusion, erosion and crowds (conditional)

These are research/extension tracks. Start only with a measured problem and
after core programme gates; no scope expansion automatically.

### Terrain material and filters

Preserve Azgaar tile IDs, EnvironmentalField 8-byte schema and deterministic CPU
pages. TerrainMaterialBakeCache/Runtime/Cpu/Gpu already separate derived data
and uploads. Profile terrain shader and material bake CPU/GPU separately.
Try shared derived masks, region-keyed cached analysis, incremental dirty
uploads and versioned cache keys. Workgroup tile filters can help visual AO,
slope or material filtering, but existing CPU separable tent blur is O(1)
per cell per pass and may be cheaper than GPU transfer/readback. Do not migrate
canonical generation for aesthetic optimization. Preserve DDC invalidation,
normal/colour continuity and terrain edits.

### Ambient occlusion, shadows, reflections

Use existing postprocessing and auxiliary admission. Evaluate shared-memory
filter only for measured repeated neighbourhood reads; preserve temporal
history invalidation, edge-aware depth/normal weights, resolution and energy.
Avoid duplicating GTAO/SSR or introducing new whole-scene viewport copies.
Near shadows/contact and reflections must not become stale; use existing
owner's dirty key and fallback. Validate full-world and location paths.

### Terrain erosion

Research local offline/precomputed visual erosion masks or GPU tile solver
only for a defined art need. Use explicit halo, conservative flux, stable
steps, seeded boundary conditions and cache revision. Preserve canonical
height/collision, water drainage, roads, settlements and Azgaar geography.
Any actual terrain height modification needs separate world-generation,
playability, hydrology and persistence acceptance. No runtime planet-scale
erosion solver in this programme.

### Crowds and animation LOD

Profile named resident views and current instancing/animation paths before
choosing file changes. GPU cull/compact visual crowd instances only where
batch supports it; preserve resident ID, NPC schedules, AI, collision,
interaction and deterministic simulation on CPU. Near talking/combat NPCs
full animation; distant visual animation sampling can use interpolation
and phase-preserving LOD. Test settlement approach, camera cuts, selection,
animation transitions, save/load and offscreen state. Do not simulate NPC
decisions on GPU or alter gameplay to reduce rendering work.

## 14. QA, performance gates and execution protocol

### 14.1 Existing commands (verified entry points)

Commands below are entry points, not proof that each already exercises a new
candidate. Inspect current runner --help/source and fixture selection before
use. Do not invent flags. Add narrow candidate fixtures/report fields when
coverage is missing. Run short CPU checks when appropriate; native, long or
headed work only with the user's current go-ahead. For a common live server
use frozen source on the chosen port; existing tools may own their server.
Keep arms identical except the intended flag. Follow each runner's URL/port
and output conventions.

```sh
npm test
npm run lint
npm run build
npm run qa:weather
npm run qa:spells
npm run qa:weather:browser
npm run qa:vegetation:lod
npm run qa:vegetation:lab
npm run qa:environment:parity
npm run qa:biomes:appearance
npm run qa:biome-surface
npm run qa:postprocessing:browser
npm run qa:recovery
npm run qa:world-partition
npm run qa:water:acceptance -- --headed
npm run qa:perf:matrix -- --headed
```

Additional existing scripts: run-snow-field-review.mjs, run-snow-surface-qa.mjs,
run-sand-field-review.mjs, run-wetness-field-qa.mjs,
run-vegetation-family-cost.mjs, run-environment-look-qa.mjs. Read their actual
options and prerequisites, then save exact commands to the phase queue.
Example supported general route invocation:

```sh
npm run qa:perf -- --headed --url http://localhost:5173 --qa chunk-cross --warmup 40 --duration 12 --settle --gpuTimings 1
```

For ocean-specific correctness/benchmarks follow its dedicated TODO rather
than rerunning indiscriminately. Existing tests include
test/environmental-pass-scheduler.test.js, test/gpu-compute-budget.test.js,
test/environmental-particle-budget.test.js, test/auxiliary-pass-admission.test.js,
test/wetness-field.test.js, tests/stormSnowField.test.js,
tests/desertSandField.test.js, tests/surfaceCoatings.test.js and
tests/environmentalFieldsPhase1And2.test.js. Add small focused tests for
new algorithms and lifecycle in their owning directories.

### 14.2 Test layers

| Layer | Required evidence |
| --- | --- |
| CPU pure oracle | Exact ID sets/indices, known numerical bounds, deterministic seeds, edge cases, no invalid input |
| Fake lifecycle | No early publish, correct state/ownership, deduplication, dispose-once, cancellation, rebase, device replacement |
| Native shader validation | Actual candidate enabled, WGSL compiled, finite outputs, zero validation/uncaptured errors, device capabilities logged |
| Native reference readback | Compare against control/CPU oracle; exact integer outputs, format-derived tolerances for floats, per-channel extrema |
| Visual A/B | Identical time/pose/exposure, screenshots + moving sequences, near/far/mixed materials, art acceptance |
| Perf A/B | At least 3 valid alternating pairs; 5+ if close to noise; control repeats, same hardware/settings |
| Long session | Repeated streaming/biome changes, memory plateau, no stale state or persistent hitches |
| Failure/fallback | WebGL, unsupported limits, failed compile, hidden/disabled feature, device loss, resume and low quality |

### 14.3 Metrics and promotion thresholds

These are proposed engineering decision criteria, not measured results.
Calibrate numerical quality/timing thresholds from control and reference before
candidate measurements. Use existing documented ocean targets for ocean;
do not assign its budget to every other system.

- Correctness: zero unexpected console/WebGPU validation errors; no incorrect
  visible ID, buffer overflow, invalid value, missing mandatory publication or
  stale generation. Never loosen tolerance after seeing candidate error.
- Visual: no obvious new seams, shimmer, popping, frozen animation, lighting
  incoherence, disappearing tracks or loss of near-field detail. Use matched
  images and motion, not only one favourable screenshot.
- Performance: require repeatable improvement beyond control repeat noise.
  Suggested screening target for optimization-only candidates: >=10% reduction
  in the targeted measured cost, or a smaller meaningful absolute improvement
  with no end-to-end regression. This is a screening threshold, not a promise.
  No material p95/p99/hitch regression; investigate p99.9 and max spikes.
  Visual features may increase cost only within separately agreed budget.
- Compilation: no additional visible first-use sync pipelines from the
  candidate, separate compile/node-build/first-dispatch timing.
- Memory: compare live buffer/texture bytes and process/adapter measurements
  where available; no increasing live allocations over repeated cycles.
  Report persistent, peak transient and retired resource bytes separately.
- Inactive work: zero new dispatches/draws for disabled/ineligible effects
  except explicitly documented bounded recovery/retirement. No hidden ocean,
  snowless snow simulation or desert work in unrelated regions.
- Device portability: default fallback valid with missing capabilities;
  no assuming RTX 4080 timing generalizes to mobile/integrated GPUs.

A/B raw results must include SHA, clean/source fingerprint, driver, native
adapter, browser, viewport/DPR, flags, world/map, fixture/seed, camera/time,
warmup, duration, sample count, focus/settling validity and error log.
Record CPU/GPU measured and unknown separately. Median and tails plus
distribution, not FPS alone. Do not compare unlike sources/resolutions, or
discard slow valid runs. Mark disturbed/invalid runs and retain them.

### 14.4 GPU queue and phase records

For each phase, when implementation is ready, add a dated item to the existing
long-run queue (or a linked dedicated phase TODO if substantial). Include exact
SHA, command, port/server, preconditions, test arms, expected assertions,
output paths and next action on failure. No native run without explicit
permission for that run. No GitHub Actions. If GPU unavailable, implement
offline tests and leave status BLOCKED-GPU, not PASS. Keep ocean TODO independent
and update dated links according to CLAUDE.md.

Phase report template:

```text
Task / candidate:
Status: proposed | implemented-unverified | blocked-GPU | rejected | accepted
Control SHA/config:
Candidate SHA/config:
Native adapter / driver / browser / resolution:
Exact commands:
CPU tests / lint / build:
Shader and numerical oracle:
Visual comparison:
CPU ms / GPU ms / queue submissions / compile misses:
Frame p50 / p95 / p99 / p99.9 / max / hitches:
Persistent / peak / retired bytes:
Rejected runs and reasons:
Known limitations and rollback switch:
Decision and next action:
Evidence paths:
```

## 15. Work packages and sequencing

Implementation slices should be independently reviewable commits to main.
Relative complexity is qualitative, not a delivery-time estimate. Phases can
overlap only if files/ownership do not conflict. Do not wait for GPU to do
safe offline preparation; do wait for GPU before promotion.

| ID | Deliverable | Depends on | Complexity | Initial status |
| --- | --- | --- | --- | --- |
| P0.1 | Source audit, tests/QA coverage inventory | — | M | Proposed |
| P0.2 | Native control captures, pass attribution | P0.1 + GPU | M | Blocked-GPU |
| P1.1 | Shared precompile/lifecycle adapter review and guards | P0.1 | M | Proposed |
| P1.2 | Impostor and snow pilot precompile | P1.1 | M | Proposed |
| P1.G | Cold-entry native gate | P1.2 + GPU | M | Blocked-GPU |
| P2.1 | Portable workgroup scan/compaction CPU oracle | P0.1 | M | Proposed |
| P2.2 | GPU impostor candidate + QA readback | P2.1 | M | Proposed |
| P2.G | Isolated + forest movement A/B | P2.2 + GPU | M | Blocked-GPU |
| P2.3 | Grass/bush/settlement measured extensions | P2.G | L | Conditional |
| P3.1 | Wind consumer inventory and reuse | P0.1 | M | Proposed |
| P3.2 | Multi-scale field candidate + coherence fixture | P3.1 | L | Proposed |
| P3.G | Native wind/coherence acceptance | P3.2 + GPU | M | Blocked-GPU |
| P3.R | Spectral turbulence study | P3.G evidence | L | Research |
| P4.1 | Snow copy-back elimination | P0.1, P1.1 lifecycle | M | Proposed |
| P4.2 | Tiled stencil oracle + GPU candidate | P4.1 | M | Proposed |
| P4.3 | Brush bins and sparse dirty-tile proof | P4.2 | L | Proposed |
| P4.G | Snow reference, visual and timing acceptance | P4.1–3 + GPU | L | Blocked-GPU |
| P4.4 | Spindrift/particle residency and density | P1.G, P3.G | M | Conditional |
| P5.1 | Sand visual deformation pilot | P4.G | L | Conditional |
| P5.2 | Mud visual deformation pilot | P5.1, P6.1 | L | Conditional |
| P6.1 | Shared ground descriptor/analysis experiment | P0.1 | M | Proposed |
| P6.2 | Selective packed/dynamic field reuse | P6.1 + GPU evidence | M | Conditional |
| P7.1 | Cloud shadow cache/hybrid candidate | P0.1 | M | Proposed |
| P7.G | Material/lighting full-world A/B | P7.1 + GPU | M | Blocked-GPU |
| P8.1 | Extend existing profiler compute coverage | P0.1, P1.1 | M | Proposed |
| P8.2 | Adaptive policy integration | P8.1 + native samples | L | Conditional |
| P8.G | Combined pressure/recovery acceptance | P8.2 + GPU | L | Blocked-GPU |
| P9.1 | GPU visual particle pilot | P1.G, P3.G, profiling | L | Conditional |
| P9.2 | Additional visual particle families | P9.1 native pass | L | Conditional |
| P10 | Terrain/AO/erosion/crowd experiments | measured need | L/XL | Research |

### Recommended first implementation tranche while GPU is unavailable

1. P0.1: audit contracts and fix real QA gaps, including the ocean acceptance
   harness if needed. No new visual behaviour.
2. P1.1: harden existing async adapter and integrate narrowly with existing
   preparation; fake lifecycle tests.
3. P2.1: write pure workgroup compaction reference and exact visibility tests;
   keep control. Prepare GPU candidate only after correct dispatch semantics.
4. P3.1 and P6.1: map consumers and descriptors; propose only real compatible
   sharing. No new global wind/ground manager.
5. P4.1: review publication identity and ping-pong feasibility; separate
   copy-back change from stencil/brush experiments.
6. Queue exact native acceptance before activating anything. As soon as PC is
   authorized, run high-value gates in order of dependencies; prioritize
   correctness before timings. Close rejected experiments with evidence,
   rather than leaving unused code indefinitely.

## 16. Research reference notes

Use the following as primary technical references and independently verify
against the pinned implementation. These describe techniques, not proven
benefits for this game. No source copying or new dependency without licence
review; record provenance if code/assets are reused.

- [Three.js r187 Renderer source](https://github.com/mrdoob/three.js/blob/r187/src/renderers/common/Renderer.js):
  compileComputeAsync, compute, compileAsync. Review corresponding
  [pipeline cache](https://github.com/mrdoob/three.js/blob/r187/src/renderers/common/Pipelines.js)
  and [WebGPU pipeline utilities](https://github.com/mrdoob/three.js/blob/r187/src/renderers/webgpu/utils/WebGPUPipelineUtils.js).
  [Reported r187 compile failure resolution issue](https://github.com/mrdoob/three.js/issues/35556):
  verify current behaviour rather than assuming promise rejection.
- [WebGPU specification](https://www.w3.org/TR/webgpu/):
  device limits, storage, indirect dispatch/draw, timestamp queries,
  resource usage and device loss.
- [WGSL specification](https://www.w3.org/TR/WGSL/):
  workgroup memory, uniformity, synchronization, integer atomics and
  optional subgroup operations. No cross-workgroup global synchronization.
- [GPU Gems 3, chapter 39: Parallel Prefix Sum (Scan) with CUDA](https://developer.nvidia.com/gpugems/gpugems3/part-vi-gpu-computing/chapter-39-parallel-prefix-sum-scan-cuda):
  parallel scan and stream compaction; adapt the algorithm to WGSL/TSL,
  not CUDA-specific warp assumptions.
- [GPU Gems, chapter 38: Fast Fluid Dynamics Simulation on the GPU](https://developer.nvidia.com/gpugems/gpugems/part-vi-beyond-triangles/chapter-38-fast-fluid-dynamics-simulation-gpu):
  advection, diffusion and iterative grid methods. Useful for evaluating
  visual wind/refill fields; does not justify a full fluid solver here.
- [NVIDIA CUDA best practices guide](https://docs.nvidia.com/cuda/cuda-c-best-practices-guide/):
  general memory locality, shared memory and occupancy trade-offs; use as
  research, not vendor-specific production contract.

## 17. Execution prompt for Astra / planning AI

Act as senior real-time rendering engineer and technical art director. Read
current main, existing project rules, this plan, the native ocean TODO and
existing performance evidence. Challenge the roadmap wherever a simpler or
better technique exists. Determine what is already implemented, what is
blocked and what is an unverified hypothesis. For the next work package,
prepare a small code-grounded execution brief for another AI with exact
files, invariants, proposed alternatives, dependencies, tests, rollback
switch and native acceptance. Do not constrain the executor to an algorithm
if profiling or current code supports a better one. Keep the high visual
quality bar, deterministic world and gameplay contracts, resource budgets,
KISS/YAGNI/SOLID and no GitHub Actions. Do not promote untested changes or
claim frame-time improvements without measured hardware evidence. Commit
implementation and documentation to main, update the dated queue for any
GPU-dependent work. Stop and report real blockers instead of hiding them.

## 18. Decision log

2026-12-13: roadmap created from code review of main at the SHA above and
ocean optimization discussion. Prioritized async lifecycle and vegetation
compaction, shared wind/ground fields, snow/sand/mud, cloud shadows, measured
scheduling and particles. Kept terrain erosion and crowds as conditional
research. No implementation or hardware tests performed as part of this
planning commit. All new flags, module extractions and thresholds in this
document are proposals, not existing configuration or validated results.

### First implementation tranche

- P0.1 partial: reviewed actual FFT QA imports, runtime field counts and candidate
  activation; shared-evolution comparisons now require identical field sets and
  expected candidate activation, use sequential layer readbacks and derive packed
  credit savings from actual dispatch count. Full repository audit remains open.
- P1.1 partial: async compute adapter serializes overlapping compile requests per
  renderer, coalesces shared node jobs and checks device identity before/after
  compilation. All requested dependencies settle before returning a failure so
  caller-owned retirement cannot race a queued compile. Render-compile coordination
  and pilot integration are still pending; no new visible-frame warmup.
- P2.1: portable power-of-two workgroup plan and CPU scan/compaction tests.
  P2.2: constructor-only GPU candidate with complete-group dispatch, one range
  reservation per nonempty group, 516 bytes of workgroup memory at width 64,
  unchanged indirect layout and shared reset/cull encoder. No production plumbing.
- Six dependency-free Node tests passed on isolated copies of the adapter and
  compaction policy/test files. Full repository test suite, TSL construction
  tests and native shader compilation/readback/timings are not yet executed.
  Hardware acceptance remains blocked until user authorizes the GPU.

### Native QA fixture added

P2 isolated correctness/timing fixture now exercises actual GpuTreeImpostorBatch
control and workgroup candidate with exact expected visible IDs, partial groups,
empty reset and 65,536-record capacity. Timing is optional and uses ABBA cull
runs. It tests compute only, not the real impostor material draw or world
performance. See the [native acceptance TODO](../../queue/shared-gpu-environment-acceptance-todo-2026-12-25.md).
All hardware runs are pending. Full-world opt-in plumbing and async pilot
integration remain TODO.

### P3.1 — Existing wind reuse and refresh correctness (second tranche)

Source review on `0f9984553103000c7d4637b4e158a006d76436c5` confirms that a new global wind manager would duplicate the current owner. The 128² RGBA16F field covers a snapped 384 m window (3 m/texel); the CPU oracle is canonical-space and the material samplers are explicit about coordinate space.

| Consumer family | Current source and contract | Next action |
| --- | --- | --- |
| Grass, flowers, meadow blades/cards | StylizedGrassMaterial, StylizedFlowerMaterial, meadowBladeShape, meadowCardMaterial: canonical field; local wave and flutter | Preserve local motion; profile before replacing |
| Trees, impostors, ground detail, plants | treeSway, TreeImpostorMaterial, groundDetailWind, PlantMotionNodes: render-space field and canonical phase | Check root versus vertex sampling and LOD motion parity |
| Blown streaks and town kit | BlownStreaks: canonical; TownKitMaterial: render-space field | Keep shared gust; check phase and world transforms |
| Rain, falling snow, sandstorm | rain_system, snow_system, sandstorm_system: shared CPU camera gust, effect-specific velocity/scale | Preserve authored response and integrated travel |
| Snow/sand cover | SnowFieldPass: prevailing direction plus camera envelope | Preserve deposition authority and slope response |
| Spindrift and deformation | GpuSnowComputeField: prevailing direction plus windiness and local eddies; GpuSnowDeformSim: prevailing direction for infill | Audit visual amplitude versus physical velocity before adding shared gust |
| Garment wind | CharacterWind: weather settings and independent temporal sines, m/s | Potential local CPU-field adapter, not interchangeable with dimensionless envelope |
| Wind ribbons | wind.js: prevailing direction and independent particle clock | Retain authored visualization; assess local gust benefit |
| Ocean | OceanFftWeather, OceanSwellState, seaState: resolved prevailing direction/intensity, ocean-specific speed/smoothing | Do not drive FFT spectral rebuilds from every local gust |

Implemented the reuse-first slice: wind refresh urgency now compares circular direction distance, gust-shape thresholds and fixed visual-clock entry/seek/exit against the last published field. Ordinary live time still uses the existing scheduler. Camera-only CPU sampling omits the unused flutter noise lookup; default CPU samples retain it. No shader, texture, YAML setting, extra wind field or gameplay velocity changes. The new gust-shape urgency tolerance is an internal scheduler policy (0.01), not an authoring knob; validate its cost against control. Four pure policy tests passed on isolated Node copies. The Three.js-dependent CPU parity test, pass integration, full tests and visual/native gates remain pending. The broad consumer audit is partial (settlement smoke, fallback paths, clocks and actual shader readback remain to verify). P3.2 remains proposed: measure existing field/consumer cost and float32 precision at planet scale before committing near/far textures or spectral turbulence.

### P4.1 — Snow deformation ping-pong candidate (third tranche)

Implemented constructor-only `pingPong: true` in GpuSnowDeformSim; main's
normal world construction remains on copy-back. Both variants use the original
stencil and brushes. The reverse kernel is created only for the candidate;
there are still two 512² RGBA16F textures (4 MiB level-zero total). The candidate
charges one compute unit instead of two per submitted step. It removes one
full-field dispatch, 2 MiB of logical reads and 2 MiB of logical writes per step
(not measured memory bandwidth or time).

All known material readers route through GpuSnowDeformNodes. Reviewed pinned
[TextureNode](https://github.com/mrdoob/three.js/blob/r187/src/nodes/accessors/TextureNode.js)
and [NodeSampledTexture](https://github.com/mrdoob/three.js/blob/r187/src/renderers/common/nodes/NodeSampledTexture.js):
`uniformTexture` is non-mergeable and textureLoad clones reference its base;
NodeSampledTexture.update detects changed texture identity. The shared material
binding now uses this node in both control and candidate, preserving sampler-free
bilinear loads. Publish texture and matching centre after ordered synchronous
submission; no per-frame GPU readback. A first step clears invalid old data,
and a synchronous submission exception hides the field, invalidates the centre
and retains brushes for retry. This does not detect asynchronous WebGPU errors;
world/device recovery and renderer binding behaviour still need native tests.
The existing module-level textures/uniforms retain their single-world ownership.

Five dependency-free dispatch tests passed on isolated Node copies. Added
Three.js-dependent binding/runtime tests but did not execute them. The world
material binding change affects the default path too and requires regression
coverage. Full repository tests, shader validation, exact RGBA readback and
native timings are still open. No production flag or world QA opt-in yet.

### P4.2 — Tiled relaxation stencil candidate

Constructor-only `tiledStencil: true` selects an 8×8 tile with a two-texel
halo, 64 lanes and 144 vec4 entries (2,304 bytes of workgroup memory). The
512² field uses 4,096 complete workgroups. Capability checks reject unsupported
limits; direct sampling remains the fallback. Only banked relaxation uses the
tile, since ordinary brush/movement steps need at most one source load per
texel. Out-of-halo or nonfinite wind selects direct sampling. The same stencil
math, brush order, previous-window centre mask and texture output are shared
by both paths; neighbour validity semantics are unchanged. Explicit group
counts avoid r187's automatic per-invocation early return before the barrier.
For a fully valid relaxing field the logical source loads are 144 per tile
instead of 384, a 62.5% reduction before texture caches and workgroup overhead.
Partial/invalid windows may be worse. No timing or shader acceptance yet.
The tiled option is independent of ping-pong and disabled in world construction.

Validation: four dependency-free Node v22.16.0 tests passed on isolated copies
of SnowStencilPlan.js and snow-stencil-plan.test.js; both Git blob hashes
match commit `5a4030cd1441be0a9388739457a1a13940d0d595`. Coverage: exact 512² group layout, missing/insufficient
limits, 360 normalized wind headings and invalid inputs, cooperative-load
coverage and all 25 offsets at all cells of a 16² toroidal reference field.
These are addressing/policy tests, not WGSL execution or numerical relaxation
parity. Added mocked runtime-selection tests; full dependency-backed tests,
actual native shader compilation, readback and timing remain pending.

### P4.3a — Spatial brush binning candidate

Constructor-only `binnedBrushes: true`, independently combinable with both
P4.1 and P4.2. The 512² field uses 16×16 bins, each 32² texels (2×2 m).
Each bin packs up to 16 queue-order brush indices into two uint words, count
in the third word, with 4 KiB total padded uniform buffer. The original
conservative reach, float32 relative brush coordinates, one-texel safety
margin and wrapped bin bounds cover seams. Oversized/full-axis, nonfinite,
far-relative or unsupported inputs use the original complete brush loop.
No capacity or brush math changes. No brush means original zero-count loop.
One typical radius-0.24 m elongation-1.6 brush at the center of a bin touches
one bin: 1,024 rather than 262,144 logical brush iterations (99.609375% fewer
for that placement), excluding bin lookup, CPU and uniform upload costs.
A seam/corner footprint may touch four bins. All texels still update.

Four isolated Node CPU tests passed: packed order of 16 overlapping brushes,
exhaustive eligibility coverage for three 512² fields including seam and
planet-scale coordinates, fallback, and stale-bin clearing. Added mocked
runtime integration test (not run). Reviewed r187 UniformArrayNode for uvec4
padding and Uint32Array backing. Native shader validation, exact RGBA field
parity, timings and full repository tests remain open. No world opt-in.

P4.3b sparse dispatch remains TODO. Do not skip full-field relaxation,
window shifts or the first clear. A safe initial sparse control may update
and copy only touched bins when both textures are known identical, the
window is stationary and relaxDt is zero. Ping-pong requires synchronization
of previous dirty regions or separate proven per-tile generations. Do not
promote either without native parity across alternating odd/even updates.

### P4.3b — Stationary sparse brush dispatch candidate

Constructor-only `sparseBrushes: true` implies brush binning and requires
copy-back mode; ping-pong explicitly excludes sparse dispatch. Capability
checks cover workgroup count/size and the 4 KiB dirty-bin uniform array.
The list reuses conservative P4.3a packed bins, emits unique ordered bin IDs,
and maps each 32² bin to sixteen 64-lane workgroups. Both step and copy use
the same list. No extra field textures. Full initialization/copy establishes
A=B; stationary zero-relaxation brush steps modify only included bins, then
copy exactly those bins back to A, preserving equality by induction. Full
field updates/copy remain mandatory for new owner, movement, relaxation,
empty/all-dirty or invalid bins, changed device and unsupported capabilities.
A synchronous exception invalidates the centre, so retry clears and copies
the full field. No async GPU error/device recovery proof; native validation
is required before promotion. No decay cutoff or sparse relaxation.

One dirty bin executes 1,024 rather than 262,144 invocations per pass (99.609375%
fewer), or 2,048 rather than 524,288 across step and copy; dispatch count stays
two. Four dirty bins execute 8,192 invocations across both passes (98.4375%
fewer). These are theoretical workload counts, not frame timings.

Four isolated Node v22.16.0 tests passed on SnowSparsePlan.js and
snow-sparse-plan.test.js with the existing bin-width constant reproduced
locally; CPU model covers exact dirty address uniqueness, repeated overlapping
and disjoint updates, synchronized copies, capability and control fallback.
Mocked Three.js runtime test added but not executed. Native fixture and exact
RGBA parity pending. Sparse ping-pong and sparse relaxation remain TODO.

### P4.4a — Spindrift budget integration and wake correctness

GpuSnowComputeField currently initializes and steps 16,384 particles on GPU,
samples LocalGroundHeight once per particle step, and uses an intensity/species
cutoff that collapses inactive quads rather than reducing vertex submissions.
The global compute scheduler already gates optional snow steps and banks at
most 80 ms. The existing EnvironmentalParticleBudget covered regular ambient
fields but not this extra. Added a constructor-only `budgetedDraw: true`
candidate, routed through the existing ambient owner (including preparation
deferrals). Requests full capacity, not the previously reduced draw count,
and applies the shared budget factor to a deterministic instance prefix.
Simulation still updates the full field, so budget recovery cannot expose
frozen particle state. At a 0.25 factor, 4,096 rather than 16,384 instances
are submitted (75% reduction in submitted instances, not simulation cost).
No changes to species distribution, ground collision or particle shaders.
Abrupt draw-prefix changes and near wake coverage require visual acceptance;
no promise of proportional overdraw or frame-time reduction.

Added gpuSnow.simulatedParticles and gpuSnow.drawInstances workload counters
and drawCount/budgetedDraw state diagnostics. Default control remains
unbudgeted; wake correctness fixes apply to both paths: reset when hidden
or player absent/invalid, suppress velocity impulses on discontinuities
at least one quarter of the 44 m particle volume, update the cached player
uniform on rebase. No change to normal velocity integration.

Four dependency-free wake-policy tests passed with Node v22.16.0 on isolated
copies (valid movement, invalid/missing samples, invalid dt/teleport, rebase).
Three.js-dependent mocked budget tests added but not run. Native comparison,
full tests and production opt-in remain pending. Async compile integration
is not yet implemented: shared ground/texture lifetime must be respected
when WorldAmbience disposes while compilation is pending. Adaptive simulation
count, distance tiers and ground-sampling reduction remain TODO; do not
freeze inactive suffixes or skip collision checks without a parity fixture.

### P4.4b — Compile-only spindrift preparation pilot

Constructor-only `asyncPrepare: true` uses shared AsyncComputePipelines via
ComputePreparation, a small owner lifecycle that coalesces requests, rejects
stale devices, and delays retirement until compilation settles. Explicit
precompileCompute() can be invoked after ground readiness; otherwise first
active snow update requests preparation and hides the field until ready.
No init/step dispatch during compilation, no accumulated catch-up or player
wake while hidden. Unsupported API/lease retains synchronous control; actual
compile failure or changed device hides the candidate rather than dispatching
a possibly failed pipeline. No automatic retry or world flag.

LocalGroundHeight now supports counted, idempotent texture leases. Ambient
owner disposal still cancels CPU patch work immediately but actual texture
disposal waits for all leases; field retirement removes the mesh immediately
and defers kernel/material/geometry disposal until compilation settles.
Puff texture is a render-only dependency, not used by the compile-only
kernels. Whole-renderer teardown ordering remains a native acceptance gate;
this does not retain or own the renderer/device itself.

Five isolated dependency-free lifecycle tests passed using an injected mock
compiler (not native compilation): coalescing, retirement during compile,
cancellation before work begins, rejection, device replacement. Added
dependency-backed ground retention and publication tests, not run.
No shader math/count changes. No measured cold-entry improvement yet.
Predictive world warmup, real GPU fixture and adaptive simulation remain TODO.

### P4.4c — Adaptive spindrift simulation prefix candidate

Constructor-only `adaptiveSimulation: true` implies budgeted drawing and
uses the previous budget publication to size the next compute step. A
bounded live prefix is tracked separately from desired capacity. Shrink
retires the suffix immediately; even if demand recovers before the next
step, retired slots remain invalid until initialized by the step kernel.
Growth is limited to approximately full capacity per simulated second
(rounded up per step, existing 80 ms bound); new particles spawn relative
to current focus at zero age and run the existing motion/collision logic
before publication. Retained particles alone receive the focus shift.
Zero count dispatches nothing and continues requesting full demand for
recovery. Hidden biome/ground resets the live prefix. A synchronous step
failure invalidates the prefix and hides the mesh. No CPU readback or
additional dispatch for respawn. Async preparation compiles only the step
kernel for this variant. Default still initializes/steps full capacity.

Reviewed pinned r187 ComputeNode.count uniform and WebGPUBackend dynamic
dispatch count cache. For 4,096 live particles (25% capacity), the step
submits 64 rather than 256 groups, nominally 75% fewer particle updates
and ground samples; allocation remains full. Material and per-particle
collision/lighting equations unchanged. Ground height is explicitly
materialized once per step invocation. The prefix is not a spatial near
tier; reduced density, abrupt shrink and visual recovery still need native
acceptance, especially near-player powder. No ground-sampling skipping
per live particle or claimed FPS gain.

Four isolated Node v22.16.0 population-policy tests passed, including
retirement before compute, bounded recovery, zero and invalid inputs.
Added mocked budget publication regression test (not run). Full repository,
TSL/WGSL compilation, actual dynamic count updates, native state/visual
acceptance, device-loss handling and profiling remain pending. No world
opt-in. Future spatial/distance tiers only if measured workload justifies
their complexity.

### P5 prerequisite — Shared contact field sampling correctness

P4 native acceptance is still outstanding; do not extend unvalidated snow
compute kernels to sand or mud yet. Audit found that groundDeformationState
already owns a 256² RGBA16F CPU-authored contact field consumed by footprints,
snow wake and grass. Sand and bog mud already share FootprintShading and the
biome surface print response. The existing filtered RGBA lookup interpolates
window tags and cyclic stamp times along with depth. A blend can reject valid
contact at a seam, invent a valid tag, or apply the wrong age near clock wrap.

Added opt-in metadataAware sampling in groundDeformationNode and
createFootprintShading. The candidate reads four exact texels, validates each
against its own toroidal window ID and age, then interpolates only faded depth.
Existing canonical origin split, lifetime, texture format, stamp writer,
material masks and control path are unchanged. No new texture, compute
dispatch, sampler, material profile or world flag. Costs four logical loads
instead of one filtered sample, so correctness and performance must be
measured before use. The 256-window ID alias and long clock-jump limitations
of the existing writer remain; per-material contact persistence is not solved.

Five isolated Node CPU reference tests passed (ordinary interpolation, false
tag blend, signed seams, clock wrap, planet-scale origin). Shader execution,
WebGL compatibility, dependency-backed tests, GPU profiling and terrain QA
remain pending. This is a prerequisite candidate, not P5.1 completion.
Sand-specific granular deformation and P5.2 moisture-dependent mud remain
blocked by P4 acceptance; P6 may proceed independently as planned.

### P6.1a — Exact-descriptor shared ground snapshots

Inventory: ambient and valley fog both construct LocalGroundHeight at
64×64/128 m (8 KiB R16F each, endpoint samples, step 128/63 m).
Both call the same terrain view canonical height source and revision
(baseTerrainRevision:revision); focus can differ in orbit mode. Storm
snow/sand share a 129×129/512 m ground patch at default configuration
(4 m step; their output is 128² cell-centred). Wetness is 128×128/256 m,
step 256/127 m, with a different three-texel hollow stencil. EnvironmentalField
uses per-chunk halo topography and packed 8-byte climate cells; terrain
material analysis already packs two RG channels into RGBA8. None of these
other descriptors are interchangeable.

Added a world-local bounded four-entry LRU for completed CPU R16F snapshots,
opt-in through ?sharedGroundPatches=1. Only ambient and valley fog receive
the same cache. Exact revision, resolution, extent and snapped lattice
indices form the key; no cross-world sharing. Dependencies are still
prepared independently and every owner still admits its own GPU publication.
On a hit, reuse completed data/base; partially built matching work checks
the cache at existing cooperative yields and can stop once another owner
finishes. No shared GPU texture, no new sampling precision, no changes
to dynamic field clocks. Published arrays are read-only by convention;
owners retain references independently of cache eviction. Clear cache at
terrain view disposal. Maximum cached payload 32 KiB at default dimensions
(excluding live consumer references). A complete matching hit avoids
4,097 canonical height evaluations, not upload bytes. New counter
localGroundCacheSavedSamples tracks avoided sample calls. Cache misses
and nonmatching orbit targets still build independently. No in-flight
job coalescing, no localized revision invalidation, no packed gradient
texture yet; existing stale-patch policy unchanged.

Four isolated Node cache policy tests passed (exact keys, reuse, LRU,
world isolation). Two dependency-backed LocalGroundHeight integration
tests added, not run. Native/world A/B still required; no default opt-in.

### P6.1b — Revisioned static wetness terrain analysis candidate

Wetness currently evaluates a 13-logical-height-load stencil (four
gradient neighbours, centre and eight ring neighbours) on each dynamic
redraw. Extracted the unchanged stencil into WetnessGroundAnalysis.js.
The opt-in WebGPU candidate (?wetnessStaticAnalysis=1) renders the signed
gradient (R/G, m/m) and ring mean minus centre (B, m; A=1) into a 128²
RGBA32F target (256 KiB logical allocation), nearest/textureLoad only,
no mips, depth or blending. The dynamic wetness pass reads that single
texel instead of repeating the stencil. Full float avoids introducing
half-float gradient/hollow quantization; native output parity is not
yet verified. Static pass runs inside the existing admitted wetness
draw only when ground.rebuilds changes; dry/unchanged weather retains
its original skip conditions. Synchronous failure invalidates the
analysis revision and restores render target/MRT. Disposal is idempotent.
No global field owner or change to wetness cadence, masks or clocks.

For N dynamic draws on one ground publication, logical stencil/analysis
reads per pixel change from 13N to 13+N; at N=10 that is 130 to 23
(82.3% fewer), excluding other dynamic inputs. One draw alone costs
more; the extra full-screen pass, storage traffic and cold compilation
must be included in native timings. Snow/sand keep their separate
cell-centred stencil; sharing that output with wetness is not valid.
No default promotion, device-loss recovery proof or native shader
parity yet. Three isolated Node tests actually executed and passed
for revision reuse, synchronous failure/state restoration, invalid
revision and idempotent disposal. Native WGSL, orientation, full tests
and output tolerance remain pending. No claim of measured speedup.

### P6.1c — Revisioned static snow/sand analysis candidate

Extracted the original five-height-sample, cell-centred stencil into
SnowFieldGroundAnalysis.js. Preserve the endpoint-sampled height input,
clamped edges, base height, output window, gradient and clamped Laplacian
formula. Candidate stores signed gradient (RG m/m), hollow factor (B,
dimensionless [-1,1]), A=1 in one RGBA32F output-resolution target.
Snow and sand still use their original shared dynamic pass and clocks.
Each dynamic redraw reads one analysis texel. Analysis runs inside the
existing admitted draw after setting its window centre, only when
ground.rebuilds changes. No separate dynamic snow/sand owner, extra
terrain material sampler or readback. Rebase is mathematically invariant;
float32 differences and render-target orientation need native verification.

Reused the same target factory and revision lifecycle for wetness and
snow/sand; moved the lifecycle into weather/ground. Added checks against
uninitialized/lost/replaced renderer/backend/device before cache reuse,
with synchronous error invalidation and no automatic device recovery.
The candidate is off by default, WebGPU QA opt-in ?snowSandStaticAnalysis=1.
Default 128² target adds 256 KiB logical memory (4 MiB at 512²).
For N dynamic draws per ground publication, logical height/analysis
reads per pixel change from 5N to 5+N; ten draws: 50 to 15 (70% fewer).
One draw costs more; actual bandwidth, extra writes, GPU time and cold
compile are not implied. Wetness's own stencil remains distinct.

Five isolated Node v22.16.0 lifecycle tests passed, including new renderer
replacement/loss and uninitialized cases. Native WGSL compilation,
control/candidate output parity, actual cost and full tests remain
pending. No new P5 deformation work. P6.2 dynamic packing should not
merge wetness with snow/sand because grids and cadences differ.

### P6.2a — Input-aware dynamic weather redraws and inactive preparation

Candidate enabled only with ?weatherInputAware=1. Wetness's existing
redraw predicate is extracted to a pure policy with unchanged default
behavior. When all three clocks are exactly unchanged, sun-only motion
cannot affect film/puddle output if fast clock is 1 (drying=0), or if
fast=slow and puddle clock is at/below its threshold (retention does
not affect equal-clock film and puddle=0). Skip only those requests;
do not approximate near equality or change clock evolution, output
formats, thresholds, cadence or ground revision/force refreshes.
Ensure a final all-zero redraw after the existing interval when last
published clocks were nonzero, even if the change is below threshold.
This prevents a stale terminal state; visible error may be sub-LSB.

Cancel unfinished ground jobs when snow/sand has no cover or when
wetness is dry and last publication is dry (no force). Preserve the
last published texture, independent texture ownership, ground readiness
checks and rebase handling. Skip inactive snow/sand key derivation
after integrating the original clocks and drift; resume on activation.
No extra texture or render pass. Track wetnessInputAwareSkippedRequests
(requests, not unique GPU renders) and localGroundCanceledPreparations.
No change to the default path. No merging of wetness and snow/sand
outputs: their grids, precision and cadences are incompatible.

Five isolated Node policy tests passed, including sensitivity, small
clock changes, final dry redraw, cadence and ground revision. Added
dependency-backed shader-model regression coverage, not run. Native
parity and performance remain pending. No new GPU deformation fields;
P5 still requires P4 acceptance. Continue with P7 after P6 candidate
validation queue is documented; further packing/local revision work
requires measured justification.

### P7.1a — Static low-frequency cloud noise cache pilot

Audit: CloudShadow uses two octaves of procedural noise with the same
projected sun, wrapped canonical world position and evolving cloud-motion
transform as the sky. Consumers include near/medium/far terrain, meadow,
trees, impostors, bushes, flowers and winter vegetation. Buildings/water
were not confirmed as users of this function; do not broaden coverage.
Terrain is at a sampler limit, so only meadow blade/card explicitly opt
in for this pilot. All existing sky and other surface consumers remain
procedural. No volumetric cloud changes.

Candidate ?cloudNoiseCache=1 samples a static tile in *post-motion noise
coordinates*, not a time-frozen world shadow. Generate cloudFbm2 with the
original GPU function into one 256² R16F target (128 KiB logical), spanning
16 noise units at 1/16 unit per texel. At 180 m/world unit this is 2.88 km
nominal extent and 11.25 m sampling (before motion warp). A 4-unit snapped
grid keeps overlapping samples aligned. Recenter only when the transformed
camera focus moves at least 4 units from the cached center; no redraw for
density, sharpness, strength or sun band alone. Live motion/projection and
penumbra remain unchanged, so cloud evolution is not frozen. Fade noise
to the original procedural path across the outer 0.5-unit margin; exact
procedural fallback outside, inactive or failed cache. Cache uses one
additional texture/sampler binding on opted-in meadow materials, explicit
LOD zero; the graph still contains fallback noise. Do not infer native
speedup from replacing eight lattice hashes with one filtered sample in
the interior. Divergence, interpolation, bind limits and compile costs
must be measured. No viewport textures, no full-scene copies.

Sky owner updates after existing cloud uniforms, lazy stable module target
binding for early material construction (same single-world assumption as
cloudShadowUniforms), synchronous failure disables cache and restores target
and MRT, owner/device checks, disposal on sky teardown. Only WebGPU fills
the cache; if the QA flag is requested on a non-WebGPU backend the meadow
graph still contains the extra binding and uses analytic fallback. Default
off everywhere. No automatic device recovery. Three isolated Node policy
tests passed for lattice alignment, retention, discontinuities and invalid
focus. Native WGSL, texture orientation/format, sky alignment, shader
binding limits, lifecycle, full suite and visual/performance acceptance
remain TODO. P7.2 must verify the pilot before expanding consumers.

### P8.1a — Separate sampled compute timestamp evidence

Reviewed pinned Three.js r187 WebGPUBackend.beginCompute/finishCompute,
Backend.updateTimeStampUID/_getQueryPool and WebGPUTimestampQueryPool:
compute IDs use c:<frameCalls>:<node IDs>:f<frame>; one pair per submitted
compute group, including an array of kernels. Durations are nanoseconds
divided by 1e6. Separate render and compute query pools. No per-kernel
attribution within grouped submissions, and direct custom WebGPU work
bypassing Renderer.compute is not covered.

Extend the existing GpuPassProfiler (no new owner) with opt-in
ComputeTimestampCapture begin/finish hooks. Capture only the active
sample window; reject missing/invalid/unfinished/duplicate coverage.
Report expected/measured group counts, completeness, timestamp,
scope, frame/generation and named group durations separately under
gpuRender.compute. Incomplete/empty totals are null; summaries only
aggregate complete samples. Render totals and admission logic are not
changed by compute measurements. Named snow particle init/step and
snow deformation step/copy; existing named nodes retained, unnamed
groups explicitly reported. Resolve render then compute sequentially
inside one pending async batch, with tracking enabled only at resolve
invocation, no awaited frame or concurrent new sampling. Reset rejects
old generation, renderer/backend/device replacement and loss prevent
publication; restore hooks at disposal. QA-only flag ?gpuComputeTimings=1
requires existing perf QA GPU timestamp capability (gpuTimings).
The runtime late-render-only sampler is deliberately not extended.

Four isolated Node capture tests passed on exact source/test blobs.
Two profiler integration tests added; native query availability,
pool exhaustion, backend swallowed map failures, timestamp overhead,
full harness, all named ocean/vegetation attribution and direct GPU
coverage remain outstanding. Do not use these samples for adaptive
admission until native validation. No credits or quality changes.

### P8.1b — Stable workload attribution and explicit coverage gaps

Add stable workload-family aggregation for known named compute groups:
snow deformation, snow particles, vegetation impostor culling, ocean FFT,
water ripple and coastal swash (name the two previously unnamed ripple
and swash stages). Keep the original per-group labels for inspection.
Grouped kernels share one timestamp: mixed or unclassified groups are
reported separately, never split into guessed per-kernel durations.
Report per-family observed/measured group counts, GPU duration (null if
any group in the family lacks a valid sample), and separate CPU
backend begin-to-finish duration. This CPU interval includes encoding
and submission but excludes earlier renderer/terrain preparation and
does not measure GPU execution or queue drain. Summary distributions
use only complete Renderer.compute samples. No feedback consumes them.

Hi-Z occlusion directly submits WebGPU commands outside Three.js. Record
its successful command submissions and number of compute passes under
untracked (per backend, only during active QA samples), with no duration
assigned. Its raw GPU work is not included in the Renderer.compute totals.
Sliced instance publication also directly submits buffer copies; existing
upload counters cover that activity but compute timestamps do not.
Other unknown/direct work may remain; complete does not mean full GPU
coverage. No additional queries, readback or scheduler. Wind, ground,
wetness and cloud fields are render passes, not compute; use the existing
render target labels. No changes to dispatch size, order, quality or credits.

Nine isolated Node tests executed and passed (four workload attribution,
five timestamp capture including untracked owner isolation and CPU/GPU
separation). All four tested source/test blobs match 4eb09af.
Full profiler integration suite remains pending.
Native timestamps, full coverage, actual submission overhead and
representative bottleneck evidence remain acceptance gates.

### P8.2a — Deadline ownership and inactive-request hygiene

Existing compute admission is opt-in. Its waits were keyed solely by
owner, so a second workload kind could inherit an older deadline or
clear another kind's pending request when admitted. Track deadlines
per owner and kind instead; successful admission clears only its kind.
Explicit owner cancellation remains backwards compatible, with optional
kind cancellation for finer ownership. No change to weights, reserve,
mandatory protection, max deferral or compute dispatch behavior otherwise.

The existing EnvironmentalPassScheduler gains an opt-in
deadlineHygiene setting (YAML default false, QA override
?environmentDeadlineHygiene=1). Snow/sand and wetness cancel obsolete
refresh requests when inactive, not ready or no longer dirty; the
scheduler forgets pending deadline/preparation state when the world
is suspended in an instanced location. Published textures remain
untouched, mandatory requests still bypass CPU reservation and the
original simulation clocks and cadence remain unchanged. No new
scheduler or GPU credit consumption for CPU work.

No adaptive thresholds are calibrated yet. P8.2b should design a
non-controlling evidence policy and only wire quality changes after
P8.1 native acceptance. No runtime use of compute timestamps here.

P8.2a validation at d3d8717: Node v22.16.0, 9/9 isolated tests passed
(seven deadline tests and two existing scheduler tests). All five source,
dependency and test blobs matched main. Render-request cancellation leaves
independent preparation deadlines intact. No native or full-suite results.

### P8.2b — Offline adaptive workload advice

Add EnvironmentalGpuAdvice and a QA report replay script, without any
runtime binding or new scheduler. Reuse P8.1b's named compute samples.
Only explicitly budgeted and eligible snow-particles and ocean-fft
families are reviewable; the latter still requires its separate ocean
acceptance gates before any actuator. Snow contact/deformation,
vegetation visibility, ripple and coastal swash are excluded. There
is no inference of near-player safety from a timing report. An
eligibility list in the offline replay is a reviewer-supplied scenario
assumption, not live gameplay permission.

Require complete measured Renderer.compute groups, valid scope/frame/
generation, monotonic distinct observations and no reported mixed,
unclassified or direct untracked groups. Missing family evidence,
staleness, clock/generation/scope changes and revoked eligibility clear
advice. Separate per-family high/low thresholds, consecutive samples,
minimum dwell and one recommendation at a time; choose greatest ratio
to configured high threshold, and clear after sustained low observations.
No total GPU wall-time estimate or FPS-based pressure inference. The
hypothetical recommendation means investigate an optional knob, not
reduce quality or assume a bottleneck. A drop in cost is not proof of
recovery caused by an adjustment because nothing is applied.

Use the existing js-yaml dependency. Copy
config/environment-gpu-advice.example.yaml to a local scenario policy,
set explicit high/low budgets from accepted hardware evidence, and run:

    node scripts/replay-environment-gpu-advice.mjs tmp/perf-qa-latest.json path/to/policy.yaml

The example has no eligible workload or active thresholds. Replay uses
recorded timestamps as its historical clock; no claim that saved
evidence is fresh today. Output is diagnostic JSON with observations,
transition reasons and explicit policy. Native GPU calibration, live
eligibility, render-domain advice, visual age bounds and actual
quality actuators remain pending. No new runtime config or dependencies.

Seven isolated Node v22.16.0 policy tests passed and the replay script
passed syntax checking. The CLI itself requires installed js-yaml
and has not been run with a real QA report. Full repository and native
acceptance remain pending.

### P9.1a — Matrix-free analytic ambient particles

Inventory: ambient fields are already stateless GPU animation from
instanceIndex and time, and rain/snow/dust/waterfall variants already
use analytic instancing. Do not migrate these to persistent compute
state just to reuse the snow pilot. CPU spell VFX uses dense SoA,
sub-emitter/collision logic and back-to-front packing into five vec4
streams (80 logical upload bytes per visible written particle).
Keep those semantics, sorting and ownership untouched. Stateful GPU
spindrift already has a P4 acceptance queue; P9.1a does not enable it.

AmbientParticleField used InstancedMesh with identity transforms even
though the TSL positionNode places each particle by its index. The
pinned r187 InstancedMesh constructor already fills identity matrices;
remove the duplicate setMatrixAt loop. The experimental path uses a
Mesh over InstancedBufferGeometry with explicit instanceCount and
no per-instance attributes. The quad, material, index-derived random
seeds, order, blend, clocks, ground/wind and budget prefix remain
unchanged. Verified pinned r187 RenderObject.getDrawParameters takes
geometry.instanceCount for InstancedBufferGeometry, NodeMaterial
setupPosition applies an instance transform only to InstancedMesh
then assigns positionNode. Native shader parity still requires testing.

New small helper AnalyticParticleMesh.js handles creation and bounded
draw count for both mesh types. AmbientEffectsSystem uses field
drawCount instead of assuming mesh.count and reports capacity,
matrixFree and logical matrixBytes in its existing state snapshot.
The candidate is WebGPU-only via ?ambientMatrixFree=1 or
ambientEffects.matrixFreeParticles (YAML default false). No changes
to spells, rain, sandstorm, waterfall, snow compute, alpha sorting
or particle count settings. A 6,000-particle field avoids 384,000
bytes of identity transform array, and the associated potential GPU
buffer; actual GPU allocation/upload and frame cost unmeasured.

Four isolated mocked-constructor CPU tests passed on Node v22.16.0
(quad/material preservation, control, bounded prefix, failure cleanup).
Exact helper/test blob hashes verified on main. Added actual Three.js
geometry/identity integration test, not executed. Native WGSL,
instance-index parity, transient render participation, first draw,
GPU storage/upload and visual acceptance pending. Further compute
migration only after profiling demonstrates a benefit.

### P9.1b — Particle work telemetry

Opt-in ?particleTelemetry=1, no runtime quality changes. Reuse
PerfCounters and its existing frame deltas; record cumulative observations
per update, not gauges or actual renderer draws. Ambient fields report
authored active requests and offered instance prefixes, independently
of admission and matrix-free choice. Weather controller reports offered
mesh instances for rain, rain splashes, snowfall, sandstorm, wind
ribbons and meadow motes, respecting local mesh/group visibility.
These are not the number of fragments, actually visible particles or
overdraw; analytic vertex masking can hide offered instances. Existing
offshore spray and GPU snow counters remain separate.

Spell VFX records simulator input/output counts and CPU time (excluding
director and light-pool emission), depth preparation/sort CPU time,
packing CPU time, writer input/rejected instances, offered instances
and logical marked upload prefix bytes (5 vec4 Float32 streams = 80
bytes per written instance). At 12,288 written instances the logical
prefix is 983,040 bytes, not measured bus traffic; backend allocation,
range alignment, repeated updates before draw, and initial full buffer
uploads can differ. No per-particle instrumentation, no GPU readback,
no sorting or simulation changes. Telemetry counts exclude decals,
water blobs, waterfall slots, extra ambient effects and unknown particle
families; no claim of total particle workload. Native GPU overdraw and
per-family GPU render costs require separate matched captures.

Four isolated Node v22.16.0 tests passed for telemetry helper and
counter behavior; helper and test source are independently hash checked.
Full integration and native measurement remain pending.

### P9.2a — Conservative disc billboard candidate

The soft, glint, firefly and fluff ambient masks multiply by a disc that is
exactly zero at local radius >= 1. The square includes invisible corners.
An opt-in WebGPU-only octagon retains the entire radius-0.5 geometry disc
(with Float32 margin), the original affine UVs and +Z winding. It removes
16.82% of local square area while increasing geometry from 4 vertices / 2
triangles to 8 / 6. This is potential raster area reduction, not a measured
fragment or GPU time saving; small projected sprites may lose to vertex cost.
No alpha threshold, shader changes, density, sorting or gameplay changes.
Puffs (including texture-free fallback), streaks, shafts, spells and all
other families remain unchanged. Candidate independent of matrix-free mode.
QA-only ?ambientDiscBillboards=1, default off; report discBillboard and
trianglesPerInstance in existing ambient state. Native pilot acceptance and
measured cost/visual comparison are required before promotion or expansion.

Eight isolated Node v22.16.0 tests passed (disc geometry plus existing
mocked analytic mesh regression tests), with all four tested file blob
hashes matching commit 6fdce30c. Actual Three.js disc geometry integration
test added; dependency-backed integration and GPU captures not run.

### P9.2b — Shared spell particle lighting candidate

The existing material mixes solid and volume lighting; both evaluate the
same four virtual effect lights and hemisphere ambient. Light transmission
is linear in the existing facing-to-transmit interpolation, so blend the
transmission first (billow * volumeTransmit), blend hemisphere occlusion
and sun terms, then construct the virtual-light loop once. Preserve all
input formulas, density, emission, warp, atlas, alpha, sorted draw order
and simulator behavior; decals still call the original solid shading.
The candidate removes four duplicate virtual-light evaluations at the
source graph level (8 to 4), not a measured instruction count; the driver
may already eliminate common operations. Float32 reassociation can differ.
QA-only ?vfxSharedLighting=1 or explicit sharedParticleLighting constructor
option; default off; reported in VFX stats. No runtime variant switching.
Three isolated scalar-node tests passed on Node v22.16.0 for endpoints,
fractional mixes, HDR inputs and one loop construction; helper and test
must match their tested blobs. Added candidate to existing WGSL material
build test; dependency-backed generation and native A/B remain pending.
Noise fetch gating and transparent fragment rejection remain separate:
implicit derivative uniformity and additive RGB with zero output alpha
must be preserved before those experiments.

### P9.2c — Conditional world-noise sampling candidate

Non-billow spell particles have zero warpAmount, erosion and fireActivity;
macro/sky noise contributions are multiplied by zero. Keep the existing
texture path for billow particles and add an optional real TSL If around each
of the two array texture samples. Materialize dFdx/dFdy of each original
noise coordinate before its branch and sample with explicit gradients, not
fixed mip 0 or implicit derivatives in divergent flow. The atlas samples
remain outside the branch with their existing filtering. Preserve the final
RGB and opacity expressions, including additive RGB at zero output alpha.
No atlas, stream layout, sort, particle count, or simulation changes.
QA-only ?vfxConditionalNoise=1 or conditionalParticleNoise constructor
option; independently combinable with shared lighting, default off. Stats
report active option; telemetry counts packed billow/nonBillow instances
using the packed flag's shader threshold, after rejection. Two source-level
noise samples may be avoided per non-billow fragment; no inference of actual
fragment share or hardware fetches from instance counts. Branch divergence,
derivative lowering, mip selection and compiler scheduling need native A/B.
Three isolated writer tests passed on Node v22.16.0 with repository source
copies; exact blobs to be checked before branch publication. New sampler
helper passes syntax check, not TSL generation. Added WGSL candidate and
combined-variant build assertions; dependency-backed tests not run.

### P9.2d — Subpixel ambient particle LOD candidate

Pilot only the explicitly opted-in pollen and spores fields (normal-blended
sun-lit soft billboards, no swarms, bursts, water masks or hopping).
Estimate maximum projected quad width/height in physical viewport pixels
from the render camera projection scales, clip W, and the original size.
For standard perspective/orthographic cameras, this uses view depth rather
than radial distance; invalid/zero viewport or nonpositive/near-zero clip W
retains control. Fade opacity smoothly from zero at <=0.15 pixels to full
at >=0.75 pixels (YAML-configured, restricted to [0,1]); collapse geometry
only at zero weight, with vertex-to-fragment varying for the fade. No
particle count or budget changes, no per-instance CPU work or readback.
Potentially fewer subpixel rasterized fragments but vertex overhead is
higher; changes visible subpixel density and may not improve GPU time.
Glints, emissive particles, swarms, streaks, spray, mist, precipitation and
spells retain control. Opt-in WebGPU-only ?ambientScreenLod=1, independent
of matrix-free and disc geometry flags. Existing state reports per-field
thresholds or null. Five isolated scalar-node tests passed on Node v22.16.0;
helper and test blobs checked before publication. Added actual ambient
TSL WGSL build test for control/candidate and both mesh types, not run.
Native acceptance still blocked; do not promote or extend to P10 without
measured need and previous programme gates.

### P10.1a — Terrain bake source-capture audit and CPU candidate

The December 2 critical-path report measures terrain submission (1.58 ms
per frame for 18.4 terrain-slot draws on its historical grassland route),
not compute shader cost. The November 30 memory report identifies padded
source arrays on the capture path; historical bog logs include worker bake
and GPU upload counters. Neither proves that a new GPU filter is warranted.
Current runtime already uses workers, exact resident cache hits, revision
keys and halos; bridge already budgets uploads. Preserve these owners.
Instrument cache-miss source capture attempts/deferred/CPU ms and the
nested water-halo CPU ms separately (not additive). No timing on exact
resident hits. Add a default-off ?terrainChunkWaterHalo=1 CPU candidate
which copies intersections of resident chunks, after the existing complete
halo availability gate. In the configured 64-cell chunk / 4-cell halo,
the copy loop performs 9 instead of 5,184 map lookups; both paths retain
9 availability checks and copy identical 5,184 channel bytes. No change
to output allocation size, canonical cells, water levels, bake recipe,
revision tracking, cache keys, GPU resources or shader quality.
Five isolated Node v22.16.0 tests passed, including 48 reference fixtures,
missing pages, fresh edits and lookup count. Exact helper/test hashes
verified before publication. Added runtime integration case; dependencies
not available here. No claim of frame-time savings; isolate capture CPU
and worker/upload/render costs in matched native routes. P10 GPU compute,
AO, erosion and crowds remain conditional on measured need and core gates.

### P10.1b — Padded source neighbour resolution candidate

The existing interior row copies remain untouched. Reuse resident lookup and
fallback resolution by chunk offset in the synchronous padded-source capture
only. Bounded offset grids retain positive and negative lookups (including
missing pages); original diagonal / X-axis / Z-axis / center preference,
fractional edge ownership, and quadratic height continuation are unchanged.
No cross-capture caching, extra GPU allocation, canonical generation, halo
width, cache-key or worker protocol changes. Full-residency 64-cell chunk,
2-cell padding: 528 cell + 536 vertex border resolutions use 8 instead of
1,064 pageAt calls; temporary fallback pair arrays no longer constructed per
sample. Per-sample result objects and array copies remain. No measured CPU
or GPU timing claim. QA-only ?terrainMemoizePadNeighbors=1, default off and
independent of ?terrainChunkWaterHalo=1. Counter reports chosen variant.
Five isolated resolver tests passed on Node v22.16.0, including all 256
residency patterns, small chunks, missing pages and fresh captures; exact
helper/test hashes verified. Added padded-array parity integration tests;
repo dependencies unavailable here, not executed. Native acceptance pending.

### P10.1c — Oversampled terrain shape reuse candidate

The configured 64-cell chunks use 32/64/128 material texels per axis.
Only the high tier repeats source cells; at 128, 16,384 texels address
4,225 distinct cells including the far edge. Reuse an already encoded
shape from the preceding column or preceding row when its sourceIndex
matches. Reuse all five Float32 intermediates, two half-float shape
channels and two signed normal bytes. No extra per-cell array or cross-
bake cache; keep world-coordinate macro noise, snow, grass, canopy and
other texel-dependent classification per texel and preserve row yields.
Bypass reuse when resolution <= chunkSize + 1. QA-only
?terrainReuseCellShape=1, default off, independently combinable with
source-capture candidates. Worker request carries the same option; no
recipe/cache-key change because output is intended to be byte-identical.
Report shapeEvaluations and shapeReusedTexels for actual bakes (not
persistent cache hits without metrics). High-tier synthetic operation
counts: 16,384 to 4,225 shape/normal evaluations (74.21% fewer), no claim
of timing improvement. Four isolated Node v22.16.0 tests passed using
synthetic shape values, including 24 chunk/resolution pairs; helper/test
blob hashes checked. Full seven-channel CPU bake parity and worker
integration pending repository dependencies; native QA remains gated.

### P10.1d/e — Compact bake snapshots and exact water-distance shortcuts

Opt-in ?terrainCompactBakeSource=1 omits seven redundant central arrays
from the default baker's request after the padded arrays have been copied.
Custom bakers keep the original snapshot contract. If a valid water halo is
absent, extract the central water channel from the padded snapshot; retain
canopy/halo defensive copies and worker retry safety (no ownership transfer).
For a 64-cell page with all optional arrays, 94,724 logical bytes are removed
per capture, excluding halo/canopy; actual backing storage and transfer cost
require measurement. ?terrainSkipUniformWaterDistance=1 returns exactly the
initialized distance values for entirely wet/dry masks, skipping both
relaxation sweeps (10,368 cell visits for a 72x72 halo). Mixed masks keep the
existing chamfer algorithm. These are derived bake-local masks, not a shared
cross-system hydrology cache: consumers have different distance semantics.
Added capture byte and skipped-cell counters. Persistent lab cache hashes
include request shape/flags, so compare cold/matched misses; do not infer
cache parity from persistent keys. Exact source-level isolated JS checks
passed three water/byte tests plus real padded snapshot parity and byte count;
full seven-channel bake, worker integration and native performance pending.
Both candidates off by default; preserve canonical terrain and DDC recipe.

### P10.2–P10.4 — AO attribution, resident animation and offline erosion

P10.2: world/location GTAO already shares existing depth/normal MRT, uses
half-resolution trace by default, and has scoped measured pass admission.
God-ray contact AO reconstructs normals from existing depth and rebuilds on
camera identity change. Do not duplicate GTAO or add speculative filters.
Add effective AO sample-count gauges to world/location admission and effective
scale/sample gauges to the *active* cinematic/volumetric pipeline only; cached
inactive pipelines must not contribute. The existing GPU profiler measures
named pass contexts. No new shader, resolution change, targets or GPU copies.
A real shared-memory filter remains blocked until measured repeat reads and
native acceptance establish a need.

P10.3: resident NPCs are individual skinned meshes with four geometry LODs;
GPU compaction is not applicable without redesigning skinning/batching.
?residentAnimationTelemetry=1 adds mixer time/update counters, eligible
cosmetic far resident gauge and held frame counter. Independent opt-in
?residentFarAnimationLod=1 samples only unnamed, non-route cosmetic villagers
at LOD3 and >=70 m; stagger by existing seed on four-frame cadence, flush at
0.1 s accumulated time or on near approach, flush old clip before transition
and keep full-rate updates through crossfade. Does not alter CPU wandering,
path checks, named people, paladins, IDs or placement. Pose hold is not
interpolation; shadow/foot sliding/camera-cut acceptance is required.
Five exact-source isolated JS tests pass (cadence, accumulated time, fade,
near return and eligibility). Default off; integration and native pending.

P10.4: existing regional morphology baker already uses deterministic D8
receivers, stream-power, talus, pins and derived masks. Add optional
reuseDrainageWorkspace to the offline/worker baker and Alpine lab function;
reuse four typed arrays across fluvial iterations and final drainage solve,
reset receiver, slope, area and rebuild sorted order each iteration. No
canonical runtime opt-in, no new erosion model, no changes to sorting,
incision, talus or pin handling. At 512x512 eight iterations avoid eight
reallocations of the 4 MiB workspace (32 MiB cumulative, not peak savings).
Exact-source isolated JS regression checks pass for 12 size/iteration
combinations plus direct old-source parity on a 32x32 fixture. Full regional
bake and native/profile acceptance pending. Default off; no GPU erosion
solver justified by current evidence.

### December 13 follow-up CPU bake verification

At source revision `e41fe087ba0b6c8b3455352c9707bd1313486c92`,
all 10 tests from `test/terrain-material-bake-cpu.test.js` passed in an
isolated V8 source runner. The runner fetched the exact committed CPU
baker and its pure JS dependencies; it extracted the two EnvironmentalField
constant declarations and substituted Node's test/assert harness with
equivalent local assertions (including raw typed-array byte comparison).
This verified all seven material channels for the high-tier shape reuse
and compact-source/uniform-water candidate fixtures, deterministic output,
original border curvature and shared-edge fixtures, snapshot ownership,
material-aware far colour and configured channel size. This is stronger
than synthetic intermediate-only parity but is not a full Node repository
test run, worker transport check, native GPU run or measured speedup.
The compact-source fixture's logical payload was 201,624 -> 106,900 bytes
for 64-cell chunks with all optional arrays, excluding halo/canopy.
P10.2 shared-memory AO and GPU crowd/erosion algorithms remain deferred:
no native evidence justifies new passes or simulation changes.

### Cross-phase review — world QA switches and synchronous compute publication

Reviewed pinned r187 ComputeNode, WebGPUBackend, Renderer, ScreenNode and
MathNode source. Numeric count drives dispatch and bounds checks; array
dispatch is workgroup count, viewportSize is physical pixels, chained
smoothstep takes value as receiver. Renderer.compute returns early on device
loss and may return an async initialization promise. Guard snow deformation
and spindrift against this contract before publishing; fail closed on changed
device or unexpected promise. On spindrift init/step failure invalidate all
modes, not just adaptive; retry initialization instead of publishing stale
state. Dispose the instanced mesh with the deferred compute resources.
Add independent WebGPU-only world QA flags for existing impostor, snow
ping-pong/tile/bin/sparse and spindrift budget/prepare/population candidates.
Sparse is intentionally unavailable with ping-pong; adaptive population
implies budgeted draw. Add actual step-variant and offered workgroup counters.
12 isolated exact-source JS regression checks passed (local assertions and
URL parser stub); real Node/Three integration and native correctness remain
required. No new default enabled, no claim of driver validation.

The consolidated CPU preflight (`npm run qa:environment:cpu`) and
[ordered environmental run queue](../../queue/shared-gpu-environment-run-queue-2026-12-18.md)
now collect the existing phase checks, without renaming or modifying the
historical general queue. All 60 test paths exist in the reviewed Git tree.
The queue includes concrete isolated and full-world ABBA commands, explicitly
marks missing fixtures and avoids promoting unmeasured variants.
