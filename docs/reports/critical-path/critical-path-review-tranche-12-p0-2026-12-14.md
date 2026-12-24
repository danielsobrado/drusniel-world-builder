# Critical-path review, tranche 12 — P0 implementation — 2026-12-14

Continuation of [tranche 11](critical-path-review-tranche-11-2026-12-14.md).
Baseline: `62fa66f13f91aa7661d1682e0826af26737d0faa`.
Code candidate: `897c4244ffa0e09cef0979cad44d74e96f72e8a0`.

## P0 status

| P0 development area | Code | Native acceptance |
| --- | --- | --- |
| Particle vertex orientation specialization | Implemented | Pending |
| Settlement animation and materials | Implemented | Pending |
| Shared atmospheric calculations | Implemented | Pending |
| GPU allocation and resource lifecycle | Implemented, targeted review | Pending |

All four scoped development areas have code and regression coverage. This is
not a claim that every repository P0 gate or every remaining hitch is resolved.
No new quality reductions, dependencies or GitHub Actions. Experimental paths
remain disabled by default; deterministic ownership and cancellation fixes
apply to the control as well.

## Particle orientation

`4391734`: extract the original camera/axis/plane basis and add a single
vertex-side conditional within the existing sorted instanced draw.
Flag: `vfxConditionalOrientation=1`. No new buffers, instance sorting,
material passes or fragment formulas. Orient 0 uses camera axes, 1 uses the
axis side and original axial extent, and 2 or 3 uses the planar basis.
Isolated numerical evaluation of the actual node expression source with
a scalar/vector TSL mock matched baseline on 36 finite, nondegenerate
orientation/axis/rotation combinations, including the near-pole reference
switch. Source-level normalization calls: baseline 4, camera 0, axial 3,
planar 2; axial also avoids 2 trig calls. These counts are not generated
GPU instruction counts. Driver optimization, divergence, matrix temporary
lowering and cache behavior may eliminate any gain or cause a regression.
The real shader generation fixtures include orientation alone and all
fragment/vertex candidates together, not run here. Verify degenerate axes,
near-camera alignment, normals and mixed additive/alpha order natively.

## Settlement animation and materials

`87feb56` and `8ff568e`: weakly keyed derived clip cache per immutable
ResidentAssets template, opt-in `residentSharedClips=1`. Calibrated
locomotion and synthesized idle data can be shared across identical fresh
rig clones; each resident retains its own mixer, actions, fade and movement.
The idle generator samples 24 poses; sharing avoids repeating those samples
for each resident using the same template with no authored idle. Cache
misses and failed derivation retain the previous behavior. Different asset
template identities never alias. Far animation clock callbacks are created
once per entry rather than on every update. Existing animation LOD policy
does not change. Real Three clip-track equivalence and independent mixer
fixture added, pending execution; do not assume all authored rigs bind
identically until native tests pass.

`0bff66d`: index canonical material ownership by owner to visit only
that owner's claimed signatures during release, avoiding the full
material map traversal. Duplicate adoption of an identical canonical
object no longer disposes that live object. Existing signature and
material shading rules are unchanged. This does not re-audit the
semantic equivalence of arbitrary custom node graphs; the existing
canon is for workshop materials before settlement decoration.

## Shared atmospheric calculations

`fa42562` and `8ff568e`: `sharedCloudMotion=1` publishes drift,
secondary drift, phase and secondary phase once per sky update in a
shared frame vec4 uniform. The sky color, cloud transmission and terrain
cloud attenuation sample the same phase. Compute with explicit
Math.fround rounding of each float32 arithmetic stage, using the active
sky configuration's cloud speed. This assumes the existing single
active sky owner and matching cloud configuration; it is not a new
multi-world atmosphere owner. The control does not calculate the new
phase each frame. Direction, canonical wrap, warping, noise, coverage,
strength, cache policy and color remain unchanged. The cache's existing
double-precision CPU focus reference is unchanged. Check actual native
rounding, long elapsed time, backend compiler lowering and motion parity
at wrap boundaries before promotion.

## GPU allocation and lifecycle

`2054d8a`, `b69a47e`, `c5982f0` and `8ff568e`:

- Settlement surface bakes keep serial ownership, with identity-based
  cancellation checkpoints before work, after asynchronous preparation
  and compilation, between stages and before publishing results. Releasing
  the final lease invalidates only that generation; reacquisition of the
  same set cannot revive it. The active compile must settle; no unsafe
  cancellation or concurrent reuse of its targets is attempted.
- Avoid allocating staging targets until procedural preparation succeeds,
  and allocate ping-pong targets only for the staged path. ResourceScope
  owns temporary geometry, materials and targets even on partial failure.
  Resolve materials retire in finally; a failed texture copy retires the
  new texture. Render target and MRT restoration runs on binding or draw
  exceptions. No unused default quad material. Photographed fallback and
  requested visual resolution remain unchanged. A released site's expected
  cancellation is not logged as a new site failure.
- VFX proxy cleanup attempts all disposals even if one listener throws.
  Resident asset loads after disposal reject, obsolete preprocessing
  avoids stage generation and mid-stage disposal no longer destroys the
  source scene twice.
- Opt-in `vfxCompactCompileProxy=1` creates a private one-instance
  geometry for the exact known five-stream particle layout, preserving
  vertex formats, usage, index and ordinary attributes. Other geometries
  and unexpected layouts use the original full clone. At the default
  12288 capacity, temporary packed instance arrays decrease from
  983040 bytes to 80 bytes (excluding static attributes, object overhead
  and driver allocation). This is an allocation estimate, not GPU memory
  telemetry; verify actual pipeline warmup equivalence and backend cache
  retention. The real live geometry and material ownership remain intact.

## Evidence

32 distinct isolated regression test bodies passed on retrieved production
source with lightweight test/assert, URL, Three/TSL, clock and resource
mocks where necessary:

- 3 resident clip cache, 5 prior animation-clock regressions, 2 resident
  asset lifecycle (retrieved stage resolution and scene disposal, mocked
  Three geometry).
- 2 shared motion arithmetic/flag, 5 cloud shadow tests (mocked nodes).
- 2 serial bake queue, 1 surface lease identity, 2 material claim,
  2 baker restore/copy failure.
- 6 VFX precompiler lifecycle, 2 compact proxy layout.
- Separately, 36 orientation numerical comparisons using a mock TSL
  evaluator; not WGSL generation or a driver test.

The dependency-backed resident clip equivalence fixture, full shader
generation, full Node suite, lint, production build and native GPU tests
were not executed in this editing environment. The focused preflight now
lists 87 test files, with newly added paths verified. No native captures.

## TODO: CPU integration and hardware acceptance

```sh
node --test test/fire-effects-shaders.test.js test/shader-node-build.test.js test/resident-clip-cache.test.js test/resident-clip-cache-three.test.js test/resident-assets-lifecycle.test.js test/settlement-bake-queue.test.js test/settlement-bake-lifecycle.test.js test/settlement-material-claims.test.js test/settlement-surface-lease.test.js test/shared-cloud-motion.test.js test/cloud-shadow.test.js test/vfx-precompiler.test.js test/vfx-compact-compile-proxy.test.js
npm run qa:environment:cpu
npm test
npm run lint
npm run build
```

Wait for explicit PC availability and follow [perf QA](../../guides/qa/perf-qa-2026-12-22.md),
[environment acceptance](../../queue/shared-gpu-environment-acceptance-todo-2026-12-19.md),
[environment run queue](../../queue/shared-gpu-environment-run-queue-2026-12-18.md)
and [long-run queue](../../queue/long-run-queue-2026-12-25.md). Freeze SHA, adapter,
driver, map, seed, route, weather, viewport, quality, warmup and settle.
Preserve failed evidence. No earlier acceptance gate is closed by this report.

1. Particle basis: control, isolated flag, all particle shader candidates;
   compare WGSL/GLSL generation, mixed orientations, degenerate axes,
   camera-aligned streaks, rebase, HDR, depth and all passes. Verify one
   sorted draw and image parity; compare vertex and total GPU timings
   under dense and sparse workloads.
2. Settlement: isolated shared clips, far animation LOD independently
   and combined, named residents and every roster rig; compare clip
   tracks, root motion, poses, fades, ground height, installation CPU,
   memory, approach and reentry. Exercise material reference counts,
   repeated pruning, mixed settlement dressings, fallback texture load,
   cancellation while queued and mid-stage, failure and world reset.
   Record actual synchronous pipeline misses, surface bake wall time,
   peak memory, queue latency, frame p95/p99/max and readiness.
3. Atmosphere: matching frozen-time clear/overcast/night and weather
   transition, long clock, canonical wrap, origin shift, cache on/off,
   shadow early-out on/off. Verify sky/cloud transmission/shadow match,
   no new frame compilation, correct native uniform update and image
   parity; measure GPU passes and CPU upload overhead.
4. Resource lifecycle: compare full and compact VFX proxy first cast,
   native WebGPU and WebGL, shader cache reuse and transient allocation.
   Cancel during active compile and dispose/recover the world; ensure
   no stale publish, double disposal, permanent buffer growth, validation
   errors or render target/MRT leakage.
5. Promote candidates only when the relevant actual frame-time, visual
   and lifecycle gates pass; retain control on regression.

Next P1 work: native upload attribution, further allocation/GC reductions,
terrain/vegetation publication overhead, and fixes chosen from measured
first-use misses. Hardware acceptance remains P0 priority.
