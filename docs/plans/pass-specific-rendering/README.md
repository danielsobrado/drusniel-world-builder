# Pass-specific rendering — master plan

Started 2026-12-01 on `c1d56656`. Branch: `main`. No GitHub Actions.

Goal: each auxiliary pass (shadows, reflections, atmospheric occlusion, weather,
precomputed fields) draws only what it visibly needs, instead of the main
camera's full geometry and materials.

**Read this first.** Most of the programme's machinery already exists in the
engine. The audit below found that, on the routes we have measured, the auxiliary
passes are a small share of GPU time. Most phases are therefore *deferred until
measured*, not implemented. They are not abandoned: each one waits for
evidence that it would pay off. One slice is implemented and off by default
until it passes hardware acceptance.

## 1. Audit: what already exists

| Concern | Existing system | Where |
| --- | --- | --- |
| Per-pass participation (reflection, occlusion) | Producer tags + hierarchy registry, behind `renderLayerIsolation` | `src/render/visibility/RenderPassParticipation.js`, `ReflectionShadowRegistry.js`, [render-layer isolation](../../reports/frame-budget/render-layer-isolation-2026-11-27.md) |
| Shadow-pass shader simplification | Tree/rock casters skip their colour graph in the shadow pass | `src/render/shadows/OpaqueShadowColor.js` |
| Shadow casters per LOD band | `objects.lod.{near,coarse,shell}.castShadow`; crowns cast one soft ellipsoid each when `crownShadows` is on, never their leaf cards (`crownShadowCaster.js`); detail layers `castShadow: false` | `editor.config.yaml`, `StylizedLodRuntime.iterateInstancedRenderers` |
| Cascades + far-cascade cadence | 2-cascade CSM (opt-in), `FarCascadeAdmission` | `src/render/shadows/`, [auxiliary admission](../../reports/frame-budget/auxiliary-pass-admission-2026-11-26.md) |
| Reflection capture | 128 px cube (one face per turn, double-buffered, never published partial) + planar; roughness filtering; analytic fallback; CPU-cost schedule; GPU backpressure; admission | `src/render/reflections/` |
| Reflection-camera detail selection | Detail layers draw every resident plant and tree impostors reselect for the capture camera | `ReflectionScene.withAuxiliaryScene`, `DetailVisibility.withAuxiliaryCamera` |
| God rays / volumetrics | Reuse the sun shadow map (no extra geometry pass); half-res raymarch, bilateral blur; atmospheric admission scales steps | `editor.config.yaml` `sky.sunHaze.volumetric`, [atmospheric admission](../../reports/frame-budget/atmospheric-pass-admission-2026-11-26.md) |
| Weather particles | GPU-driven, transient-tagged out of reflections/occlusion; particle-budget admission | `src/editor/weather/rain_system.js`, [particle admission](../../reports/frame-budget/environmental-particle-admission-2026-11-26.md) |
| Hi-Z occlusion | Depth-only GPU occlusion with terrain occluder proxies | `src/render/occlusion/`, `terrainOccluderProxy.js` |
| Scheduling and budgets | Renderer, regional, GPU-compute, measured-GPU and auxiliary admission | `src/editor/performance/`, `RenderEnhancements.js` |
| Memory | Location-surface reclamation incl. reflection and shadow targets | [surface reclamation](../../reports/frame-budget/location-surface-reclamation-2026-11-27.md), `docs/plans/memory-optimization/` |
| Instrumentation | Async WebGPU per-pass timestamps (`--gpuTimings 1`), `PerfCounters`, spatial overlay | [perf QA](../../guides/qa/perf-qa-2026-12-22.md) |
| Fast visual comparison | LOD Phase 0B gallery and acceptance scripts; reflection/water fixtures | `docs/qa/lod-transitions/`, `src/editor/performance/qa/*Fixture.js` |

## 2. Pass inventory and baseline (measured, existing evidence)

RTX 4080, headed WebGPU, 1280×720, `chunk-cross --warmup 8 --duration 12 --settle
--gpuTimings 1`. Source: `docs/qa/environment-look/coherence-handoff-2026-11-12/perf/forest-crowns-{on,off}-1.json`
and `docs/qa/desert-sand-field-2026-11-22/perf/off-c.json`. GPU numbers are
timestamp-query averages of sampled frames; they are pass execution, not queue latency.

| Pass | GPU avg ms (forest) | GPU avg ms (desert) | Notes |
| --- | ---: | ---: | --- |
| Whole frame | 2.86–2.88 | 2.14 | Frame dt p50 8.2 ms: **the frame is CPU-bound** |
| `output` (main scene + post) | 2.55 | 1.85 | Dominant |
| `offscreen` ctx 5 | 0.88 / 1.29 (crowns off / on) | 1.14 (6 samples) | Sparse, not every frame |
| `ShadowMap` (single 2048² sun map, 120 m) | **0.159** | **0.127** | ~5 % of GPU; same with crowns on or off |
| GTAO | 0.045 | 0.037 | |
| Bloom chain | ~0.03 | ~0.03 | |

| CPU | Forest | Notes |
| --- | ---: | --- |
| Render submission avg / p95 | 5.85 / 7.37 ms | Includes every pass the renderer submits |
| Main draw calls / triangles | 267 / 10.1 M | `renderer.info` at capture |
| Water reflection CPU, measured window | **0 ms** | No capture fell in the 12 s window |
| Water reflection CPU, whole session | 2.3–2.9 s for 61 cube faces | ≈ 40–47 ms per face: cold captures during warmup, before `b1d5fc46` prepared scenery for the first reflection |

What this means:

- **Shadow geometry proxies (Phase 2) cannot meet their targets here.** The whole
  shadow pass is ~0.13–0.16 ms. Removing 50–90 % of its triangles would save at most
  ~0.1 ms of GPU on a CPU-bound frame. Its CPU submission share is not measured
  (see Instrumentation gaps).
- **Steady-state reflection cost is small; cold captures were not.** The cost
  that showed up is shader/pipeline building on the first faces near water, which
  `b1d5fc46` targets. Fewer distinct draws per cube face also means fewer cold
  pipelines.
- `offscreen` ctx 5 is unattributed. Attribute it before optimising anything else.

Not measured: per-pass CPU submission, shadow-pass draw counts, cube vs planar
cost split, settlement/coastal/night routes with `--gpuTimings 1`, the
two-cascade rig.

## 3. Phase status

| Phase | Status | Reason / next step |
| --- | --- | --- |
| 0 Audit and baseline | Done (this page) | Baseline comes from existing evidence; fresh A/B is queued |
| 1 Pass representations | **Slice implemented, off by default**: per-layer `reflection: all \| planar \| none` | Reuses the participation registry; no new scene copies |
| 2 Shadow geometry | Deferred: measured ceiling ~0.1 ms GPU | Do it only if shadow CPU submission proves large, or two-cascade/settlement routes show a bigger `ShadowMap` |
| 3 Auxiliary shaders | Partly exists (`OpaqueShadowColor`) | Next candidate: extend to buildings (`TownKitMaterial`) once shadow-pass cost is attributed |
| 4 Reflections | Slice implemented (cube omission of ground details and debris) + per-kind counters | Measure cube vs planar split first |
| 5 God rays | Already reuses the shadow map | No dedicated occlusion pass exists to simplify |
| 6 Weather | Already GPU-driven + admission | No CPU raycast per drop found |
| 7 Precomputed lighting | Deferred | Needs a measured runtime cost to justify the cache |
| 8 Shared fields | Deferred | Wind field is already shared (`world-wind-field` pass, 0.003 ms) |
| 9 Update frequencies | Exists: far-cascade and reflection cadence, capture stride | Calibrate after per-kind counters land |
| 10 Memory | Exists: surface reclamation | The new slice adds no buffers |
| 11 Fast visual harness | Exists (LOD 0B gallery, fixtures) | Add a cube-reflection pose pair when the slice is accepted |
| 12 Instrumentation | Extended: reflection draw calls, triangles and CPU per capture kind | Shadow-pass CPU/draws still missing |
| 13 Acceptance | Queued | [Long-run queue](../../queue/long-run-queue-2026-12-26.md), item "Pass-specific rendering" |

## 4. Implemented: reflection participation per detail layer

`applyReflectionParticipation(root, mode)` (`RenderPassParticipation.js`) turns a
layer's YAML `reflection` value into the existing `excludeFromReflection` /
`excludeFromCubeReflection` tags. `StylizedGroundDetailView` tags its root before
adding it to the scene, so the shared registry indexes it once on insertion.
Captures then hide the whole branch through the existing exception-safe
`withReflectionCapture`. Its detail visibility is skipped by `withAuxiliaryScene`
because the branch is hidden. No per-frame traversal or allocation is added.

| Layer | `reflection` | Why |
| --- | --- | --- |
| `groundDetails` | `planar` | Clover, weeds and flowers are a few texels in a 128 px cube face, and water samples the cube mostly above the horizon |
| `forestDebris` | `planar` | Lying deadwood: same reasoning |
| `aquaticPlants`, `shoreLife`, `tropicalKit` | `all` (default) | Waterline and tall plants that read in reflections |

Effective only with `renderLayerIsolation` (default **false**). Validation rejects any
other value (`validateStylizedLodConfig`).

Representation vocabulary, for the phases still to come: Full → Reduced → Coarse →
Proxy → Analytic → Omitted. This slice uses Omitted for one pass. Shadows already
use Omitted (`castShadow: false`) and a material-level Reduced (`OpaqueShadowColor`).

**Rollback:** set the two `reflection:` keys back to `all` (or delete them), or keep
`renderLayerIsolation` off.

**Risk:** a lake in clover meadow may lose flower specks in the cube term at grazing
angles. The planar term keeps them, so check that the cube/planar blend at the shore
looks the same.

## 5. Instrumentation added

`WaterReflectionController.update` now also records, per capture kind (`cube`,
`planar`):

- `waterReflectionCpuMs.<kind>`
- `waterReflectionDrawCalls.<kind>`
- `waterReflectionTriangles.<kind>`

These are `renderer.info` deltas around the capture (three resets info once per
animation frame). They count submitted work, not visible work.

Gaps, in priority order: shadow-pass CPU and draw count (three renders shadows
inside the main `render` call, so it needs a non-patching hook), and attribution of
`offscreen` ctx 5.

## 6. Hardware acceptance (queued, not run)

Requires the PC to be free; see the [long-run queue](../../queue/long-run-queue-2026-12-26.md).

- Arms on the same frozen SHA: A `?renderLayerIsolation=1` with both `reflection:`
  keys set to `all`, B the same flag with this commit's YAML. This isolates the
  slice from the isolation flag's other effects.
- Route: forest `chunk-cross` (has water; 61 faces per session), plus a lake pose.
  `--warmup 8 --duration 12 --settle --gpuTimings 1`, 3 runs per arm, alternating.
- Compare `waterReflectionDrawCalls.cube`, `waterReflectionCpuMs.cube`,
  whole-session `waterReflectionCpuMs` (cold faces), render CPU p95/p99, and max frame.
  Look at lake screenshots side by side for the cube term at the shoreline.
- Accept: fewer cube draws, no worse frame tail, no visible shoreline change. Then
  consider defaulting `renderLayerIsolation` on in its own decision.

## 7. Rejected or not started, with reasons

- **Shadow-only proxy meshes on a dedicated layer.** Feasible: r187 `ShadowNode`
  keeps a shadow camera layer mask that has bits beyond layer 0. Not built, because
  the whole shadow pass costs ~0.15 ms. Revisit if the shadow CPU counters say otherwise.
- **Separate god-ray occlusion geometry.** None exists. Volumetrics already sample
  the sun shadow map.
- **Per-drop rain collision rework.** None exists to replace.
- **Baked visibility/irradiance caches.** No measured runtime cost justifies them yet.

## 8. Local acceptance prompt (for a later session)

> PC is free. Run the long-run queue item "Pass-specific rendering: cube detail
> omission" on the SHA it names. Record each result in the queue and in
> `docs/plans/pass-specific-rendering/README.md` §2/§6. If the slice is accepted,
> propose making `renderLayerIsolation` the default. Then attribute `offscreen` ctx 5
> and add shadow-pass CPU/draw counters before starting Phase 2 or 3.
