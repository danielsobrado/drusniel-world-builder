# Marlne tavern · first Cycles comparisons

**P0.4 in progress · 15 December 2026**
[Control ce368ab](https://github.com/danielsobrado/drusniel-world-builder/commit/ce368abec7cac050ecbdd2d0d064f98814ffa710) · [Tavern setup](../tavern-2026-12-15.md) · [Acceptance](../../acceptance-2026-12-15.md)

The clearest difference is the brass cup seen from the hearth. The candle makes a narrow highlight along the curved surface in Cycles. The same side of the cup is almost black in the isolated game renderer. In the opposite view the cup stays dark in both. First check whether the live scene's environment map already helps. If the defect persists, test a local, roughness-dependent response to the candle and window before adjusting room exposure.

## Same camera, different light transport

| WebGPU · isolated game renderer | Cycles · CPU diagnostic |
| --- | --- |
| ![Reverse view with a black cup](../hero-open-reverse.jpg) | ![Reverse view with a reflected candle](open-reverse.png) |
| ![Table, candle and window](../hero-open-tabletop.jpg) | ![Table from the same corner](open-tabletop.png) |
| ![Pot above the fire](../hero-open-hearth.jpg) | ![Firelight on the pot and hearth](open-hearth.png) |
| ![Hall from the threshold](../hero-open-threshold.jpg) | ![Hall from the threshold with contact shadows](open-threshold.png) |
| ![Room towards the hearth](../hero-open-room.jpg) | ![Room with an illuminated counter and darker joints](open-room.png) |
| ![Wet patch at the entrance](../hero-open-wetStone.jpg) | ![Wet patch in the shadow of the doorway](open-wetStone.png) |

### Defects and next experiments

- **Cup and pot.** In the reverse view check the candle reflection while walking sideways. The hearth close-up needs a warm lower rim, shadow beneath the mantel and a readable pot silhouette. Check the firebox separately because the Cycles flame cores clip.
- **Table and architecture.** Look beneath the tabletop and along the counter against the wall. The Cycles view separates those depth planes. Both versions reveal the straight slab edge, angular supports and thin banner. P1 should test board ends, bevels and joint shadows at these exact poses.
- **Wet stone.** The patch stays nearly uniform at this angle in both renders. Add a low, grazing inspection pose and move the camera until an actual source is reflected. Check that the stone grain continues through the water. A lower roughness number alone cannot establish that the effect works.
- **Room balance.** The preview has deep noisy shadows, overly luminous flame cards and a brighter pane. Do not copy its overall brightness. Check diffuse and glossy contributions separately at higher sample counts before calibrating energy.

### Crop evidence

Coordinates are top-left x, y, width, height in the 640 × 360 images. Each triplet is the 10th, 50th and 90th percentile of rounded 8-bit display luma, computed as 0.2126 R + 0.7152 G + 0.0722 B. Sort each crop and take index floor(p × pixel count). These values locate lost contrast. They include sampling noise and JPEG compression and are unsuitable as absolute light measurements or quality thresholds.

| View and subject | Rectangle | WebGPU | Cycles |
| --- | --- | --- | --- |
| Reverse · cup | 367, 278, 23, 26 | 0 / 0 / 1 | 28 / 61 / 162 |
| Reverse · table by candle | 300, 318, 57, 20 | 32 / 46 / 62 | 90 / 114 / 137 |
| Hearth · hanging pot | 275, 134, 65, 41 | 7 / 11 / 33 | 5 / 44 / 164 |
| Tabletop · cup from other side | 240, 189, 19, 25 | 12 / 19 / 24 | 2 / 8 / 21 |
| Wet stone · centre | 309, 174, 34, 14 | 34 / 34 / 34 | 4 / 4 / 6 |

## Repeat the CPU checks

From the repository root with installed npm dependencies and Blender 4.3.2 on PATH, run the following. The exporter checks the [frozen manifest](../marlne.json), imports Ilondar and uses the actual generated tavern, floor, room plan, scanned prop atlas, private shell and a warehouse across the entrance. It writes the scene and atlas locally under `tmp/interior-review/cycles`. Re-export on each machine since texture paths are local.

```bash
npm run qa:interiors:check
npm run qa:interiors:export
node --test test/room-reference.test.js test/room-tavern-fixture.test.js
blender -b --factory-startup --python-exit-code 1 --python tools/blender/interior_reference/render.py -- tmp/interior-review/cycles/scene.json check
```

For one short diagnostic render replace `check` with `reverse`, `tabletop`, `hearth`, `threshold`, `room` or `wetStone`. Each render saves linear EXR and a PNG using the Three.js ACES fit. Keep the final high-sample batch in the hardware queue. The [YAML](../../../../../config/qa/marlne-reference.yaml) records the preview settings. Never open the script in an active Blender document. It requires background mode and creates an empty scene.

**Geometry and camera checks · PASS.** Scene fingerprint `2c0c55dfbf124e6f4343ed0cc262e4379568a584749fde9d82dc2e4c60b861d6`. The exporter includes 123,961 triangles across the room, shell, ground and warehouse. Of those, 7,748 belong to the scanned interior and doorway. Cycles skips 56 animated spark triangles. Thirteen cameras at 68° vertical FOV, eye at pad + 1.7 m. The Blender lens check projected five points per camera with at most 0.000308 px error at preview resolution. Independent Node tests check the approach and seven authored targets against the room frame. A second reverse render had identical decoded RGB pixels.

**Lighting equivalence · PARTIAL.** Highfield clear, open store, 42° sun elevation, 235° azimuth, exposure 1.0752. Google SwiftShader WebGPU used the isolated scene described in the [fixture notes](../tavern-2026-12-15.md). Blender used 32 samples, four bounces, seed 11, CPU, no denoiser. Source positions follow the room plan. Baked vertex lights have no exact wattage. The offline rig approximates them with four soft point sources, an emissive pane, static flame masks, a uniform world and the directional sun. It retains vertex tint including baked occlusion, so corners can darken twice. It uses surface normal and roughness maps where available. Material grading, noise, flicker, glass and indirect transport differ. The wet and metal targets retain their authored PBR inputs. The ground is sampled at 1 m and has a proxy cobble material.

**Native and artistic acceptance · NOT RUN.** The isolated game renderer lacks the live environment, shadow maps and post stack. No native device was exposed in this workspace. Full-game motion, calibrated higher-sample comparisons, native timing, memory, independent review and Daniel’s sign-off remain open. No runtime renderer or production material changed. Remove the offline export command and scripts to roll back the tooling.
