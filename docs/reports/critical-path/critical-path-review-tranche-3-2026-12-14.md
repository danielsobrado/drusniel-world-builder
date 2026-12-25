# Critical-path review, tranche 3 — 2026-12-14

Continuation of [tranche 2](critical-path-review-tranche-2-2026-12-14.md).

Baseline: `5b1b7313ac0ea1ee08b0cc6f1cb26f2a454cf5d6`.
Code and test candidate: `8a6f0382975b2317f360a8a1ac4babeaa389604e`.

## Shipped changes

- **Terrain profiles:** near-terrain feature scans (water coverage, grass masks, arid/glacier membership) are cached by slot page, revision and config identity. Every page commit explicitly invalidates the cache, including same-object edits. The far/medium/near choice and regional shader features remain unchanged; settings are treated as immutable resolved configuration as before.
- **Surface-mask fallback:** row copies and clamped edge copies replace per-texel typed-array subarray creation. Same padded dimensions, texels and filtering.
- **Upload admission:** use actual slot texture buffer sizes for page upload admission and telemetry. Padded mask bytes previously went uncounted. Bytes are logical payload size, not actual GPU driver transfer timing.
- **Terrain queue:** refresh priority even when only one commit is pending, because a later enqueue otherwise competes against a stale score.
- **Shadows:** a streamed caster requests an active cached shadow pass during preparation. Existing cleanup invalidates the empty pass before visible rendering. Non-casters do not request the extra pass. This may add preparation cost and must be checked on native hardware.
- **Reflections:** nested scenery under existing preparation roots is eligible for cube preparation; isolation-tagged cube exclusions are respected when deciding if a batch needs preparation. Use a separate reusable scratch with the shared registry's shadow owners; restore shared shadow state in reverse order. No reflection resolution, interval, or isolation default change.
- **Async pipeline lifetime:** hold material references through actual pipeline promise settlement even when publication cancels. Protect those references from regional material retirement. Waiting jobs conservatively fail preparation if any overlapping tracked dependency rejects, since Three does not expose exact shared-pipeline dependency attribution. Existing explicit material bypass is preserved; failed jobs are never reported as successfully prepared. A driver-internal error not surfaced as a rejected promise still needs separate investigation.
- **Diagnostic terrain batching census:** existing `--vegetation-census` records last untimed frame's main-camera terrain submissions, excludes preparation-only draws, separates targets/material identities and compatible shared geometry/attributes/state. Report includes unique slots, submitted draws, theoretical grouped count and ungroupable draws. Repeated submissions do not increase the estimated savings. This is a feasibility ceiling, not a measured batching result or exact render-context partition.

No production batching path, GPU feature promotion, graphical quality setting, dependency or GitHub Actions change.

## Deterministic evidence

| Workload | Baseline | Candidate |
| --- | ---: | ---: |
| 64 x 64 dry terrain, unchanged over 60 profile selections: biome tile visits | 245,760 | 4,096 |
| 64 x 64 mask, padded to 66 x 66: source subarray calls | 4,356 | 66 |

Both comparisons ran the fetched baseline and candidate source in an isolated JavaScript harness. The padded mask was byte-identical. These are counts of operations, not wall-clock times or FPS improvements. Classification parity was also checked for 100 deterministic wet/dry/mixed pages; tests cover edits, replacement, configuration change and missing water-field data.

28 distinct focused checks passed in the same kind of isolated harness: 15 new committed regressions, 13 previously existing checks (including five shader/warmup tests from tranche 2). The deliberately rejected pipeline cases emitted expected warnings. No browser, native GPU, repository-wide Node test, lint, or production build was run here.

## TODO: CPU integration

```sh
node --test test/critical-path-terrain-regressions.test.js test/critical-path-shadow-reflection-regressions.test.js test/critical-path-draw-preparation-regressions.test.js test/terrain-batch-census.test.js test/terrain-commit-queue-boundary.test.js test/regional-optimization.test.js test/terrain-tier-materials.test.js test/reflection-shadow-registry.test.js tests/pipelinePrecacheDiagnostics.test.js
npm run lint
npm test
npm run build
```

## Terrain instancing feasibility and implementation gate

The [December 2 review](critical-path-performance-review-2026-12-02.md) measured 18.4 terrain main-pass draws at 1.58 ms average attributed CPU submission on its grassland route. The [November r187 inventory](../../qa/three-r187/p04-batching-inventory-2026-11-26.md) found no proven batching win on its settlement route. Generic BatchedMesh is not automatically one native WebGPU draw. Do not promote generic merging or reduce culling precision on that evidence.

1. **Measure first.** Run the existing QA harness on matched native WebGPU grassland, dense forest, dry mountain, wet shoreline and settlement routes with `--vegetation-census`. Inspect `vegetationCensus.terrainBatching` (last untimed frame only), main draw submission and per-pass GPU timings. Use the existing snapshot server and route parameters from the December 2 review. If the upper bound is too low, leave the renderer alone.
2. **Verify the pinned backend.** Prototype layer-addressed height, tile, padded surface-mask and forest-floor texture arrays; preserve exact formats, filtering, sRGB versus linear interpretation and height precision. Check Three r187 WebGPU support for individual texture-array layer uploads rather than assuming a dirty layer avoids full-array uploads. Measure bytes and initialization; include optional material-bake textures and per-layer ready/stale/blend/provisional state. If layer updates or the binding limit fail, stop the candidate rather than hiding excessive uploads.
3. **Prototype an opt-in tier.** Start with a simple far or medium material profile, one immutable shared indexed plane, instance slot/layer identity and camera-relative transforms. Preserve canonical chunk centre and phase-wrapped coast/transition origins; floating-origin rebases cannot change terrain coordinates or texture addresses. Do not add a per-instance uniform lookup that defeats batching. Preserve each slot's displaced bounds and the exact existing visibility set with a per-pass compact instance list. Never make a global batch always visible; preserve terrain depth, normals, shadow receiver behavior and reflection parity.
4. **Preserve lifecycle.** Layer ownership belongs to the existing slot, with token/generation validation, upload budgeting and last-valid visual retention. Do not expose a layer before its page is committed and shader preparation is ready. Keep the existing per-slot meshes available until an atomic candidate handoff, with no overlapping or missing ground. Collision/height sampling and Azgaar IDs remain unchanged. Preserve baked-state invalidation, authored edits, worker cache eviction, camera cuts and WebGL fallback.
5. **Expand only after acceptance.** Include near regional profiles, water/shore features, per-slot bake state and reflection/shadow paths only after the simple tier passes. Keep any new YAML switch off by default. Never use blanket startup shader compilation.

## TODO: native acceptance

Use [performance QA](../../guides/qa/perf-qa-2026-12-22.md), [pipeline precache](../../guides/rendering/pipeline-precache-2026-12-25.md), [long-run queue](../../queue/long-run-queue-2026-12-25.md) and the existing environmental GPU and ocean acceptance queues. No headed or timed captures until the PC is explicitly available.

- Compare pinned baseline/candidate A/B/A/B on identical native WebGPU adapter, resolution, quality, map/seed, camera path and settle. Include player entry, camera cuts, rapid chunk crossing, biome transition, edited terrain, near-water approach and cold/warm revisit.
- Require stable collision and visible terrain; compare p95/p99/max, hitch distribution, main submission CPU, GPU time, frame deferred work and upload counts. Compare screenshot parity and recovery.
- Measure shadow preparation cost and verify `renderPipelinesSyncGameplay`, especially shadow and reflection pass families, before/after. Verify no persistent empty shadows, no new hidden-light contribution, no layer exclusions in default mode, no leaked materials and no failed draw/pipeline counters.
- Compare terrain batch ceiling with actual candidate draw reduction only if implemented and accepted. Follow the historical 15% submission p95 gate where relevant, without claiming FPS from operation counts.
- Do not enable experimental GPU features or lower quality to satisfy timing.

Next: validate terrain layer-array partial upload feasibility, inspect actual terrain material object-update costs, then target shadow/reflection budget overruns and vegetation/particle workload using recorded evidence.
