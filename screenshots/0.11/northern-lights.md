# northern-lights

![Northern lights over Frostgard on a clear night](northern-lights.jpg)

Northern lights over Frostgard on a clear night.

| | |
|---|---|
| Place | World `ilondar`, x -153268, z -64676 |
| Time and weather | 23:00, clear |
| Version | 0.11.0, commit bd441506a |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only northern-lights
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"ilondar","mode":"player","x":-153268,"z":-64676,"yaw":0,"heightAboveGround":1.7,"pitch":0.4,"fov":68,"hour":23,"weather":"off"})
```
