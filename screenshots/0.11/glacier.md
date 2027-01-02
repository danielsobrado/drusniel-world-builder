# glacier

![Glacier of Frostgard at eye height](glacier.jpg)

Glacier of Frostgard at eye height.

| | |
|---|---|
| Place | World `ilondar`, x -153268, z -64676 |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit a8c7d3451 |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only glacier
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"ilondar","mode":"player","x":-153268,"z":-64676,"yaw":6,"heightAboveGround":1.7,"pitch":0.04,"fov":68,"hour":12,"weather":"off"})
```
