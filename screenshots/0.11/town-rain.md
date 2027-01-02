# town-rain

![A town street in rain](town-rain.jpg)

A town street in rain.

| | |
|---|---|
| Place | World `ilondar`, main street of town 11, 0.35 of the way out |
| Time and weather | 17:00, rain |
| Version | 0.11.0, commit e5e0a3192 |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only town-rain
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"ilondar","mode":"player","x":-173438.50105401245,"z":-36252.339007505856,"yaw":-2.351676675631367,"heightAboveGround":1.7,"pitch":0.08,"fov":68,"hour":17,"weather":"rain"})
```
