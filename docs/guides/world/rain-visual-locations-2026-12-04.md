# Rain impacts and roadside puddles

## Rainy town reference

Look along the right edge of the main street beside the lamp posts in Ilondar,
burg 18. `town-rain-12` captures rain at noon. `town-rain-19` uses the same
view at 19:00. The runner places the player 35% of the way from the town centre
to the end of the main street, facing back toward the centre.
[Environment look fixtures](../../../scripts/fixtures/environment-look-shots.json)
[Capture runner](../../../scripts/run-environment-look-qa.mjs)

The December 4, 2026 capture resolved to `x = 73295.49`, `z = -73355.67`,
yaw `-0.09193` rad, pitch `0.14` rad, and a height of 1.7 m above the ground.
Use `shots[].pose` in `report.json` for the resolved coordinates on later runs.

Start the dev server in one terminal and run the capture in another.

```sh
npm run dev -- --host 127.0.0.1 --port 5174 --strictPort
npm run qa:look -- --url http://127.0.0.1:5174 --only town-rain-12 --out tmp/roadside-puddle-qa
```

Look for separate pools of different widths and brightness along the verge.
The capture writes `town-rain-12.jpg` and `report.json` under the output path.
On December 4, 2026, the capture passed the image gates and had no browser
errors. An existing tree impostor manifest mismatch failed the asset gate.

## Source paths

| What to change | Where to look |
| --- | --- |
| Roadside puddle boundaries | `createPuddleShading` sets the standing-water mask from terrain shape, fill level, and `poolNoise`. The terrain material supplies the green channel of its existing world-noise sample. [PuddleShading.js](../../../src/editor/stylized/PuddleShading.js), [terrainMaterial.js](../../../src/editor/terrainMaterial.js) |
| Individual ripples on puddles | The `ripple` node in `createPuddleShading` varies the size, thickness, and strength of each hit within the puddle mask. [PuddleShading.js](../../../src/editor/stylized/PuddleShading.js) |
| Rain rings across open water | `createRainRippleNode` controls the capillary rings and the ripples in reflections. `StylizedWaterMaterial` uses it for water surfaces. [RainRippleShading.js](../../../src/editor/stylized/RainRippleShading.js), [StylizedWaterMaterial.js](../../../src/editor/stylized/StylizedWaterMaterial.js) |
| Close-up water splash particles | `waterSplashFragment` is the WebGPU path. `WATER_SPLASH_FRAGMENT` is the WebGL fallback. Tune both for the same shape and brightness. [rain_node_material_helpers.js](../../../src/editor/weather/rain_node_material_helpers.js), [rainShaderMaterial.js](../../../src/editor/weather/rainShaderMaterial.js) |
| Where splash particles spawn | `RainSplashPlacement` samples the ground and water around the player and gives each impact its seed and scale. [rain_splash_placement.js](../../../src/editor/weather/rain_splash_placement.js) |

The impact variation landed in `eb4179cb`. The roadside puddle breakup landed
in `96a0ab36`.
