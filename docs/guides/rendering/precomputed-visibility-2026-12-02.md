# Precomputed visibility (PVS) — audit and decision

Base: `f868da65`. Status: **terrain PVS measured and rejected for now**; the
conservative occlusion core and its measurement command are kept so the
decision can be re-checked when world scale or draw distances change.

## Decision in one paragraph

A baked terrain PVS can only save work on geometry that is (a) drawn, (b) in a
batch the engine can drop per cell, and (c) behind terrain. On the Ilondar map
the three barely overlap: full tree meshes are drawn only within one 128 m chunk
of the player, where terrain hides **0–1 %** of cells even at the most rugged
sites; impostors and rock proxies reach 3–5 chunks, where terrain hides **3–15 %**
of cells at the top-0.3 % most rugged sites and **0 %** on three quarters of the
land. Runtime Hi-Z terrain occlusion already exists and was measured as a net
loss (below). A cache, worker baker, editor invalidation and streaming hooks
would add a large correctness surface for a gain that is zero on most of the map
and a few percent of 2-triangle impostors in the best case. Phases 3–12 of the
PVS brief are therefore not implemented; see the checklist.

## Existing architecture (audit)

| Concern | Where | Notes |
|---|---|---|
| Terrain chunks | `src/editor/InfiniteTerrainView.js`, `src/editor/world/TerrainStreamingPlan.js` | `world.chunkSize` 64 tiles × `map.tileSize` 2 m = 128 m chunks; `loadRadius` 2 (5×5 resident) |
| Far terrain | `src/editor/world/MacroFarTerrainView.js` | single backdrop to `farTerrain.radiusMeters` 60 km; not chunk-culled |
| Height sampling | `AzgaarMacroWorldGenerator.sampleHeight(vertexX, vertexZ)` | vertex units = tiles; deterministic, Node-runnable (~14 µs/sample) |
| Runtime occlusion | `src/render/occlusion/GpuOcclusion.js`, `src/editor/world/terrainOccluderProxy.js` | same-frame Hi-Z, terrain occludes via per-chunk depth proxies; `renderer.gpuOcclusion.enabled: false` |
| Frustum culling | three.js per object; `src/render/visibility/TurnEnvelopeFrustum.js`, `src/editor/stylized/lod/detail/DetailVisibility.js` | per batch; ground plants, debris and shore life per instance |
| Scatter LOD | `buildChunkLodPlan` in `src/editor/stylized/lod/StylizedLodRuntime.js` | per-chunk band `near/proxy/impostor/culled`; instances repacked from the plan — **the integration point if PVS is ever adopted** |
| Tree/rock/bush ranges | `editor.config.yaml` `stylizedSurface.lod` | tree mesh 1 chunk, impostor 5; rock mesh/proxy 3; bush 1/2 |
| Meadow | `src/editor/stylized/meadow/` | one batch per band across all tiles — no per-cell drop possible |
| Settlements | `SettlementView`, `docs/guides/settlements/settlement-rendering-2026-12-26.md` | full tier inside 70 m, one draw per material per town |
| Reflection participation | `src/render/visibility/RenderPassParticipation.js` | cube + planar captures share the instance sets the LOD plan builds |
| Caves | `docs/reports/frame-budget/location-portal-visibility-2026-11-27.md` | conservative portal graph for closed voxel sites already exists (opt-in) |

Answers to the brief's audit questions:

1. *Mountains hiding rendered terrain chunks?* Resident chunks are a 640 m window;
   terrain hides 0–1 % of cells within 256 m anywhere measured. Far terrain is one
   mesh, so per-chunk visibility could not drop it anyway.
2. *Forests behind mountains in active batches?* Yes, in the impostor ring at
   rugged sites (3–15 % of cells at 256–512 m). Impostors are 2 triangles each.
3. *Invisible settlements in GPU memory?* Towns load on approach and draw a far
   tier beyond 70 m; a town fully behind terrain is possible only in rare rugged
   terrain. Not measured as a cost driver.
4. *Instanced meshes defeating spatial culling?* Yes — trees, rocks and the meadow
   are large instanced batches. The per-chunk LOD plan is the existing spatial
   handle; no new subdivision is needed to act on a per-chunk verdict.
5. *Shadow passes rendering distant geometry?* Out of scope of this decision; see
   `docs/reports/performance/grass-shadow-perf-2026-11-12.md`.
6. *Reflection passes?* Already isolated by `RenderPassParticipation`; any main-camera
   PVS applied at the LOD plan would leak into cube/planar captures (see below).
7. *Scene traversal a bottleneck?* `04fffd75` already removed the duplicate walk.
8. *Can existing indexes support PVS?* Yes: the chunk grid and `buildChunkLodPlan`.

### Prior runtime measurement (from `editor.config.yaml`, 2026-09-28)

GPU Hi-Z terrain occlusion, walking, vsync off: in an Ilondar valley it hid 5–7
draws / ~57 k triangles but cost 1–9 % frame rate (255–270 fps on vs 264–281 off),
and ~5 % on open ground where it culled nothing (151–154 vs 160–162).

## Measurement (2026-12-02)

```sh
node scripts/measure-terrain-visibility-potential.mjs            # Ilondar, 32 m cells, 1536 m
node scripts/measure-terrain-visibility-potential.mjs --cell=64 --radius=1024
```

Sites are land points ranked by 600 m relief (14 757 land sites; relief p50
5.8 m, p90 118.5 m, max 534 m). Camera cells are 32 m, eye 1.6 m above the lowest
to 4 m above the highest ground; targets are 32 m cells from ground to 20 m above
the highest ground (trees). Four camera cells per site. Share of target cells
terrain provably hides:

| Site | 600 m relief | ≤256 m | 256–512 m | 512–1024 m | 1024–1536 m |
|---|---:|---:|---:|---:|---:|
| most rugged | 534 m | 0.0 % | 8.2 % | 48.4 % | 67.4 % |
| rugged #4 | 468 m | 0.0 % | 2.9 % | 34.0 % | 52.8 % |
| rugged #11 | 425 m | 1.2 % | 15.2 % | 50.0 % | 69.6 % |
| rugged #41 | 364 m | 0.0 % | 3.8 % | 15.0 % | 51.9 % |
| p75 relief | 10 m | 0.0 % | 0.0 % | 0.0 % | 0.0 % |
| median relief | 6 m | 0.0 % | 0.0 % | 0.0 % | 0.0 % |

The large shares beyond 640 m fall on rings where no scatter is drawn — the far
terrain backdrop carries the horizon there. Pair tests cost 1.2–3.1 ms each on one
core (visible pairs exhaust the subdivision budget), so a bake would also be
expensive: ~1–2 s per 32 m camera cell for a 1.5 km radius.

## The conservative occlusion core (kept)

`src/render/visibility/TerrainHorizonOcclusion.js`, tested by
`tests/terrainHorizonOcclusion.test.js`.

- **Proof, not rays.** Where camera box S and target box T are disjoint along x
  (or z), every S→T segment crosses every plane of the gap. For a slab of the gap
  the segment's blend weight is bounded, which bounds its height and its extent
  on the other axis. If the highest segment point is below the *lowest* terrain
  in that slab, every segment is underground there; the camera starts above
  ground, so every segment crossed the surface.
- **Lowest terrain** comes from `MinHeightPyramid` over vertex heights. The drawn
  surface interpolates between vertices at any LOD, so it is never below the
  enclosing vertices' minimum; queries widen by `margin` (≥ one LOD step).
- **Uncertain is visible.** Overlapping boxes, terrain outside the pyramid
  (`−Infinity`) and an exhausted subdivision budget all answer visible.
- A brute-force test casts 400 rays per hidden pair over random hills and asserts
  none reaches the target.

Not covered (would be required before any runtime use): terrain edits and
sculpting, voxel/cave openings through the heightfield, and any surface drawn
below its vertex heights.

## If this is revisited

What would change the answer: much larger relief (higher `heightScale` /
`azgaarVerticalExaggeration`), full-mesh draw distances beyond ~300 m, or a
cost driver that is per-chunk and large (e.g. towns drawn at full tier far
away). Rerun the measurement first. Should it justify adoption, the shape is:

1. Bake per camera cell a per-chunk bitset (target = chunk, at most a few
   hundred bits per cell — no global matrix), keyed by the camera's chunk.
2. Expand each target horizontally by the longest shadow (`height / tan(min sun
   elevation)`) so hidden casters cannot drop visible shadows.
3. Feed the verdict into `buildChunkLodPlan` as `target = 'culled'`; keep the
   `forceNear` ring and the transition fades.
4. Because the LOD plan's instance sets are shared with cube and planar
   reflection captures, require the target hidden from those capture positions
   too, or disable the verdict when a capture is active.
5. Invalidate every cell whose gap slabs touch an edited chunk (removing a ridge
   reveals what it hid), and fall back to no PVS for elevated/flying/editor
   cameras outside the baked eye-height range.

## Checklist

| Item | State |
|---|---|
| Phase 0 audit with source locations | Implemented (this document) |
| Conservative terrain occlusion core | Implemented, tested (10 synthetic cases incl. brute-force rays) |
| Real-map potential measurement | Implemented, run on Ilondar (table above) |
| Hierarchical partitioning (Phase 1) | Rejected — the chunk grid and per-chunk LOD plan already are the handle |
| Progressive bake, cache, manifest (Phase 3) | Rejected — insufficient benefit measured |
| Runtime integration (Phase 4) | Rejected — insufficient benefit; integration point documented |
| Structural occlusion (Phase 5) | Rejected — gated on terrain PVS benefit; towns batch per material |
| Editor invalidation (Phase 6) | Rejected with Phase 4 |
| Visibility-aware streaming (Phase 7) | Rejected — streaming is radius-based and residency also serves collision/sim |
| Secondary passes (Phase 8) | Rejected with Phase 4; constraint recorded above |
| Directional PVS (Phase 9) | Rejected — gated on omnidirectional benefit |
| Debug overlay (Phase 10) | Rejected with Phase 4 |
| Hardware benchmark (Phase 12) | Not needed: nothing in the runtime changed |
