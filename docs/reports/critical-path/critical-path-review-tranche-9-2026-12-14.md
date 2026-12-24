# Critical-path review, tranche 9 — 2026-12-14

Continuation of [tranche 8](critical-path-review-tranche-8-2026-12-14.md).
Baseline: `ca2cad7a765abd9f57de4c6e2c8390efd593fc90`.
Code candidate: `59025c60d0a41379db2f05c7e573c64fe0d3c781`.

## Decal index range

`d1062f2` and `9bc8c1e` retain the existing decal geometry, slot uniforms,
pool cursor and index ordering. Candidate `?vfxDecalDrawRange=1` restricts
the single indexed draw to the inclusive first/last live slots. Inactive
interior holes remain degenerate; no compaction, reordering or extra draw.
Hidden/empty restores the original full range for compile-only preparation.
The default flag is off and the original draw range remains untouched.

Default pool: 32 slots, 12×12 quads per slot, 864 indices per slot,
27,648 indices for a full draw. One live slot offers 864 indices (96.875%
fewer indices per draw, not GPU timings or measured vertex shader invocations).
The candidate offers no savings when both extreme slots remain active.

With `?particleTelemetry=1`, cumulative counters `particleWork.decal.updates`,
`activeSlots`, `offeredIndices`, and `controlOfferedIndices` report the
update-side workload. They are not actual renderer draw calls or pass counts.
Counts are zero when the layer is hidden.

## Shared material reader attribution

`4293740` adds `?materialBindingTelemetry=1`. Disabled mode returns the
original callbacks without a timing wrapper. Enabled mode records calls and
elapsed reader CPU time in `materialBinding.<category>.calls` and `.cpuMs`,
including failed calls, without swallowing exceptions. Categories:
terrain.texture, terrain.uniform, terrain.pattern, terrain.bakeTexture,
terrain.bakeUniform, water.texture, water.uniform, water.pattern,
shared.texture (other perObjectTexture/bilinearLoad consumers).

The measurement is deliberately limited to the reader callback, not Three.js
binding creation, uniform uploads, backend submission, full material CPU time
or GPU execution. Pattern counts are reader invocations, not unique uniforms.
Per-call clocks and counter writes perturb the diagnostic workload. Collect
diagnostics separately from authoritative timings and use frame deltas.
No texture binding, per-object ownership, material clock, ocean candidate or
shader changes in this commit.

## Conditional atlas sampling

`59025c6` introduces independent opt-in `?vfxConditionalAtlas=1`.
The original two-sample blend remains default. Candidate samples tile A
unconditionally and samples tile B only when the original varying blend
fraction is nonzero. Explicit second-coordinate derivatives are computed
before branching; negative nonzero fractions near the existing tile rounding
boundary still take the original blend path. Same tile UVs, atlas texture,
LOD inputs, ramp, warp, alpha and lighting. No new sampler or draw call.
This is a candidate: shader generation and actual mip/edge behavior need
native verification. Do not equate theoretical skipped taps with GPU speed.

Under particleTelemetry, atlasIntegerTileInstances and
atlasFractionalTileInstances count packed instances after existing rejection.
They describe packed tile values, not actual per-fragment branch activity.
Check actual workload and GPU timings at matched coverage. Shader tests cover
atlas-only and atlas+lighting+noise combinations with explicit-gradient and
texture-count assertions.

## Evidence

- Three isolated reader tests passed with retrieved production PerfCounters.
- Two isolated decal tests passed with retrieved DecalLayer and actual math
  and telemetry helpers, mock geometry/material/scene. The first attempt
  lacked mock mesh userData; corrected mock and reran. No real Three.js draw.
- Six isolated writer tests passed with retrieved code, deterministic mock
  clock and lightweight assertions (five pre-existing checks, one new).
  Initial mock run lacked performance.now; reran with clock injected.
- Changed JS sources and shader test parsed after removing imports/exports;
  this is syntax-only, not module resolution, lint or shader compilation.
- Total 11 isolated checks; no full installed repository test suite, build,
  lint, actual Three.js shader construction, native GPU validation or timing.
- Focused environmental CPU preflight now includes 67 test files;
  its new list was checked against existing paths but not executed.

## TODO: CPU integration

```sh
node --test test/material-binding-telemetry.test.js test/decal-draw-range.test.js test/particle-noise-work.test.js test/fire-effects-shaders.test.js test/terrain-slot-bindings.test.js tests/sharedWaterMaterials.test.js
npm run qa:environment:cpu
npm test
npm run lint
npm run build
```

## TODO: native acceptance

Wait for explicit PC availability and follow
[performance QA](../../guides/qa/perf-qa-2026-12-22.md),
[environment acceptance](../../queue/shared-gpu-environment-acceptance-todo-2026-12-19.md),
[environment run queue](../../queue/shared-gpu-environment-run-queue-2026-12-18.md),
[ocean acceptance](../../queue/ocean-gpu-acceptance-todo-2026-12-20.md) and
[long-run queue](../../queue/long-run-queue-2026-12-24.md).
Use clean frozen SHA, native RTX 4080 reference adapter, identical viewport,
map, seed, clock, config, warmup and settle. Preserve failed evidence.

1. Decals: matched baseline/candidate ABBA for single, adjacent, sparse,
   wraparound, full and expired slots. Include overlapping translucent
   decals, ground reprojection/rebase, precompile, first cast and WebGL.
   Check exact offered index counts with particleTelemetry in separate
   diagnostic runs, actual native draw commands, images and frame tails.
2. Material diagnostics: separately sample dry dense terrain, coast,
   reflection and underwater views with materialBindingTelemetry enabled
   and disabled; verify counters have plausible nonzero workload,
   preserve per-slot texture identity, readiness and origin, and compare
   against existing CPU phase/submit attribution. Do not use instrumented
   runs as normal performance evidence or claim the reader's time is
   binding/upload time. Record measurements before ownership changes.
3. Atlas: matched spell VFX baseline, atlas-only, noise-only, shared-lighting
   and combined arms. Fixed-seed static sprites, fractional flipbooks,
   near-integer negative fractions, tile 63, minification, warped fire/smoke,
   near-camera overlap, additive and premultiplied blends. Verify actual
   compiled WGSL/GLSL and derivative placement, same atlas channels, image
   parity across main/auxiliary passes and native GPU timings. Reject on
   visual mismatch or slower frame tails, even if estimated taps fall.
4. Keep all earlier gates open until their own native evidence passes.
   Do not promote either candidate by default. No GitHub Actions.

Next: actual native callback measurements before any terrain/water binding
rewrite; exact-zero coverage lighting early-out feasibility (respect
derivatives and blending); atmospheric and remaining streaming critical path.
