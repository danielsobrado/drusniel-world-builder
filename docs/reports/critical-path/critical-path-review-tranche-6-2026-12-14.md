# Critical-path review, tranche 6 — 2026-12-14

Continuation of [tranche 5](critical-path-review-tranche-5-2026-12-14.md).
Baseline: `deaaf6c841e90fe09bcadb5b895dc9f40269f757`.
Runtime code candidate: `e2d2c6026db5bea2f5c75cc733b420ebfc7dfecd`.
Additional queue regression tests: `ed568697c4a8ccabb2bccf9e4e64ab6031df12d8`.

## GPU instance scratch reuse (experimental)

The existing sliced instance publication feature remains opt-in and off by default.
The new InstanceStagingBuffer retains one unmapped COPY_SRC/COPY_DST buffer per
uploader. Reuse on the same GPUQueue is safe by queue ordering: subsequent
writeBuffer operations follow previously submitted scratch-to-destination
copies. No CPU-side completion fence, mapped staging, shader change, or new
upload allowance. See [WebGPU queue specification](https://www.w3.org/TR/webgpu/#queues).

Capacity grows geometrically but stays within the configured maxStagingBytes
(default 16 MiB) and device maxBufferSize. A replacement retires the old
allocation; cancellation may retain scratch only while the device and queue
remain current. Synchronous failure disables the adapter and retires scratch.
ResourceScope now owns DeferredWorkBudget, which explicitly disposes the
uploader on runtime teardown; attachSurface also retires obsolete renderers.
The active transaction bytes gauge is distinct from retained scratch capacity.
New counters: scenerySliceScratchAllocations, scenerySliceScratchReuses,
scenerySliceScratchRetirements and scenerySliceScratchCapacityBytes.

The original November 27 [sliced publication design](../frame-budget/sliced-instance-publication-2026-11-27.md)
describes the pre-reuse behavior. Its immediate scratch-destruction expectation
is superseded here. Existing byte admission, target version/identity checks and
atomic publication boundaries remain unchanged. The retained allocation may
stay resident when no publication is active; the cap is not a bound on total
driver memory or in-flight retired allocations. Native validation and pressure
measurements are required before promotion. No async device error rollback
or renderer-wide hard upload cap is claimed.

## Exact prepared sample lookups

PreparedSampleTable now indexes x/z as numeric coordinates, retaining one
index for unique x and allocating a secondary map only when x is shared by
different z coordinates. getAt avoids constructing string keys on hot forest
and rock sampling paths. The original canonical string get contract and
legacy Map inputs remain supported. No quantization, biome, cache recipe,
packed column format, or deterministic placement change. Records are still
materialized lazily, frozen, and shared across repeated queries. Numeric map
memory/performance must still be measured on mixed random and gridded samples.

## Evidence

- Three isolated tests of the exact scratch owner and its node-test fixtures
  passed using a small JavaScript assertion harness.
- Sixteen sliced publication tests passed in an isolated JS module harness
  using retrieved source, a mock WebGPU backend and a fixed clock; the
  configuration test was skipped because the full config module graph was
  not loaded. This includes two pending publications that share a buffer
  before the mock queue drains, canceled owners, stale destinations, queue
  replacement and synchronous upload failure.
- Three numeric sample tests passed in isolated execution of the changed
  module and fixtures, including 4096 mixed grid and fractional samples.
- The full movement prepared parity test now checks numeric and string access
  against the existing habitat and rock fields. It is not executed here.
- No native GPU test, full Node dependency environment, full suite, lint or
  production build was run. Mock tests do not establish native performance.

## TODO: CPU integration

```sh
node --test test/instance-staging-buffer.test.js test/sliced-instance-publication.test.js test/scenery-instance-publication.test.js test/prepared-sample-lookup.test.js test/prepared-placement-lab-cache.test.js tests/movementPrepared.test.js tests/placementResidency.test.js
npm test
npm run lint
npm run build
```

## TODO: native acceptance

Follow the [performance QA guide](../../guides/qa/perf-qa-2026-12-22.md), [long-run queue](../../queue/long-run-queue-2026-12-24.md)
and [environmental acceptance](../../queue/shared-gpu-environment-acceptance-todo-2026-12-19.md).
Wait for explicit PC availability approval, a quiet native RTX 4080 and a clean
checkout. Use the commit containing InstanceStagingNativeProbe or later clean
main. Start Vite with `npm run dev`, settle the world, then execute this explicit
standalone probe in the browser developer console (outside measured frames):

```js
const { instanceStagingNativeProbe } = await import('/src/editor/performance/qa/InstanceStagingNativeProbe.js');
await instanceStagingNativeProbe(window.__editor.terrainView.renderer);
```

Require capacities [64,64,128], reused [false,true,false], 256 byte readback
match, no validation error, no fallback adapter, no device change. The probe
uses the real scratch owner and queue; it does not exercise all Three.js
attribute eligibility paths. Record SHA, adapter, browser, exact result and
error logs. Keep the candidate off until the full world A/B gate passes.

Compare baseline versus candidate with slicedInstancePublication=1 on both
(and a separate off arm); use identical configuration, seed, resolution,
driver, warmup and routes. Test dense forest, rock/bush updates, reversals,
teleports, rebase, town revisit, edited terrain, and renderer recovery.
Record p95/p99/max, hitches, allocation and reuse counts, retained capacity,
queued host bytes, GPU copy bytes, CPU/GPU timing, memory and visual/coverage
parity. Verify new allocations decrease on repeated equal-size publications,
the previous destination data remains exact, and no budget or readiness
regression occurs. Compare numeric lookup CPU cost and memory separately.

## Remaining work

- Native terrain arrays, production terrain instancing and all older pending
  environmental gates remain unaccepted.
- Review actual hot placement allocations, LOD transitions, material updates,
  particles and atmospheric cohesion. No FPS improvement is claimed yet.
- No new dependencies, quality settings, enabled experimental flags or
  GitHub Actions.
