# town-snow

![A town in glacier country; snow on its roofs and land, and a bridge](town-snow.jpg)

A town in glacier country; snow on its roofs and land, and a bridge.

| | |
|---|---|
| Place | World `ilondar`, main street of town 81, 0.35 of the way out |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit 553743e4d |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only town-snow
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"ilondar","mode":"player","x":-156108.34797696673,"z":-65275.7841231098,"yaw":-0.5544787359593213,"heightAboveGround":1.7,"pitch":0.02,"fov":68,"hour":12,"weather":"off"})
```
