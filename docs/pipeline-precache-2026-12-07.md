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

Shadow pipelines: r187 `compileAsync` does not prepare them (three.js #35086),
but this path does not use it — the preparation render runs the real shadow
pass, which is why `withDrawPreparation` re-flags shadows afterwards. The miss
counters below are what proves it.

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
  `late`, `bypassed`, `preparationOff`.
- `webglParallelShaderCompile` — 1 when the WebGL fallback has `KHR_parallel_shader_compile`.

`node scripts/parse-perf-qa.mjs <report>` prints the totals and the miss keys;
the render-spike table attributes spikes to them. Fix a miss by its reason:
`unrequested` → register that draw with preparation; `preparedElsewhere` → the
pass is missing from the preparation `render` callback in `main.js`.

## Not built, and why

- Priority classes (critical / visible soon / speculative), a semantic variant
  descriptor and a persisted "what to warm" manifest: the miss keys above are
  that manifest's input. Build them only if a capture shows misses that ordering
  or a startup list would remove.
- Binary shader caches, custom compilers, exhaustive permutation warmup: the
  browser owns its pipeline cache, and warming every variant lengthens startup.

The `tests/pipelinePrecacheDiagnostics.test.js` pin on Three r187 fails on an
upgrade: re-check the adapters and whether `compileAsync` now covers shadows.
