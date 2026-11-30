# Memory optimization plan

Replaces the proposed master plan (audited at `733a71ba`). Re-audited and measured
at `492502de` on 2026-11-30. Evidence:
[summary](../../qa/memory-optimization/2026-11-30/summary-2026-11-30.md).

## What changed from the proposal

The proposal listed likely causes. Measuring first changed which ones matter:

| Proposed work | Measured | Decision |
|---|---|---|
| Load scenarios on demand (M5a) | About 10 MiB each; 502 MiB for 50 | **Done** |
| Persistent scenario catalog (M5a) | A startup pass over 50 takes 3.3 s, and later listings load nothing | Dropped: a second file needs its own recovery rules |
| Byte accounting (M1) | Three counts each compressed texture as 1 byte; 76 MiB was missing | **Fixed** |
| New shared admission layer (M1) | The budgets that read the total already exist and are off | Dropped: accept those first |
| Bounded NPC template cache (M2) | Residents use 2 templates, about 4.3 MiB of textures together | Dropped |
| Close `ImageBitmap`s (M2) | Default characters are all KTX2, the town kit already closes its images, and so do the decoders that read pixels back (`worldNoise`, `deadwoodNoise`, `terrainGroundLayers`) | Dropped until another owner is shown to retain bitmaps |
| Leaks on location revisits (M3a) | Six Stonehold hall visits: flat by the fifth return | No leak in this route |
| Town kit textures (M4) | Up to 276 MiB as RGBA8 in the source GLB, but only with `?towns=kit` | Deferred: opt-in and already retires when idle |
| *Not in the proposal* | Saves changed the simulation's future | **Fixed** |
| *Not in the proposal* | Unused tree fallback buffers: 209 MiB in the renderer total and 209 MiB in JS buffers | **Next** (P1 below) |

## Rules

- Measure before changing anything, and compare on the same commit with everything
  else equal. Report every run, including slow ones.
- Never add overlapping numbers. Renderer totals, JS heap, ArrayBuffers and process
  memory overlap, and none of them is physical VRAM.
- Streaming, rendering or residency changes need the movement A/B in
  [perf-qa](../../perf-qa.md). p95 and p99 may not rise by more than 5%.
- A change that fails its gate is removed, not shipped switched off.
- LOD readiness belongs to
  [LOD Phase 2](../lod-transitions/02-replacement-readiness-and-gpu-residency.md).
  Do not build a second readiness system.
- Memory settings never go under `limits` in `simulation.yaml`. Scenarios freeze
  that section, so a change marks every save's rules as outdated.

## Done

### Exact saves (correctness)

`ScenarioStore` sorted JSON keys when saving, but the engine's results depend on
dict order. The checksum sorts keys too, so it could not see the change: a reloaded
scenario looked identical, then took a different future and failed its replay check.
Saves and snapshots now keep key order; digests still sort. Float fields with
integer defaults changed the checksum of a scenario that was reloaded before its
first step, so they now default to floats.

Sorting inside the engine instead would have changed every existing scenario's
future. Order already lost in older saves cannot be recovered, so their replay
checks can still fail.

### Resident scenarios

`sessions.maxResident` (4) idle scenarios stay loaded. The rest keep only their
status row and step timings, and the next use loads them again. A scenario is never
parked while it is running, busy, stopping, unsaved, showing a run error, or being
read by a thread. Revision numbers continue across a reload, so clients cannot keep
stale data.

Loading and parking happen only on the event loop. The travel handlers moved onto
it, and an export goes through `ScenarioManager.in_thread`, which keeps its scenario
loaded until the thread ends, even if the request is cancelled. Listing also counts
snapshot files instead of reading them.

### Compressed texture accounting

`installCompressedTextureAccounting` gives each compressed texture the size of its
mips, where Three records it. That corrects `renderer.info.memory.total` and the
budgets that read it. All of those budgets are off by default, so default rendering
does not change. Set their thresholds only from captures taken after this change.

## Next

### P1. Tree fallback pool

`stylized-pine-impostor-fallback` reserves 2,298,400 instances and draws 32 at the
start position. It draws trees the impostor atlases cannot represent, but every
prototype is sized for the whole impostor radius.

Making only this pool lazy saved 209 MiB of renderer-counted memory and 209 MiB of
JS ArrayBuffers (17% of each) with the same tree counts. It **failed** its movement
gate: mean p95 rose 7.5% and average FPS fell 4.2%. The result varies a lot between
runs, so the cause is not proven. The change was removed. To reproduce it, pass
`createLazyInstancedRenderers` for `fallbackImpostorRenderers` only, in
`StylizedTreeView.createRenderResources`.

Any edit to `StylizedTreeView.js` invalidates the tree impostor bake, so plan one
`npm run bake:impostors` for the final design.

1. Record the fallback count for each prototype on the forest, snow and fast-travel
   routes. The 49 seen in the six movement runs are not a safe limit.
2. Try a small starting capacity that grows in steps before it is needed. Compare it
   with a lazy pool that is prepared before its first use. Never drop trees:
   `stylizedInstancesDroppedByCapacity` and `forestInstancesDroppedByCapacity` must
   stay 0, or be unset, meaning nothing was dropped.
3. Keep the old trees visible until the new buffers are ready. If that needs LOD
   Phase 2, wait for it.

**Gate:** at least 150 MiB less in both measures, no missing trees in motion, p95
and p99 within 5% over at least five interleaved pairs, and valid baked impostors.

### P2. Other reserved instance buffers

At the start position, instance matrices alone reserve 27.6 MiB each for the bush
near and proxy pools, and 27.9 MiB for ground detail. None had visible instances
there, but other biomes use them, so measure those before changing anything. Reuse
the design accepted in P1.

### P3. Duplicate CPU copies

Every storage buffer measured also keeps a CPU copy. Voxel chunks hold 38 MiB of
positions and normals, and impostor batches about 57 MiB. Check which of them the
GPU writes or uploads only once, and whether device recovery needs the copy. Keep
every copy that recovery or partial updates need.

### P4. Location memory budgets

Run [location acceptance](../../qa/location-gpu-restoration-acceptance.md) with the
corrected totals. In the revisit capture, before that correction, the renderer
counted 1.10–1.45 GiB, well below the 3584/4096 MiB thresholds. Normal play on that
route never triggers these budgets, so test them with explicit low-memory overrides.
Change the defaults only with the owner's approval.

### P5. Long runs

Not covered yet: a 60-minute soak, 20 location cycles, device loss, other routes,
WebGL, 1080p, large or long-running scenarios, and play alongside local AI. The AI
runtime is a separate process, so measure its VRAM with native tools and delay
optional narration before removing anything from the scene. Page
`NarrationStore.messages` only if a long conversation shows a real cost.

## Status

| Work | Status |
|---|---|
| Baseline | PARTIAL: backend at 1/10/50 scenarios; game at the start position and six visits to one location |
| Exact saves | PASS |
| Resident scenarios | PASS |
| Texture accounting | PASS (WebGPU; not run on WebGL) |
| P1 tree fallback | FAIL on frame pacing; removed |
| P2, P3 | NOT STARTED |
| P4, P5 | NOT TESTED |

This is not a production-readiness sign-off for the whole plan.
