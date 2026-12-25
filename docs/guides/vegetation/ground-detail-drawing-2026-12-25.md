# How ground plants, debris and shore life are drawn

Covers the five layers of `StylizedGroundDetailView`: ground details, tropical kit, forest debris, shore life and water plants. None casts
shadows. Code is in `src/editor/stylized/lod/detail/`.

## Only what is in view

Resident plants stay on the CPU as rows (`ScatterInstanceRows.publishRows`). `DetailVisibility` writes those in and just around the view to the
meshes: 12° wider than the view (`detailTurnMarginDegrees`) and 2.75 m beyond it.

- A new selection starts after 1.5 m or about 4° and is made in spare frame time. The old one draws until it is complete, also through a rebuild.
- If the camera leaves what the selection covers (a mouse flick, a cut, a zoom), the next one is made before the frame is drawn. No plant in view is
  ever missing.
- Draws of resident plants out of view stay under preparation (`DetailPreparationLeases`), so turning to a new kind of plant does not compile a shader.
- Reflections look elsewhere, so they draw every resident plant from rows of their own (`AuxiliaryDetailMeshes`), built when a capture first asks. They
  borrow the main vertex buffers: free them only through `disposeSharedInstanceGeometry`.

Switch: `detailVisibility` in `config/render-enhancements.yaml`, or `?detailVisibility=0`.

## The simplest version that looks the same

The 119 code-made understory plants and forest debris have about 19,000 triangles each. `npm run bake:detail-levels` stores up to three simpler versions of each
in `public/assets/ground/detail-levels.*`. A version is a second index over the plant's own vertices. It moves the surface by at most 2.5, 6 or 15 mm and keeps
at least 97 % of the leaf area.

`DetailLevelSelector` gives each plant the simplest version whose error is under `detailMaxErrorPixels` (1) at the real render height, judged from as near as the
camera can come before the next selection. The nearest plants are always full. One mesh draws all versions of a plant, as ranges of its rows with one indirect draw
each. This needs WebGPU's `indirect-first-instance`; without it every plant is full. A reflection picks one version for each kind of plant, by its own resolution.

Switch: `detailLevels`, or `?detailLevels=0`.

**After changing a code-made plant or its settings, run `npm run bake:detail-levels` and commit both files.** `npm run validate:assets` fails when they are stale. In the
game a stale plant keeps its full geometry, logs a warning and counts in `detailLevelMismatches`.

## Counters

`<layer>VisibilityEligible`, `Submitted`, `Triangles`, `CpuMs`, `UploadBytes` and `Urgent`; `detailLevelParts` (119 when all are in use) and
`detailLevelMismatches`. The renderer's own triangle count leaves out indirect draws: read `Triangles` instead.
