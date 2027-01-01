# town-day

![Main street at noon; houses, hand-cut stones, paving and lamps](town-day.jpg)

Main street at noon; houses, hand-cut stones, paving and lamps.

| | |
|---|---|
| Place | World `ilondar`, main street of town 136, 0.45 of the way out |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit b1aafa5c9 |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only town-day
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"ilondar","mode":"player","x":-208235.09510665818,"z":-26473.415064712302,"yaw":2.870638058651047,"heightAboveGround":1.7,"pitch":0.02,"fov":68,"hour":12,"weather":"off"})
```
