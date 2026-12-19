# Bearing heights and directional finishes

17 December 2026 · [Tracker](../../implementation-tracker-2026-12-19.md) · [Control](https://github.com/danielsobrado/drusniel-world-builder/commit/0ae4bc528a9c6cf0ba8e67679bf6bc15e47a5e49)

## Isolated comparisons

| Change | Before | After |
| --- | --- | --- |
| Per-member contacts with the original surface response | ![Whole piece](control-shelf.png) | ![Separate shelf and wares](contact-shelf.png) |
| Directional timber and stone in low sun, same contact geometry | ![Geometric normal](contact-low.png) | ![Mapped normal](material-low.png) |
| Same material comparison with cool, dim fill and warm fires | ![Geometric normal](contact-moon.png) | ![Mapped normal](material-moon.png) |

Look below the green box and red pot. The shelf changes 7,011 of 230,400 pixels. Its five visible batches go from 7,086 to 7,502 triangles. The additional grid uses 242 of the previously unused 906 refinement vertices. The shelf has more grounding, but several wares still have a blocky silhouette. A contact shadow cannot fix that.

The low sun comparison changes 15,588 pixels and the dim pair changes 3,623. Both use 12,274 triangles in five batches and exhaust the 1,050 extra vertex allowance. The change is subtle on the tabletop. These counts measure differences, not preference. The bright dotted seams near the floor are visible in the control too. Investigate them in motion before approval. [Combined environment, shaft and dust smoke test](indoor-low.png).

Temporary isolated harness using Chromium 158, SwiftShader Vulkan WebGPU, Three r187, 640 × 360, 63° vertical field, ACES at 1.12, frozen clock. WebGL fallback also rendered. The browser harness omitted the default identity texture-view swizzle when present. No browser workaround shipped.

Use the Marlne tavern from marlne.json with procedural props, fitted recipe from settlement 11 with missing culture and climate, Umbrakor mood, packed town maps and the wood, stone, plaster, plain and sky batches. The other materials including flame cards are omitted for isolation. Coordinates below are room-local, heights above floor. The shelf stress case replaces furniture with one two-sided run at x = −0.5 facing +x, z from −0.8 to 0.8, keeping the original lights and fitted window rule. Eye (1.05, 1.25, 0.34), target (−0.32, 0.79, 0). Table eye (0.9, 1.7, 1.55), target (−0.35, 0.82, 0.08). Normalized world key direction (0.85, 0.5, 0.15), low sun (0.98, 0.28, 0). Key RGB (1.3, 1.15, 0.88), default fill. Dim study uses key (0.1, 0.14, 0.22) and fill (0.08, 0.11, 0.21). These are controlled inputs, not calibrated sky presets.

## Scope and limits

- The surface pass and detail pass visit the same boxes, prisms and meshes in order. A bake-local piece and member identifier excludes the receiving member while retaining siblings. A single indexed mesh can also contribute additional horizontal downward faces. Disconnected bearing edges stay separate. Vertical clearance fades to zero at the tolerance. The strongest nearby sample wins. Schema 7 invalidates older room bakes.
- Reuse the bounded receiver grids and vertex tint. A separate 256 × 256 R8 mask would require 65,536 bytes uncompressed before mipmaps, nearly all the remaining transfer allowance if sent per room. No mask or additional rays were benchmarked. Only upward frame quads refine. Scans cast onto these surfaces but scanned receivers still lack a mutable contact tint. Sloped undersides, wall and ceiling attachments, partition clipping of contact samples, moving objects and general placement validation remain open.
- Timber and stone reuse linear ARM and normal reads. The UV gradients orient the normal without adding vertex tangents. The opening mask and geometric facing still gate sunlight. The adjusted normal affects direct incidence and reflected direction. Filtered normal length broadens the roughness term and ARM occlusion attenuates specular. No new texture, light, draw pass or dynamic capture. This is an analytic reflection study. Full GGX, individual reflected objects, brass and independent emitter motion remain open.
- Use nearby bounce and nearby construction. Set normalStrength to zero or omit it to isolate the original surface response. No gameplay layout, collision or default rollout change. Keep P0.4b and native queue review open.

## Catalog checks

Each transport mode covered 134 entries. The ceiling remains 2,097,152 bytes.

| Mode | Control peak bytes | Candidate peak bytes |
| --- | ---: | ---: |
| Light only | 792,836 | 792,836 |
| Light only with scans | 939,556 | 939,556 |
| Detail | 2,005,224 | 2,005,056 |
| Detail with scans | 2,030,236 | 2,030,404 |

A sequential rerun of check-interior-transport.mjs --detail --scanned loaded control modules from 0ae4bc5, then used the candidate in a fresh process. The map placement audit was also running.

| CPU generation in ms | Median | p95 | p99 | Maximum |
| --- | ---: | ---: | ---: | ---: |
| Control | 253 | 430 | 489 | 798 |
| Candidate | 241 | 382 | 444 | 462 |

During overlapping browser and test work the candidate reached 1,298 ms for the limestone-terracotta-low shop. That shop was the slowest again at 462 ms in the repeat. A procedural detail sweep under contention reached 961 ms. These are elapsed CPU-side bake times on a shared host. There is no demonstrated cold-start speedup or native frame-time result.

378 tests passed across room, interior, settlement, vista, opening and regional HLOD suites. The reference JSON matched and seven walkthroughs passed at 30, 60 and 120 Hz. Changed-file lint and the production build passed with existing chunk and mixed import warnings.
