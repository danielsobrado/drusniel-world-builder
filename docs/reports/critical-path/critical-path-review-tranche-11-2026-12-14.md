# Critical-path review, tranche 11 — 2026-12-14

Continuation of [tranche 10](critical-path-review-tranche-10-2026-12-14.md).
Baseline: `387ea156d73e932c4e9a7c78bc93fb9910c3f2d0`.
Code candidate: `93fcfe1607969476623c78991f20613dc8b809a4`.

## Particle dirty uploads

`22ee024` and `b4d0d34` introduce independent opt-in
`?vfxDirtyUploads=1`. The five existing packed float32 vec4 streams,
sorting, simulation and shaders remain unchanged. Compare packed bits
against the previous offered values and publish a contiguous dirty span
per stream. Retain the union with outstanding update ranges, including
when a hidden mesh misses draws or the population shrinks; newly exposed
slots are tracked. No direct GPU writes or second draw.

The pinned r187 common Attributes manager explicitly updates attributes
with DynamicDrawUsage even when their version has not increased. Both
WebGPU and WebGL fallback update routines interpret an empty range list
as a full upload. The candidate uses StreamDrawUsage to require a version
change. Initial allocation can still upload the entire capacity and can
leave a pending range until a later update. The baseline usage remains
unchanged. See upstream r187:
- https://github.com/mrdoob/three.js/blob/r187/src/renderers/common/Attributes.js
- https://github.com/mrdoob/three.js/blob/r187/src/renderers/webgpu/utils/WebGPUAttributeUtils.js
- https://github.com/mrdoob/three.js/blob/r187/src/renderers/webgl-fallback/utils/WebGLAttributeUtils.js

The candidate uses one additional packed snapshot (80 bytes per capacity
slot, 983040 bytes at the default 12288 capacity), scans active words,
and can merge widely separated dirty words into a large span. At 60
updates/s and full capacity the five-stream logical prefix is
58.9824 MB/s; two full changed streams would offer 23.59296 MB/s after
initialization and consumption. These are illustrative logical workloads,
not actual bus throughput or frame-time reductions. The candidate may
lose when most particles move or reorder. Under particleTelemetry=1,
logicalUploadBytes is the baseline prefix; offeredUploadBytes includes
pending ranges and dirtyUploadCpuMs measures update-side tracking.
Outstanding ranges may be counted repeatedly before consumption.
These counters exclude automatic initial allocations and repeated
backend/pass behavior and must not be interpreted as physical upload bytes.

## Streaming cancellation

`cafc2c5` installs a new task before retiring its predecessor, so
reentrant same-key replacements retain the newest task. Cancellation
exceptions are logged without losing subsequent work. Generation
invalidation detaches the old task map and resets wait timers before
retiring obsolete tasks, so a callback can enqueue new-generation work.
Each old task is retired once; existing registry identity checks
continue to reject obsolete ranked work. Persistent lanes remain
registered. No generation or residency policy changes.

## Pipeline miss timing

`3187ec7` adds renderPipelineMissCpuMs:<pass>:<family>:<reason> to
the existing perf QA backend pipeline creation adapter. Counts and
duration share the existing 64-key bound plus overflow. Synchronous
backend calls preserve return values, receivers and exceptions.
Duration includes synchronous backend work, not GPU execution,
async compilation wall time, all shader construction or every source
of a first-use hitch. Existing stage/creation counters can overlap
these durations; do not sum overlapping attribution. The parser shows
miss durations sorted by time, and render spike causes include the new
keys. No new warmup pass or shader variants.

## Decal position uploads

`93fcfe1` adds independent opt-in `?vfxDecalVersionUploads=1`.
Drape, collapse and origin shifts already explicitly publish position
changes. Use version-controlled StreamDrawUsage and coalesce pending
position spans, keeping them until the backend consumes the update.
Ordinary fade/heat/tint updates do not need position uploads. At default
32 slots, the position capacity is 64896 bytes (32 x 169 x 3 x 4).
A single-slot edit is 2028 bytes once previous ranges have been consumed.
Coalescing distant slots can increase bytes; initial allocation and
uniform updates are unaffected. The control retains DynamicDrawUsage
and original range handling. Decal draw-range trimming is independent.

## Evidence

- Three isolated particle tracker tests passed: unchanged words,
  pending ranges, shrinking/growth, signed zero, and capacity checks.
- Four isolated publication cancellation tests passed after supplying
  the missing console stub in the execution environment.
- Two isolated pipeline recorder tests passed: duration, exception and
  receiver preservation, bounded count/time keys and overflow.
- Three isolated decal tests passed (two existing draw-range tests and
  one version-controlled position test) using geometry/TSL mocks.
- One isolated integration-style check passed with the retrieved r187
  Attributes class and mocked attributes, backend, DataMap and weak
  reference lifecycle. This is not a dependency-backed Three.js test.
- Total 13 isolated checks; syntax-only parsing of diagnostic, report
  and parser source after removing imports. Full repository tests,
  real Three integration, lint, build and GPU acceptance not executed.
- Focused environmental CPU preflight now lists 78 test files.
  No dependencies or GitHub Actions added.

## TODO: CPU and native acceptance

```sh
node --test test/particle-dirty-upload.test.js test/particle-dirty-upload-three.test.js test/decal-draw-range.test.js test/streaming-publication-cancellation.test.js test/pipeline-miss-duration.test.js
npm run qa:environment:cpu
npm test
npm run lint
npm run build
```

Follow [perf QA](../../guides/qa/perf-qa-2026-12-22.md), [pipeline precache](../../guides/rendering/pipeline-precache-2026-12-25.md),
[environment acceptance](../../queue/shared-gpu-environment-acceptance-todo-2026-12-25.md),
[environment run queue](../../queue/shared-gpu-environment-run-queue-2026-12-18.md)
and [long-run queue](../../queue/long-run-queue-2026-12-25.md).
Wait for explicit PC availability. Freeze SHA, native adapter, map, seed,
route, quality, viewport, driver, warmup and settle. Preserve failed evidence.

1. Particle uploads: compare control and candidate on unchanged/static,
   rapidly moving, dense fire and smoke, reorder, zero count, shrink and
   regrow, hidden/reappearing mesh, multiple passes and device recovery.
   Validate actual backend upload counts/bytes, no stale slots, alpha
   compositing/image parity, CPU scan cost, GPU and frame tails, memory.
2. Decals: compare isolated and combined with trimDrawRange on stationary
   fades, sparse and dense spawn/expiry, overlapping effects, rebase,
   wrapping slots and repeated edits before a draw. Inspect actual
   attribute updates and images in both backends. Reject if geometry
   differs or frame tails worsen.
3. Streaming: test camera cuts, rapid repeated teleports, world switches,
   failing cancellation callbacks, reentrant replacement, queue ages,
   collision/render readiness and memory. Verify old-generation work
   cannot publish into the new generation.
4. Pipeline misses: capture first spell, settlement approach, water
   reflection, shadow and chunk-cross. Check missing reason and duration
   against existing stage timings, not additive totals. Use actual
   results to prioritize the next prep fixes; no speculative warmup list.
5. Keep both new upload candidates off by default until accepted.
   All earlier GPU gates remain open.

Next: particle vertex orientation specialization (preserve the single
sorted draw and compare actual generated shader), settlement material
and animation work, native upload attribution, and first-use misses
selected from real captures.

Continued in [tranche 12 — P0 implementation](critical-path-review-tranche-12-p0-2026-12-14.md).
