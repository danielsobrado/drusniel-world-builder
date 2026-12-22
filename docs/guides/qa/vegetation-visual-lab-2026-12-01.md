# Vegetation visual laboratory — design, operation and acceptance

**Status:** initial capture and A/B tools committed; persistent laboratory, cache management, live shader controls and hardware validation are planned, not implemented. Reference main: e86e5177bbd42b8abf029535df1d524e4e402b2b (2026-11-30). No GitHub Actions. Maintain this document in every PR changing the harness, its cache dependencies or acceptance contract.

## 1. Purpose and non-goals

Fast visual iteration on actual in-game vegetation, not another performance benchmark or isolated renderer. Compare many parameter combinations and shader revisions at the exact same location, orientation, species, lighting and animation state. Keep real terrain, shadows, other plants and atmospheric context visible. Use a persistent warm game session and reuse immutable inputs. An isolated prototype gallery remains useful for diagnosis, but cannot replace in-world evidence. Do not weaken formal hardware acceptance, change production streaming budgets or silently freeze dependencies a candidate actually modifies.

## 2. Existing implementation and how to run it

- [Tree-scene runner](../../../scripts/run-world-visual-tree-scenes-qa.mjs), commit 0c33bf327: supports --pose, --light, --species, --target-id and --stills-only. First run saves a pose manifest; reuse it across revisions. Focused mode uses day by default and skips weather/motion; existing readiness and lighting convergence still cost time. Species selection is local to the discovery origin and one target per manifest; it is not an exhaustive species registry.
- [Comparison runner](../../../scripts/compare-world-visual-tree-scenes.mjs), commit e86e5177: consumes two successful frozen-source run directories, checks pose manifest hash, screenshot hashes, matching shot sets and camera metadata, creates before/after/difference PNGs, HTML and JSON metrics. RGB difference is diagnostic, not a quality score.
- [Immutable snapshot server](../../../scripts/serve-world-visual-snapshot.mjs): source, harness and atlas provenance. Use the same harness revision for A/B; audit snapshot coverage of all runtime assets and dependencies (not merely source hashes).
- [WorldVisualQa](../../../src/editor/performance/qa/WorldVisualQa.js), [WorldVisualVegetation](../../../src/editor/performance/qa/WorldVisualVegetation.js): camera cuts, readiness, lighting, vegetation identities and diagnostic controls.
- [Camera preparation](../../../scripts/lib/world-visual-prepare-pose.mjs), [canvas capture](../../../scripts/lib/world-visual-canvas.mjs), [WSC capture](../../../scripts/lib/wsc-capture.mjs): reuse their engine paths. A timeout fallback or non-watching live server is not immutable evidence.
- [Vegetation LOD QA](../../../scripts/run-vegetation-lod-qa.mjs): isolated geometry diagnostics, not the new fast path.

Example (run from a local checkout with dependencies installed; server and capture in separate terminals):

~~~sh
node scripts/serve-world-visual-snapshot.mjs e86e5177bbd42b8abf029535df1d524e4e402b2b 5248
node scripts/run-world-visual-tree-scenes-qa.mjs --url http://localhost:5248 --out tmp/veg-lab/before --poses tmp/veg-lab/poses.json --pose crown-mid,crown-under --light day
# Serve a candidate revision on a separate port, with the same compatible harness.
node scripts/serve-world-visual-snapshot.mjs CANDIDATE_SHA 5249
node scripts/run-world-visual-tree-scenes-qa.mjs --url http://localhost:5249 --out tmp/veg-lab/after --poses tmp/veg-lab/poses.json --pose crown-mid,crown-under --light day
node scripts/compare-world-visual-tree-scenes.mjs --before tmp/veg-lab/before --after tmp/veg-lab/after --out tmp/veg-lab/comparison
~~~

Open comparison/index.html. Replace CANDIDATE_SHA with a real revision. For pre-harness revisions use the snapshot server's optional harness revision argument; confirm both report the same harness and that runtime QA APIs are compatible. Do not claim that current commands are fast or deterministic for animation: hardware timing and A/A repeatability remain unmeasured.

## 3. Target architecture

One persistent local headed WebGPU game session with an explicit QA-only controller. Keep a selected pose resident. A capture scheduler serializes commands, fences render completion, verifies actual frame state, captures the active canvas and stores evidence. No second engine, no per-variant browser restart, no global cache framework unless measured need emerges. Reuse Three.js renderer caches and existing regional streaming, WSC, impostor and material ownership. Do not run multiple GPU browsers in parallel by default. Release all lab-owned resources on close or failed preparation; restore settings in finally blocks.

Workflow:
1. Open world and select a saved pose or discover a target using actual placement data.
2. Prepare destination collision and scenery through normal engine APIs. Record the first successful readiness signature.
3. Freeze approved temporal inputs; converge lighting and temporal history; capture a baseline.
4. Apply a validated variant; compute a dependency invalidation plan; rebuild only dirty inputs.
5. Await real render completion and required material/pipeline readiness. Recheck camera and target identity.
6. Capture, record provenance and timings, restore baseline or apply next variant.
7. Produce a gallery for N variants, with full-resolution originals and matching crops; keep the best variant's reproducible configuration. Formal A/B and performance acceptance are separate.

Persistent session states: EMPTY -> PREPARING -> READY -> APPLYING -> CAPTURE_READY -> READY; on failure -> INVALID (no accepted capture); close -> DISPOSED. A generation token prevents stale async work from publishing after a pose/variant change. A cancellation releases only lab ownership, not resources still owned by the game.

## 4. Pose library and scene identity

Version-controlled YAML proposed at config/qa/vegetation-poses.yaml, validated before running. Record schema version, stable pose ID, world/map content hash, seed, generation settings, canonical position in metres (x/y/z), camera quaternion and FOV, viewport/DPR, camera mode, target stable placement ID, species ID, prototype/asset identity, expected tile/biome, terrain height, crop normalized bounds, expected representation and lighting preset. Record all actual values in each run, including render origin separately. Do not use prototype indices alone as species IDs; indices can change between revisions. Store curated locations, not synthetic guessed coordinates. Capture real poses from both procedural and imported maps where supported. An imported save must have a stable content identity; never overwrite the user's save.

Species/biome discovery is a separate operation; capture mode never silently picks a replacement tree. Register representative broadleaf, conifer, sparse, rainforest, swamp, grassland, arid, tundra and snow scenes where the actual world supports them. Cover crowns from below and side, backlit silhouette, shrub and crown together, wide stand, biome boundary and LOD routes. Include all existing species in a longer suite, not every combination in the quick suite. Validate target visibility/framing for intentional target shots, including actual prototype and placement coordinates; a resident manifest alone does not prove rendered geometry. Capture the current in-game camera via a QA-only save control. Use canonical coordinates so floating-origin rebasing does not change the pose.

For shader-only variants enforce identical world, target placement and compatible visible placement fingerprints; for intentional ecology/geometry changes use a separate comparison class, explicitly permit the changed dependencies and report placement differences. Never regenerate a baseline silently.

## 5. Precomputation and cache keys

Reuse CPU data, derived fields and resident GPU resources only if inputs are compatible. Distinguish disk artifacts (reusable across launches), CPU resident data, and GPU resources (valid only for a renderer/device generation). Compiled pipelines are in-memory acceleration; do not assume a portable WebGPU pipeline binary cache or serialize GPU handles.

Use SHA-256 of canonical sorted dependency inputs with schema/version tags. Separate scene, geometry, lighting, pipeline and capture identities; do not use one global hash that invalidates everything on any edit. Each entry records its producer version, dependency hashes, size, last use and ownership. A frame result also records full source SHA/digest; it need not invalidate independent inputs when only shader constants change. Disk writes are atomic, content-addressed and validated on read; incomplete/corrupt entries are misses. Cache source assets by actual content, not URL or timestamp alone.

| Cache layer | Inputs / key | Work on miss or dirty entry |
| --- | --- | --- |
| World source | map hash, seed, generation version/settings, tile size | Load map or regenerate required world pages |
| Terrain & collision | world key, chunk coordinates, height/mesh settings, edits, collider version | Rebuild affected chunks, collision and padded borders; invalidate dependents |
| Terrain materials & masks | terrain key, tile/biome palette, texture assets, bake settings, neighbour halos | Re-bake affected material/mask tiles |
| Vegetation placements | terrain/world key, species distribution, scatter seeds, densities, edits, biome and ecological inputs | Regenerate affected placement manifests, preserve stable IDs where semantics allow |
| Vegetation geometry & transforms | placement key, prototype asset hash, geometry generator, morphology, root seating | Rebuild dirty prototypes/instances, update bounds and uploads |
| WSC & canopy fields | terrain/material/placement keys, footprint and visibility algorithm, window/halo | Recalculate affected canopy, contact, litter, local reflectance and validity fields |
| Prototype visibility | source foliage geometry, alpha coverage where used, canopy bake parameters | Recompute per-prototype sky visibility |
| LOD plan | placement/geometry keys, camera, thresholds, transition policy, replacement readiness | Recompute affected representation choice and finish handoff before capture |
| Impostor assets | official source signature, geometry, baked color/normal/coverage inputs, atlas bake version | Re-bake only through supported asset pipeline; verify manifest and all required atlases |
| Environment & lighting | preset, sun, fog, weather, exposure, sky/environment asset and generator | Update lighting uniforms; regenerate environment/PMREM only if their inputs change |
| Shadow/reflection data | camera/cascades, light, relevant geometry, alpha, displacement, weather and pass configuration | Render affected shadow/reflection passes; never reuse stale occluders or reflections |
| GPU buffers/textures | source content, layout/format, renderer/device generation | Allocate/upload once, retain compatible resources |
| Pipelines | shader graph/source, defines, backend, vertex layout, targets, render pass, material features | Compile only affected pipeline variants, including relevant auxiliary passes |
| Temporal history | camera, lighting/material output, motion, postprocess topology, deterministic frame policy | Reset incompatible TAA/SSR/AO/history then render fixed convergence frames |
| Screenshot/crop | full capture identity, pose, actual state, variant, output format | Capture anew; crops and reports derived from verified originals |

WSC = World Surface Context. Reuse existing sampling and invalidation rather than creating a parallel approximation. A dependency change invalidates all downstream consumers in topological order; unaffected entries retain their generation. During rebuild do not capture partially published draws. If impact classification is unknown, use conservative invalidation and label the slower path.

### Residency policy

Keep the active pose and a small configurable LRU of recent compatible scenes, subject to measured CPU and renderer-counted GPU budgets. Multiple distant biomes cannot all be assumed to fit. Prefer reusing existing streaming ownership; do not pin unlimited chunks or duplicate scene geometry. Track allocated/resident bytes, hits/misses, evictions, uploads, pipeline builds, resource count and device loss. On eviction, release only unreferenced lab-owned entries; invalidate dependent handles. On device loss/backend change, invalidate every GPU handle and rebuild from validated CPU/disk inputs. Cache budget and timeouts belong in YAML. Set budgets after baseline measurement.

## 6. Recalculation by edit type

| Edit | Minimal recalculation | Must not assume |
| --- | --- | --- |
| Leaf transmission, wrap, rim, tint or normal blend already expressed as uniforms | Set validated uniform values, render affected passes, reset incompatible history, capture | No compilation only if graph/layout really unchanged; baked atlas color may still be stale |
| Indirect sky fill or ground bounce parameter | Update uniform/profile response; reuse underlying WSC reflectance if unchanged | Do not freeze rendered lighting that depends on the edited term |
| Canopy visibility strength | Uniform-only if baked visibility field unchanged | Changing visibility algorithm/density/resolution requires field rebake |
| Leaf alpha cut, wind displacement or crown deformation | Update material; invalidate affected shadows/reflections, bounds/coverage as required, history | Static shadows cannot be reused if silhouettes change |
| Shader code / TSL graph | Invalidate affected materials and pass pipelines; retain geometry/placement | Vite HMR may reload the world; fall back to a new session, report it and measure cost |
| Leaf geometry/texture/normal map | Update prototype and affected buffers/textures; invalidate visibility, LOD proxy and atlas dependencies as applicable | Do not compare old baked impostors as if they represented new foliage |
| Species density or biome placement | Rebuild affected manifests, geometry/transforms, WSC/contact and dependent passes | Not a same-placement shader A/B |
| Camera movement | Update view, culling, LOD, cascade/ground-field windows; prepare new chunks if needed | Do not reuse view-dependent textures across incompatible poses |
| Sun/time/weather | Recalculate affected lighting, atmosphere, wet/snow state, shadows, reflections/history | Same hour alone does not guarantee same sky preset or exposure |

Parameter uniform controls should be scoped to foliage classes/species. Current tree optical settings include constants embedded at graph construction; changing YAML alone does not make them live uniforms. Introduce a small typed registry with range checks and per-session overrides. The existing foliageLight uniforms are synchronized from sky each frame: overrides must be integrated with that synchronization, not direct writes that are overwritten on the next frame. Keep production defaults and existing bake behavior identical when the lab is inactive; do not add shader features/attributes solely for the lab without profiling. Prefer scalar/vector uniforms compatible with existing shader layouts, respecting WebGPU buffer limits. Record effective values after sync, not only requested values.

Shader edits need an explicit material dependency map, disposal/refcount handling and safe publication; no guarantee of hot replacement until demonstrated on both WebGPU and fallback paths. Reuse existing shader preparation queues where useful. Cold compilation and asset rebakes remain separately measured exceptions, not part of the warm-uniform latency target.

## 7. Repeatability and evidence

Freeze day/night, preset, sun direction, exposure, weather intensity, wind time/field, relevant per-material wind clocks, water phase and stochastic/temporal sample sequence where supported. Prefer a deterministic QA clock for stills over stopping the whole render loop. Ensure world wind textures and their CPU mirrors agree; merely pausing the day clock is insufficient. Snapshot and restore every override. Motion suite uses a recorded deterministic route/time progression instead of frozen wind. Reject unsupported freeze combinations or mark them exploratory only.

Before each capture, verify actual camera position and quaternion, FOV, resolution, biome, world and target identity, ready terrain/scenery/LOD, impostor validity, intended material settings, valid WSC field (where required), no failed queues/device errors, stable light and required shadow/history convergence. Use the engine's render-completion signal and fixed sample policy; do not replace these with a blind sleep. Recheck after capture. Record differences between requested and effective state, reason codes for rejection, source/asset/harness SHA, renderer/adapter/browser, cache generations, timings and screenshot SHA. Store rejected captures separately. New fast path can reuse readiness for unchanged dependencies; readiness of changed pipelines/passes must still be checked.

A/A calibration: repeat the same pose/variant at least three times in warm session and repeat on clean launches. Establish pixel/luminance/crop variation floor and tolerance from actual evidence; do not invent zero-pixel equality. Existing A/B tool verifies core camera fields and pose hash, but not all this state. Harden it to reject incompatible renderer/lighting/world/placement/temporal provenance. RGB delta and SSIM (if added) measure difference, not attractiveness. Include masked crown luminance percentiles, clipped dark/bright share, silhouette/coverage and color differences; report masks/crops and methodology. Keep human visual review primary.

## 8. Fast iteration UX and outputs (planned)

QA-only in-game panel or CLI session: choose world/biome/species/pose; jump/save pose; set live parameters; reset to baseline; capture named variant; queue explicit list/sweep; cancel. Retain baseline screenshot per compatible capture key. Show N-way contact sheet, full-resolution before/after slider, consistent crown crop and difference heatmap, with effective values and revision. Export winning YAML override as a candidate for review, never silently modify production settings.

Proposed commands (not implemented): qa:vegetation:lab --pose <id>; qa:vegetation:lab --sweep <yaml>; qa:vegetation:lab --suite smoke. Implement minimal one-process local workflow first; no remote daemon/network endpoint required. Validate sweep combinations, cap variant count, use safe unique IDs, never overwrite accepted evidence. Include timing breakdown and cache counters per variant. Store bulk artifacts under tmp/vegetation-lab/<run-id>/, commit only curated manifests/reports and representative reference images. Record baseline and candidate hashes and explicit decision (preferred, rejected, inconclusive).

## 9. Performance targets and measurement

Targets, not measured results: warm uniform feedback <=100 ms, screenshot <=1 s after capture-ready, ten uniform variants <=15 s excluding cold world prep. Measure on target native Windows hardware WebGPU. Report cold launch and first pose separately, warm pose revisit, same-pose parameter updates, shader pipeline replacement, geometry invalidation and capture/encoding. Record p50/p95 and individual outliers, GPU upload/compile counts and resident memory. At least three repeated warmed sweeps; distinguish rendering from PNG encoding, and report rejected runs. Use normal render loop and a bounded batch queue; capture only after required frame fence. Do not make screenshots fast by reducing render quality or hiding changed effects. Keep 60 FPS production gameplay gate and existing formal performance matrix separate. No timing claims until executed locally.

## 10. Implementation sequence and gates

- P0A (committed, not accepted): focused pose runner and two-way report. Add input validation, target/lighting/asset checks and regression tests; verify existing full/motion modes are not broken.
- P0B: curated YAML pose catalog, actual camera/target export, deterministic temporal controls, A/A evidence. Gate: exact pose and stable identity across frozen revisions, invalid states rejected.
- P0C: persistent warm session, typed uniform override registry, baseline restore and N-way sweeps. Gate: baseline -> variant -> baseline reproduces within A/A tolerance, no new allocations/compiles for uniform-only edits beyond expected startup, measure latency.
- P0D: dependency-based resource reuse, targeted pipeline invalidation, cache telemetry, memory bounds, device-loss/cancel cleanup. Gate: warm/cold equivalence, tests for each invalidation category, no stale output or leaked resource ownership. Prefer incremental existing ownership changes over new generalized caching.
- P1: baseline shading diagnostics (albedo, normal, canopy visibility, direct and indirect light, transmission, LOD), controlled scenes for every affected species.
- P2/P3: shared foliage response, species profiles and natural gradients. Existing owners: FoliageNodeMaterial.js, TreeFoliageSurface.js, foliageLight.js, AuthoredFoliageMaterial.js, StylizedTreeMaterials.js, BushRenderAssets.js, forest/foliagePalette.js and config/editor settings. Keep species differences, separate direct sun from indirect light, avoid duplicate occlusion. Re-bake impostors where bake inputs change.
- P4/P5: biome ecology and LOD consistency. Use config/biome-looks.yaml and existing ecology/LOD systems; coordinate with docs/plans/lod-transitions (do not bypass their phase gates). Distinguish intended placement changes from shader A/B.
- P6: full visual/LOD/weather suite, native WebGPU and supported fallback checks, gameplay performance, memory and static gates. No GitHub Actions.

Acceptance is not granted by a successful commit, single screenshot or diagnostic run. Before changing production shaders, establish at least the P0B baseline; use P0C for rapid parameter sweeps. Keep formal evidence immutable.

## 11. Required tests

Unit: schema validation, canonical hash ordering, cache key dependency changes, bounded LRU/refcounts, invalidation propagation, variant range checks, state restoration, report pairing, corrupt files, image shape mismatch, cancellation and device generation changes. Integration: one initialized session, multiple captures, unchanged scene identities; force a single material change and confirm affected passes only; change an occluder and prove shadow invalidation; change a bake input and reject stale impostors; move to another biome and back; floating-origin rebase; A/A repeatability; verify unknown species fails instead of substituting another tree. Hardware: run warm and cold modes, capture readiness, memory/compile counters, no errors, visual review across actual species. Run existing relevant local tests, lint, production build and required asset validation before acceptance.

## 12. Maintenance record

For each harness PR update: implemented status, changed paths, dependency/cache rules, reproducible CLI, schema migrations, local tests and results, measured timings and hardware, limitations and next action. Maintain explicit TODOs for unsupported state controls; do not claim deterministic wind, persistent caches, shader hot reload or performance targets until implemented and demonstrated. Current blockers: no native execution evidence for initial two commits; no full species catalog, animation freeze, persistent variant session or targeted shader recompilation yet. No production shading changes in P0A.


## 13. Initial warm-session implementation

The persistent sweep adds `npm run qa:vegetation:lab`, YAML settings at `config/qa/vegetation-sweep.yaml`, one-browser capture session and optional interactive stdin. It prepares one existing saved pose once, uses existing engine residency rather than duplicating meshes, applies synchronized multipliers to the already present transmission/shared fill/air reach uniforms, waits for actual rendered frame count and the WebGPU queue, and captures baseline, named variants and restored baseline. Shared fill and air reach also affect non-foliage consumers; these are scene-wide diagnostic controls. No new shader graph or extra vertex attributes are added. Reports and HTML are updated after each variant. Each run needs a new output directory.

Example after serving the current revision and generating a pose manifest with the existing tree-scene runner:

~~~sh
npm run qa:vegetation:lab -- --url http://localhost:5248 --poses tmp/veg-lab/poses.json --pose crown-mid --out tmp/veg-lab/sweep-01 --interactive
~~~

Foliage calibration keys (`foliageCalibrationParameters.js`: canopy grade exposure, curve and pigment, crown core grade, interior sun floor, leaf shadow transmittance) are also accepted as variant parameters, as absolute values in their own ranges; they are frame uniforms read by crowns, proxies, impostors and understory, so a variant still recompiles nothing. `--hour` reruns a sweep file at another hour. The A01–A11 foliage lighting experiments live in `config/qa/foliage-lighting-sweep.yaml` ([foliage lighting](../vegetation/foliage-lighting-2026-12-01.md)).

At the prompt enter `{"id":"try-two","parameters":{"transmission":1.4,"sharedFill":1.1}}` and press Enter; repeat with unique IDs; type quit to capture restored baseline and close. Omitted multipliers restore defaults. Existing camera and placement sets are checked across variants. Warm captures are exploratory only: wind/temporal history is not fully deterministic; world identity and exact rendered target/LOD verification, targeted material hot replacement, disk caching and measured resource budgets remain TODO. No claim that the latency target is reached. Native execution and A/A pixel calibration are required before shader acceptance.


## 14. Fixed biome sites and warm difference images

The warm lab also accepts `--site B05/C01` in place of `--poses ... --pose ...`. It reuses the existing [WSC camera catalog](../../qa/world-surface-context/pr-00/cameras.yaml), checks procedural seed and expected biome, and loads Ilondar for its fixed imported-world cameras. Dynamic discovery, fixture-only and settlement-relative cameras must first be resolved to saved poses. No new guessed coordinates are introduced.

~~~sh
npm run qa:vegetation:lab -- --url http://localhost:5248 --site B05/C01 --out tmp/veg-lab/taiga-01 --interactive
~~~

Each nonbaseline capture now produces an amplified RGB difference PNG, mean absolute RGB difference and changed-pixel fraction against baseline. The restored-baseline difference is reported separately as a first A/A diagnostic, not a deterministic acceptance gate. The warm lab remains exploratory until wind and temporal history are reproducible. Native hardware results are pending.

## 15. Capture identity hardening

Warm captures reject incomplete or nonfinite camera identity, changed sky/weather state, and mismatched normalized parameter overrides before and after capture. Effective uniform values must be finite. This is not proof of deterministic animation or GPU uniform synchronization. Native regression and A/A calibration remain required.

## 16. Fixed animation phase

The warm sweep accepts `animationSeconds` (default zero). It fixes tree, shared plant sway, meadow shader, water visual and world wind field clocks without freezing streaming or LOD timestamps. Wind field redraw becomes urgent when the fixed phase differs from the last draw; the live wind clock resumes after cleanup. Capture metadata checks the requested override. Temporal history, other animation consumers and actual GPU field convergence still require verification; captures remain exploratory. Native A/A and regression execution pending.

## 17. Warm A/A calibration

Each sweep captures three baseline images by default (`baselineRepeats`, range 3–10) before applying variants. The report records each repeat's RGB difference against the first baseline, independently of baseline restoration. These are exploratory measurements, not acceptance thresholds. Repeat on clean launches for cross-session calibration. The baseline-repeat prefix is reserved.

## 18. Temporal and shadow readiness

The warm session requests refresh of the active directional/cascade shadow owners once after pose preparation, waits for the configured render-frame fence and checks tracked shadow maps are allocated and no longer dirty. Uniform-only optical variants do not change caster geometry or alpha, so they retain normal shadow scheduling rather than forcing new maps for every image. Each variant applies its uniforms and invalidates the active post-processing history in the same browser operation, resetting TAA/SSR validity and jitter sequence without reallocating history targets. Before and after capture, reject changed render paths, topology, atmospheric quality, unexpected history resets, active reactive events, invalid enabled history or changed tracked shadow allocation. Report the reset generation and actual before/after render state. Direct rendering has no active post history. This checks readiness, not exact pixel determinism: Playwright canvas screenshots can occur on a later frame, adaptive effects and nontracked shadows can still vary, and native A/A evidence is required. The fixed frame budget remains configurable; do not lower quality to meet timing targets.

## 19. Expanded optical controls

A shared parameter schema is consumed by the runtime, sweep validation and capture validation. All 17 values are bounded multipliers (0–2), defaulting to 1; omitted controls reset to identity rather than inheriting the previous variant. Null restores the baseline. The 14 new controls are frame-group uniforms, not new material graphs per variant. The existing shared-light controls remain scene-wide. Crown-only indirect controls: crownFill, crownBounce, crownSkyFloor, crownBounceFloor and crownCoreTint (strength of the existing cool interior tint). Understory controls: understoryFill, understoryBounce, understoryNormalMap and understorySkyward (where the existing skyward/normal-map path applies). The surfaceOcclusion, surfaceNormalBlend, surfaceWrap, surfaceRim and surfaceTransmission controls apply to materials using configureTreeFoliageSurface; these may include shrubs and do not override species-specific constants or unsupported material paths. Occlusion and normal blend are clamped to physical interpolation bounds. These edits do not alter caster silhouettes, placement, or baked geometry; they reuse the normal shadow scheduling. The additional uniform expressions change the compiled graph once on upgrade, so default-image parity, shader limits, GPU cost and actual LOD coverage must be tested. No assertion of pixel-identical defaults or zero additional GPU cost is made.

Use the dedicated optical sweep (the original small smoke sweep stays unchanged):

~~~sh
npm run qa:vegetation:lab -- --site B05/C01 --sweep config/qa/vegetation-optics-sweep.yaml --out tmp/veg-lab/optics-01 --interactive
~~~

The gallery records effective uniform values and validates that each new uniform matches the requested multiplier before and after capture. These are exploratory alternatives, not production tuning decisions. TODO: verify real material coverage, per-species controls and native performance/visual acceptance before promoting any variant. The sweep includes baseline, ten alternatives and a restored baseline in one resident scene.

## 20. Persistent CPU candidate precomputation (first opt-in slice)

TreeManifestStore already owns a bounded resident final-placement cache; the terrain material bake cache owns its leases and byte budget. Do not duplicate them. The new optional lab cache persists only completed tree candidates **before** the TreeManifestFinalizer. On a hit, skip the deterministic scatter, habitat evaluation and spacing stage; still run the existing preparation/rock blocker checks, planted-tree evaluation, root fitting, final placement publication, geometry, LOD, WSC, lighting and GPU upload. Normal runs without the cache flag follow the original generation path.

Enable only against the existing frozen snapshot server and supported procedural world:

~~~sh
# Terminal 1: start an immutable server for the actual current revision.
node scripts/serve-world-visual-snapshot.mjs <current-main-sha> 5248
# Terminal 2: capture cold (use an empty dedicated cache directory).
npm run qa:vegetation:lab -- --url http://localhost:5248 --site B05/C01 --candidate-cache tmp/veg-lab/cache --out tmp/veg-lab/cache-cold
# Repeat with the SAME snapshot and cache directory; use a different report directory.
npm run qa:vegetation:lab -- --url http://localhost:5248 --site B05/C01 --candidate-cache tmp/veg-lab/cache --out tmp/veg-lab/cache-warm
~~~

Replace the placeholder revision with a real commit. Both sweeps accept the same optional cache configuration (defaults: 256 entries and 32 MiB on disk). The dedicated directory contains tree-candidates-v1.json; one namespace per file, replaced atomically after a successful stable-source run. Cache loading verifies the byte budget, schema and SHA-256 of the serialized payload; a missing, incompatible or corrupt file is a cold miss. The checksum detects accidental corruption, not hostile edits: use a trusted local cache directory. Use a separate directory for independent worlds or concurrent worktrees. An attach failure or unsupported world is reported and falls back to normal preparation. Browser memory is entry-count bounded, not a measured byte bound.

The namespace hashes schema, full frozen snapshot/source revision and the actual procedural world document (excluding save timestamp), objects, runtime config and species/habitat/path signatures. Per-entry keys include chunk coordinates, the engine's dependency signature and **exact** blocker positions and radii, not only its quantized change-detection digest. During the session, world/generator identity, revisions, forest edits and species/field signatures must remain unchanged; a change disables the disk cache for that session. Full manifest invalidation also detaches it. Entries must have valid owner, stable ID, prototype index, numeric geometry fields and lossless JSON data. Unsupported values (including nonfinite or negative zero) bypass persistence. Finalized root fitting is intentionally not persisted, and GPU handles are never serialized. The cache is conservative: shader-only source revisions currently invalidate it too. Imported maps, live development servers, cross-revision dependency reuse, and cache attachment before initial game startup are TODO, not supported guarantees.

The report's candidateCache object records disk load status, loaded entries, cache hit/miss/rejection/store/eviction counts and saved entry/byte counts. It may show no hits if the existing resident cache already supplied a chunk, signatures differ, the tree store was unavailable, or candidates cannot round-trip losslessly. The normal manifest-build counters still include finalization of a cache hit. Compare preparation.wallMs and actual candidateCache.stats.hits across cold and warm runs, and verify final placement identities and images using A/A calibration; do not claim a speedup until measured. Native tests must cover changes to terrain, forest edits, blockers and prototype metadata, warm/cold parity and any cache memory/serialization cost. GPU caches, WSC baking, terrain disk caching and targeted shader replacement remain pending.

## 21. Cross-revision candidate dependency policy (opt-in)

Strict whole-snapshot invalidation remains the default, including compatibility with existing strict cache files. To experiment with shader-only revisions, copy a sweep YAML and set:

~~~yaml
candidateCache:
  maxEntries: 256
  maxBytes: 33554432
  reuseShaderRevisions: true
~~~

Use the same dedicated candidate-cache directory for both revisions. The snapshot server publishes an additional environment digest covering Node version/platform/architecture and the live Vite configuration, YAML/content plugins, workspace config and package lock used by the server. Both snapshots must be served by the updated server. The opt-in namespace replaces the complete source SHA/digest with a policy-versioned SHA-256 over sorted manifest file paths and content hashes, plus the environment digest. Exactly three named shader modules have their content hashes replaced by a fixed marker: foliageLight.js, FoliageNodeMaterial.js and TreeFoliageSurface.js. All other recorded files, including ecology, generator, placement, configuration, asset and harness inputs, remain dependencies. Missing required paths, malformed manifests or missing environment provenance fall back to the existing strict namespace. File additions/removals also invalidate. The actual world/config identity and exact per-chunk blocker keys from section 20 remain mandatory.

The report now records dependency mode, key, excluded paths and any strict fallback reason. This is a conservative **experimental contract for optical shader edits only**, not an automatic semantic proof that arbitrary changes to excluded modules cannot alter placement indirectly. Do not use it for shader changes introducing new placement-affecting dependencies, mutation, asset generation or changes outside those modules. The existing frozen snapshot does not hash every live public file or installed dependency byte; use the same installed dependencies, unchanged external assets and local environment. Keep strict mode for formal acceptance unless a dependency review and cold/warm parity test establish compatibility. If any uncertainty exists, use a fresh cache directory and strict mode.

For verification, populate the cache on revision A using this setting, serve revision B changing only one named shader module, and capture with the same cache directory and sweep. Require the same candidate dependency key, actual disk hits, and matching final placement records against an uncached run of B. Then change a nonshader dependency (such as tree species configuration) and require a dependency miss. Compare actual preparation timings, not estimated speedups. GPU pipelines, shader hot replacement and broader persistent terrain/canopy caching are unchanged. Native parity and performance remain unverified.

## 22. Persistent CPU terrain material pages (opt-in)

The existing TerrainMaterialBakeRuntime/TerrainMaterialBakeCache remain the owners of material-page leases, generation checks, worker scheduling and GPU upload. The new lab-only adapter wraps the CPU bake on a resident-cache miss; no production run activates it. It persists the seven packed channels (macro tint, half-float terrain shape, material weights, wetness/shoreline, far colour, signed far normal, canopy/water) as lossless typed bytes. On a disk hit it reconstructs fresh typed arrays and returns the current descriptor to the normal lease installation path. It does not cache GPU textures, terrain geometry, collision, or WSC itself.

Enable with --terrain-cache against the same frozen snapshot and environment:

~~~sh
npm run qa:vegetation:lab -- --url http://localhost:5248 --site B05/C01 --candidate-cache tmp/veg-lab/cache --terrain-cache tmp/veg-lab/cache --out tmp/veg-lab/terrain-cold
npm run qa:vegetation:lab -- --url http://localhost:5248 --site B05/C01 --candidate-cache tmp/veg-lab/cache --terrain-cache tmp/veg-lab/cache --out tmp/veg-lab/terrain-warm
~~~

The terrain file (terrain-material-v1.json) is independent of tree-candidates-v1.json. Its default budget is 128 entries and 64 MiB encoded bytes, configurable under terrainBakeCache in the sweep YAML. The Node host owns an LRU map and verifies disk payload integrity using the existing atomic snapshot cache persistence helper. It exposes only get/put operations on SHA-256 keys to the main frame of the local QA page. Entries are published to disk only following a successful stable-source capture run. The file is trusted local data, not a signed artifact. A missing/invalid file, incompatible environment, unsupported runtime, invalid channel record or failed transport falls back to the regular baker. Use separate directories for unrelated concurrent sessions.

The namespace is strict whole-source plus environment (no optical shader exclusions for terrain yet). Each page key hashes a type-tagged, sorted serialization of the complete captured bake request: exact typed-array bytes, padded neighbour source, terrain heights, tile/surface masks, water halo, canopy pixels, configuration, descriptor revisions, recipe, scale, seed and material style. This avoids relying on revision numbers alone across processes. A changed source page or halo therefore misses independently; untouched requests can hit. Conservative descriptor revisions may cause additional harmless misses. The current snapshot does not guarantee complete provenance for arbitrary external assets or installed dependency bytes; keep those unchanged. Browser crypto requires a secure context (localhost is supported). The engine retains its normal stale-page policy, publication checks and resource lifetime. Do not infer a material page is fresh merely from a disk hit.

The report records attachment/load status, loaded entries, browser hit/miss/rejected/store/error counters, host encoded bytes, evictions and saved bytes. Hashing, encoding, bridge transfer and disk serialization may cost more than some small worker bakes, and initial startup pages may already have been prepared before attachment. Compare cold/warm preparation time, page byte equality and actual cache hits on the target GPU; measure overhead and memory before changing defaults. Native worker integration and regression execution remain pending. Next candidates are forest habitat and ground-contact/WSC field persistence; terrain geometry and shader graph replacement remain separate work.

## 23. Persistent worker placement and ecology pages (opt-in)

Reuse the complete PreparedPlacementStore worker result rather than maintaining a parallel habitat approximation. A hit supplies exact Float64 procedural heights, biome tile IDs, water/coast/path distance grids when configured, packed forest habitat samples (including suitability, slope, elevation, patch identity and coverage), and packed rock-cluster nodes. The existing store still owns the dependency-window scheduling, revision validation, sample lookup creation, generated terrain memo installation and resident eviction. No renderer resources, canopy texture or WSC texture are persisted here.

Enable --placement-cache with a frozen source snapshot and its environment digest. For example, append --placement-cache tmp/veg-lab/cache to the commands in section 22. The independent file prepared-placement-v1.json uses the same checksum and atomic persistence helper. Default budget: 128 entries / 64 MiB encoded bytes (placementCache in sweep YAML). Only the default procedural generator is enabled. Each request key hashes the generator metadata, chunk coordinates and size, complete worker sampling configuration, regional ecology and exact tile/height overrides in the existing dependency halo. The namespace is strict full source plus environment; changing source revisions invalidates the file. Unsupported worlds remain on the normal worker path.

The binary codec preserves the packed sample table's Float64 values (including Infinity for no water in range), presence bits, dictionary indices and coordinate arrays without JSON numeric conversion. Unsupported dictionary values bypass persistence. On hit, reconstruct fresh arrays, validate dimensions, identity, field coverage and sample table shape. Superseded async lookups do not schedule obsolete workers; the existing store also checks the token and local signature at publication. Misses and transport errors fall back to normal worker generation. Only a successful stable-source run publishes the host records to disk. Prepared pages that existed before lab attachment are not exported retroactively.

The report records placementCache attachment/load status, hits, misses, rejected records, stores, errors, host encoded bytes, evictions and disk bytes. The codec and transport add overhead on cold runs. Test with an empty cache, a second run on the same snapshot and a third run after a regional terrain edit. Compare final placement identities and exact decoded page contents with uncached worker results; verify changed halo inputs miss and unaffected requests hit. Measure actual wall time and memory on target hardware; no speedup is claimed until measured. Canopy/ground-contact texture persistence, imported maps, cross-revision worker-page reuse and targeted shader replacement remain TODO.

## 24. Persistent canopy visibility and WSC windows (experimental)

The optional --surface-cache directory contains independent visual-canopy-v1.json and visual-wsc-v1.json files. The strict frozen snapshot/environment namespace and existing atomic checksummed persistence are reused. Both stores are loaded through a QA-only browser init script before prototype creation. The production path without the flag retains its existing behavior.

Canopy persistence reuses the voxel density/ray-derived Float32 visibility grid, keyed by exact position/index attribute bytes and layout, part order, bounds, resolution and extinction. The ordinary interpolation, normal packing and GPU attribute upload still execute. WSC persistence reuses complete stable cold-build windows, keyed by exact config, coordinates, dimensions, base height, world noise and resident slot input arrays (terrain heights, tile IDs and colour, masks, forest floor and material-bake channels). Hits copy exact encoded geo/base/eco arrays and raw double heights into existing back buffers and publish via the existing finishBuild path. Incomplete/stale windows and windows already covered by the incremental rebuild cache are excluded from persistence. Existing per-texel recentre reuse remains preferred. No GPU handles are stored.

The cache uses exact canonical key strings rather than collision-prone short fingerprints because the consumers are synchronous. Keys count toward the bounded storage budget. This approach can be expensive for large input buffers and may be slower than a cold bake; it is opt-in pending actual measurements. Defaults: canopy 32 entries/32 MiB, WSC 8 entries/64 MiB (conservative encoded byte accounting). Unsupported config or attribute representations, malformed cache records and missing world noise fall back to normal computation. Use trusted local cache directories only. Source/asset/environment compatibility is still required, and the existing snapshot has incomplete coverage of external asset bytes.

Append --surface-cache tmp/veg-lab/cache to the cold/warm commands in sections 22–23. Inspect report.surfaceCache.caches for hit, miss, rejection, eviction, encoded budget and disk statistics. Verify byte-identical CPU outputs on hits, slot/geometry changes cause misses, incomplete windows are excluded, and cold/warm timing including key generation and startup transfer. Do not use the new stores by default or claim a speedup before native testing. Forest-floor habitat samples already persist in worker placement pages; final forest-floor textures are still generated normally. Targeted shader graph replacement and production foliage-profile selection require separate validation and implementation.

## 25. Render-frame capture mode (experimental)

Set captureMode: render-frame in a sweep YAML to request a canvas PNG on the exact render callback serial (the serial at parameter application plus framesPerVariant). The QA adapter invokes canvas.toBlob during that frame task after the main renderer call, records camera/placement/lighting/temporal state during the callback and waits for the GPU queue and PNG encoding. The host checks the requested frame serial, state, image dimensions and nontransparent pixels, then writes the PNG without overwriting. Missing, late, overlapping or timed-out captures reject. No fallback to a different frame is silently accepted.

The default remains compositor (Playwright canvas screenshot). Canvas snapshots on actual WebGPU hardware, color/alpha parity with the compositor, GPU wait behavior and A/A calibration must be tested before making render-frame the default. Exact render callback identity does not guarantee deterministic pixel output or identical TAA sample history across independent launches. Fully opaque but blank images require visual review. The screenshot may exclude compositor effects not part of the renderer canvas. Native acceptance is not implied by unit tests of the scheduling logic.

## 26. Exact prototype-species optical profiles

The existing foliageLighting.species broadleaf/conifer settings are family defaults. The new optional foliageLighting.bySpecies mapping overrides individual optical properties for the prototype's primary species ID after family settings. The mapping is validated, unknown properties are rejected, and the resolved material metadata excludes the mapping itself. Proxies already consume the near material's resolved settings; baked impostors carry the resolved surface metadata. Existing atlas signatures include this configuration, so changing profiles requires a rebake and validation. No production YAML values have been selected or changed.

Example experiment (not a recommended production value):

~~~yaml
stylizedSurface:
  trees:
    foliageLighting:
      bySpecies:
        conifer_narrow: {thickness: 0.85, transmission: 0.58}
        broadleaf_tall: {normalBlend: 0.76}
~~~

Use an isolated candidate config, keep the existing family/default entries, and rebuild the relevant impostor assets through the normal bake workflow. This operates per prototype, not per placement: a shared prototype uses its first configured species consistently, and per-biome instance tint/snow still uses the existing biome-looks pipeline. It does not introduce extra vertex attributes or change species selection. Run the existing optical sweep and species-focused near/proxy/impostor comparisons before selecting production values.

Targeted arbitrary TSL graph hot replacement is not implemented by this change. Materials carry shared nodes, graph-dependent clone and custom runtime metadata, shadow hooks and baked albedo; simply marking materials needsUpdate or disposing them is insufficient. Keep uniform sweeps warm and use a compatible frozen revision plus the persistent CPU caches for source changes until a safe material replacement transaction is available. Native rendering, regression execution and visual profile acceptance remain required.

## 27. Integrated calibration and biome matrix

The runtime and capture validator now distinguish optical multipliers from absolute foliage calibration. The requested override, configured baseline and effective absolute values must agree, including restoration to the configured (not necessarily factory) values. Variant IDs ending in -diff are reserved to prevent overwriting comparison images. Unknown and prototype-polluting calibration keys are rejected.

The matrix runner uses the existing fixed camera catalog, and sequentially starts one warm session per site/hour. Its default matrix covers six forest/vegetation biomes, morning/noon/sunset, plus one aerial crown view (19 sessions). The default A01-A11 sweep produces independent repeatability measurements and baseline restoration per session. This is a full review matrix, not the seconds-scale inner loop: use a single-site lab for quick iteration. All jobs require the same frozen source; errors fail the matrix (optional --continue-on-error records additional failures). The gallery and JSON aggregate link to every captured result, track the maximum baseline RGB deviation as an exploratory noise reference, and mark variant changes above that reference. Larger changes are not automatically better.

~~~sh
npm run qa:vegetation:matrix -- --url http://localhost:5248 --cache tmp/veg-lab/cache --out tmp/veg-lab/lighting-matrix
~~~

Use a smaller matrix YAML for rapid runs and the existing tree target pose manifests for individual species and LOD close-ups. Biome-specific appearance is already supported by canopy/understory tint and snow; arbitrary per-instance biome optical coefficients are not implemented. Tree attributes are packed to the WebGPU buffer limit, so changing the packing must be verified across all near, proxy, shadow and impostor paths before use. Final production calibration, shader graph replacement and performance acceptance remain open. Do not promote A11 or any other unreviewed variant.

## 28. Biome-specialist prototype optics

Existing assets.treeVariants entries can now specify an optional opticalProfile mapping. Resolution order is base settings, broadleaf/conifer family, exact primary species, then the asset profile. The same validated optical property set is used for both species and assets. For example, a variant already configured with tileIds: [9] and preferredTileIds: [9] can override thickness or transmission in opticalProfile. Leave the existing scene/material/species/scale fields in place. No production profiles are selected in this commit.

The existing registry's biome preference and fallback rules still apply: if no compatible prototype is available a restriction may be relaxed, so an asset profile is not a hard per-instance biome law. A shared asset retains the same optics in every biome where it appears. This design adds no per-instance attributes, avoids altering packed snow/width precision, and reuses existing near/proxy/impostor surface metadata. Changing an optical profile requires a new atlas bake; offline provenance now also includes the profile resolver and canopy cache/uniform dependencies. Existing atlas source provenance must be refreshed through the normal local bake/validation workflow, not by forging hashes. Native validation and review still required.

## 29. Restricted structural shader experiments

The QA-only graph transaction supports baseline, no-wrap, no-rim and no-wrap-rim. These modes remove the relevant optional TSL node inputs from unique resident foliage materials, request targeted material invalidation through Three.js needsUpdate, and preserve the exact original node references. They do not replace material instances, texture handles, shadow ownership or geometry. No new material copies are created. Streaming changes are reconciled before rendering, and captures reject a changed graph generation or affected-material count. Disposal restores the saved references without requesting a new pipeline. Baseline and cleanup restore the original graph. Normal gameplay does not activate the transaction.

~~~sh
npm run qa:vegetation:lab -- --url http://localhost:5248 --site B05/C01 --sweep config/qa/vegetation-graph-sweep.yaml --out tmp/veg-lab/graph
~~~

The graph sweep compares existing uniform-off experiments with structural lobe removal. Uniform controls apply to tree surfaces where those uniforms are wired; structural removal also affects resident authored foliage with the corresponding nodes, so this is not automatically an identical-image A/B. Examine material coverage before comparing performance. Frame timings include pipeline warmup and capture work; they are not GPU draw-cost measurements. Native verification must prove changed shader programs, correct restoration, no resource leaks, and no unwanted compilation in unrelated materials. Arbitrary edited TSL source hot swapping, nonresident prototypes, future material factories and atlas replacement are not implemented by this restricted transaction. For source edits, use the frozen-revision workflow and existing cache policy. Production graph and atlas changes need local regression, rebake and visual acceptance.

## 30. Offline image-region diagnostics

The new analyzer verifies every PNG against its recorded SHA-256 and requires a complete stable-source report with A/A repeats and restoration. It runs after capture, so its work does not inflate shader-iteration timing. With no region file it measures the full frame; use visually verified normalized rectangular regions for a crown, understory or specific leaf group.

~~~yaml
schemaVersion: 1
regions:
  - {id: crown, x: 0.2, y: 0.1, width: 0.3, height: 0.4}
~~~

These coordinates are an illustrative format only, not validated camera ROIs. Select regions from the actual baseline image, avoiding background/sky pixels and mixed LOD boundaries when measuring a specific crown. Use the same fixed regions for every variant.

~~~sh
npm run qa:vegetation:analyze -- --report tmp/veg-lab/graph/report.json --regions path/to/regions.yaml --out tmp/veg-lab/graph/analysis.json
~~~

Measurements include linearized display luminance and quantiles, sRGB saturation/chroma, shadow/highlight clipping, top/bottom luminance and their difference. Results report each metric's A/A noise and change from baseline. These are display-referred proxies, not intrinsic leaf pigment retention or untonemapped scene radiance. For attribution use the existing D01/D02 albedo diagnostics and D26/D27 foliage-normal/visibility views; compare with fixed masks and native visual review. Numeric differences are not quality rankings.

## 31. C2 production follow-up and corrected aggregation

Main adopted the user-approved C2 optical settings in 85da2fe: crown fill 0.88,
bounce 1.65 and leaf-shadow transmission 0.15. The A01–A11 and C1–C4 experiment
YAML files were authored for the old A00 constants; running them now would
multiply C2, not recreate their historical candidates. Use the frozen c7aa777d
snapshot for reproducing those experiments, or use the new C2 verification
sweep on a C2 snapshot to compare current production against the previous A00
appearance, and to isolate each adopted term.

~~~sh
npm run qa:vegetation:lab -- --url http://localhost:5248 --site B02/C01 --sweep config/qa/foliage-c2-verification.yaml --out tmp/veg-lab/c2-check
npm run qa:vegetation:matrix -- --url http://localhost:5248 --sweep config/qa/foliage-c2-verification.yaml --out tmp/veg-lab/c2-matrix
node scripts/summarize-foliage-matrix.mjs tmp/veg-lab/c2-matrix tmp/veg-lab/c2-summary.json
~~~

C2 is the baseline in this sweep. Negative changes for A00 are relative to C2,
not the original A00-relative uplift. This is a warm appearance comparison,
not a timed cross-commit performance comparison. The default matrix now has
22 sessions including the forest-edge location; the matrix now defaults to the C2 verification sweep, which uses natural
hour-driven light (preset: null). Select the historical sweep explicitly on
its matching frozen source.

The revised summary reads the matrix manifest rather than enumerating arbitrary
directories, verifies source/hour/biome and sweep identity, recomputes all region
analysis from SHA-verified captures, and writes schema version 2 with report,
ROI and matrix hashes, rows and aggregate values. P90 percentages now use P90
as denominator rather than P50; absolute and delta clipping are separate.
Near-zero denominators are excluded with explicit eligible counts. Do not
compare the new aggregates blindly to the earlier summary's numbers.
The original local captures must be reprocessed. C2 remains unchanged.
Timed A/B, native LOD transitions, building-shadow behaviour and conifer-specific
coverage remain pending, as does validation of the experimental caches and
structural shader modes.

Lab and matrix report writes use atomic replacement with bounded backoff for
transient file-sharing errors (EPERM, EBUSY, EACCES), including the Windows
report.json lock observed in the previous run. Persistent errors fail rather
than delete the last valid report. JSON report writing remains outside per-shot
capture timing. The retry behavior requires native verification.
