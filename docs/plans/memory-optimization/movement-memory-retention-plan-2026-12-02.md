# P0 — Movement-related ArrayBuffer retention investigation and resolution (2026-12-02)

## Acceptance verdict: **PARTIAL**

- **Root cause identified and resolved:** **PASS.** Sustained movement-related `ArrayBuffer` growth (`~1.83–2.36 MiB/min`) is caused by retired plain `THREE.Mesh` objects sharing a long-lived `Material` (`PathBridgeView` `Mesh(path-bridges-batch)` — `125` leaked meshes / `610` leaked `RenderObject`s / `35.19 MiB` in 36 min, plus the same disposal defect in `SettlementSkyline` and `ConstructionGrowthResidency`) not dispatching `'dispose'`, leaving them permanently retained in Three.js r187 `RenderObjects._renderObjects`. After fix (`18281ca0`), post-saturation closed-loop movement (`warm=8..until=12`, checked at `end=14`, `5.41 km`, `0` errors) shows **0 leaked `RenderObject`s**, **0 leaked `path-bridges-batch` meshes**, and **`-0.75 MiB/min`** net post-saturation `ArrayBuffer` delta (`1112.91 → 1108.41 MiB`, within the `≤ 0.1 MiB/min` target).
- **Blocked / remaining acceptance gates (reason for PARTIAL):**
  1. **Headed A/B p95/p99 gate (`chunk-cross`):** Blocked during unattended run because Windows locked the desktop (`Windows could not activate the owned benchmark browser` in `perf-browser-foreground-win32.mjs`); must be run with the desktop unlocked.
  2. **Device recovery (`run-renderer-recovery-qa.mjs`):** All document, workshop, player, physics, undo/redo, and audio state restored cleanly, but Three.js r187 throws a pre-existing `WebGPUAttributeUtils.destroyAttribute` `TypeError` (`count: 2`) on `WebGPURenderer.dispose()` during forced device loss — reproduced identically on both before-fix `6d7ee8c2` and after-fix `18281ca0`.
  3. **Full `npm run verify`:** `npm test` (`5,922/5,922` passed, including 5 new regression tests), `npm run build`, and `npm run check:natural-ui` passed; ESLint had 0 errors in changed files (1 pre-existing unrelated error in `test/understory-shadow-transmittance.test.js`), and `validate:impostors:required` flagged an unrelated concurrent edit to `src/editor/stylized/AuthoredFoliageMaterial.js`.
  4. **Extended stress matrix not yet run:** Long new-terrain run, dense-settlement loop, location-revisit soak, and WebGL soak.

---

## 1. Reproduction results (Phase 1)

All runs used frozen snapshot servers (`scripts/serve-world-visual-snapshot.mjs`) and headed Chromium (`1280 × 720`, WebGPU on NVIDIA RTX 4080) with `tmp/p0-memory/p0_loop_probe.mjs` reusing `docs/qa/memory-optimization/2026-11-30/probes/heap_retainers.mjs`. Memory domains are reported separately and never summed. Raw `.heapsnapshot` files are preserved locally under `tmp/p0-memory/` (gitignored).

| # | Condition | Frozen SHA | Marks (min) | Distance (m) | ArrayBuffers warm → end (MiB) | JS heap end (MiB) | Renderer end (MiB) | Process private end (MiB) | Native GPU end (MiB) | Worker backing end (MiB, 18 workers) | Snapshot coverage | Leaked `path-bridges-batch` (objs / ROs / MiB) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Stationary | `6d7ee8c2` | 3 / 7 / 10 | 0 | 851.13 → 862.12 *(1-time 10.99 MiB AudioBuffer at min 5; 0.000 MiB/min min 6–10)* | 331.15 | 876.96 | 8177.1 | 4941 | 245.23 | 0.866 | **0 / 0 / 0.00** |
| 2 | Movement w/ QA profiler | `6d7ee8c2` | 12 / 24 / 36 | 9,694 | 1137.28 → 1142.45 *(same-waypoint growth +1.86 to +2.45 MiB/min; 21.98 MiB leaked in min 12–24)* | 404.50 | 936.53 | n/a *(added after run 2)* | 5097 *(+435 from min 12)* | 262.11 | 0.897 | **125 / 610 / 35.19** |
| 3 | Movement w/o frame history | `6d7ee8c2` | 6 / 12 / 16 | 3,813 | 1059.18 → 1127.99 | 360.44 | 935.95 | 9154.7 | 4845 | 278.27 | 0.890 | **36 / 174 / 8.14** |
| 4 | Previously measured commit | `1bd0704e` | 6 / 12 / 16 | 4,049 | 1066.94 → 1113.94 | 396.2 | 935.9 | 9116.0 | 4630 | 271.5 | 0.899 | **28 / 138 / 7.15** |
| 5 | Pre-P1–P3 baseline | `541c314c` | 6 / 12 / 16 | 3,850 | 1455.2 → 1516.92 | 401.40 | 1332.98 | 10188.9 | 4905 | 271.57 | 0.90 | **46 / 221 / 10.87** |

**Cache saturation & movement verification:**
- In run 2 (`6d7ee8c2`, 36 min), `TerrainMaterialBakeCache` saturated at minute 4 (`192` entries, `16.5 MiB`, reaching `1,595` evictions by minute 36); `PreparedPlacementStore` saturated at `484` entries (`143.5 MiB`) by minute 20; the player covered `9.69 km` across `34` obstacle hops with `0` browser errors.
- Heap snapshot coverage was **86.6%–89.9%** of CDP `Runtime.getHeapUsage().backingStorageSize`. Unobserved bytes (~10–13%) are browser-internal / externalized allocations outside V8's `JSArrayBufferData` graph and are not assumed released.

---

## 2. Confirmed retaining owners (Phase 2)

### Primary owner (82% of surviving `ArrayBuffer`s in min 12–24): `PathBridgeView` (`Mesh(path-bridges-batch)`)

- **Retaining path (from `main-6d7ee8c2-loop.heapsnapshot`):**
  ```text
  ArrayBuffer.backing_store
    < Float32Array.buffer / Uint16Array.buffer
    < Float32BufferAttribute.array / Uint16BufferAttribute.array
    < RenderObject.vertexBuffers / RenderObject.geometry
    < LightsNode (ChainMap key) < Scene (ChainMap key) < RenderObjects._renderObjects (Set)
  ```
- **Mechanism in Three.js r187 `WebGPURenderer`:**
  1. `PathBridgeView.write()` (`src/editor/stylized/path/PathBridgeView.js`) allocates a new `new THREE.Mesh(geometry, this.material)` sharing the long-lived `this.material` (`MeshStandardNodeMaterial('path-bridge')`) on every bridge residency step, removing the previous mesh via `this.root.remove(this.mesh); this.mesh.geometry.dispose();`.
  2. In Three.js r187 `RenderObjects.js` (`this._renderObjects = new Set()`) and `RenderObject.js`, `onGeometryDispose` clears GPU vertex state (`deleteNodeAttributes` / `deleteVertexState`) and nulls `this.attributes`, **but does NOT dispose the `RenderObject`, does NOT clear `this.vertexBuffers` or `this.geometry`, and does NOT remove the `RenderObject` from `_renderObjects` or `_chainMaps`**.
  3. `RenderObject.dispose()` only fires on `object`, `material`, or `lightsNode` `'dispose'` events. Plain `THREE.Mesh` has no `.dispose()` method, so removing one without dispatching `{ type: 'dispose' }` retains all of its `RenderObject`s (across main, shadow, and reflection passes) and its CPU vertex/index `ArrayBuffer`s for the lifetime of the shared `Material`, while `geometry.dispose()` already freed the GPU buffer (explaining why `renderer.info.memory.total` remained completely flat at `936 MiB`).
  4. In the 36-minute run on `6d7ee8c2`, this leaked **`125` unique `Mesh(path-bridges-batch)` objects**, **`610` `RenderObject`s**, and **`35.19 MiB`** (`21.98 MiB` in minutes 12–24 alone = **`1.83 MiB/min`**).

### Secondary lifecycle sites with the same shared-material plain-`Mesh` defect

- **`SettlementSkyline`** (`src/editor/world/settlements/view/SettlementSkyline.js`): town eviction (`refresh`), cancelled staged installs (`install` finally block), and `clear()` called `mesh.geometry.dispose(); mesh.removeFromParent();` on plain `THREE.Mesh` instances sharing `this.material` without dispatching `'dispose'` or cancelling `drawPreparation`.
- **`ConstructionGrowthResidency`** (`src/editor/construction/render/ConstructionGrowthResidency.js`): replaced growth `THREE.Mesh` instances via `entry.group.remove(mesh); mesh.geometry.dispose();` without dispatching `'dispose'`.
- **`PreparedPlacementStore`** (`src/editor/world/PreparedPlacementStore.js`): bounded minor retention — `flush()` read `this.completed[this.completedHead++]` without nulling the dequeued slot, retaining up to 63 processed worker pages until compaction when `shouldYield` stopped mid-queue.

---

## 3. Rejected hypotheses and evidence

| Hypothesis | Verdict | Evidence |
|---|---|---|
| `FrameProfiler` frame history | **Rejected** | Removing `this.frames.push(...)` (`loop-no-history` on `6d7ee8c2`) still leaked `36` `path-bridges-batch` meshes / `174` `RenderObject`s / `8.14 MiB` in 16 min. `FrameProfiler` is also capped at `20,000` plain JS objects with no `ArrayBuffer`s. |
| Introduced by memory optimizations P1–P3 | **Rejected** | Pre-P1–P3 commit `541c314c` leaked `46` `path-bridges-batch` meshes / `221` `RenderObject`s / `10.87 MiB` in 16 min (`PathBridgeView.js` landed in `e9f82306`). |
| `TerrainMaterialBakeCache` unbounded growth | **Rejected** | Saturated at `192` entries / `16.5 MiB` by minute 4 in every movement run (`1,595` evictions in 36 min). |
| `PreparedPlacementStore` / `InfiniteWorldStore` unbounded cache | **Rejected** | Saturated at `484` entries (`143.5 MiB`, below `625` / `192 MiB` caps) and `849` tile / `484` height blocks (below `1024` cap). |
| `InstancePoolGrowth` / `SettlementDrawGroups` | **Rejected** | Both use `InstancedMesh.dispose()` (which dispatches `'dispose'`) and had `0` leaked `RenderObject`s in heap snapshots. |
| Worker-side caches / structured cloning | **Rejected** | Across all 18 workers, total worker `backingMiB` stayed flat (`251–289 MiB`) across 36 minutes. |
| One-time `10.99 MiB` step around minute 5 | **Bounded residency (not a leak)** | Identified in stationary, no-history, and `1bd0704e` snapshots as a one-time 2-channel `AudioBuffer` (`11,250 KiB = 10.99 MiB`); stationary memory was `0.000 MiB/min` flat afterward (`862.118 MiB` from min 6 to min 10). |

---

## 4. Before / after memory measurements

Post-fix runs used frozen commit `18281ca0` with the optimized `< 15 min` headed soak mode (`--boost` / `explorationBoost=1`, 1-minute sampling) covering ~5 km per run.

| Metric (recorded separately) | Before (`6d7ee8c2`, 36 min loop, min 12 → 36) | After P0 fix (`18281ca0`, 14 min `--boost` loop, min 8 → 14) | After P0 + spawn opt (`836d2930`, 10 min `--boost` new terrain `z = 0 → -10.5 km`, min 6 → 10) |
|---|---|---|---|
| Main-thread `ArrayBuffers` (MiB) | 1137.28 → 1142.45 *(+1.86 to +2.45 MiB/min at matched waypoints; 21.98 MiB leaked in min 12–24)* | 1112.91 → 1108.41 **(-4.50 MiB, -0.75 MiB/min)** | 1147.24 → 1144.81 **(-2.43 MiB, -0.61 MiB/min)** |
| Main-thread JS heap (MiB) | 418.73 → 404.50 | 403.44 → 402.22 | 404.23 → 407.89 |
| Renderer total (MiB) | 935.95 → 936.53 | 933.40 → 933.85 | **755.28 → 768.44** *(-165 to -230 MiB vs. before spawn opt)* |
| Browser process private (MiB) | n/a | 9274.8 → 9290.5 | **8202.4 → 8330.4** *(-1.0 to -1.95 GiB vs. before spawn opt)* |
| Native GPU VRAM (`nvidia-smi`, MiB) | 4662 → 5097 **(+435 MiB)** | 4359 → 4363 **(+4 MiB)** | **3942 → 3984** *(-375 to -524 MiB vs. before spawn opt)* |
| Worker `ArrayBuffers` (18 workers, MiB) | 298.44 → 262.11 | 252.77 → 255.37 | 270.18 → 272.83 |
| `Mesh(path-bridges-batch)` leaked objs / ROs / MiB | **125 / 610 / 35.19 MiB** | **0 / 0 / 0.00 MiB** | **0 / 0 / 0.00 MiB** |
| Leaked `RenderObject`s in post-saturation window | **74 (`21.98 MiB`)** | **0 (`0.00 MiB`)** | **0 (`0.00 MiB`)** |
| Browser errors | 0 | 0 | 0 |

### Spawn / startup warmup optimization (`836d2930`)

Profiling `?profile=1` on `18281ca0` (`navToFirstFrame = 35,553 ms`, `boot.prewarm = 20,575 ms`) revealed two major startup wastes:
1. `warmup.spells` (`3,734 ms`) and `warmup.initialScene` (`1,318 ms`) both called `renderer.compileAsync(scene, camera)` on the entire scene in the non-post-processed render context before `withSceneWarmup` compiled the real nested post-processing passes.
2. `withSceneWarmup` forced **377 empty (`count === 0`) `InstancedMesh` pools** (377 unique materials across unspawned biomes, fallback trees, ground details, forest debris, aquatic plants, and shore life) to `count = 1` and `visible = true`, causing `707` synchronous `nodeBuild` calls (`8,086 ms` CPU) and allocating hundreds of unused GPU buffers.

**Round 1 (`836d2930`):** Skip redundant standalone `compileAsync(scene)` passes on WebGPU when nested post-processing warmup is active; fan out editor, player, and reflection `collectRenderPipelines` in one `Promise.all`; and defer dormant (`count === 0`) biome/fallback/detail `InstancedMesh`es via `withSceneWarmup({ shouldDefer })` + `StreamedDrawPreparation` (`bindDrawPreparation` / `registerDeferredDraw`) so only active prototypes compile asynchronously on first non-zero population.

**Round 2 (`bf6ec414`, `578fd0ca`):**
- `bf6ec414`: Extended `deferDormantInstanced` in `src/main.js` to cover dormant `stylized-bush-*`, `stylized-rock-*`, `stylized-tropicalPlant`, and empty `stylized-flowers-*` pools, and wired `StylizedFlowerSlot.applyPendingRebuild` to register deferred flower meshes with `drawPreparation` on first `mesh.visible = true`.
- `578fd0ca`: CDP CPU profiling of `boot.terrain` (`11.02 s`, with `7.35 s` synchronous JS after `terrain.uploads`) revealed **`7.04 s` (98%)** was spent in `createBiomeUnderstoryPrototypes` (`4.77 s`) and `createForestDebrisPrototypes` (`2.27 s`) inside `meshDetailRefine.js` (`bakeContactAndNeighbourAO` `2.37 s`, `subdivideGeometryRedGreen` `1.67 s`, `sculptPositionKeyedRelief` `0.88 s`) and duplicate `ProceduralBarkTextures.js` baking (`1.29 s`). Eliminated string-keyed maps/sets in `meshDetailRefine.js` (uniform 1→4 fast path, 51/52-bit safe-integer keys, flat 3D spatial grid, dot-product pre-filter + saturation early-exit before `Math.sqrt`), and vectorized + cached `createProceduralBarkPixels` (1x height grid + periodic linear central differences instead of 5x `barkHeight` per pixel, zero per-cell Worley allocations, bounded pixel cache shared across callers).

| Spawn metric (`?profile=1`, frozen builds) | Before (`18281ca0`) | Round 1 (`836d2930`) | Round 2a (`bf6ec414`) | Round 2b (`578fd0ca`) | Total Change |
|---|---|---|---|---|---|
| `boot.terrain` wall time | 10,368 ms | 10,393 ms | 11,022 ms | **5,822 ms** | **-4.55 s (-43.8%)** |
| `navToAssets` wall time | 16,955 ms | 16,580 ms | 16,593 ms | **10,466 ms** | **-6.49 s (-38.3%)** |
| `boot.prewarm` wall time | 20,575 ms | 17,507 ms | 16,804 ms | **17,910 ms** | **-2.67 s (-13.0%)** |
| `navToFirstFrame` wall time | 37,932 ms | 34,477 ms | 33,804 ms | **28,795 ms** | **-9.14 s (-24.1%)** |
| `nodeBuild` ("other") count / CPU | 707 / 8,086 ms | 280 / 1,992 ms | 231 / 1,412 ms | **231 / 1,575 ms** | **-67.3% / -80.5%** |
| `nodeBuildAsyncWall` ("other") | 136 / 2,510 ms | 8 / 254 ms | 9 / 191 ms | **9 / 518 ms** | **-93.4% / -79.4%** |
| `createProgram` count | 891 | 451 | 449 | **449** | **-49.6%** |
| `createRenderPipeline` count | 561 | 246 | 245 | **245** | **-56.3%** |
| `createAttribute` / `createStorageAttribute` GPU buffers | 2,896 / 536 | 809 / 164 | 564 / 164 | **564 / 164** | **-80.5% / -69.4%** |
| Console / page errors | 0 | 0 | 0 | **0** | 0 |
| Remaining wall-time bottleneck | — | — | — | Dawn compiling the 792 KB terrain megashader (`3,694 ms` single `createProgram`) + `terrain.uploads` (`3,479 ms`) | Separate shader-splitting task |

---

## 5. Implementation changes (commit `18281ca0`)

- **Root-cause fix (Phase 4):**
  - Added `src/render/disposeRenderableObject.js` (`disposeRenderableObject`, `geometryByteLength`) to cancel `drawPreparation`, remove from parent, dispose geometry, and call `.dispose()` or `dispatchEvent({ type: 'dispose' })` on plain `THREE.Mesh`/`Line`/`Points` so Three.js `WebGPURenderer` releases `RenderObject`s immediately.
  - Wired `disposeRenderableObject` into `src/editor/stylized/path/PathBridgeView.js`, `src/editor/world/settlements/view/SettlementSkyline.js`, and `src/editor/construction/render/ConstructionGrowthResidency.js`.
  - Cleared dequeued slots (`this.completed[idx] = null`) in `src/editor/world/PreparedPlacementStore.js` so processed worker pages are immediately GC-eligible before compaction.
- **Opt-in QA counters (Phase 3 — plain numeric scalars, zero retained references):**
  - `PreparedPlacementStore.js`: `placementCompletedQueueEntries`, `placementCompletedQueueBytes`, `placementCompletedOldestMs`, `placementPinnedEntries`, `placementPinnedBytes` (alongside existing `placementPreparedArrayBytes` and `placementStaleResults`).
  - `WorldChunkWorkerClient.js`: `workerQueuedRequests`, `workerInFlightRequests`.
  - `InfiniteWorldStore.js`: `worldGeneratedTileCacheBytes`, `worldGeneratedHeightCacheBytes`.
  - `TerrainMaterialBakeCache.js` & `TerrainMaterialBakeRuntime.js`: `terrainMaterialBakeRetiredBytes`, `terrainMaterialBakeBuildsCompleted`, `terrainMaterialBakeEvictions`, `terrainMaterialBakeDisposals`.
  - `StagedGeometryUploads.js`: `stagedGeometryPendingUploadBytes`.
  - `InstancePoolGrowth.js`: `instancePoolGrowths`, `instancePoolCapacityAdded`.
  - `disposeRenderableObject.js`, `PathBridgeView.js`, `SettlementSkyline.js`: `renderableObjectsDisposed`, `renderableDisposedGeometryBytes`, `pathBridgeMeshesCreated`, `pathBridgeMeshesDisposed`, `settlementSkylinesDisposed`.

---

## 6. Regression tests & build verification

- Added `tests/movementMemoryRetention.test.js` (`5/5` passing):
  1. `disposeRenderableObject` dispatches `'dispose'` on plain `THREE.Mesh`, cancels `drawPreparation`, disposes geometry, and accounts bytes.
  2. `PathBridgeView` replacement and `dispose()` dispatch `'dispose'` and cancel `drawPreparation` on retired meshes.
  3. `SettlementSkyline` eviction, cancelled staged `install()`, and `clear()` dispatch `'dispose'` and cancel `drawPreparation`.
  4. `PreparedPlacementStore` nulls dequeued slots on mid-queue yield, drops stale/failed results cleanly, and reports completed-queue and pinned byte counters.
  5. `TerrainMaterialBakeCache` tracks `retiredBytes` and `InfiniteWorldStore` reports generated cache byte counters.
- Full test suite: `npm test` — **5,922 / 5,922 passed, 0 failed**.
- Production build: `npm run build` — **passed** (`4.46 s`).
- Natural UI check: `npm run check:natural-ui` — **passed**.
- ESLint: `0` errors in all modified/added files (1 pre-existing unrelated error in `test/understory-shadow-transmittance.test.js`).

---

## 7. Performance comparisons

- **Blocked by Windows lock screen:** Three alternating frozen before (`6d7ee8c2`, port `5271`) vs. after (`18281ca0`, port `5274`) headed `chunk-cross` A/B pairs aborted during startup focus activation (`Windows could not activate the owned benchmark browser`). Focus checks were not bypassed.
- **To run when the desktop is unlocked:** Serve frozen `6d7ee8c2` and `18281ca0` via `scripts/serve-world-visual-snapshot.mjs` and run 3 alternating pairs of `npm run qa:perf -- --headed --qa chunk-cross --warmup 8 --duration 20 --settle --url <server>`.

---

## 8. Remaining risks and blocked tests

1. **Unlocked headed A/B (`chunk-cross`)** — needed to sign off the `≤ 5%` p95/p99 frame-time gate.
2. **Pre-existing Three.js r187 device-loss disposal error** — `WebGPUAttributeUtils.destroyAttribute` throws during `WebGPURenderer.dispose()` on forced device loss (`count: 2`) on both `6d7ee8c2` and `18281ca0`; separate from this P0 leak, but blocks a green `run-renderer-recovery-qa.mjs` exit code.
3. **Other plain-`Mesh` disposal sites** — `ConstructionView.js` and `LocationStructureResidency.js` also dispose plain `THREE.Mesh` geometries during edits/location transitions; if those routes show retained `RenderObject`s in future soaks, wire them to `disposeRenderableObject`.
4. **Remaining stress matrix** — new-terrain soak, location revisits, dense-settlement soak, and steady-state WebGL soak.
5. **Concurrent session files untouched** — unrelated `test/understory-shadow-transmittance.test.js` lint error and `src/editor/stylized/AuthoredFoliageMaterial.js` impostor signature remain for their owning session.
