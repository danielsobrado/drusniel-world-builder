# Marlne · brass and wet stone

15 December 2026 · [P0.4b tracker](../../implementation-tracker-2026-12-19.md) · [Starting revision 83343e9](https://github.com/danielsobrado/drusniel-world-builder/commit/83343e9f1d08a3bf69dfcb574daeab6ef2249b62) · [Acceptance](../../acceptance-2026-12-15.md)

**Opt-in material study.** The open review tavern is the control for this comparison. Both sides use the same positions, exposures, lighting and HDR. Ordinary settlements, the original review states and the Cycles export keep their current appearance.

| Open tavern | Surface study |
| --- | --- |
| ![Solid top from the side](control-cupSide.jpg) | ![Open vessel with a rolled rim](study-cupSide.jpg) |
| ![From the other end of the aisle](control-cupFront.jpg) | ![The candle behind the cup](study-cupFront.jpg) |
| ![Reverse, daylight](control-reverse.jpg) | ![Warm shoulder facing the table candle](study-reverse.jpg) |
| ![Reverse, moonrise](control-moonrise.jpg) | ![Brass under moonlight and candlelight](study-moonrise.jpg) |
| ![Uniform patch over the stone](control-wetStone.jpg) | ![The stone grain continues through the film](study-wetStone.jpg) |
| ![Original at grazing incidence](control-wetGrazing.jpg) | ![Daylight reflected towards the room](study-wetGrazing.jpg) |

## What changes with the view

The [cup](../../../../../src/editor/performance/qa/tavern/TavernCup.js) has a hollow interior, a rolled lip and normals following its profile. The room bake lacks the direction of incoming candlelight. One GGX term uses the existing table candle position, colour, reach, flicker and room gain. Only the cup evaluates it. The material adds this contribution through the node material emissive input after the normal scene lighting calculation. No scene light, shadow map, reflection capture or post pass was added.

| Same vessel with local candle response disabled | Local candle response enabled |
| --- | --- |
| ![The environment still catches the lip](no-glint-reverse.jpg) | ![A warm patch appears under the rim](study-reverse.jpg) |

The environment accounts for much of the bright rim. The candle adds warmth across the shoulder. The lower body still falls into deep shadow, especially at moonrise. The source spread and gain are provisional. The model omits self-shadowing and a reflection of the flame's actual shape.

The [threshold](../../../../../src/editor/performance/qa/tavern/TavernThreshold.js) uses the slab's original UVs, opening weights, ambient occlusion and fire bake. Damp stone darkens. Normal and packed material data break up the edges of overlapping pools. The reflected view ray must pass through the doorway to collect sky fill. Fresnel weighting makes the reflection stronger at a low angle. The initial single oval looked stamped onto the stone. The revised footprint is irregular, though its grazing reflection still lacks the bank and warehouse across the road. It approximates the opening using sky light alone.

| Looking inward from the street | Looking outward at moonrise |
| --- | --- |
| ![Dark film without the doorway reflection](study-wetOutside.jpg) | ![Low illumination at night](study-moonrise-wetGrazing.jpg) |

## Evidence and cost

Short isolated Google SwiftShader WebGPU renders at 640 × 360, 68° vertical FOV, near 0.03 m, far 50 m. Eye at pad + 1.7 m except the two low diagnostic poses at +0.38 m. Highfield clear and Moonrise use the frozen sky looks, ACES exposures 1.0752 and 1.792, and configured HDR intensities 0.274030 and 0.038902. Same [scene and HDR](../walk-2026-12-15.md), scanned prop atlas and open store. Fire phase can differ. The full-game shadow and post systems were absent.

Display luma p10 / p50 / p90 uses the [original rectangles and calculation](../cycles/comparison-2026-12-15.md#crop-evidence). These describe contrast in JPEGs. The cup silhouette changed, so the same-geometry comparison isolates the local term better.

| Crop | Original | Revised geometry, candle response off | Study |
| --- | --- | --- | --- |
| Reverse cup, day | 11 / 12 / 31 | 8 / 21 / 49 | 8 / 25 / 76 |
| Reverse cup, moonrise | 0 / 1 / 5 | [0 / 2 / 10](no-glint-moonrise.jpg) | 0 / 5 / 49 |
| Wet stone, day | 51 / 51 / 51 | — | 21 / 25 / 29 |

| Resource or check | Open | Study |
| --- | ---: | ---: |
| Cup vertices | 680 | 225 |
| Cup triangles | 320 | 400 |
| Interior and doorway triangles with scans | 7,748 | 7,800 |
| Interior and doorway groups with scans | 15 | 15 |
| Interior and doorway typed array bytes with procedural props | 981,096 | 949,380 |
| Draw calls, reverse / cup side / cup front | 28 / 28 / 20 | 28 / 28 / 21 |
| Draw calls, wet stone / low inside / low outside | 20 / 24 / 26 | 20 / 24 / 26 |

The indexed profile shares vertices around each ring. An initial six-index write exceeded the buffer's four-element limit. Each triangle now appends three indices. Removing the raised disc saves 28 triangles. The full threshold has a larger bounding sphere, which kept one extra batch visible in the cup front view. Seven of the eight daylight poses had equal draw counts. The shader covers more pixels on the threshold. No new texture assets. Typed array sizes exclude the private shell, transient allocations, shader cost and GPU residency.

**PASS** on 256 focused Node tests, targeted ESLint, Vite module loading, production build with chunk warnings, 15 full-map steering checks and the unchanged original Cycles export. Its fingerprint remains `2c0c55dfbf124e6f4343ed0cc262e4379568a584749fde9d82dc2e4c60b861d6`. The [study YAML](../../../../../config/qa/marlne-surfaces.yaml) SHA-256 is `9f8a822ac914230597dc9d89dd82c5a11b8467e1ddb0fc1231af55c0a4fff491`.

## Repeat and review

```bash
node --test test/room-tavern-{fixture,surfaces,walk}.test.js
npm run qa:interiors:check
npm run qa:interiors:export
```

For the approved native session use the [frozen snapshot](../walk-2026-12-15.md#native-run--not-run) with `?qaVisual=1`. Reuse the study camera coordinates for the original. Each load replaces the world.

```js
const qa = window.__worldVisualQa;
const { cameras } = await qa.loadMarlneTavern('open', 'surfaces');
async function inspect(pose, preset = 'highfield') {
  await qa.setLighting({ preset, weather: 'off' });
  await qa.cut(pose);
  await qa.settle();
  await qa.settleLighting();
}
await inspect(cameras.cupSide);
await inspect(cameras.reverse, 'moonrise');
await inspect(cameras.wetGrazing);
await qa.loadMarlneTavern('open');
await inspect(cameras.wetGrazing);
```

For the additional paired walk use the same route with `--tavern open` and `--tavern surfaces`. Leave the original control pair intact. Compare motion, edge shimmer, table contact, preparation, native CPU and GPU timings and memory. Revert to the original review by omitting the study argument.

**NOT RUN** on native hardware. The candidate needs its own calibrated reference because the geometry changed. Independent review, owner approval and production enablement remain open.
