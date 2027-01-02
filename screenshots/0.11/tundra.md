# tundra

![Tundra of Frostgard](tundra.jpg)

Tundra of Frostgard.

| | |
|---|---|
| Place | World `ilondar`, x -145430, z -61582 |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit f5baf5090 |
| Picture | 1920 × 1080, WebGPU on nvidia blackwell, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only tundra
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"ilondar","mode":"player","x":-145430,"z":-61582,"yaw":0.785,"heightAboveGround":1.7,"pitch":-0.06,"fov":68,"hour":12,"weather":"off"})
```
