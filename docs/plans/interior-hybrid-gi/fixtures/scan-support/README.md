# P4.4 · Scanned supports and hollow vessels

Streamed, fitted rooms with the prop pack. Control a31a5f3. The normal room path and collision plan stay unchanged.

| Fixture | Control | Fitted |
| --- | --- | --- |
| Shelves | ![Original shelves](shelf-control.png) | ![Fitted shelves](shelf-fitted.png) |
| Table | ![Original table](table-control.png) | ![Fitted table](table-fitted.png) |

## What changed

The 5 cm height bins find boards. They no longer set the final height. Project the rotated object into the support's local space, find upward triangles under its vertices and use the smallest lift that clears all sampled points. Check the centre and the lowest vertices. Limit shelf items to the available width, depth and overhead clearance. The bowl follows the plate's inner surface.

The original shelf had no vertices near the contacts. Fitting alone left zero shaded samples. Refining only the bearing triangles added 40 triangles and yielded 15 shaded vertices with the original wares. Each split adds at most four vertices, preserving the original face boundary and UVs. Shading follows the existing mutable light channels. No extra light, texture, pass or vertex attribute. Both stream levels build matching topology. Schema 8 invalidates old bakes.

The original scans still had missing rims and stems with double-sided rendering. The final variant revolves four closed sections, including an inner wall and foot. One cup replaces the damaged goblet group. The resulting silhouettes are continuous but faceted. The plain material has no ceramic glaze or metal highlights. It adds a batch where it was previously absent.

| Isolated scene | Control triangles | Final triangles | Visible batches | Final shaded mesh vertices |
| --- | ---: | ---: | ---: | ---: |
| Shelf | 8,614 | 9,208 | 5 → 6 | 18 |
| Table | 8,177 | 8,654 | 5 → 5 | 27 |

Counts cover the selected meshes in each scene. A shaded vertex can be hidden under the object. These counts do not measure screen coverage or frame time.

## Capture conditions

Chromium SwiftShader WebGPU, 720 × 420, 51° vertical field, ACES exposure 1.12, frozen light, normalized sun (0.85, 0.5, 0.15), opening key (1.3, 1.15, 0.88), window gain 1. Marlne first tavern shell, Umbra'kor mood, fixture textures and prop atlas. Render wood, stone, plaster, plain, sky and props. Keep light sources and omit flame cards.

Replace the furniture in the isolated preview only. Coordinates below are relative to the building and floor in render space for the cameras, in room plan space for pieces.

- Shelf at x −1, z −2.1 to −0.9, facing +1. Eye (−0.48, 1.23, −1.08) toward (0.8, 0.89, −1.5).
- First table with tableware at (−0.65, 0.78, 0). Eye (0.56, 0.99, 0.58) toward (0.55, 0.84, 0).

## Checks and limits

Regenerate edited YAML profiles with `node scripts/generate-interior-vessels.mjs`. Run `node --test test/room-scan*.test.js test/room-turned-ware.test.js`. The real pack sweep exercises 100 shelf layouts in both directions and 100 tableware seeds. It checks retained item counts, horizontal bounds and bowl seating. Synthetic tests cover transformed supports, lighting and receiver subdivision.

The fit samples vertices and uses a centre ray for overhead clearance. Narrow interior obstructions between samples can escape detection. Each source triangle gets at most one split and exact edge hits skip refinement. Check shared contacts, undersides and counter clearance in motion before rollout. Native acceptance remains open.

## Catalog measurements

Run `node scripts/check-interior-transport.mjs` with each combination of `--detail` and `--scanned`. Across 134 rooms the light update peaked at 792,836 bytes without scans and 951,876 with scans. Detailed updates peaked at 2,005,056 and 2,029,700 respectively. Scanned detail previously peaked at 2,030,404. The new peak leaves 67,452 bytes under 2 MiB.

| Detailed scanned bake in Node | Median ms | p95 ms | p99 ms | Max ms |
| --- | ---: | ---: | ---: | ---: |
| Control | 193.42 | 307.63 | 368.74 | 420.59 |
| Fitted | 197.90 | 346.01 | 394.01 | 416.25 |
| Fitted repeat | 200.14 | 325.02 | 349.08 | 404.24 |

Median and p95 rose on both runs. The repeat's p95 was 5.7% above control. The slowest case changed from a sandstone shop to a granite warehouse and then a granite shop. Profile repeated paired bakes before promotion. This measures room generation in a shared environment, with no GPU frame-time inference.

385 focused tests passed. The existing Marlne baseline and 21 simulated walks passed on the unchanged control. Changed source lint passed and the production build retained chunk warnings.
