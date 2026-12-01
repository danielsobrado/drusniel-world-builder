# Phase 6 — Settlement building LOD transitions

Status: steps 1–6 implemented; GPU QA done 2026-12-01 (long-run queue item 8): timing neutral, visual regressions found and fixed in `65c72f93` and `1d074d53`. Starting main: d43c8fc9.

The goal is visual continuity and even frame pacing when approaching and walking
through towns. Cutting triangles further is not a goal.

## What the code does today (verified 2026-12-01)

There are two building renderers and a skyline:

| Path | Who | LOD switch | Fade |
|---|---|---|---|
| `towns/TownMesh` + `TownLod` | resident Azgaar towns (modular kit) | Small towns switch **the whole town** between kits at `farDistance` 100 m ± 20 m. Towns with a radius over 160 m split into a near ring (130 m) and far remainder, re-picked every `splitRefresh` = 8 m | none, the mesh visibility changes in one frame |
| `world/settlements/view/SettlementSelection` | procedural settlements | per placement `near`/`far` at `nearIn` 70 m / `nearOut` 84 m | 0.35 s dither |
| `SettlementSkyline` | distant massing | hands over when a site's coverage is complete | none; `vertexColors`, roughness 0.94, no PBR maps |

Findings:

1. **Town kit swap is a hard cut (confirmed).** `TownLod` explains why it is per town: a near ring plus a far remainder drew both kits at once and cost +230 draws with shadows in Wyle. Any fix has to beat that measurement, not just look better.
2. **Fades in large settlements turn into snaps (confirmed).** `fadeStep` is wall time since the placement was last visited, clamped to `fadeSeconds`. A city pass spans hundreds of frames (`SLICE` = 32 placements per slice). When a pass takes ≥ 0.35 s, each placement gets a step of 1, and its 0.35 s fade happens in a single frame.
3. **Flat-looking buildings: cause not yet identified.** The skyline has no PBR textures. The far town kit uses the same kit material as the near kit (`palette.kitMaterial`). Check UVs, material indices and normals on the far kit, and when the skyline hands over, before deciding on a fix.
4. **Settlement pacing regression: not supported as stated.** No record has a median worst frame rising from 100.4 to 116.5 ms. In `perf-qa-warmup-budget-2026-11-29.md`, `settlement-approach` max frames were 88.2/97.6/90.7 before and 100.4/91.2/98.5 after (medians 90.7 → 98.5). The doc says those ranges overlap and are not a clear regression. The reflection and shadow commits since then (`d43c8fc9` and the ones before it) have not been measured on this route.

## Work, in order

1. **Measure while moving.** *Implemented 2026-12-01 and unit-tested.* Added `settlementFadeSnaps`, `settlementLodSwitches`, `townLodSwitches`, `townFadeSnaps`, `settlementFarCellsSkipped`, `settlementPredictivePrefetches`, `townPredictivePrefetches`, plus separate stage timers for shader compilation (`settlementShaderCompileMs` / `settlementShadersCompiled`), texture loading/upload (`settlementTextureLoadMs`, `townKitTextureUploadMs`), geometry preparation (`settlementGeometryPrepMs`, `townGeometryPrepMs`), and instance publication (`settlementInstancePublishMs`, `townInstancePublishMs`). Ready for GPU QA runs in the long-run queue.
2. **Make settlement fades independent of how long a pass takes (fixes finding 2).** *Implemented 2026-12-01 and unit-tested. Not yet checked on the GPU: long-run queue item 8.* The fade clock is packed into `instanceDither.x`, so no vertex buffer is added (`stylized/lod/timedFade.js`). Publish each row's fade direction and start time once, and let the dither shader compute `fade = clamp((now − start) / duration)`. Rows are then republished only when a placement reverses direction, not on every fade frame. This also removes the extra pass that re-runs the whole settlement after any frame with a fade in progress (`fading`). Also guarded `seconds <= 0` in `fadeValue` against `0/0` NaN.
3. **Spatially partition the passes.** *Implemented 2026-12-01 and unit-tested (`SettlementPlacementGrid.js`, `test/settlement-spatial-selection.test.js`).* Placements are grouped into 48 m ground-plane cells ordered nearest-first so a big city's near ring is classified in the first few slices. On incremental movement passes (when site coverage is complete and no camera turn or ≥ 24 m drift occurred), settled far cells outside the near transition ring are skipped without retiring their published rows.
4. **Town kit cross-fade (finding 1).** *Implemented 2026-12-01 and unit-tested (`TownKitMaterial.js`, `TownMaterialPalette.js`, `TownMesh.js`, `TownModuleInstances.js`, `TownStreamer.js`, `test/towns/town-lod-crossfade.test.js`).* Whole-town `NEAR ↔ FAR` swaps run on the shared GPU clock (`timedFadeNode`) with complementary `orientedScreenDitherThreshold` masks, drawing both kits only while the 0.35 s transition is active and hiding the outgoing kit as soon as `endsAt` passes (zero extra steady-state draws). Split cities use a GPU distance fade band (`splitFadeBand = 12 m` around `splitRadius = 130 m`) with an overlapping slot ring so every building cross-fades continuously on the GPU without snapping on 8 m re-picks.
5. **Make the PBR look consistent across tiers (finding 3).** *Audited and implemented 2026-12-01 (`SettlementPrototypePool.js`, `SettlementSkyline.js`).* Audited `medieval_kit_lod1.glb` vs `medieval_kit.glb`: 0 missing UVs/normals/`COLOR_0` and 0 material names missing from the atlas. Found two actual causes of flat-looking distant buildings: (a) procedural masonry far shells (`lod.shell`) were tagged `'mortar'` and assigned smooth `materials.mortar` instead of `materials.stone`, and house far tiers dropped their ~84-vertex `'stone'` plinth/chimney; both are now preserved with the stone PBR material; (b) `SettlementSkyline` used flat `roughness: 0.94` with no surface roughness or normal variation; it now computes per-surface PBR `roughnessNode` (plaster walls, tile/slate roofs, glossy recessed windows, damp footing) and view-space micro-normal relief (`normalNode`).
6. **Load ahead and cut distant shadows.** *Implemented 2026-12-01 and unit-tested (`approachPrediction.js`, `SettlementView.js`, `TownStreamer.js`, `SettlementPrototypePool.js`, `test/settlement-approach-prediction.test.js`).* Added `ApproachPredictor` to project bounded horizontal travel look-ahead so `SettlementView` and `TownStreamer` pre-request plans, kit assets, and unique building variant pools/shaders before crossing residency boundaries. Disabled `castShadow` on procedural far-tier buildings (`entry.far`, matching modular far kits) so distant cities are not redrawn into every directional shadow cascade.

## Acceptance

- No fade snaps (`settlementFadeSnaps` = 0) on the approach and walk routes.
- `settlement-approach` p95, p99 and max are no worse than the A/B control at the same `--warmup`.
- The 60 FPS floor holds.
- Paired screenshots show no tier that looks visibly flatter than the one it replaces.
