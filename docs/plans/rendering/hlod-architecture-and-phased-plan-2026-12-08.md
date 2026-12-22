# Hierarchical Level-of-Detail (HLOD) Architecture & Phased Plan

**Date:** 2026-12-08  
**Baseline:** `main` (`39326a3d`)  
**Related docs:** [perf-qa-2026-12-22.md](../../guides/qa/perf-qa-2026-12-22.md), [derived-data-cache-plan-2026-12-08.md](../performance/derived-data-cache-plan-2026-12-08.md), [foliage-lod-and-shadow-roadmap-2026-12-01.md](../vegetation/foliage-lod-and-shadow-roadmap-2026-12-01.md), [settlement-district-hlod-2026-12-08.md](../../reports/settlements/settlement-district-hlod-2026-12-08.md), [workshop-geometry-framework-2026-08-19.md](../../guides/workshop/workshop-geometry-framework-2026-08-19.md)

---

## 1. Executive Summary

**Implementation Status (2026-12-08):** Phases 0–5 are now implemented on `main`:
- **Phase 0:** Fixed the blocking pre-existing `sampleSnowDeformBilinear` WGSL `nodeUniform0` compile error (`src/editor/stylized/deformation/GpuSnowDeformNodes.js`), added `?hlod=0|1`, `?hlodDomains=...`, and `?districtLod=0|1` runtime/QA overrides, and enabled `districtLod.enabled: true` in `config/settlement-visual-quality.yaml` (opt-out via `?districtLod=0` / `?hlod=0` for matched A/B).
- **Phase 1:** Added screen-space geometric error projection (`projectedScreenErrorPixels`, `wantsHlodProxyByScreenError` in `src/editor/stylized/lod/projectedLod.js`), upgraded `HlodProxyCoordinator` to a hierarchical parent→children zero-hole coordinator with `PerfCounters` publishing, added `worldPartition.hlod` config (`editor.config.yaml` / `WorldPartitionConfig.js`), switched `SettlementDistrictLod` onto SSE + hysteresis, eliminated per-district worker `BufferGeometry` allocations (`computeVertexRangeBounds`), and added single-draw `wholeMesh` distant batching in `SettlementSkyline.js` (collapsing distant 69-district cities from 69 draws to 1).
- **Phase 2:** Implemented SHA-256 recipe-addressed DDC persistence for `drusniel.settlement` (`SettlementSkylineRecipe.js`, `SettlementSkylineCodec.js`, wired into `SettlementPlanPreparation.js` with local terrain-override invalidation) and `drusniel.hlod-cluster` (`HlodClusterRecipe.js`, `HlodClusterCodec.js`). Real Chromium IndexedDB benchmark (`scripts/run-ddc-bench.mjs`): `drusniel.settlement` cold **991.6 ms → 35.1 ms** warm (**28.25× speedup**, **3.95 MB** compression savings; **7,200.8 ms → 103.4 ms** overall warm reload).
- **Phase 3:** Implemented semantic compound construction HLOD (`ConstructionCompoundHlod.js`, `ConstructionCompoundHlodView.js`, `ConstructionCellProvider.js`) and wired `compound ↔ shell` SSE handoffs into `ConstructionLodController.js` without masonry decimation or mesh-to-component inference.
- **Phase 4:** Implemented `256 m` `meshoptimizer`-simplified landmark rock outcrop cluster HLODs (`RockClusterHlodBuilder.js`, `RockClusterHlodView.js`) and conservative terrain-ridge horizon culling (`HlodHorizonCuller.js` wrapping `MinHeightPyramid` + `isTargetTerrainOccluded`).
- **Phase 5:** Implemented `512 m` opaque non-alpha-tested forest canopy stand HLODs (`CanopyStandHlodView.js`, `640 m – 3,000 m`, zero `alphaTest` overdraw, canonical Azgaar biome IDs `0–12` and `32–254`).

*Headed hardware WebGPU A/B runs on `settlement-approach`, `construction-ring`, and `chunk-cross` remain to be executed when the desktop foreground is free (`npm run qa:perf -- --headed --qa settlement-approach --hlod 0` vs `--hlod 1`).*

This plan adapts Hierarchical LOD principles to Drusniel's **actual WebGPU + TSL + deterministic-worker architecture**—deliberately rejecting generic Unreal/GLTF baked-texture-atlas patterns that would violate Chromium's 4 GB V8 heap ceiling or fight the engine's procedural TSL surface shaders.

---

## 2. Codebase Grounding & Gap Matrix

| Subsystem | Verified Existing Implementation | Remaining HLOD Gap |
| --- | --- | --- |
| **World Partition & Residency** | `src/world-partition/WorldPartitionManager.js` manages `128 m` (`64 × 64` tiles at `2 m`) canonical `WorldCell` records (`UNLOADED → REQUESTED → GENERATING_LOADING → CPU_READY → GPU_READY → ACTIVE → RETAINED → EVICTING`) via `StreamingScheduler.js` and `ResidencyBudget.js`. | `SettlementCellProvider`, `VegetationCellProvider`, and `ObjectCellProvider` currently perform `ResourceRefCache` accounting and shader prewarm hints rather than driving live HLOD proxy handoffs. No `ConstructionCellProvider` exists yet. |
| **Atomic Proxy Handoff** | `src/world-partition/providers/HlodProxyCoordinator.js` implements cell-level proxy state and `verifyNoHoles()`. `src/render/preparation/StagedDrawPublication.js` gates mesh visibility on `DrawPreparation`. | `new HlodProxyCoordinator()` in `src/main.js` (`#L1943`) has no callback wired and only tracks flat `cellKey` entries—not multi-cell entities or hierarchical district/cluster keys. |
| **Derived Data Cache (DDC)** | `src/cache/DerivedCache.js` + `IndexedDbDerivedCacheStore.js` provide `DRSNDDC\0` binary envelopes, SHA-256 recipe/payload hashes, gzip compression, byte watermarks, and `PerfCounters` metrics for `drusniel.terrain-page` (169× warm speedup) and `drusniel.vegetation` (75× warm speedup). | `CACHE_DOMAINS.SETTLEMENT` (`ARTIFACT_TYPE.SETTLEMENT = 3`) is reserved in `DerivedCacheKey.js` (`#L6-L19`) without a recipe/codec; no `drusniel.hlod-cluster` domain exists yet for rock, canopy, or construction cluster payloads. |
| **Settlements** | `SettlementSkyline.js` + `SettlementSkylineData.js` generate town massing off-thread with TSL procedural facade/roof shading (`paintedMassing`, zero texture VRAM). `SettlementDistrictLod.js` splits towns (`>= 96` buildings) into contiguous `96 m` district index ranges (`config/settlement-visual-quality.yaml`). | `districtLod.enabled` is `false` pending headed WebGPU A/B verification; switching uses fixed distances (`360 m / 440 m`) instead of screen-space error (SSE); massing buffers are not persisted in DDC or tracked by `HlodProxyCoordinator`. |
| **Forests & Understory** | `TreeLodAssembler.js`, `GpuTreeImpostorBatch.js`, and `RegionalImpostorResidency.js` render near meshes (`meshRadius: 1`), fallback polyhedral proxies (`StylizedProxyGeometry.js`), and GPU-culled `8×2` (`128 px`) KTX2 impostors (`impostorRadius: 5`, `640 m`). `canopyCluster.js` already computes deterministic connected-component lobe clusters (`aggregateCanopyClusters`). | `clusterPixels` is `0` (disabled). Beyond `640 m`, forests drop out onto bare `farTerrain`. Closed-stand GPU cost is dominated by near-crown alpha-test overdraw (`10–16` layers/px in `core-rainforest`), so far canopy HLOD is a vista/horizon feature sequenced after Foliage Roadmap P0/P1. |
| **Rocks & Geology** | `StylizedRockView.js` draws biome rocks and `rockFormations.js` outcrops (`4.5–8.5×` scaled prototypes in the same instanced meshes) in one effective near tier out to `meshRadius: 3` chunk rings (~384 m); it does not use `GeologyLodBatches`. `GeologyLodBatches.js` + `GeologyAdmission.js` (1 near + 4 far sector draws per kind) serve only the alpine rock, serac and iceberg views, behind `geologyLod: false` / `regionalGeologyAdmission: false` (`config/render-enhancements.yaml`). Measured rock GPU cost is small (0.09–0.20 ms, long-run queue item 28). | No `L2` merged/simplified cluster proxy exists for major rock formations, cliff outcrops, or boulder fields beyond instanced residency rings. |
| **Constructions & Workshop** | `ConstructionLodController.js` classifies modules via `moduleProjectedPixels` across `near` → `coarse` (`ConstructionStoneLodReducer.js`) → `shell` (`resident.shellMesh` module ribbon + `entry.shellMesh` fallback). `ObjectLodController.js` uses `projectedLod.js` + `ObjectLodHierarchy.js`. | Large multi-module castles and compound `WorkshopInstance` sites have no `L2` unified compound massing proxy derived from semantic `ResolvedWorkshopModel` / `ConstructionPlan` state, and are not registered as World Partition HLOD providers. |
| **Visibility & Occlusion** | `projectedLod.js` provides `projectedPixelHeightAt`, boundary-hysteresis `selectLodBand`, and `advanceLodTransition`. `TerrainHorizonOcclusion.js` proves heightfield box occlusion via `MinHeightPyramid`. `GpuOcclusion.js` provides `three` r187 indirect Hi-Z culling (`enabled: false` by default). | `projectedLod.js` lacks a geometric-error (`meters → pixels`) selector for simplified/massing proxies, and `TerrainHorizonOcclusion` is not yet used to suppress distant HLOD clusters behind mountain ridges. |

---

## 3. Hard Architectural Invariants & Non-Goals

Every phase in this plan must uphold the repository's non-negotiable engineering rules:

1. **No Per-Cluster Baked Texture Atlases or Runtime GLTF Blobs:**
   - Do **not** port Unreal's `FlattenMaterial` diffuse/normal texture baker for settlements, constructions, or rocks.
   - Settlements, workshop constructions, and rock clusters must shade via **vertex attributes/colors + existing TSL procedural surface nodes** (`paintedMassing`, `buildingShadeEmission`, `rockWeathering`, `rockSnowSurface`, `WorkshopPalettes`). This keeps proxy texture VRAM at **zero**, prevents blurry mega-atlases, and keeps WebGPU render-pipeline counts bounded (baseline: `140` on `chunk-cross`, `80` on `bog-cross`).
   - Foliage continues using shared species KTX2 impostor atlases (`TreeImpostorBaker.js`) and vertex/biome palette ramps.
2. **4 GB V8 Heap Discipline:**
   - Chromium's pointer-compressed V8 heap hard-caps each tab around `4,192 MB` ([perf-qa-2026-12-22.md](../../guides/qa/perf-qa-2026-12-22.md#L670-L681)).
   - Sub-clustered HLOD meshes must **share contiguous CPU backing typed arrays via index/draw ranges** (matching `SettlementDistrictLod.validDistrictRanges`) or release CPU staging arrays once GPU buffers upload and DDC writes complete.
   - Worker-to-main-thread transfers must use transferable `ArrayBuffer`s with zero intermediate object-per-vertex churn.
3. **Semantic Workshop & Construction Ownership (`AGENTS.md`):**
   - Canonical workshop/construction state is strictly semantic (`WorkshopDocument` → `ResolvedWorkshopModel` → `GeometryPlan`; `ConstructionRecord` → `ConstructionPlan`).
   - Compound construction/workshop HLOD proxies **must** be generated directly from semantic volumes (envelopes, roofs, wall spines, towers) in a worker—**never** by running mesh-to-component inference or runtime QEM triangle decimation over generated individual masonry stone meshes.
4. **Canonical Azgaar Biome Compatibility (`AGENTS.md`):**
   - Far HLOD canopy, geology, and snow/weathering tinting must sample canonical Azgaar biome IDs (`0–12` standard, `32–254` deterministic custom regional biomes via `BiomeLooks.js`) without collapsing biomes into legacy generic terrain groups.
5. **WebGPU Runtime & Pass Discipline:**
   - Zero GPU-to-CPU readbacks in gameplay (`GpuOcclusion` diagnostics stay QA-only).
   - HLOD materials must **never** sample `viewportDepthTexture` or `viewportOpaqueMipTexture` (which trigger a binary full-frame color/depth/mip copy penalty across the entire scene).
   - Every cold HLOD mesh/material activation must pass through `StagedDrawPublication` (`WAIT_FOR_DRAW_PREPARATION`) and `StreamingScheduler` frame budgets (`mainThreadBudgetMs: 2.0`, `maxGpuCommitsPerFrame: 1`).
6. **Visual-Only Proxies (Strict Simulation & Collision Separation):**
   - HLOD proxies never own gameplay state, simulation entities (`AuthoritativeEntityIndex`), navmesh, or physics colliders (`CollisionWorld`, `SettlementCollisionProvider`, `RockCollisionProvider`, `TreeCollisionProvider`).
7. **Floating-Origin Invariance:**
   - Cluster IDs, DDC keys, and local vertex buffers are authored in canonical cluster-local or site-local coordinates. Floating-origin snaps (`floatingOriginThreshold: 4096 m`) translate only cluster root `Group`/`Mesh` transforms without rebuilding or invalidating HLOD geometry.

---

## 4. Target HLOD Architecture

### 4.1 Spatial Hierarchy & Deterministic Cluster Addressing

Drusniel uses two complementary deterministic clustering schemes so grid-streamed scatter and multi-cell authored/imported sites each align with their canonical owners:

```mermaid
flowchart TD
  subgraph Grid["Partition-Aligned Hierarchy (Scatter Domains)"]
    L0Cell["L0 WorldCell (128 m × 128 m)\ncellKey = cx:cz"]
    L1Cluster["L1 Macro Cell (2 × 2 cells = 256 m)\nhlod:geology:L1:bx:bz"]
    L2Cluster["L2 Region Cell (4 × 4 cells = 512 m)\nhlod:canopy:L2:rx:rz"]
    L0Cell --> L1Cluster --> L2Cluster
  end

  subgraph Site["Site-Local Hierarchy (Coherent Entities)"]
    L0Site["L0 Buildings / Modules\nSettlementTierPublication / Masonry"]
    L1Site["L1 District / Module Shell\n96 m SettlementDistrictLod / module.shellMesh"]
    L2Site["L2 Whole-Site Proxy\nSettlementSkyline / Compound Workshop Shell"]
    L0Site --> L1Site --> L2Site
  end

  L1Cluster --> Coord["HlodProxyCoordinator\n+ StagedDrawPublication"]
  L2Cluster --> Coord
  L1Site --> Coord
  L2Site --> Coord
```

- **Partition-aligned grid clusters (`2^L × 128 m`):**
  - `bx = Math.floor(cx / 2)`, `bz = Math.floor(cz / 2)` (`256 m` `L1` cells for rock-formation clusters and compound placed-object clusters).
  - `rx = Math.floor(cx / 4)`, `rz = Math.floor(cz / 4)` (`512 m` `L2` cells for beyond-impostor forest canopy stands out to `2.5–4 km`, layering cleanly over `farTerrain.innerRadiusMeters: 256`).
- **Site-local clusters:**
  - `settlement:<id>:district:<dx>,<dz>` (`96 m` cells from `SettlementDistrictLod.js`) rolling up to `settlement:<id>:skyline` (`SettlementSkyline.js` out to `3,200 m`).
  - `construction:<id>:module:<mid>` (`L1` ribbon shell) rolling up to `construction:<id>:compound` or `workshop-site:<cellGroup>` (`L2` semantic compound massing shell).

### 4.2 Representation Ladder by Content Family

| Content Family | `LOD0` (Near Detail) | `LOD1` (Mid / Per-Unit Proxy) | `LOD2` (Cluster / District HLOD) | `LOD3` (Macro / Horizon) | Shadow & Pass Policy |
| --- | --- | --- | --- | --- | --- |
| **Settlements** | Instanced architectural kits, trim, windows, doors, interiors, paving (`SettlementView`) | Per-house coarse tiers (`SettlementHouseLod`) | **96 m District Massing** (`SettlementDistrictLod`: shared buffer, local index range, TSL `paintedMassing`) | **Whole-Town Skyline** (`SettlementSkyline`, `560 m – 3,200 m`) | Far sun cascade (`FarCascadeAdmission`) on `LOD2` within shadow range; main-pass only on `LOD3`; excluded from planar water reflection beyond `ReflectionAdmission` budget. |
| **Constructions & Workshop** | Full procedural stone masonry + openings + details (`near` band) | Coarse stone reducer (`coarse`) → per-module ribbon (`shellMesh`) | **Semantic Compound Shell** (worker-derived low-poly envelope + roof/tower prisms from `ResolvedWorkshopModel` / `ConstructionPlan`, TSL palette material) | Merged site silhouette (optional for mega-citadels `> 1.5 km`) | `near`/`coarse` cast sun shadows; `shell` / `LOD2` cast far-cascade shadow only when bounding height `>= 6 m`, else `castShadow: false`. |
| **Rocks & Outcrops** | Near instanced biome rocks + volumetric snow caps (`StylizedRockView`) | Far-sector instanced rocks (`GeologyLodBatches`, 4 sectors/kind, no snow-cap mesh) | **Outcrop Cluster Hull** (`256 m` `L1` cell: worker-merged & `meshoptimizer`-simplified formation keystones + skirted talus envelope, TSL `rockWeathering` + analytical snow) | `farTerrain` slope-classified rock/scree/snow shader (`256 m – 60 km`) | `LOD0–1` cast shadows per config; `LOD2` casts far-cascade shadow only for landmark formations (`height >= 10 m`). |
| **Forests & Understory** | Authored near tree trunks/crowns + near bushes (`meshRadius: 1`) | **Trees:** GPU-culled `8×2` KTX2 impostors (`impostorRadius: 5`, `640 m`) + morphology fallback proxy.<br>**Bushes:** Ring-2 proxy hulls (`proxyRadius: 2`). | **Canopy Stand Lobes** (`512 m` `L2` cell, `640 m – 3,000 m`: instanced/merged volumetric lobe shells from `aggregateCanopyClusters`, C2 TSL foliage lighting + `groveSeed` tint) | Biome canopy albedo/roughness baked into `farTerrain` | `LOD2` canopy lobes receive CSM + atmospheric perspective, never cast per-tree shadows, and have **zero alpha-test cutout** (opaque shells = 1 overdraw layer). |

### 4.3 Unified Screen-Space Error (SSE) Selection & Horizon Culling

Distance-only cutoffs misbehave across FOV changes, `1280×720` vs `2560×1440` viewports, and steep elevation differences (e.g., a low fishing hamlet vs. a tall cathedral district at `400 m`).

1. **Extend `src/editor/stylized/lod/projectedLod.js` with SSE projection:**
   - Every built HLOD cluster or district records a conservative `geometricError` ($\varepsilon_{\text{geom}}$, in world metres) alongside its bounding `sphere` (`center`, `radius`):
     - *Parametric massing (`SettlementDistrictLod`, compound workshop shell):* maximum omitted architectural protrusion/eave/trim deviation from the massing planes (typically `0.75 m – 1.8 m` depending on building profile).
     - *Mesh-simplified outcrop hull (`meshoptimizer`):* world-space absolute deviation returned by simplification plus skirt margin.
     - *Canopy stand lobe:* mean crown-gap envelope deviation (`~2.0 m – 3.5 m`).
   - Compute projected screen-space error in pixels using `cameraProjection(camera)` already cached in `projectedLod.js`:
     $$\text{pixelError} = \frac{\varepsilon_{\text{geom}} \cdot H_{\text{viewport}}}{\text{projection}(camera) \cdot \max(0.001,\, \|\mathbf{p}_{\text{cam}} - \mathbf{c}_{\text{sphere}}\| - r_{\text{sphere}})}$$
   - Demote detail → HLOD proxy when $\text{pixelError} \le \tau_{\text{max}} \cdot (1 - h)$; promote HLOD proxy → detail when $\text{pixelError} > \tau_{\text{max}} \cdot (1 + h)$, preserving boundary-wise hysteresis (`hysteresisRatio`, default `0.15`) and quantized camera-state throttling (`evaluationHz: 20–30 Hz`).
2. **CPU Terrain-Horizon Occlusion (`TerrainHorizonOcclusion.js`):**
   - Build/maintain a coarse `MinHeightPyramid` over the macro terrain heightfield (and streamed height overrides).
   - During the throttled HLOD evaluation tick (`20 Hz`), test distant `LOD2/LOD3` cluster AABBs (`distance > 512 m`) against the camera source box. Clusters provably hidden behind mountain ridges skip proxy installation and set `mesh.visible = false`, saving vertex/fill work in mountainous realms (such as Stonehold) at negligible CPU cost.

### 4.4 Hierarchical `HlodProxyCoordinator` & Zero-Hole Handoff

Upgrade `src/world-partition/providers/HlodProxyCoordinator.js` from an unwired per-cell boolean map to an active, hierarchical coverage coordinator:

1. **Parent-Child Coverage Graph:**
   - Register HLOD proxy nodes (`proxyId`) with their covered child keys (`children: Set<childKey>`), e.g.:
     - `settlement:18:skyline` covers `{ settlement:18:district:0,0, ... }` (when `districtLod` is active) or `{ settlement:18:site }`.
     - `settlement:18:district:0,0` covers the detailed building tier publications for district `0,0`.
     - `hlod:geology:L1:4:-2` covers `{ 8:-4, 9:-4, 8:-3, 9:-3 }` rock formation slots.
2. **Two-Phase GPU-Ready Handoff (`StagedDrawPublication`):**
   - **Approaching (Proxy → Detail):**
     1. SSE crosses promotion threshold → child detail requested via `WorldPartitionManager` / domain worker.
     2. Child reaches `CPU_READY` → **proxy remains visible**.
     3. Child buffers upload and shaders compile via `DrawPreparation` / `StagedDrawPublication` (`GPU_READY`) → **proxy remains visible**.
     4. All children covered by `proxyId` report `GPU_READY` & published → atomic frame-boundary flip (or optional bounded `screenDither.js` crossfade of `<= 220 ms` when GPU frame headroom allows): children `ACTIVE`, `proxy.visible = false`.
   - **Retreating / Evicting / Failing (Detail → Proxy):**
     1. Ensure `proxyId` itself is `GPU_READY` (prewarmed when entering the outer hysteresis band).
     2. Set `proxy.visible = true` **before** any child transitions to `EVICTING` or retires its instance rows.
     3. On worker failure or cancelled draw preparation (`onChildFailed`), `proxyId` immediately retains or restores visibility.
3. **Continuous Invariant Verification:**
   - `verifyNoHoles()` checks every active proxy node in QA builds: `(proxyVisible || allChildrenActive) === true`. Any violation increments `PerfCounters` (`hlodHoleCount`) and fails HLOD QA gates.

### 4.5 DDC Persistence & Invalidation DAG (`src/cache/`)

All expensive CPU-generated HLOD geometry buffers persist through `DerivedCache` (`src/cache/DerivedCache.js`), strictly storing **plain typed arrays + scalar bounds/error metadata** (never Three.js objects or `GPUBuffer` handles).

| DDC Domain | Schema & Artifact ID | Payload Contents | Canonical Recipe Inputs (Invalidation Key) |
| --- | --- | --- | --- |
| `CACHE_DOMAINS.SETTLEMENT` (`drusniel.settlement`, already reserved) | `CACHE_SCHEMA.SETTLEMENT = 1`, `ARTIFACT_TYPE.SETTLEMENT = 3` | Compact binary codec (`SettlementSkylineCodec.js`): `positions` (`Float32Array`), `normals` (`Int8Array` octahedral or `Float32Array`), `colors` (`Uint8Array` RGB normalized), `indices` (`Uint16Array`/`Uint32Array`), `sphere`, `geometricError`, and `districts[]` (`key`, `vertexStart`, `vertexCount`, `indexStart`, `indexCount`, `sphere`, `geometricError`). | Settlement definition fingerprint (`burgId`, seed, population, culture/style profile), `DISTRICT_LOD` cell size, visual-quality skyline schema version, and local terrain height/tile overrides overlapping the settlement footprint. |
| `CACHE_DOMAINS.HLOD_CLUSTER` (`drusniel.hlod-cluster`, new) | `CACHE_SCHEMA.HLOD_CLUSTER = 1`, `ARTIFACT_TYPE.HLOD_CLUSTER = 4` | Compact binary codec (`HlodClusterCodec.js`): cluster `kind` (`construction` \| `geology` \| `canopy`), `positions`, `normals`, `colors`/packed attributes, `indices` (or compact lobe instance table for canopy stands), `sphere`, `aabb`, `geometricError`. | **Constructions:** semantic `ResolvedWorkshopModel` / `ConstructionPlan` hash + style key + local ground heights.<br>**Geology:** generator version, `baseTerrainHash`, `2×2` cell `(bx, bz)`, rock-formation config hash, local height/tile overrides.<br>**Canopy:** `4×4` cell `(rx, rz)`, placement config hash, local `forestEdits` + terrain overrides. |

**Invalidation & Memory Rules:**
- Follows the proven `WorkerBackedWorldStore` / `PreparedPlacementStore` pattern: check `worldStateEpoch`, `baseTerrainRevision`, and local edit hashes **before and after** async IndexedDB reads so stale completions are discarded.
- Editing terrain, chopping trees (`forestEdits`), or modifying a workshop building invalidates **only** the single `L1`/`L2` cluster or settlement whose spatial bounds overlap the edit.
- Admission respects `derivedCache.admission.minGenerateMs` (`1.5 ms`) and `maxPendingWrites` backpressure; deleting `drusniel-derived-cache` affects warm-load latency only, never authoritative world state.

### 4.6 Configuration Schema (`editor.config.yaml`)

Keep all numeric thresholds, budgets, and feature toggles out of implementation code and validated in `src/world-partition/WorldPartitionConfig.js` + `src/config/SettlementVisualQualityConfig.js`:

```yaml
worldPartition:
  # ... existing residency / prediction / scheduler / memory blocks ...
  hlod:
    enabled: true
    evaluationHz: 20
    hysteresisRatio: 0.15
    horizonOcclusion:
      enabled: true
      minDistanceMeters: 512
      maxSubdivisions: 4
    settlements:
      maxScreenErrorPixels: 6.0
      skylineMaxRadiusMeters: 3200
      maxResidentSkylines: 8
    constructions:
      enabled: false          # Enabled after Phase 3 A/B acceptance
      maxScreenErrorPixels: 5.0
      maxRadiusMeters: 2400
    geology:
      enabled: false          # Enabled after Phase 4 A/B acceptance
      clusterCells: 2         # 2x2 WorldCells = 256 m
      maxScreenErrorPixels: 7.0
      maxRadiusMeters: 2000
    canopy:
      enabled: false          # Enabled after Foliage Roadmap P0/P1 + Phase 5 A/B
      clusterCells: 4         # 4x4 WorldCells = 512 m
      maxScreenErrorPixels: 8.0
      minRadiusMeters: 640    # Handover from impostorRadius: 5 (5 * 128 m)
      maxRadiusMeters: 3000
```

Add matching QA query-parameter overrides in `src/editor/performance/qa/parseQaParams.js` (`?hlod=0|1`, `?hlodDomains=settlements,constructions,geology,canopy`) so locked-binary A/B comparisons require no config-file edits between runs.

---

## 5. Phased Implementation Plan

Phases are ordered by **measured bottleneck priority and engineering leverage**, starting with closing open empirical evidence on existing code before adding new proxy builders.

### Phase 0 — Baseline Capture & Native Acceptance of `SettlementDistrictLod`
**Goal:** Establish authoritative hardware WebGPU baselines and close the pending native verification of the already-implemented 96 m district HLOD ([settlement-district-hlod-2026-12-08.md](../../reports/settlements/settlement-district-hlod-2026-12-08.md)).
- **Status (2026-12-08):** offline checks pass; the headed A/B is queued as item 43 in the [long-run queue](../../queue/long-run-queue-2026-12-23.md).
- **Scope:**
  - No URL override or new counters were needed. Arm B is the unreferenced commit `refs/qa/district-lod-on` (one YAML line). The report already carries `skyline.districts`, `skyline.visibleDistricts`, `districtProxyTargets` and `houseLod` under `preparation.*.settlements`, and `scripts/parse-perf-qa.mjs` prints them.
  - Run headed RTX 4080 WebGPU A/B captures (`districtLod: false` vs `true`) on `settlement-approach --revisit --turn-on-revisit` with `--settle --gpuTimings 1 --resources`. (`object-town` places objects without `SettlementView`, so it cannot exercise districts.)
  - Inspect visual transitions at `1280×720` and `2560×1440` for roofline popping, massing-over-detail overlap, shadow continuity, and floating-origin rebase stability.
- **Exit Gate:** Documented A/B report in `docs/qa/`; enable `districtLod` by default only if approach frame pacing (`p95`/`p99`) or draw/CPU cost improves without near-street regression or visual holes.

### Phase 1 — Hierarchical `HlodProxyCoordinator` Wiring & Unified SSE Switching
**Goal:** Replace disconnected distance checks with unified screen-space-error (SSE) selection and real `HlodProxyCoordinator` coverage tracking.
- **Modules to Create / Modify:**
  - `src/editor/stylized/lod/projectedLod.js`: add `projectedScreenErrorPixels()` and unit tests across perspective, orthographic, zoom, FOV, and resolution changes.
  - `src/world-partition/providers/HlodProxyCoordinator.js`: add hierarchical parent→children registration (`registerProxyNode`, `onChildGpuReady`, `onChildEvicting`, `onChildFailed`), `StagedDrawPublication` readiness hook, and `PerfCounters` gauges (`hlodProxiesVisible`, `hlodHandoffCount`, `hlodHoleCount`).
  - `src/world-partition/WorldPartitionConfig.js`: parse and validate `worldPartition.hlod`.
  - `src/editor/world/settlements/view/SettlementSkylineGeometry.js` & `SettlementDistrictLod.js`: emit per-district `geometricError` from omitted roof/facade detail bounds and switch `districtWantsProxy` onto `projectedScreenErrorPixels` + hysteresis.
  - `src/world-partition/providers/SettlementCellProvider.js` & `src/main.js`: wire `HlodProxyCoordinator` callbacks into `SettlementSkyline` / `SettlementView` activation and eviction.
- **Exit Gate:** `verifyNoHoles()` stays at `0` holes across `settlement-approach --revisit --turn-on-revisit`, rapid teleport, and `floatingOrigin` snap tests; unit tests in `test/world-partition-hlod.test.js` pass.

### Phase 2 — DDC Persistence for Settlement Skylines & District HLOD (`drusniel.settlement`)
**Goal:** Eliminate cold worker rebuild latency on settlement revisits and reloads using the already-reserved `CACHE_DOMAINS.SETTLEMENT`.
- **Modules to Create / Modify:**
  - `src/cache/SettlementSkylineRecipe.js`: canonical SHA-256 recipe from settlement seed/profile, `DISTRICT_LOD`, skyline generator version, and local terrain overrides intersecting the site footprint.
  - `src/cache/SettlementSkylineCodec.js`: compact binary serializer/validator (quantized `Int8Array` normals or validated `Float32Array`, `Uint8Array` vertex colors, `Uint16Array`/`Uint32Array` indices, district range table, finite-float & index-bound checks).
  - `src/editor/world/settlements/view/SettlementPlanPreparation.js` / `SettlementMeshWorkerClient.js`: consult `DerivedCache` before worker dispatch; validate `worldStateEpoch` and local terrain edits before and after async reads; persist cold builds asynchronously off the critical path.
  - `scripts/run-ddc-browser-qa.mjs` & `scripts/run-ddc-bench.mjs`: extend browser QA and warm/cold benchmark suite to cover `drusniel.settlement`.
- **Exit Gate:** Bit-exact decoded geometry vs. cold worker output; `npm run qa:ddc` passes corruption/eviction/multi-tab tests; measurable warm revisit speedup on `settlement-approach --revisit`.

### Phase 3 — Semantic Construction & Workshop Compound HLOD
**Goal:** Bring multi-module castles walls and player-authored workshop compounds under World Partition + HLOD without violating semantic workshop architecture.
- **Modules to Create / Modify:**
  - `src/world-partition/providers/ConstructionCellProvider.js`: register resident construction and workshop site fragments with `WorldPartitionManager` and `HlodProxyCoordinator`.
  - `src/editor/construction/compile/ConstructionCompoundHlod.js` (worker-safe): compile `L2` low-poly compound massing directly from semantic `ConstructionPlan` / `ResolvedWorkshopModel` primitives (extruded wall spines, tower cylinders/prisms, straight-skeleton roof envelopes)—**zero** stone-by-stone generation or mesh-to-component inference.
  - `src/cache/HlodClusterRecipe.js` & `src/cache/HlodClusterCodec.js`: introduce `CACHE_DOMAINS.HLOD_CLUSTER` (`drusniel.hlod-cluster`) for construction compound shells.
  - `src/editor/construction/render/ConstructionLodController.js`: add `compound` (`L2`) band above per-module `shell` (`L1`), shaded with existing TSL stone/roof palette nodes (`WorkshopPalettes` + `buildingShadeEmission`) and gated by `StagedDrawPublication`.
- **Exit Gate:** `construction-ring` (`--x 0 --z -100 --yaw 180 --settle --gpuTimings 1`) and multi-building workshop castle QA scenes show lower far draw calls and zero holes across `compound ↔ shell ↔ coarse ↔ near` transitions, with instant single-site DDC invalidation on workshop edit.

### Phase 4 — Geology / Rock Formation Cluster HLOD & Horizon Occlusion
**Goal:** Extend rocky mountain/badlands vistas beyond instanced rock rings and cull hidden clusters behind terrain relief.
- **Modules to Create / Modify:**
  - `src/editor/stylized/hlod/RockClusterBuilder.worker.js` (or world-chunk worker extension): for `2×2` cells (`256 m`) containing landmark formations (`rockFormations.js`, `scale >= 4.5×`), merge prototype hulls in cluster-local space, simplify via `meshoptimizer` (`src/editor/actors/meshSimplify.js` pattern) to a strict triangle budget (`<= 600` tris/cluster) with ground-contact skirts, and compute `geometricError`.
  - `src/editor/stylized/hlod/RockClusterHlodView.js`: render `L1` outcrop proxies using a shared TSL geological material (`rockWeathering` + Azgaar `BiomeLooks` snow/arid response, zero baked textures), persisted in `drusniel.hlod-cluster` and coordinated via `HlodProxyCoordinator` as child chunks unload.
  - `src/world-partition/HlodHorizonCuller.js`: wrap `MinHeightPyramid` + `isBoxHiddenByTerrain` (`src/render/visibility/TerrainHorizonOcclusion.js`) to suppress far `LOD2/LOD3` settlement, construction, and rock clusters occluded by ridges.
- **Exit Gate:** Badlands / Ironpeak and mountain approach captures show coherent rocky silhouettes past instanced rock unload radius, zero terrain-gap floating, and measurable draw/triangle suppression behind ridges with `<= 0.15 ms` CPU horizon-test cost.

### Phase 5 — Beyond-Impostor Forest Canopy Stand HLOD (Sequenced After Foliage Roadmap P0/P1)
**Goal:** Bridge the `640 m – 3,000 m` gap between GPU-culled tree impostors (`impostorRadius: 5`) and bare `farTerrain` without adding alpha-test overdraw.
- **Dependency:** Execute **only after** Foliage Roadmap P0 & P1 ([foliage-lod-and-shadow-roadmap-2026-12-01.md](../vegetation/foliage-lod-and-shadow-roadmap-2026-12-01.md)) lock near/bush/impostor visual calibration.
- **Modules to Create / Modify:**
  - `src/editor/stylized/lod/canopyCluster.js` & `src/editor/stylized/hlod/CanopyStandHlodView.js`: aggregate `4×4` cells (`512 m`) of connected patch lobes (`aggregateCanopyClusters`), cache compact lobe tables in `drusniel.hlod-cluster`, and render opaque sculpted canopy-lobe instanced/merged shells (`1` screen layer, no `alphaTest`) using C2 `CROWN_FILL` / `CROWN_BOUNCE`, canonical Azgaar biome look ramps, `groveSeed` autumn variation, and canopy snow caps.
  - Hand off cleanly at `impostorRadius: 5` (`640 m`) via `HlodProxyCoordinator` and `screenDither.js`, and cull behind ridges via `HlodHorizonCuller`.
- **Exit Gate:** `npm run qa:look` (38 biome/weather/hour shots) and `core-rainforest` / `core-wetland` `--vegetation-census` confirm `0` increase in `alphaTestedScreenLayers`, GPU frame mean delta `<= +0.20 ms`, and continuous forest-horizon silhouettes.

---

## 6. Verification & Performance QA Protocol

Per [perf-qa-2026-12-22.md](../../guides/qa/perf-qa-2026-12-22.md), **never fabricate or extrapolate performance numbers**. Every phase must pass automated unit checks and headed hardware WebGPU A/B captures on `main` (single foreground window, no background tabs, software/WebGL fallback rejected):

1. **Correctness, Determinism & Cache Integrity:**
   - `npm test`, `npm run lint`, `npm run build`
   - `npm run qa:ddc` — cold determinism, warm reload hits, SHA-256 corruption quarantine/recovery, quota eviction, and local-edit invalidation.
   - Zero `hlodHoleCount` (`HlodProxyCoordinator.verifyNoHoles()`) across forward approach, retreat, 180° camera-turn revisit, teleport, and `floatingOrigin` snap (`> 4,096 m`).
2. **Authoritative Headed WebGPU Movement & Matrix Gates:**
   - `npm run qa:perf:matrix -- --headed` (all movement, construction, settlement-revisit, meadow-recovery, collision, and water gates passing).
   - Targeted A/B runs (`?hlod=0` vs `?hlod=1`, alternating `A/B/A/B` against a frozen server with `--settle --gpuTimings 1 --resources`):
     - **Towns:** `--qa settlement-approach --revisit --turn-on-revisit` and `--qa object-town --buildings 256`
     - **Constructions:** `--qa construction-ring --x 0 --z -100 --yaw 180 --warmup 40 --duration 12`
     - **Forests & Overdraw:** `--qa chunk-cross --pose core-rainforest --vegetation-census` and `--pose core-wetland --vegetation-census`
3. **Quantitative Acceptance Budgets:**
   - **Frame Pacing:** Matrix gate `p95 <= 33.3 ms` and hitch rate `<= 2%`; target steady-state `p95 <= 16.67 ms` (`>= 60 FPS`) with zero new `> 33.3 ms` cold-activation hitches.
   - **CPU & GPU Budgets:** Where HLOD replaces existing mid/far draws (Phases 1–3), require net draw-call or CPU/GPU reduction on approach; where HLOD extends visible horizon range beyond current cull radii (Phases 4–5), stay within `+0.20 ms` GPU stage budget and `+0.25 ms` CPU frame budget.
   - **Memory & Pipelines:** Record `capture.resourcesAfterRecovery` (geometry/instance/texture bytes), JS heap size (`<< 4 GB` ceiling), DDC IndexedDB footprint (`<= 256 MiB` default watermark), and WebGPU render-pipeline count (no unbounded shader-variant growth).
   - **Visual Quality:** `npm run qa:look` passes all 38 biome/hour/weather luminance and canopy gates with no proxy brightness snaps outside `0.90–1.10×` of detail representations.
