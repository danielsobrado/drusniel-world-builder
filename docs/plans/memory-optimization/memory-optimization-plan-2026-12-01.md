# Memory optimization plan

Replaces the proposed master plan (audited at `733a71ba`). Re-audited at `492502de`
on 2026-11-30 and measured up to `105343bc` on 2026-12-01. Evidence:
[summary](../../qa/memory-optimization/2026-11-30/summary-2026-12-01.md).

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
| *Not in the proposal* | Unused tree fallback buffers: at least 249 MiB in the renderer total and in JS buffers | **Done** (P1 below) |
| *Not in the proposal* | Unused bush and ground-detail buffers: 188–189 MiB in each measure | **Done** (P2 below) |
| *Not in the proposal* | Hidden voxel chunks: 40–42 MiB in each measure, and 3.7–4.6 s of startup | **Done** (P3 below) |

## Rules

- Measure before changing anything, and compare on the same commit with everything
  else equal. Report every run, including slow ones.
- Never add overlapping numbers. Renderer totals, JS heap, ArrayBuffers and process
  memory overlap, and none of them is physical VRAM.
- Streaming, rendering or residency changes need the movement A/B in
  [perf-qa](../../guides/qa/perf-qa-2026-12-22.md). p95 and p99 may not rise by more than 5%.
- A change that fails its gate is removed, not shipped switched off.
- LOD readiness belongs to
  [LOD Phase 2](../lod-transitions/02-replacement-readiness-and-gpu-residency-2026-11-30.md).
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

### P1. Tree fallback pool

`stylized-pine-impostor-fallback` draws the distant trees the impostor atlases
cannot represent. It reserved 2,298,400 instances, because every prototype was sized
for the whole impostor radius. Eight runs never needed more than 35 per prototype.

Each prototype now starts at `FALLBACK_START_CAPACITY` (256). `InstancePoolGrowth`
builds a larger pool, doubling up to the old size, when a rebuild needs it. The old
trees keep drawing until the rebuild publishes, and a cancelled rebuild discards the
new meshes. There is no flag.

Draws still waiting for preparation are hidden. Growth waits for its new draws, and
if that times out, it stops tracking them so they draw at once. The wait alone was
not enough: see the
[evidence](../../qa/memory-optimization/2026-11-30/summary-2026-12-01.md#growable-tree-fallback-pool).

Growing costs one slow frame (42–90 ms with the default settings, from a forced
start at 4). No measured route grows from 256. Growth is likely without usable
atlases, when the pool draws every distant tree; that case was not measured live.

An earlier lazy pool saved 209 MiB in each measure but **failed** its movement gate
(mean p95 +7.5%), and was removed. The cause was not proven.

### P2. Bush and ground-detail pools

Bush and detail prototypes reserved up to 21,560 instances each, but sixteen runs
never needed more than 704. They now start at `SCATTER_START_CAPACITY` (1,024, or the
old capacity if that is smaller) and grow with `InstancePoolGrowth`. There is no flag.

A rebuild normally writes only changed rows. A grown mesh starts empty, so all of its
prototype's rows are written. `InstanceLodRows.countAfter` gives the counts before
anything is published. Growth must commit before detail culling copies the meshes.
Rock pools are unchanged; if near-rock capacity ever changes, change the snow-cap
capacity with it.

Mean p95 rose about 2% in two separate blocks of movement runs: a small, probably real
cost. p99.9 was also higher, by 11% over all 12 pairs, but less clearly in the second
block. No tested route grows from 1,024. Forcing dozens of meshes to grow at once
caused frames of up to 2.4 s, so test any region denser than those measured. See the
[evidence](../../qa/memory-optimization/2026-11-30/summary-2026-12-01.md#growable-bush-and-ground-detail-pools).

### P3. Hidden voxel chunks

Voxel chunks and impostor batches both keep CPU copies of their GPU buffers.
Impostor batches need most of theirs for partial updates. The voxel copies were only
zeros, but the voxel prototype is **hidden by default**. Its nine chunks are now
created when they are first shown, which saves the GPU buffers too.

While hidden, they use no GPU memory or compute: no startup wait, and no rebuilds when
the player crosses chunks. Moves and stamps made during creation are applied when it
ends. Each chunk compiles its programs with `compileComputeAsync`; without it, the
first show froze for 4.7–4.8 s. Disposing a chunk waits for its compile to finish. The
chunks now appear one at a time, and all nine took 3.4 s in the one timed run. See the
[evidence](../../qa/memory-optimization/2026-11-30/summary-2026-12-01.md#voxel-chunks-created-when-first-shown).

## Next

### P4. Location memory budgets

Measured at one location (see the
[evidence](../../qa/memory-optimization/2026-11-30/summary-2026-12-01.md#location-memory-budgets)).
**Keep the defaults.** The normal thresholds (3584/4096 MiB) were never reached: the
renderer peaked at about 1,000 MiB. With 500/700 MiB, set only in the test page,
eviction and restore worked, and memory inside fell by 103 MiB. The peak did not
change, because eviction starts five seconds after entry, when the peak has passed.

Lowering the peak would mean reclaiming during entry, which is a separate change and
needs approval. Changing the thresholds needs the rest of the
[location acceptance](../../reports/frame-budget/location-gpu-restoration-acceptance-2026-11-28.md): other sites,
the separate variants, native 1080p, longer first-return captures and visual checks.
A test of four sites, four variants and 1080p was prepared but never started, because
the PC came into use.
The harness's adapter check is fixed; before that, no run could pass.

### P5. Long runs

Measured (see the
[evidence](../../qa/memory-optimization/2026-11-30/summary-2026-12-01.md#long-runs)):
device loss and recovery, 20 location visits, 60 minutes (stationary after about four
minutes), 24- and 50-minute loops, frame times and memory at 1080p, forced pool growth
on WebGL, and a 50-year scenario.

Still open:

1. **ArrayBuffers grow by about 2.4 MiB per minute while moving**, even over places
   already visited. The renderer total is flat and the bake cache is full, and the
   cause is unknown. Trace it with `loop_heap_probe.mjs` (self-tested, but not yet run
   on the game) before changing anything,
   and compare with a build from before P1. This is the most important open item.
2. **Not covered:** a long run over new terrain (one run stopped after two samples),
   steady-state WebGL memory, several large scenarios stepped at once and the
   extended location test (P4).
3. **Blocked:** play alongside local AI. It was not running, and starting it needs the
   owner's approval. The AI runtime is a separate process, so measure its VRAM with
   native tools, and delay optional narration before removing anything from the
   scene. Page `NarrationStore.messages` only if a long conversation shows a real cost.

Closed by the
[follow-up](../../qa/memory-optimization/2026-11-30/summary-2026-12-01.md#follow-up):

- The 0.17 MiB of ArrayBuffer growth per location visit is the terrain bake cache
  filling up to its limit of about 16.5 MiB, not a leak. No code was changed.
- 1080p needs 144 MiB more than 720p.
- Forced pool growth works on WebGL, and texture totals there are realistic.
- A 50-year scenario adds 13.4 MiB to the process, and its save reloads with the
  same checksum.
- Fifty copies of that scenario add about 97 MiB when listed, at most 3 MiB more than
  ten.

## Status

| Work | Status |
|---|---|
| Baseline | PARTIAL: backend at 1/10/50 scenarios; game at the start position and six visits to one location |
| Exact saves | PASS |
| Resident scenarios | PASS |
| Texture accounting | PASS on WebGPU. On WebGL, totals are realistic, but individual textures were not checked |
| P1 tree fallback | PASS for the growable pool (one route for frame times; growth without atlases not run live). The earlier lazy pool FAILED |
| P2 bush and detail pools | PASS (one route for frame times; no growth from 1,024 seen live; leftover meshes checked only by name in slicing and staged modes) |
| P3 voxel chunks | PASS (one route for frame times; chunks not shown while moving). The first version FAILED |
| P4 location budgets | Normal thresholds NOT TESTED: never reached. Lowered thresholds: eviction and restore PASS, but no lower peak; first-return timing INCONCLUSIVE. Defaults unchanged |
| P5 long runs | PARTIAL. PASS: device recovery, a 56-minute stationary test, the per-visit growth (a cache with a limit), forced growth on WebGL, a 50-year scenario and listing 50 copies of it. Renderer memory is stable over 20 visits and 26 km. **FAIL: ArrayBuffers grow by about 2.4 MiB per minute while moving, cause unknown.** 1080p measured. NOT TESTED: new terrain, steady-state WebGL memory and several large scenarios stepped at once. BLOCKED: local AI |

The items marked FAIL, PARTIAL, NOT TESTED, INCONCLUSIVE or BLOCKED are still open, so
**the plan is not finished** and this is not a production-readiness sign-off.
