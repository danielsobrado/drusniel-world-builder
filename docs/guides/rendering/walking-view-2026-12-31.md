# Walking view

Three things the view of a walking player adds to the world. The numbers are in `config/walking-view.yaml`; each part
has `enabled` there and a switch in the address, so one build shows every combination.

| Part | Switch | Code |
|---|---|---|
| Relief on bare rock and paths | `?groundRelief=0` or `1` | `src/editor/materials/TerrainGroundRelief.js` |
| Soft background (depth of field) | `?softBackground=0` or `1` | `src/editor/stylized/softBackground.js` |
| Trees that open before the player | `?treeHiding=0` or `1` | `src/editor/character/CharacterOcclusion.js` |

All three are built into the materials and the frame when the world starts. Nothing compiles while walking: distance,
focus and the player's place are uniforms.

## Ground relief

The height of the path's dirt and of the rock face lies in the unused alpha of two layers of the shared ground array, so
it takes no texture, sampler or varying. `npm run bake:ground-heights` makes `public/assets/ground/layers/heights.webp`:
the dirt from its pebbles, the rock by integrating its normal map.

- The march returns a shift in metres along the surface, in world axes. A path's two scales and a rock's three
  projections take the same shift.
- Every tap keeps the gradients of the unshifted coordinates. Taken from the shifted ones they turn to noise.
- The light sees the slopes at the point the eye strikes, as a last lean on the terrain's normal.
- It needs the baked ground, so the WebGL fallback (`terrainRendererProfile`) draws none. Judge it on WebGPU.
- Outside `farMeters`, on other ground and under snow nothing is marched.

The mountain horizon, bark and ice have parallax of their own, which this leaves alone.

## Soft background

The walking frame is drawn by `StylizedGodRaysPostProcess`, not by the post-processing graph, so
`postProcessing.depthOfField` never touches it.

- Only what lies beyond the point the eye rests on softens. The point is where the middle of the view meets the ground,
  never nearer than `nearestMeters`: whoever is close is sharp, and the interface is drawn after.
- A tap counts by how far it is out of focus itself, so a sharp outline neither bleeds nor glows.
- A view that meets no ground within `reachMeters`, the flying and editing views, and rooms and caves stay sharp.

## Tree hiding

Leaves, boughs and trunks inside a rod of air from the third-person camera to the player dissolve through a dither with
a soft edge. A trunk keeps its shadow (`maskShadowNode`) and its collision. Rocks, bushes and walls stay solid.
