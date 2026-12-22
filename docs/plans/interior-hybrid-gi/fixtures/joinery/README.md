# Marlne · joined table and bench

15 December 2026 · [Tracker](../../implementation-tracker-2026-12-19.md) · [Starting revision 4f255b0](https://github.com/danielsobrado/drusniel-world-builder/commit/4f255b08799a071af2d9487839185ac8449ba51b) · [Acceptance](../../acceptance-2026-12-15.md)

The control is the [brass and wet stone study](../surfaces/README.md) with its store open. Only the table and backless bench change. Both versions use the same camera, candle, hearth, daylight and wood maps. The study is available in QA. Ordinary settlements retain the existing furniture.

| Surface study | Joined furniture |
| --- | --- |
| ![The top reads as a single slab](control-cupSide.jpg) | ![Four separate lengths of timber supporting the same props](joined-cupSide.jpg) |
| ![View from the aisle](control-seat.jpg) | ![Two seat boards above a pegged stretcher](joined-seat.jpg) |
| ![Table edge by the cup](control-edge.jpg) | ![Bevels pick up light near the candle](joined-edge.jpg) |
| ![The rail stops between four corner legs](control-supports.jpg) | ![Two trestles carry the top and connect to the central rail](joined-supports.jpg) |
| ![Aisle at moonrise](control-moonrise.jpg) | ![Candle and hearth light across the new boards](joined-moonrise.jpg) |

## What geometry contributes

| Neutral grey control | Neutral grey study |
| --- | --- |
| ![Plain edge](control-grey-edge.jpg) | ![Profiled edge and off-centre seams](joined-grey-edge.jpg) |
| ![Legs miss the rail](control-grey-supports.jpg) | ![Continuous support under the table](joined-grey-supports.jpg) |

The [board profile](../../../../../src/editor/world/settlements/view/interior/JoinedBoards.js) keeps the bearing plane level. The timber grain runs lengthwise. Each board has its own UV offset, width, end cut and tone. Small changes in radius and silhouette use a stable seed from the room and piece coordinates. The [trestles](../../../../../src/editor/world/settlements/view/interior/TrestleFurniture.js) carry the planks on crossheads above two posts. The stretcher goes through both posts, with a peg head at each end. The feet extend slightly into the uneven floor.

The first grey pass showed [bright specks through the underside](early-gap.jpg). A 2 mm opening projected to less than one pixel in places. Tapering the joint reduced the specks. Sharing the exact lower edge and vertices along the seam removed the remaining dots in this view. The boards retain separate indices for normals, UVs and lighting.

The top reads more clearly by the fire, but the brighter wood loses some contrast against the plate. The cut ends still use a darker patch of the shared wood map. There is no separate end-grain texture. The close views need a moving-camera check for aliasing and contact shadows.

## Cost and checks

| Count for one open hall and store | Surface study | Joined furniture |
| --- | ---: | ---: |
| Interior and doorway triangles with scanned props | 7,800 | 8,196 |
| Interior and doorway groups with scans | 15 | 15 |
| Wood vertices with procedural props | 6,640 | 7,064 |
| All interior and doorway triangles with procedural props | 7,275 | 7,671 |
| All interior and doorway typed array bytes with procedural props | 949,380 | 979,572 |
| Draw calls for cup side / seat / edge / supports | 28 / 28 / 21 / 21 | 28 / 28 / 21 / 21 |

Eight daylight and four moonrise poses had identical draw counts between variants. The new faces use the existing wood batch, baked fire and opening data. No extra light, texture, shader or render pass. The 30,192 extra bytes exclude the private shell, transient arrays and GPU residency. This measures one room. It gives no frame-time estimate for a town.

The isolated WebGPU captures use Google SwiftShader, the scanned props and [the same lighting setup](../surfaces/README.md#evidence-and-cost). Resolution 640 × 360, vertical FOV 68°, near and far 0.03 and 50 m. The seat and cup views are at pad + 1.70 m. Edge and support inspection heights are 1.02 and 0.49 m. Grey uses a standard material override with linear 0.18 reflectance, roughness 0.55 and metalness 0, with flame, spark, ember and sky batches hidden. Fire animation can differ between colour renders. No antialiasing, full-game shadows or post effects.

**Passed** — 261 focused Node tests, ESLint on changed files, Vite module loading, production build with chunk warnings, 18 full-map physics replays across six variants at 30, 60 and 120 Hz, and the original 13-view reference export. Its fingerprint remains `2c0c55dfbf124e6f4343ed0cc262e4379568a584749fde9d82dc2e4c60b861d6`. The [study YAML](../../../../../config/qa/marlne-joinery.yaml) SHA-256 is `c86e943a9dd01fda5dd05f9b2394d314a1159b1c9f78e08be8896b2005c5ce99`.

The [geometry tests](../../../../../test/room-tavern-joinery.test.js) check mirrored winding, closed edges, small batch limits, repeatability, through joints, top heights, footprint and prop support. All other material buffers match. The bench keeps the original visual bounds and has no separate collider. The simulated 65 ms hitch assertion tolerates floating-point subtraction error below 0.000000001 ms. Performance thresholds are unchanged.

## Repeat the comparison

```bash
node --test test/room-tavern-{fixture,surfaces,joinery,walk}.test.js
npm run qa:interiors:check
npm run qa:interiors:export
```

For the approved native session open the [frozen snapshot](../walk-2026-12-15.md#native-run--not-run) with `?qaVisual=1`. Save the new poses to reuse them on the control. Loading a variant replaces the world.

```js
const qa = window.__worldVisualQa;
const { cameras } = await qa.loadMarlneTavern('open', 'joinery');
async function inspect(pose, preset = 'highfield') {
  await qa.setLighting({ preset, weather: 'off' });
  await qa.cut(pose);
  await qa.settle();
  await qa.settleLighting();
}
await inspect(cameras.seat);
await inspect(cameras.edge);
await inspect(cameras.supports);
await inspect(cameras.seat, 'moonrise');
await qa.loadMarlneTavern('open', 'surfaces');
await inspect(cameras.seat, 'moonrise');
```

Use `--qa marlne-tavern` with `--tavern surfaces` and `--tavern joinery` for the additional walk pair. Omit the study argument to return to the original review. **Native timings, memory, calibrated reference for the changed geometry, independent visual review and owner approval remain open.**
