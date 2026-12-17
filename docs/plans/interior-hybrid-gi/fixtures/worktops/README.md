# Worktop contacts, vessel finishes and fire phase

Streamed interior QA, compared with 23c8379. Native hardware and rollout remain open.

| Previous plain finish | Fitted finish |
| --- | --- |
| ![Plain control](../scan-support/table-fitted.png) | ![Metal and ceramic response](day.png) |

| Rejected pane-only metal | Second view under cool fill |
| --- | --- |
| ![Excessively dark cup](pane-only.png) | ![Oblique view](cool.png) |

## What the renders establish

The [previous table setup](../scan-support/README.md) reproduced the control PNG byte for byte before the shader changes. SwiftShader WebGPU, fixed clock, 720 × 420, 51° field and ACES exposure 1.12. The final day capture repeated byte for byte and also rendered in software WebGL. The oblique view uses camera (0.15, 1.14, 0.48) relative to the building and floor looking at (0.53, 0.84, 0), fill (0.05, 0.06, 0.12) and key (0.12, 0.16, 0.3). It is a separate lighting study. The day scene stayed at 8,654 triangles in five batches.

The first metal trial removed most diffuse light but returned only the pane. Outside those highlights the cup became very dark. The selected approximation also reflects a roughness-weighted share of broad room illumination outside the pane. The highlights follow the view. Individual local objects still have no reflected image. The bowl's glaze is subtle at this angle and the silhouettes remain faceted.

The fitted prop pack reuses plain material UVs for roughness and metalness. Zero roughness selects the ordinary finish. Unpacked rooms keep their original UVs. No new vertex buffer, light or pass. Regenerate profiles with `node scripts/generate-interior-vessels.mjs`.

## Construction and lighting

- The shop plan placed wares and candles at 1.06 m over a 1.05 m worktop. Bind them before overlap rejection and light generation. Standard and detailed builders share the configured heights. The altar includes its cloth thickness. Solids stay unchanged. A synthetic obstruction verifies that rejected supports leave no floating props or light.
- Both counter orientations now query contacts in room coordinates. A test places a bearing over a seam and checks attenuation on both boards. Placement still assumes a flat worktop and tests the item anchor, not every overhanging edge.
- Two continuous phase offsets on settlement axes reduce synchrony without a discontinuity at a room boundary. At 60 Hz over ten seconds, RMS differences in modulation two metres apart rose from 0.0106 to 0.0605 on X and 0.0158 to 0.0666 on Z. A one millimetre step on X changed the multiplier by less than 0.0001 in the samples. The envelope stays at 0.93 ± 0.09. This remains a shared field. Independent per-candle transfer is still open.
- Schema 9 invalidates old bakes. Light-only requests include the worktop dimensions in the recipe used by both caches.

## Worker cost

The CPU profile concentrated in room ray traversal. Skipping stack operations for the nearest child gave inconsistent replay results. Keep the existing visit order and reject disjoint axis intervals early instead. Replaying 30,000 rays on the same tree matched hit state, distance, face and barycentrics. In eight alternating trials the median replay took about 31 ms versus 36 ms.

Run `node scripts/check-interior-transport.mjs --detail --scanned` across 134 entries. Times measure Node bake work in a shared environment, excluding frame presentation.

| Run | Median ms | p95 ms | p99 ms | Maximum ms |
| --- | ---: | ---: | ---: | ---: |
| Control | 201.62 | 336.98 | 362.20 | 363.89 |
| Candidate | 186.78 | 295.96 | 323.90 | 383.08 |
| Repeat | 187.06 | 329.77 | 375.24 | 409.43 |

Median fell about 7%. The slower repeat peaked in a granite house. Both maxima exceed this control, so tail latency needs repeated per-building measurements. Across the four transport modes peaks were 792,836 bytes for lighting, 951,876 with scans, 2,005,056 for detail and 2,029,700 for scanned detail. The last leaves 67,452 bytes under 2 MiB.

392 focused tests passed. The Marlne baseline and 21 simulated walks passed. Changed-file lint and the production build passed with existing build chunk warnings. Review in motion on native hardware before changing defaults.
