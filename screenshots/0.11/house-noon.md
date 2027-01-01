# house-noon

![A house room by daylight; window light, shadows and furniture](house-noon.jpg)

A house room by daylight; window light, shadows and furniture.

| | |
|---|---|
| Place | Town 11, building 8, seen from `room` |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit 4f0e6cef7 |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only house-noon
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.loadStillmeadow(11); await __worldVisualQa.setLighting({"hour":12,"weather":"off"}); await __worldVisualQa.cut({"mode":"player","x":-173316.70796396353,"z":-36194.93817735975,"heightAboveGround":1.7,"fov":68,"yaw":1.0415954924493018,"pitch":-0.18435442443610925})
```
