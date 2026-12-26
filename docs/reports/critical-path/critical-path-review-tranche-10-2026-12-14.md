# Critical-path review, tranche 10 — 2026-12-14

Continuation of [tranche 9](critical-path-review-tranche-9-2026-12-14.md).
Baseline: `fb9cd84ad2c9e4587cad8965e37f07598256d09e`.
Code candidate: `80f1faad584b682ba147beb3a6b5a87cac547e41`.

## VFX compile lifecycle

`da7385c` removes the temporary live visibility/instance-count edits from
the procedural VFX precompiler. The old async restore could hide a particle
draw or overwrite visibility updated by gameplay before compilation settled.
A compile-only scene now owns three independent cloned geometries and shares
the real materials, with one dummy instance for particles. It does not publish
dummy geometry to the live scene. Same renderer/camera/backend/device
requests coalesce while pending; incompatible concurrent requests return
false and can be retried after settlement. No permanent ready cache is added.

Disposal removes live meshes immediately, stops effects and lights, and
defers geometry/material/atlas retirement until the active compile settles.
Temporary proxy geometries are disposed after compile success or failure.
`80f1faa` checks a known backend/device before dispatch and after completion,
and rejects lost or replaced devices. This is a lifecycle correction, not
evidence that cloned proxies warm every required render pipeline. Cloning
allocates temporary CPU geometry and may incur extra GPU allocation during
compilation; measure startup/first cast and cache retention. The other
legacy elemental spell precompiler is separate and unchanged.

## Reflected particle light contribution

`62d1fa6` adds independent opt-in `?vfxConditionalLighting=1`.
Skip the reflected-light calculations when the packed lighting weight or
coverage alpha is exactly zero. For finite valid inputs the reflected
contribution then multiplies by zero in the original path. Normal, density
and coverage are materialized before nonuniform control flow. Emission,
ramp, opacity, additive blending, depth test/write and instance ordering
are unchanged. No discard, alpha threshold or density reduction was added.
This is not a full fragment early-out: atlas, noise, normal and emission
work remain. Check generated derivative placement and branch overhead.

`80f1faa` records cumulative unlitInstances and litInstances using the
packed flags under particleTelemetry=1. These count packed instances,
not shaded fragments or measured skipped light computations.

## Cloud shadow zero contribution

`7e7ac4b` adds independent opt-in `?cloudShadowZeroWork=1` to the existing
cloud attenuation hook. When the shared sun band or cloud shadow strength
is exactly zero, the factor is one and the candidate avoids cloud-domain
warping, two-octave procedural noise (or its existing cached equivalent)
and edge coverage math. Nonzero values use the same path and constants.
The condition is uniform across a draw; no material rebuild at sunrise,
sunset or the cloud-band edges. Existing static disable and cache options
remain independent. Cloud appearance, ambient and real shadow maps are
not changed. No claim of measured GPU savings, and the cache owner/pass
can still run independently.

## Terrain priority maintenance

`9f4f555` repairs a batch of changed terrain commit priorities with one
bottom-up indexed heap rebuild rather than one indexed repair per change.
No changes use no repair; one change uses the original indexed repair.
Batch scoring plus repair is O(n) for a dense reprioritization instead of
O(n + k log n) for k changed entries. For sparse changes beyond one, the
full rebuild can cost more; measure normal queue sizes and changed counts.
Stable sequence ties, indexed replacement, current-token checks, upload
budget and commit order are retained. The finally path restores heap
ordering even when a scorer fails partway through; the exception propagates.

The worker-client bulk reprioritization previously skipped queues of
length one. That pending job could retain an obsolete priority across
a direction change and incorrectly compete with a subsequent request.
Re-score nonempty queues, retaining the existing worker heap and pump
policy. No new scheduler or terrain generation change.

## Evidence

- Five isolated asynchronous precompiler checks passed using retrieved
  production coordinator and mock scenes/proxies/renderer; includes device
  replacement before dispatch and during compilation, coalescing, failure,
  close before dispatch and deferred retirement.
- Seven isolated particle writer checks passed using retrieved production
  writer and telemetry with deterministic mock clock (six prior checks,
  one new lighting workload case).
- Four isolated cloud tests passed with retrieved CPU functions and mock
  Three/TSL nodes (three pre-existing, one new flag and sun-band check).
- Four isolated terrain/worker queue checks passed using actual retrieved
  heap, queue and worker reprioritization method, including a 4096-job burst,
  stable ties, replacement, failure repair and a single queued request.
- Total 20 isolated checks, not a full native or Node suite. New real Three
  proxy-geometry integration test and updated shader generation fixtures
  were added but not executed here. No full npm test, lint, build, shader
  compilation, native rendering or performance measurement.
- Focused environmental preflight now lists 74 test files; it was
  not executed. No new dependency or GitHub Actions.

## TODO: CPU integration

```sh
node --test test/vfx-precompiler.test.js test/vfx-precompile-three.test.js test/particle-noise-work.test.js test/fire-effects-shaders.test.js test/cloud-shadow.test.js test/shader-node-build.test.js test/terrain-commit-batch-priority.test.js test/world-chunk-single-priority.test.js test/worker-priority-queue.test.js tests/streamingSchedulerGaps.test.js
npm run qa:environment:cpu
npm test
npm run lint
npm run build
```

## TODO: native acceptance

Wait for explicit PC availability and follow
[performance QA](../../guides/qa/perf-qa-2026-12-22.md),
[environment acceptance](../../queue/shared-gpu-environment-acceptance-todo-2026-12-25.md),
[environment run queue](../../queue/shared-gpu-environment-run-queue-2026-12-18.md),
and [long-run queue](../../queue/long-run-queue-2026-12-26.md). Use a clean frozen SHA,
native RTX 4080 reference adapter, matching viewport, map, seed, clock,
driver, config, warmup and settle. Preserve failed evidence.

1. Precompile: compare cold boot, first cast, repeat casts, active effects
   during async compilation, cancellation/world swap, device recovery,
   WebGL and native WebGPU. Verify no dummy live draws, unchanged particle
   count/visibility, no premature disposal or persistent proxy GPU buffers,
   no compile validation errors. Measure transient memory, compile duration,
   pipeline cache retention and actual synchronous first-use misses. A
   resolved compileAsync is not proof of pipeline readiness. Do not mark
   first-cast gate passed if clone layout fails to warm the real draw.
2. Particle lighting: baseline, isolated flag, shared-lighting combined,
   and all noise/atlas/lighting arms. Use matched dense fire/smoke,
   emissive unlit sparks, zero and tiny positive coverage, mixed sprites,
   HDR bloom, depth and all active passes. Inspect WGSL and GLSL for actual
   branch, derivatives before divergent flow, no extra discard and texture
   budget; compare image parity and native GPU timings at matched coverage.
3. Cloud shadows: fixed clear/night, near horizon, high sun above band,
   active overcast, gradual band entry/exit, forced zero strength, rebase
   and large canonical positions. Compare with cached-noise off/on, same
   terrain/meadow/foliage/reflections and real shadows. Confirm identical
   active-cloud image and no extra runtime compile at a band crossing.
   Measure GPU timestamps and frame tails separately for zero and nonzero
   attenuation. Do not treat skipped source expressions as measured cycles.
4. Streaming: matched chunk-cross, sprint, reversal, teleport,
   edited-world, settlement-approach and post-stop recovery. Verify worker
   priority, cancellation and token parity, queue ages, readiness, upload
   budgets, p95/p99/max and actual priority-update CPU duration. Test small
   and large queues and sparse/dense changed priorities; retain old repair
   strategy if native frame pacing worsens.
5. Keep all earlier LOD, terrain-array, ocean, environment, material and
   particle gates open until their own native evidence passes. The two
   new shader candidates remain off by default.

Next: streaming queue and publication measurements, particle vertex
orientation specialization, shared render pipeline first-use attribution,
and exact dirty-span VFX uploads if ownership and pending-range safety
can be demonstrated. Preserve visual fidelity and existing readiness gates.

Continued in [tranche 11](critical-path-review-tranche-11-2026-12-14.md).
