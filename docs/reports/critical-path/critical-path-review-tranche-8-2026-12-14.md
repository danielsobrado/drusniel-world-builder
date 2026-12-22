# Critical-path review, tranche 8 — 2026-12-14

Continuation of [tranche 7](critical-path-review-tranche-7-2026-12-14.md).
Baseline: `cf9ce493a412d94d1e7aa7c49f7ca79f3931db6b`.
Code candidate: `63533f83b2fbf3a60c510868eb7f12d5b173b2e8`.

## Particle camera and depth sorting

`a3deb57` reads position, right/up axes and negative normalized forward from
one parent-aware camera world-matrix refresh. The pinned r187 Camera and
Object3D getters perform world-matrix refreshes, so the former renderer path
called three matrix refresh methods; the new path calls one. The listener
query in VfxSystem is intentionally separate because camera shake occurs
between it and particle publication. No simulation, vertex shader, draw order,
blending or particle density change. Camera parenting is explicitly tested in
the new Three.js integration fixture.

The writer retains the original Float32 depth keys and stable TypedArray sort.
It skips sorting when the original order already has nonincreasing keys,
including empty/single-particle batches and equal-depth ties. Nonordered
batches retain the old sort. NaN comparisons fail the fast path for multi-row
batches. A stable comparator is allocated once per writer. Counters
particleWork.vfx.depthSortCalls and depthSortSkipped are cumulative observations
under the existing particleTelemetry flag. The added adjacent comparison has
a cost on unordered input; measure the hit rate and net CPU duration rather
than assuming a win.

## Screen coverage instrumentation

`5d0fccf` adds independent diagnostic flag `?particleCoverageTelemetry=1`.
It samples the packed live particle streams and camera view-projection matrix
once per update. It clips approximate XY bounding rectangles to the viewport,
using a sum-of-half-extents radius and conservative homogeneous division for
ordinary camera transforms. Eye-crossing envelopes count as one viewport.
The estimate assumes ordinary normalized camera basis vectors; it is not a
guaranteed bound for arbitrary sheared cameras or invalid shader inputs.
It ignores depth clipping, scene occlusion, atlas coverage, transparency,
MSAA, material complexity and rasterizer behavior. Do not use it to cull or
change density. Its CPU cost is opt-in and recorded separately.

Counters (all cumulative, use frame deltas):
- coverageSamples, coverageInputInstances
- screenRectViewportSum, billowRectViewportSum: summed estimated rectangle
  areas divided by viewport area; can exceed one due to overlap
- offscreenXYInstances: envelopes outside XY or behind the camera plane,
  not a renderer visibility census
- eyeCrossingInstances, invalidCoverageInstances, coverageCpuMs

At a fixed viewport, multiplying the sum by viewport pixel count gives an
estimated rectangle-pixel workload, not actual shaded fragments or measured
overdraw. Run coverage diagnostics separately from authoritative timings
or enable identically in both arms. No shader or rendering admission changes.

## Effect light selection

`63533f8` selects the brightest eligible slot in one scan, preserving original
stable first-slot ties. The default configuration uses no real scene lights;
one real light also needs no ranking. Multiple real lights retain stable
sorting. The persistent brightest record is updated without constructing a
temporary object. Light envelopes, intensity, color, range, pool eviction,
shader uniforms and real-light behavior are unchanged.

## Material binding review

TerrainSlotBindings deliberately uses per-object texture/UV and bake-state
callbacks; SharedWaterMaterials likewise selects chunk-specific textures,
phase origins and local time. Replacing these callbacks with frame-global
state would break per-object correctness unless ownership is proven. The
existing terrain binding micro-optimization history and
[performance audit](../performance/performance-audit-2026-10-15.md) justify measurement
before a rewrite. A shared production water clock binding is a potential
candidate (standalone fixtures can intentionally have distinct clocks), but
not implemented in this tranche. No terrain/water shader changes or ocean
candidate promotion.

## Evidence

- Five isolated writer tests passed using retrieved implementation, actual
  telemetry/counter modules and lightweight assertion harness; includes
  stable ties and all 4096 mixed-depth records versus a Float32 reference.
- One isolated camera matrix fixture passed using mock vectors/camera.
  The actual Three.js parented camera regression is added but unrun.
- Four isolated mathematical screen-coverage tests passed, including
  overlap, clipping, eye crossing, axial extent and invalid inputs.
- Three isolated light-selection tests passed with mock Three scene/light
  vectors and mock world-light publication; actual Three.js/TSL integration
  remains unrun.
- Total 13 isolated checks; three of those are pre-existing writer checks.
  No installed dependency suite, native WebGPU, timing, lint or build run.

## TODO: CPU integration

```sh
node --test test/particle-noise-work.test.js test/particle-camera-state.test.js test/particle-screen-coverage.test.js test/effect-light-pool-selection.test.js test/vfx-simulation.test.js test/particle-work-telemetry.test.js test/fire-effects-shaders.test.js test/world-frame-uniforms.test.js test/terrain-slot-bindings.test.js tests/sharedWaterMaterials.test.js
npm test
npm run lint
npm run build
```

## TODO: native acceptance

Follow [performance QA](../../guides/qa/perf-qa-2026-12-22.md), [environmental acceptance](../../queue/shared-gpu-environment-acceptance-todo-2026-12-19.md),
[environmental run queue](../../queue/shared-gpu-environment-run-queue-2026-12-18.md)
and [long-run queue](../../queue/long-run-queue-2026-12-22.md).
Require explicit PC availability approval, clean frozen SHA, native RTX 4080,
identical resolution/seed/clock/configuration, and no competing work.

- Compare baseline/candidate with matched spell recipes and fixed seeds:
  dense smoke/fire overlap, sparks, axial lightning, planar rings, large
  close billboards, camera rotation/parent movement, pause, rebase and
  empty-to-burst-to-empty transitions. Preserve stable sorting, HDR,
  additive/premultiplied blending, screenshots, counts and effect lifetimes.
- Compare particle writer sort/pack time and sort fast-path hit rate with
  particleTelemetry=1 in both arms. Also compare normal gameplay without
  telemetry; capture p95/p99/max and GPU timestamps separately.
- Separate coverage diagnostics using particleCoverageTelemetry=1. Compare
  estimated coverage against native GPU fragment/timing evidence where
  available; do not treat rectangles as rasterized pixels.
- Verify world and virtual light handoff on expiry, equal-power lights,
  no-real-light default and optional one/multiple real-light fixtures.
- Preserve earlier LOD Phase 0B, terrain array, scratch-buffer, VFX frame
  uniform, ocean and environmental hardware gates. No default experimental
  activation.

Next: measured material callback attribution, actual particle overdraw
reduction candidates (exact zero-coverage shader exit and conservative
visibility only after proof across all render passes), atmospheric lighting
and remaining critical-path streaming work. No new dependencies, graphical
quality changes or GitHub Actions.
