# Phase 6 — Settlement building LOD transitions

Status: step 2 implemented and waiting for GPU QA. Starting main: d43c8fc9.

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

1. **Measure while moving.** Use `settlement-approach` plus a walk through a split city. Record per-frame time, LOD switches per frame, and fade steps of 1 (snaps). Also time shader compilation, texture upload, geometry preparation and instance publication separately. The existing `PerfCounters` and `--lodSubmissionDiagnostics` provide most of this. Add a `settlementFadeSnaps` counter. Queue the runs in the long-run queue, with an A/B against the unchanged code.
2. **Make settlement fades independent of how long a pass takes (fixes finding 2).** *Implemented 2026-12-01 and unit-tested. Not yet checked on the GPU: long-run queue item 8.* The fade clock is packed into `instanceDither.x`, so no vertex buffer is added (`stylized/lod/timedFade.js`). Publish each row's fade direction and start time once, and let the dither shader compute `fade = clamp((now − start) / duration)`. Rows are then republished only when a placement reverses direction, not on every fade frame. This also removes the extra pass that re-runs the whole settlement after any frame with a fade in progress (`fading`).
3. **Spatially partition the passes.** Visit placements in cells, near cells first and far cells rarely, so a big city's near ring is classified within a few frames.
4. **Town kit cross-fade (finding 1).** Reuse the same GPU fade for the kit swap and the split ring, so each building fades by its own distance rather than by a town-wide or 8 m step. Draw both kits only while a fade is in progress. Accept it only if the draw-call measurement from `TownLod` shows it is worth it.
5. **Make the PBR look consistent across tiers (finding 3).** Find the cause first, then fix it in the tier that is wrong.
6. **Load ahead and cut distant shadows.** Prepare pools and shaders when the player heads for a town, not at the boundary. Far-tier buildings get no shadow casting, or cheaper casters.

## Acceptance

- No fade snaps (`settlementFadeSnaps` = 0) on the approach and walk routes.
- `settlement-approach` p95, p99 and max are no worse than the A/B control at the same `--warmup`.
- The 60 FPS floor holds.
- Paired screenshots show no tier that looks visibly flatter than the one it replaces.
