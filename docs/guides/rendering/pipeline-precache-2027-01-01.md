# Pipeline precache: what exists and how misses are counted

An outside review (2026-12-07) mapped Unreal's PSO precaching onto this project.
Most of what it recommends was already here; this records where each piece
lives, what was added, and what was deliberately not built.

## Already in place

| Unreal idea | Here |
| --- | --- |
| Collect pipelines from the real passes, compile them async | `StreamedDrawPreparation` renders the gameplay passes (main, shadow, reflections, post) with only the target draws visible; `AsyncRenderPipelines` turns their pipeline creation into parallel compiles |
| Delay a proxy until it is ready | `hidePending` keeps a first-time draw out of the frame until its pipelines finish |
| Keep a fallback while the new one prepares | terrain materials (`requestMaterial` keeps the old one), object capacity (`prepareObjectCapacity`), LOD handoff (`InstanceLodHandoff`) |
| Raise priority for what is about to be seen | `DrawPreparationPriority`: 0.75 s motion prediction plus a behind-camera penalty |
| Bounded concurrency | `MAX_COMPILING_DRAWS`, shared frame budget, upload slices |
| Invalidate on device loss | recovery disposes the runtime and rebuilds it, prepared state included |

Shadow pipelines: r188 `compileAsync` does not prepare them (three.js #35086;
`ShadowBaseNode.updateBefore` returns early during precompilation), but this
path does not use it — the preparation render runs the real shadow pass, which
is why `withDrawPreparation` re-flags shadows afterwards. The miss counters
below are what proves it.

## Miss counters (perf QA only)

`RendererCreationDiagnostics.attachPerfCounters` wraps the backend's
`createRenderPipeline` (WebGPU and WebGL) and classifies every creation:

- `renderPipelinesAsync` — compiled in parallel (preparation or `compileAsync`).
- `renderPipelinesSyncPreparation` — synchronous, but inside `withPreparationFrame`.
- `renderPipelinesSyncGameplay` — a visible frame waited on the compiler. This is the miss.
- `renderPipelineMiss:<pass>:<family>:<reason>` per miss. `pass` is the render
  target (`ShadowMap`, `canvas`, a reflection target…). `reason`:
  `unrequested` (preparation never saw the draw), `preparedElsewhere` (prepared,
  but this pass or context compiled a new pipeline — e.g. a first shadow),
  `late`, `bypassed`, `preparationOff`. `family` is `drawFamily(object)`.
- `webglParallelShaderCompile` — 1 when the WebGL fallback has `KHR_parallel_shader_compile`.

`node scripts/parse-perf-qa.mjs <report>` prints the totals and the miss keys;
the render-spike table attributes spikes to them. Fix a miss by its reason:
`unrequested` → register that draw with preparation; `preparedElsewhere` → the
pass is missing from the preparation `render` callback in `main.js`.

## Priority classes

`DRAW_PRIORITY` (`DrawPreparationPriority.js`) ranks each queued draw before distance:

- `CRITICAL` — replaces something on screen: LOD handoffs
  (`acquireInitialInstanceHandoff`) and a visible terrain slot's new material.
- `VISIBLE_SOON` — ordinary streaming; the default for `register` and `requestMaterial`.
- `SPECULATIVE` — background warming (refraction prewarm, the warm list). It is left
  out of `requiredPending`, so it never holds scenery readiness, player entry or the
  loading boost.

A request only raises a draw's class; a speculative request never demotes one that
something already waits on. FIFO still gets every fourth turn, so nothing starves.

## The warm list (the manifest)

Boot defers dormant pools (`deferInitialPreparation`) rather than compiling every
variant. `exploration.drawPreparation.warmFamilies` names the families among them
that QA routes showed are needed early; `DeferredDrawWarmup` prepares those after
boot as `SPECULATIVE` work, `warmLeases` at a time, each given up after
`warmTimeoutMs`. It persists family names (`drawFamily`: the mesh name without
slot or prototype indices), never mesh ids or GPU binaries — the browser keeps its
own pipeline cache.

Record it from captures:

```powershell
node scripts/build-precache-manifest.mjs tmp/perf/a.json tmp/perf/b.json --write
```

It counts `drawFirstUse:<family>:cold` (a deferred pool first populated before it was
prepared) and `renderPipelineMiss:*:<family>:unrequested`, keeps families seen at
least `--min-uses` times (2), at most `--max` (64), and rewrites the single-line
`warmFamilies` list. `drawFirstUse:<family>:warm` is a warm-list hit.
`preparedElsewhere` misses are not warm-list work: fix the preparation `render`
callback instead. The list starts empty until a capture fills it.

`parse-perf-qa` prints a report-only gate, `sync gameplay pipelines == 0`. Make it
fail runs only once captures show it is reachable.

## Shader modules are let go after use

A pipeline needs its shader modules only while it is made, but three keeps them as long as the material, and Chrome's
graphics process keeps the parsed shader with them: about 1.8 MB each, 2.2 GB for the 1,200 of a large town.
`installShaderModuleRelease` (`src/render/ShaderModuleRelease.js`) drops a module ten seconds after its last use and makes
it again from its source if a later pipeline shares the program, which happened to 8 to 25 of 1,250 in a town visit.
Replaying one town's 738 pipelines on a blank page took the process from 2,925 to 779 MB. Memory returns when the
browser next collects garbage, not at once. `terrainView.shaderModuleRelease.stats` counts made, remade and held.

## Not built, and why

- Binary shader caches, custom compilers, exhaustive permutation warmup: the
  browser owns its pipeline cache, and warming every variant lengthens startup.
- A separate activation gate: the existing handoffs already keep the old version
  on screen until the new one is ready.
The `tests/pipelinePrecacheDiagnostics.test.js` pin on Three r188 fails on an
upgrade: re-check the adapters and whether `compileAsync` now covers shadows.
