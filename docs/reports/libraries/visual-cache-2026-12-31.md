# Visual cache and bake checks · 31 December 2026

The reference for this change is [52031819](https://github.com/danielsobrado/drusniel-world-builder/commit/52031819ba57086c7b34105ad4ab3870b61ab767).
Use the [visual gauntlet](../../plans/libraries/lab-integration-visual-gauntlet-2026-12-30.md) for rendered comparisons.

## What was measured

These are isolated Node 24.24 CPU timings in milliseconds per operation on a shared host. Each column is the median of
three runs. Each run alternated the order of control and candidate, discarded five warmup blocks and took the median
of eleven measured blocks. The grids and mesh were synthetic. There was no GPU, storage or browser timing.

| Operation | Reference | Candidate | Interpretation |
|---|---:|---:|---|
| Sky transmission on a 16³ grid | 2.333 | 0.719 | Faster in all three runs |
| Pack a 30,000-vertex mesh | 4.490 | 2.578 | Faster in all three runs |
| Unpack that mesh | 1.379 | 1.407 | Mixed results, no demonstrated gain |

The sky case repeated 20 calls per block at extinction 0.65 with the same grid copied for both paths.
Packing used a position triplet, normal triplet, UV pair, scalar occlusion, constant mask and 32-bit indices.
Positions repeated after 8,500 rows and the other nonconstant attributes after 51. Each block packed four times or
unpacked twelve times. The candidate produced the same encoded bytes as the reference on that fixture.
Both 64² relief maps also matched the reference bytes. These measurements cannot predict game FPS.

## Focused checks

```sh
node scripts/generate-visual-finish.mjs --check
node --test test/canopy-sky.test.js test/visual-cache.test.js test/house-parts.test.js test/visual-finish.test.js test/visual-gauntlet.test.js
```

On a complete checkout also run the integration checks before capturing.

```sh
npm run generate:workshop-version -- --check
node --test test/lab-mesh-cache.test.js test/town-houses.test.js test/settlement-mesh-worker-client.test.js test/meadow-lod-handoff.test.js tests/meadowGrassClump.test.js
```

## Local comparisons

1. Rebuild and validate the tree impostors as described in the gauntlet. The new sky calculation is a tracked
   bake input. Keep the same trees and weather on both sides. Look for crown shading changes at transitions.
2. Run the same town approach with `?finish=drusniel&labCache=0`, then with `?finish=drusniel` on a fresh profile.
   Wait for cache writes to finish, reload in the same profile and repeat the approach. Separate first generation,
   warm reads and main-thread installation. Record hits, retained bytes, worker time and p95 frame time.
   Check for identical pane alignment at noon and dusk. Repeat across an origin shift and a street-to-middle transition.
3. Repeat with `?finish=drusniel&panes=0`, then restore panes. The pane layout, use, seed and projection version
   participate in the mesh key. Palette-only changes should reuse geometry. Changing projected coordinates should miss.
   Confirm the workshop fallback with `?finish=drusniel&townHouses=workshop`.
4. Cross the first grass band with equal density and different segment counts, then a band that thins.
   Check for ring pops, coverage dips and GPU shader errors. Run the blind four-view comparison separately.
5. If timings regress, retain the raw captures and compare with the reference using identical build settings,
   cache state, adapter, camera and approved route. Keep the native verdict open until those results exist.
