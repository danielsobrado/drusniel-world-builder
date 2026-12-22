# Critical-path review, tranche 7 — 2026-12-14

Continuation of [tranche 6](critical-path-review-tranche-6-2026-12-14.md).
Baseline: `2627067c9385cbc0a84e947c53d8c82e8463141c`.
Code candidate: `0aa8f239c71ef269a4fb9ee67fe38c3d5c9c0308`.

## LOD cache correctness

`08d7187` adds camera identity, projection type, orthographic extent (or
perspective FOV), zoom and nonnegative cache age to the existing LOD plan cache.
Tree, bush and rock callers supply their actual camera. Normal movement still
uses the existing fade sampling cadence and existing focus/revision keys.
No threshold, fade duration, physical radius or transition algorithm changes.
Clock rewind invalidates the plan cache, not the underlying legacy transition
clock; continuous reversal/retarget semantics remain pending.

The [LOD phase 1 programme](../../plans/lod-transitions/01-transition-state-correctness-2026-12-19.md)
is blocked by Phase 0B. This small cache correction is not phase 1 completion
or permission to enable a continuous transition candidate.

## Impostor culling

`9e02931` shares one exact frustum between CPU sphere culling and GPU plane
packing for a given prepared camera. Where both consumers are used, two
frustum extractions become one. It also compares the 24 packed Float32 plane
values with the existing CPU-owned plane buffer before writing. Equal planes
leave queued ranges and attribute version intact; changed planes and explicit
surface recovery request a full upload. The cull itself still executes when
records, origin or visibility state require it. Each avoided full update is
96 logical bytes, not a measured physical transfer reduction. No visibility,
bounds or billboard quality changes.

## Shared VFX frame inputs

`0aa8f23` moves sun direction/colour, hemisphere sky/ground, emission scale,
animation time and the two effect-light arrays to the existing FrameUniforms
helper. Camera position/right/up remain in their original object group.
These values are populated by the VFX update outside the draw loop and shared
by particle, decal and water-blob materials. Array ownership is unchanged.
The pinned r187 [UniformArrayNode source](https://github.com/mrdoob/three.js/blob/r187/src/nodes/accessors/UniformArrayNode.js)
still packs arrays per render; frame grouping is not a claim that packing has
been eliminated. Verify group binding correctness on WebGPU and WebGL, including
multiple passes, precompile, camera changes and more than one live VFX system.

## Evidence

- Three isolated cache tests passed (normal cadence, orthographic extent and
  camera replacement, rewound clock and key change).
- Two isolated plane publication tests passed using the actual upload range
  helper, counters and lightweight attribute fixtures. They check no mutation
  of pending ranges/version, changed data and explicit recovery.
- One isolated VFX grouping contract check passed using the actual frame
  helper and mock TSL nodes/vectors: eight frame-group and three object-group
  inputs, unchanged array aliases. The real Three.js test is added but unrun.
- Real Three.js CPU/GPU frustum parity test added, unrun here. The exact
  runtime files were retrieved at the committed candidate to inspect integration.
- No full installed repository test suite, lint, build, native GPU validation
  or timing run performed. Six isolated checks are not six native tests.

## TODO: CPU integration

```sh
node --test test/cached-lod-plan.test.js test/impostor-plane-publication.test.js test/world-frame-uniforms.test.js test/stylized-lod-upload-stability.test.js test/location-gpu-impostor-residency.test.js tests/projectedLod.test.js tests/chunkLodPlanGolden.test.js tests/treeLodCameraDistance.test.js tests/stylizedLodReadiness.test.js test/fire-effects-shaders.test.js test/geology-wildlife-vfx-audit-regressions.test.js
npm test
npm run lint
npm run build
```

## TODO: native acceptance

Follow the [performance QA guide](../../guides/qa/perf-qa-2026-12-22.md), [long-run queue](../../queue/long-run-queue-2026-12-23.md)
and [environmental acceptance TODO](../../queue/shared-gpu-environment-acceptance-todo-2026-12-19.md).
Wait for explicit PC availability approval and verify the clean frozen SHA,
quiet native RTX 4080, identical resolution, seed, weather and driver.
Compare baseline vs candidate in alternating runs using the existing movement,
vegetation LOD, environment and spell VFX harnesses.

- Dense forest and mixed vegetation: inspect main/auxiliary/reflection coverage
  and GPU/CPU impostor parity under camera rotation, projection switch, rebase,
  record-only publication and surface regeneration. Check cull/draw counts,
  treeImpostorAttributeBytesUploaded, hitch tails and readiness.
- Spell VFX: compare warm and first-use particle/decal/blob draws; stable
  lighting, animated effect-light positions/colours and fixed-camera vs moving
  camera, reflections, precompile and renderer recovery. Compare CPU submit,
  GPU duration and image parity on WebGPU and WebGL. Reject missing or stale
  uniforms and any material compilation errors.
- Preserve earlier queued native terrain/staging/LOD/environmental gates;
  do not infer acceptance by association. No graphical setting or experimental
  flag was changed, no dependency added, no GitHub Actions used.

## Next work

Profile active per-object terrain/water binding callbacks before changing their
ownership; a previous terrain binding micro-optimization regressed native
performance. Continue particle overdraw and material update audits, and finish
Phase 0B acceptance before the larger continuous LOD transition programme.
