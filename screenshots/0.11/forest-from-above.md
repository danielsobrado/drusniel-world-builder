# forest-from-above

![Crowns and far land from the air](forest-from-above.jpg)

Crowns and far land from the air.

| | |
|---|---|
| Place | World `procedural`, x 3135, z 7229 |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit 3f106903b with changes not yet committed |
| Picture | 1920 × 1080, WebGPU on nvidia blackwell, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only forest-from-above
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"procedural","mode":"fly","x":3135,"z":7229,"yaw":1.782,"heightAboveGround":60,"pitch":-0.4,"fov":68,"hour":12,"weather":"off"})
```
