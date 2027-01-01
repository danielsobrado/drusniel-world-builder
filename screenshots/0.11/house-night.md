# house-night

![The same room by its own fire and candles](house-night.jpg)

The same room by its own fire and candles.

| | |
|---|---|
| Place | Town 11, building 8, seen from `room` |
| Time and weather | 00:00, clear |
| Version | 0.11.0, commit 4f0e6cef7 |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only house-night
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.loadStillmeadow(11); await __worldVisualQa.setLighting({"hour":0,"weather":"off"}); await __worldVisualQa.cut({"mode":"player","x":-173316.70796396353,"z":-36194.93817735975,"heightAboveGround":1.7,"fov":68,"yaw":1.0415954924493018,"pitch":-0.18435442443610925})
```
