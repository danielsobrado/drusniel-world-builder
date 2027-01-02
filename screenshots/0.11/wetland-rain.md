# wetland-rain

![Wetland in rain; wet ground and water](wetland-rain.jpg)

Wetland in rain; wet ground and water.

| | |
|---|---|
| Place | World `procedural`, x -4365, z -7367 |
| Time and weather | 12:00, rain |
| Version | 0.11.0, commit f5baf5090 |
| Picture | 1920 × 1080, WebGPU on nvidia blackwell, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only wetland-rain
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"procedural","mode":"player","x":-4365,"z":-7367,"yaw":2.356,"heightAboveGround":1.7,"pitch":-0.06,"fov":68,"hour":12,"weather":"rain"})
```
