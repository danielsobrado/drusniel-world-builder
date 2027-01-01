# Parallax mountains | lighting, relief and motion

Design baseline [497318e](https://github.com/danielsobrado/drusniel-world-builder/commit/497318e50f4d62e13a6044ce32b2457abe29e926). Track delivery in [project status](../../status.md). Use the [local comparison](../../guides/rendering/parallax-horizon-2026-12-30.md) and [movement harness](../../guides/qa/perf-qa-2027-01-01.md). All budgets below are proposed acceptance targets. No native measurements are implied.

## The shot to design for

From a high pass at sunrise, a warm broken line catches the highest snow. A slate-blue face below it falls into shadow. A gap between two nearer peaks reveals a paler ridge, then a luminous valley. A moving cloud briefly takes the sun off one face. The same gap and shadow appear in the lake. In heavy rain most of that detail disappears. At night the skyline reads against the sky without a white outline.

Prioritize visible separation at actual play resolution. At 1440 pixels and 60° vertical FOV, a 1 km rise at 65 km is about 19 pixels high. Spend detail on the top contour, broad light shapes and gaps. Skip grain, glints, individual trees, per-pixel rock parallax, bloom outlines and a second full-screen fog pass.

## P0 | Establish what survives the atmosphere

Work in src/editor/world/vista/ParallaxHorizon.js and MacroFarTerrainView.js. Add a development-only debug selector with coverage, winning layer, virtual distance, air transmission, normal, snow and direct-light views. Keep it out of production shader permutations. Expose the profile sample count, bake CPU time summed across slices, largest slice, upload count and current generation in getPreparationStatus(). Record a fixed camera, origin, projection, weather and sun for each capture.

The current material mixes per-layer haze and also enables scene fog on a proxy at 95% of camera.far. The configured sky aerial term alone approaches 0.85 on a horizontal ray at 65 km with density scale 1. The far layer mixes 0.53 more haze before that, leaving roughly 7% of surface contrast before distance fog. This is a calculation for one condition. Inspect actual transmission before tuning. Change camera.far at fixed pose. A change in mountain colour reveals proxy dependence.

Measure how many screen pixels the current horizon actually covers. If nearby terrain hides every card, choose an exposed pass or a coastal crossing with real land beyond it. Never manufacture a range in open water to rescue a test pose.

## P1 | One atmosphere at the virtual hit

1. In src/editor/stylized/sky/sunHaze.js expose the existing aerialFactorNode and a read-only factory for the live SunHazeFog inputs. Pass it from StylizedSkyView through src/main.js. Share density, sky presence, aerial scale, glow colour, fog colour and settings. Preserve existing sky and terrain outputs.
2. For the new path only, disable automatic material fog. Compute the angular sunHazeColor once per ray outside the layer loop. For each positive intersection use horizontal distance d, ray slope s, path length L = d × sqrt(1 + s²), rise = d × s and true view depth z = L × max(0, −viewRay.z) with normalized view-space ray. Use the active pass camera. Evaluate the shared aerial term A at L and rise. Match scene exp² transmission with exp(−(density × z)²). Do not use proxy view depth.
3. Replace the fixed haze list in this path with T = exp(−(density × z)²) × (1 − A) × exp(−valleyDepth). Start valleyDepth at 0.35 × (1 − smoothstep(0, 850 m, heightAboveSea)) × clamp(d / 65000 m, 0, 1). Derive valley depth from the hit elevation, never the top of the card. Mix air × (1 − T) + surface × T in linear light. Keep silhouette coverage geometric. Apply air once per layer before front-to-back compositing.
4. If far layers still merge in clear weather, test a single additional optical depth of 0.35 × saturate((L − terrainRadius) / terrainRadius) beyond the physical vista. Compare the first shell against the last physical ridge. Retain only if it improves separation without a visible boundary. Never apply a minimum contrast floor through dense fog.
5. Retain the existing material when no shared sky is available. Suppress the enhanced horizon under water or when an interior excludes the exterior. Do not let an alternate fog mode bypass its own extinction. Check reflections with the mirrored eye and compare two far planes that both enclose the terrain.

Acceptance requires matching sky hue at the base, no bright strip through rain, stable colour when only the far clip changes and distinct overlapping ranges in a clear exposure. If only one phase ships, choose this one.

## P2 | Recover peaks and keep them still

The initial 1024-column profile samples every 0.352°. At the first 64.8 km shell that is about 398 m between samples. The 6000 m ceiling quantizes R8 height in 23.5 m steps. Increasing layer count cannot recover a peak missed between columns.

- In HorizonProfile.js introduce a high tier with 2048 columns and the same four radii. First try one sample per column. On the nearest two rings test a second pass at radial offsets ±min(1200 m, 0.2 × nearest ring spacing). Choose the largest positive rise divided by actual radius, then multiply that angle slope by the shell radius. Retain the winning biome and elevation for snow. Require a land centre for offsets, exclude rivers and lakes and clamp the search to its annulus. This is 16,384 macro samples at high with both offsets, four times the original. Drop offsets first if readiness suffers.
- Keep original macro heights authoritative. Add a second packed RGBA8 row set for high quality. In the first texture encode height as two normalized bytes, then signed tangential slope and snow. Decode as ceiling × (256 × R + G) / 257 for normalized R and G. Linear filtering then interpolates height correctly even across byte carries. In texture two store radial slope, concavity and left/right blocking slopes. At 2048 × 4 × 4 bytes each the pair totals 64 KiB. Keep repeat wrapping in azimuth, row centres and explicit LOD 0. Test 255 to 256, zero, ceiling, the first/last column and all-water profiles.
- Measure coverage with the angular footprint of the slope and the projected crest gradient. Derive ray differentials before any divergent branch. Use the derivative of the normalized direction, avoiding a derivative of wrapped longitude. For minification test a two-tap angular filter only above 1.5 columns per pixel. Never generate ordinary 2D mips across adjacent rings.
- Keep the active atlas anchored to its published canonical centre while the new job runs. Reuse it across forest-only refreshes. For nearby origin changes compare a 300 ms blend against an immediate swap. Reproject each atlas with its own centre and use the union of both vertical bounds. Blend premultiplied radiance and coverage before dividing once. Freeze the clock across main and reflection passes. Discard stale generations. Clear history on world change, teleport or incompatible sea level. Skip the second atlas outside the transition. If double images occur, prefer an immediate swap and improve sampling stability first.
- Test moving away and returning, cancelling halfway through a water bake, and standing still during a forest refresh. A stationary camera must never see drifting snow or a full-row flash. Keep any extra sampling on the existing cooperative deadline and publish only complete buffers.

## P3 | Carve the faces with light

Build a small HorizonLighting.js TSL helper. Use the normalized shell hit for the radial basis R and its perpendicular B, independent of viewing direction. Central differences across adjacent columns give tangential slope p. Use the radial pair from P2 for q where available. Use a fixed inward slope on single-sample rings. Construct N = normalize(up − p × B − q × R) in world space. Verify the sign with a ridge rising east toward a sun in the west. Changing camera position alone must not rotate the highlight.

- Bake the largest positive elevation slope to neighbours 1, 2, 4 and 8 columns away on each side using wrapped indices and true arc distance. Skip water. Encode atan(slope) / (π/2). Pick the sunward blocker by the sign of dot(sun, B), fading blocking to zero as the sun becomes radial. Smooth visibility across ±1.5° of sun elevation. This approximates local ridge shading only. Apply it to direct light, never to sky fill.
- Shape the face with a shared, tileable two-channel relief texture from the project noise library. At high quality sample only where coverage is positive and the face exceeds four pixels. Use periodic azimuth with an integer repeat count and height in metres. Shear the lookup downslope, then fade fine detail with distance. Perturb the normal by at most 0.12 and breakup of the snowline by at most 60 m. Compare a no-texture version first.
- Combine biome snow, storm cover and the regional snow line. Soften the threshold by snowFade, attenuate on steep rock with smoothstep(0.35, 0.8, N.y), and retain snow in sheltered concavities. Reuse skyLightUniforms and snowLightUniforms, including shadeTint. Keep dry plateau and glacier colour differences tied to existing profile data. For regional colour, resolve the winning tile through VistaRelief.profiles on the CPU and encode a palette index in a separate optional R8 row only if the paired captures justify another lookup. Never classify a custom tile by numerical range in the shader.
- For sunrise and sunset, test a warm direct-only multiplier on the upper quarter of snow-covered sun-facing slopes. Use a smooth window from −2° to +9°, peaking around +2°, with actual sun presence and visibility. Cap the gain at 15%. The sky supplies the hue. Reject a glowing edge on the shaded side, at midnight or under complete cloud.

## P4 | Let the weather cross the range

Extract the coordinate input of cloudSunlightNode in src/editor/stylized/CloudShadow.js. Keep its current default for terrain. For the horizon supply the virtual hit in render metres plus the existing wrapped cloud origin exactly once. Reuse AtmosphereMotion.js time, sun projection, scale and cloud band. Never sample the physical proxy position. Use an explicit-LOD cached noise path inside branching code, or move derivatives before branching. Modulate only the direct component. Start with the nearest two layers and one broad octave. Disable the work when daylight, cloud strength or contributing coverage is zero.

For damp lowlands, test a broken mist shelf by modulating P1 valleyDepth by 0.8–1.2 using the same broad cloud field. Weight by existing weather moisture and cavity, fade below the snowline and leave crests clear. For dry plateaus use the sky's dust tint instead. A faint shaft in a valley may come from differing light on adjacent mist, never from a second sun sprite. Keep this last effect independently switchable. Reject synchronised pulsing, stationary screen bands and motion that reverses in water.

## Cost and rollout

Put artist controls in world.farTerrain.vista.horizon in editor.config.yaml and validate in src/config/validateFarTerrainConfig.js. Old YAML keeps the original path. Use a single tier selection and development-only effect overrides. Share graph structure across times of day. Avoid new passes, shadow maps, frame history buffers and per-frame texture uploads.

| Tier | Configuration | Proposed warmed GPU p95 increase versus 497318e at 1440p |
|---|---|---|
| Original | Current 1024 × 4 reference and emergency fallback | Reference |
| Balanced | P1, 1024 × 4, one original RGBA8 profile, stable basis, restrained snow light | ≤0.15 ms |
| High | P1–P4, 2048 × 4, paired profiles, local blocking, cloud shade | ≤0.35 ms |

Measure on the same native GPU at fixed internal resolution with dynamic resolution disabled. Keep one draw per participating perspective pass, no shadow draws, zero steady uploads and ≤0.30 ms p95 main-thread bake slices. Record reflection cost separately and include it in total frame time. Record both the slowest origin transition and time to first visible terrain. If profile work delays terrain, publish terrain first and retain the old independently anchored horizon until ready. Cut mist, relief noise, radial taps and transition blending in that order according to measured cost. Never trade away correct fog or geographic water masks.

## Evidence for the implementation review

Use four fixed poses only for the first visual decision. Save original and combined high at matching exposure. Isolate one phase only when a defect needs attribution.

| Pose | What must read | Reject |
|---|---|---|
| Glacier saddle, low side sun | Broken lit crests, cool faces, exposed rock | White contour, highlight following camera |
| Valley overlook, clear midday | Three distinguishable depth planes through a gap | Flat blue wall, posterization, fog seam |
| Lake at dusk, cloud crossing | Matching shoreline, peak and moving shadow in reflection | Shadow sliding, doubled sun, reflection offset |
| Ocean headland, approaching storm | Empty water sectors and fading distant land | False islands, glowing rain silhouettes |

Also record one slow pan across the wrap and a lateral walk over two origin changes, then reverse the route. Check a teleport, world reload, map mode, midnight and underwater suppression. Run focused CPU tests and inspect generated WGSL and GLSL before native WebGPU and WebGL2 comparison. Use three warmed paired runs per tier with identical routes. If timing differences fall within run-to-run variation, mark them inconclusive. Keep the original selectable until the paired images and measured costs justify promotion.
