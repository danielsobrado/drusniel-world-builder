# Marlne tavern · P0.3

**15 December 2026 · Fixture checks PASS · Visual acceptance and native timing NOT RUN**

This is an opt-in scene for comparing interior changes. It replaces building 102 in Ilondar burg 11. The ordinary editor and the [original Marlne controls](README.md) keep their existing rooms. Baseline [5b637f0](https://github.com/danielsobrado/drusniel-world-builder/commit/5b637f0d2a8a9ae6d70089f78569dcb01bb53bbd). The commit introducing this report contains the candidate, tests and captures.

## What to inspect

| Street towards hearth | Threshold towards hall |
| --- | --- |
| ![Open entrance and timber leaf](hero-open-approach.jpg) | ![Hall from the stone step](hero-open-threshold.jpg) |
| **Hall towards street** | **Threshold towards neighbouring building** |
| ![Actual ground seen between the reveals](hero-open-street.jpg) | ![Ground and exposed part of neighbouring building](hero-open-thresholdOut.jpg) |
| **Hearth and main table** | **Wool, metal and timber** |
| ![Hearth and table](hero-open-room.jpg) | ![Banner and cup](hero-open-materials.jpg) |
| **Grey and saturated diffuse patches** | **Wet threshold** |
| ![Four swatches](hero-open-samples.jpg) | ![Small roughness target](hero-open-wetStone.jpg) |
| **Open store** | **Closed store** |
| ![Open panel from hall](hero-open-storeDoor.jpg) | ![Closed panel from hall](hero-closed-storeDoor.jpg) |
| **Inside with door open** | **Inside with door closed** |
| ![Inside looking towards stock](hero-open-store.jpg) | ![Same pose with panel closed](hero-closed-store.jpg) |

The two-way sightline works in these isolated views. The bank across the entrance hides much of the neighbouring building. Check the full street and its retaining geometry before accepting this composition. Keep the terrain and camera fixed for the initial comparison.

The cup reads almost black, the wet patch resembles a flat stain, and the stock at the far end of the store is difficult to identify. These are open defects. Check local reflections, contact shading and indirect light against the reference before adjusting exposure. The remaining side window still uses a sky card. The coloured patches are calibration targets.

## Reproduce

Run `npm run qa:interiors:check` to import the full map, check the frozen controls, then exercise the store and hall with the character motor. Run `node --test test/room-tavern-fixture.test.js` for the geometry and site lifecycle checks.

For interactive review use `npm run dev` and open the development URL with `?qaVisual=1` in a disposable session. **Loading a state replaces the current document with the frozen Ilondar map.** Save other work first. Once the editor is ready use the browser console.

```js
const qa = window.__worldVisualQa;
const open = await qa.loadMarlneTavern('open');
await qa.cut(open.cameras.storeDoor);
await qa.settle();
```

Repeat with `'closed'` and the same camera. Compare the six original poses and seven [additional views](../../../../config/qa/marlne-tavern.yaml). Each state is static. Changing state reloads the world, so measure settled views separately from loading. Use `await qa.loadStillmeadow(11)` followed by `await qa.cut(open.cameras.approach)` to return to the ordinary control. A fresh session also clears the override.

## Implementation and verification

- [Review code](../../../../src/editor/performance/qa/tavern/) matches the town, style, index, kind, variant and transform. One placement leaves the pooled selection grid and its room leaves the shared batch. Its replacement sits under the same floating-origin root. The remaining placement indices stay stable.
- The private Workshop mesh is clipped at the entrance. Intersections interpolate the vertex attributes. Both doorway cards and the exterior dark panel are omitted. An 8 mm clearance behind the timber avoids coincident surfaces. The posted opening retains the original collision width.
- The second seating bay becomes a store with a 1.12 m aperture. The partition, panel, furnishings and stock share one layout with collision. Open-door spill uses one baked local contribution. The closed store has no direct source. This does not simulate bounced light.
- The original 556 movement samples across the tavern, chapel and house reproduce. Both states preserve the 174-sample tavern route. The open branch passes 220 round-trip samples from the street. The closed panel stops the same entry. An earlier sack obstructed the path and was moved behind the aisle.
- Rays pass both ways at three lateral offsets and two heights. Both jambs, the lintel and the partition block their test rays. Tests also cover texture interpolation, indexed and non-indexed triangles, drift detection, distance culling and disposal. Initial images exposed a bright floor seam, light on the partition back and overlapping plaster. The walls now extend to the subfloor, the back rejects hall light and the posts have distinct faces.

| Geometry | Control triangles / groups | Review triangles / groups |
| --- | ---: | ---: |
| Interior and doorway, procedural props | 6,995 / 13 | 7,223 / 14 |
| Interior and doorway, scanned pack | 7,675 / 14 | 7,748 / 15 |
| Private exterior shell | Pooled in control | 53,889 / 7 |

These are generated geometry counts. The review builds the private shell synchronously and gives up instancing for one building. Do not extrapolate its cost across towns. The production build excludes the review loader and fixture modules. No production rollout or measured performance claim.

## Capture conditions and next gate

Isolated headless Chromium WebGPU on Google SwiftShader, 640 × 360, 68° vertical FOV, eye at pad + 1.7 m, Highfield clear preset from `skies[0]`, ACES Filmic exposure 1.0752. Scanned prop pack, town surfaces, one neighbouring building, ground sampled at 1 m with a single cobble material and a uniform sky background. No MSAA, environment reflections, shadow maps or game post stack. Fire animation can differ between frames. The images came from an isolated render of the fixture. The interactive commands above use the full game.

The [control manifest](marlne.json) records map, assets, renderer, camera and baseline settings. Its SHA-256 is `78e1bc86ad7e2fe5f727716216f5d0f509714d4a231fc3ced175643702cf80b3`. The added YAML SHA-256 is `52a0f634058a5406688219785362c701010d6abd6ab43a48373bce39e9c737f2`.

**P0.4 pending.** Full-game walkthrough, matched Cycles reference, CPU and GPU frame times, memory, streaming hitches and exposure transitions remain unmeasured. Use the [acceptance protocol](../acceptance.md) and approved hardware queue. Independent review and Daniel’s sign-off are pending.
