# Lab integration: shared plumbing and contract

Part of the [lab integration plan](lab-integration-plan-2027-01-01.md), which explains path prefixes, "measured here", sizes and
the order. This file covers PRs 1, 2, 23 and 26, and the contract every other track builds on.

## What is there today

| Fact | Where |
|---|---|
| Stones and Textures are pinned with short hashes, NPCs with a full one | `package.json` |
| `three` is aliased to `three/webgpu` and deduplicated | `vite.config.js` |
| Only the three NPC entries are in `optimizeDeps.include`, because Vite does not scan workers | `vite.config.js` |
| No `worker` section in the Vite config, so worker bundles use the default format | `vite.config.js` |
| Town meshes already travel as `{ slot, attributes, index }` with transferred buffers | `src/editor/world/settlements/view/SettlementMeshData.js` |
| A stable priority queue with cancel and reprioritise | `src/editor/world/WorkerPriorityQueue.js` |
| A derived data cache: SHA-256 keys, 64 MiB in memory, 256 MiB in IndexedDB, 16 MiB a record | `src/cache/`, `derivedCache` in `editor.config.yaml` |
| A worker that owns its own copy of that store | `src/editor/world/settlements/view/interior/RoomBakeStorage.js` |

The world builder is plain JavaScript without a type check. The contract's types live in a `.d.ts` file for editors and
readers, and tests hold the shapes.

## The contract

### Types

```ts
// src/labs/contract.d.ts (new)
/** 'workshop' is our own building generator, until PR 13. */
export type LabId = 'workshop' | 'stones' | 'textures' | 'npcs' | 'houses' | 'valleys' | 'simulator';
export type LabLevel = 'near' | 'middle' | 'far';

export interface LabAttribute { readonly array: Float32Array | Uint8Array | Uint16Array; readonly itemSize: number; readonly normalized: boolean }

/** The shape SettlementMeshData.js packs today, so its install path takes lab meshes unchanged. */
export interface LabPart {
  readonly slot: string;
  readonly attributes: Readonly<Record<string, LabAttribute>>;
  readonly index: Uint16Array | Uint32Array | null;
}
export interface LabMesh {
  readonly level: LabLevel;
  readonly parts: readonly LabPart[];
  readonly bounds: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] };
  readonly triangles: number;
  readonly bytes: number;
}

export type GroundSampler = (x: number, z: number) => { height: number; normal: readonly [number, number, number] } | null;
/** What crosses to a worker in its place. Row by row, x first. `NaN` where there is no ground. */
export interface GroundGrid { readonly minX: number; readonly minZ: number; readonly step: number; readonly columns: number; readonly rows: number; readonly heights: Float32Array }

/** One per lab. Runs in a worker or on the calling thread, touches no page, GPU or clock. */
export interface LabGenerator<Input, Recipe> {
  readonly id: LabId;
  /** Changes when the lab's generating code changes, not with every release. */
  readonly generatorVersion: string;
  readonly tiers: Readonly<Record<LabLevel, string | number>>;
  normalize(input: Input): Recipe;                       // throws LabError 'invalid_recipe' or 'unsupported_version'
  generate(recipe: Recipe, request: { levels: readonly LabLevel[]; options?: object; ground?: GroundGrid | null }): LabMesh[];
}

export interface LabBuildRequest {
  readonly levels: readonly LabLevel[];
  readonly options?: object;
  readonly ground?: GroundSampler | null;
  readonly priority?: number;                            // smaller is sooner: metres to the camera, as in the pool today
  readonly signal?: AbortSignal;
}
export interface LabBuilder {
  build(lab: LabId, input: unknown, request: LabBuildRequest): Promise<readonly LabMesh[]>;
  reprioritize(score: (job: { key: string; priority: number }) => number | undefined): void;
  readonly state: { queued: number; running: number; bytesPending: number; degraded: boolean };
  dispose(): void;
}
export declare function createLabBuilder(options: { workerFactory?: (() => Worker) | null; lanes?: number; cache?: { databaseName: string } | null }): LabBuilder;

export declare class LabError extends Error {
  readonly code: 'invalid_recipe' | 'unsupported_version' | 'generation_failed' | 'worker_failed' | 'disposed' | 'unknown_lab';
  readonly lab: LabId;
}
```

### Rules

| Topic | Rule | Why |
|---|---|---|
| **Lifecycle** | `idle → running → degraded → disposed`. Workers start with the first job. A worker that dies is replaced once; after a second death the builder is `degraded` and builds on the calling thread, one job a call | `SettlementMeshWorkerClient.js` already falls back this way: slower frames, same town |
| **One job, many callers** | Equal keys share one job. It is dropped only when every caller has left | `houses:src/library/three/HouseBuilder.ts` does this well |
| **Cancel** | Queued: removed, rejected with `signal.reason`. Running: cannot be stopped inside a synchronous generator; the caller is rejected at once, the result still goes to the cache | Same limit as `valleys:src/library/VegetationBuilder.ts` states |
| **Levels** | `tiers` maps our names to the lab's. The mapping is chosen by triangles | Houses' `near` is far heavier than ours; Valleys counts 0 to 3 |
| **Attributes** | three.js names: `position`, `normal`, `uv`, `color`, `bakedAo`. The adapter renames by wrapping the same array, never by copying. Extras keep their own names | Shaders and draw groups match by name |
| **Layout** | One mesh kind has one fixed set of attributes at every level | A different layout means another pipeline and no shared draw |
| **Space** | Metres, Y up, yaw in radians, origin at the object's foot. Floating origin is added at placement | As today |
| **Ground** | The caller's sampler is read into a `GroundGrid` on the main thread, at most 0.75 ms a frame, before the job is queued | A function cannot be posted. `ConstructionGroundPatch.js` already samples in slices of 0.75 ms |
| **Seeds** | Unsigned 32-bit integer from a stable placement id. Counters, time and `Math.random` are not allowed | Placements must not change with the order towns load |
| **Errors** | `LabError` for faults, `AbortError` for cancels. One bad recipe fails one variant, not a town | `SettlementPrototypePool.fail` relies on it |
| **Weather** | None in the contract | Stones, houses and trees wear our materials; the NPC crowd is lit by our lights. Nothing would read it |
| **Disposal** | `builder.dispose()` rejects what waits and ends workers. Meshes are plain arrays and need none. Whoever makes a `BufferGeometry` disposes it | One owner each |

### Cache keys

```js
// src/labs/labCacheKey.js (new)
createDerivedCacheKey({
  domain: 'drusniel.lab-mesh', schema: LAB_MESH_SCHEMA,   // our record layout; starts at 1
  lab: 'houses', generator: generator.generatorVersion,   // e.g. 'a1156ddc74cb194d'
  recipe, levels, options, ground: groundHash ?? 'flat',
});
```

`createDerivedCacheKey` in `src/cache/DerivedCacheKey.js` sorts keys and hashes with SHA-256, so key order does not matter.
The version is a hash of the generating sources, not the package version. `houses:scripts/generate-version.mjs` and Valleys'
`__GROWTH_VERSION__` do this already. It avoids needless misses: Stones moved 411 commits without changing any stone we use.

### Adapter sketches

```js
// src/labs/stones.js (new): PR 2 for the shape, PR 6 for the worker
import { generateStone, GENERATOR_VERSION } from '@drusniel/procedural-stone';   // version export: PR 5; until then the pin's hash
export const stones = {
  id: 'stones', generatorVersion: GENERATOR_VERSION, tiers: { near: 0, middle: 0, far: 0 },   // 136 to 250 triangles: one level
  normalize: ({ archetype, seed }) => ({ archetype, seed: seed >>> 0 }),
  generate: (recipe) => [stoneMesh(generateStone(recipe).mesh)],   // wraps positions, normals, tones, cavities, mosses, indices
};

// src/labs/houses.js (new): PR 11
export const houses = {
  id: 'houses', generatorVersion: GENERATOR_VERSION, tiers: { near: 'middle', middle: 'middle', far: 'far' },
  normalize: normalizeHouseRecipe,
  generate: (recipe, { levels }) => generateHouseLevels(recipe, unique(levels, tiers)).map(houseMesh),   // occlusion → bakedAo
};

// src/labs/valleys.js (new): PR 20, not needed since trees are grown when the assets are built
export const valleys = {
  id: 'valleys', generatorVersion: GROWTH_VERSION, tiers: { near: 1, middle: 2, far: 3 },
  normalize: ({ species, seed, age = 1 }) => ({ species, seed: seed >>> 0, age }),
  generate: (recipe, { levels }) => generateTree(recipe, levels.map((level) => tiers[level])).levels.map(treeMesh),
};
```

Three labs do not fit a mesh generator and keep a narrow adapter of their own:

```js
// src/labs/npcs.js (new): re-exports what src/editor/people/made/npcLibrary.js picks today, and createBuilder({ cacheBytes })
// src/labs/textures.js (new): loadSurfaceBaker(), loadProceduralMaterial(): the two dynamic imports of SettlementSurfaceLibrary.js
// src/labs/simulator.js (new): connect() → the library's worker client (PR 15)
```

NPCs keep their own builder: it has priorities, a cache in memory, motion data and shared materials that a generic one would
only repeat. It takes its number of workers from the same setting.

## PR 1: shared plumbing

**Goal.** Installs that name exact commits, one rule for lab workers in Vite, and a test that fails first when a lab is broken.

**Changes.**

| File | Change |
|---|---|
| `package.json` | Full hashes: stones `94a51a327c38e497caedf086b9547c4db57f7805`, textures `b3cea5e0532a545c684afe67f598ed7f84d0fc71` |
| `package-lock.json` | Written by `npm install`; the resolved commits must not change |
| `scripts/lib/lab-entries.mjs` *(new)* | One list, `LAB_ENTRIES`: every package entry a worker reaches |
| `vite.config.js` | `optimizeDeps.include` takes that list |
| `test/lab-packages.test.js` *(new)* | See below |
| `docs/status.md` | Rows for Stones, Textures and Valleys; Houses, NPCs and the Simulator have theirs |

**Before and after.**

```js
// Before
optimizeDeps: { include: ['@drusniel/procedural-npc', '@drusniel/procedural-npc/three', '@drusniel/procedural-npc/worker'] },
// After: scripts/lib/lab-entries.mjs (new) holds the list; the same file feeds the smoke test
optimizeDeps: { include: LAB_ENTRIES },
```

**The smoke test** imports each installed lab's root entry in Node and calls one pure function (`generateStone`,
`resolveNpc`; for Textures reading one preset is enough, since baking needs a GPU). It also checks that each GitHub pin
has 40 hex digits, that the lock has the same commit, and that only one `node_modules/three` exists.

**Not needed.** Rewriting the lock to HTTPS: npm tries HTTPS first for `github:` packages and records `git+ssh` anyway.
Notices: `THIRD_PARTY_NOTICES.md` already lists Stones, Textures and NPCs.

**Out of scope.** Any version change, `src/labs/`.

**Data, saves, cache.** None. **Rollback:** revert the commit.

**Accept when** `npm run test:fast`, `npm run lint` and `npm run build` pass, a clean install gives the same three commits, and
people still appear in a town in both `npm run dev` and `npm run preview`.

**Size** S. **Risk** low. **Depends on** nothing.

## PR 2: `src/labs/`

**Goal.** One door to the labs. No visible change.

**New files.** `src/labs/contract.d.ts`, `src/labs/LabError.js`, `src/labs/stones.js`, `src/labs/textures.js`, `src/labs/npcs.js`,
`src/labs/groundGrid.js`, `test/labs-contract.test.js`.

**Changed.**

| File | From | To |
|---|---|---|
| `src/editor/world/settlements/view/SettlementStoneMesh.js` | `@drusniel/procedural-stone` | `src/labs/stones.js` |
| `src/editor/world/settlements/surfaces/SettlementSurfaceLibrary.js` | Two dynamic imports | `src/labs/textures.js`, still dynamic |
| `src/editor/people/made/npcLibrary.js` | `@drusniel/procedural-npc` | `src/labs/npcs.js`, still loaded on demand |

**No barrel file.** An `index.js` that re-exports all adapters would pull every lab into whatever imports one. The startup
bundle today holds the stone library, because `SettlementPrototypePool.js` imports it directly.

**The guard.** `test/labs-contract.test.js` reads the imports of `src/` and fails on `@drusniel/` or `procedural-texture-lab` outside
`src/labs/` and worker entry files. It also runs every adapter against the rules: same input gives the same arrays, meshes have their
bounds and triangle count, bad input throws `LabError`.

**Out of scope.** The queue and the cache (PR 23), bumps.

**Rollback.** Revert. **Accept when** `npm test` passes, the first download in `npm run build` is no larger than before, and the
settlement tests give the same stones. **Size** M. **Risk** low. **Depends on** 1.

## PR 23: lab work queue and mesh cache

**Goal.** Town variants, and later walls, trees and rocks, are built by a small shared set of workers and kept between visits. It
pays off before any lab is swapped, because the generator we have goes through it first.

**New.** `src/labs/createLabBuilder.js`, `src/labs/lab.worker.js`, `src/labs/generators.js`, `src/labs/LabMeshCodec.js`,
`src/labs/labCacheKey.js`, `config/labs.yaml`, `scripts/generate-workshop-version.mjs`, `test/lab-builder.test.js`, `test/lab-mesh-cache.test.js`.

**Changed.** `SettlementMeshWorkerClient.js` keeps its interface and calls the builder. `src/cache/DerivedCacheKey.js` gets
`CACHE_DOMAINS.LAB_MESH`. Lab meshes have a database of their own
(`LabMeshStore.js`), so that they need not wait for terrain pages being written. `vite.config.js` gets
`worker: { format: 'es' }`, which dynamic imports inside a worker need in a production build.

```js
// Before: SettlementMeshWorkerClient.js, one worker for all houses
this.worker.postMessage({ id, style, kind, variant, architecture });
// After: same promise, same data
return this.builder.build('workshop', { style, kind, variant, architecture }, { levels: ['near', 'far'], priority, signal });
```

```js
// src/labs/generators.js: each lab becomes a chunk of its own, loaded by the first job that needs it
export const GENERATORS = {
  workshop: () => import('../editor/world/settlements/view/settlementGenerator.js'),   // our own, until PR 13
  stones: () => import('./stones.js'),
  houses: () => import('./houses.js'),
  valleys: () => import('./valleys.js'),
};
```

**Data flow.**

| Step | Thread | Owner of the buffers |
|---|---|---|
| Normalize, key, look for an equal job, queue by distance | Main | Only small plain data |
| Read the cache; on a hit, decode | Worker | Worker |
| On a miss, generate and measure | Worker | Worker |
| Encode for the cache: a copy of the bytes, made before anything is transferred | Worker | Worker, then IndexedDB |
| Reply with the transfer list | Worker to main | Main; the worker's views are empty |
| Make `BufferGeometry`, upload, reveal | Main, `SettlementPrototypePool.advance` | three.js |

The cache is read and written **in the worker**. `DerivedCache` on the main thread clones values on `put` and `get`, which would copy
megabytes in a frame. `RoomBakeStorage.js` shows the pattern: the worker opens an `IndexedDbDerivedCacheStore` of its own. Byte totals
are shared through the store's `meta` record, which was made for several tabs and serves several threads the same way.

**Lanes.** `lanes = clamp(1, 2, floor((cores - 1) / 4))`, set in `config/labs.yaml`. On 8 cores that is one, as today; on 12 or more, two.
Terrain takes up to `cores - 1` workers already (`WorldChunkWorkerClient.js`), so more lanes would slow the ground a player walks onto.
While a load is boosted, use both lanes. Each lane has at most one job running and one waiting, so distance still decides.

**One budget.**

| Store | Holds | Limit today | After |
|---|---|---|---|
| `drusniel-derived-cache` | Terrain, placement, skylines, HLOD clusters | 256 MiB | 256 MiB in all, of which lab meshes at most 96 MiB *(starting value)* |
| `drusniel-room-bakes` | Lit rooms | `diskBytes`, set only in a QA config | Unchanged |
| `drusniel-mountain-morphology` | Prepared mountains | 64 records | Unchanged |
| House Lab store | Finished houses | 160 MB by default | Never opened |
| `procedural-valleys-growth` | Grown plants | Off by default | Never opened |
| Stone packs in Cache Storage | Rock packs | None at all | Never opened; PR 17 writes to our cache |
| `simcity-dnd-worlds`, `simcity-dnd-world-content` | **The player's worlds** | None | Unchanged. Never evicted by us |
| `drusniel-world-sim` *(new)* | **Simulator saves** | None | About 2 MB a save, two saves (PR 15) |

Eviction stays least recently used, first inside a domain that is over its limit, then overall. Lab meshes are not kept in main-thread
memory: the GPU holds them, and town memory is a known problem ([status.md](../../status.md), movement memory).

**Limits to know.** A record may be 16 MiB. A library `near` cottage is 19.5 MB and would never be stored; `middle` and `far` together are
3.9 MB. Writes that cost over 50 ms are refused during play and accepted during a load.

**Version of our own generator.** `scripts/generate-workshop-version.mjs` hashes what the settlement generator imports, and writes the result to a file; a test fails when it is stale.
Without it, editing the workshop would show old houses. `scripts/lib/generator-hash.mjs` already follows imports for the QA profiles: reuse it with one entry, and let the caller name the
configuration that counts, because today it takes every file in `config/` and the lock. Add the new worker to its `GENERATOR_ENTRIES`, or QA runs will reuse stale profiles.

**Switch.** `config/labs.yaml`: `cache: true`, `lanes: auto`; `?labCache=0` for A/B runs. **Fallback:** no worker or no IndexedDB means the same
meshes, built later. **Rollback:** `cache: false`; the domain can be cleared without touching saves.

**Tests.** The new ones, plus `test/settlement-mesh-worker-client.test.js`, `test/settlement-pool-queue.test.js`,
`test/derived-cache-core.test.js`, `test/worker-priority-queue.test.js`, and in a browser `npm run qa:ddc`.

**Accept when**

1. Fresh and cached meshes are equal byte for byte for one variant of each archetype.
2. On the second visit to a town with the same profile, at least 95% of its variants come from the cache.
3. Time from entering range to `SettlementPrototypePool.pending === 0` falls on that second visit. Today's value: to measure.
4. The first visit is no slower than the noise between two identical runs, and terrain chunks arrive as fast as before.
5. A write failure, a full disk and a killed worker each leave the town complete.

**Size** M. **Risk** medium: every town building goes through it. **Depends on** 2.

**How to measure.** New counters `labBuildMs`, `labCacheHits`, `labCacheReadMs` and `labQueueWaitMs` in `PerfCounters`; today
`settlementGeometryPrepMs` counts only main-thread work. Then `npm run qa:perf -- --headed --settle` twice with the same
`--user-data-dir`, by the [performance guide](../../guides/qa/perf-qa-2026-12-22.md).

## PR 26: prebuilt packages

**Goal.** `npm install` downloads finished packages and builds nothing.

**In each lab.** A script that runs its checks, packs, and attaches the `.tgz` to a GitHub release. Run by hand, since there is no CI
here. Stones has `release:npm`, and Textures already stages `@drusniel/ptl-runtime`, which has three.js as a peer.

```jsonc
// Before
"@drusniel/procedural-stone": "github:danielsobrado/drusniel-procedural-stones#94a51a327c38e497caedf086b9547c4db57f7805"
// After: the lock adds an integrity hash
"@drusniel/procedural-stone": "https://github.com/danielsobrado/drusniel-procedural-stones/releases/download/v0.1.0-beta.2/drusniel-procedural-stone-0.1.0-beta.2.tgz"
```

**Watch for.** A changed release file breaks the lock's hash, which is what we want: never replace a file, make a new release.
`.mcp.json` starts `house-lab` and `npc-lab` from checkouts beside this one and is not affected.

**Measure.** `npm ci --cache <new empty folder>`, three times before and after, on the same PC. Today's time: to measure. Known only
from the House Lab: its "town" sub-install takes about 2 minutes, by its own notes.

**Size** M. **Risk** low. **Depends on** 1, and on your answer to the [first open decision](lab-integration-plan-2027-01-01.md#1-how-the-labs-are-delivered).
**Rollback:** the commit pins.

## Bundles and one three.js

- **three.js stays one copy.** Stones, NPCs, Houses and Valleys list it as a peer. Textures does not until PR 3. The smoke test counts copies.
- **Check in the production build,** not only in development: list the chunks of `npm run build` and look for three.js in more than the main chunk and
  the workers. Workers do hold their own; `settlementMesh.worker.js` already imports `three/webgpu`.
- **Labs load on demand:** NPCs and Textures do. Stones moves to the worker in PR 6. Houses, Valleys and the Simulator start that way.
- **Sizes: to measure.** `ptl-runtime` has a budget of its own: 400,000 bytes, 120,000 compressed.
