# savanna

![Savanna](savanna.jpg)

Savanna.

| | |
|---|---|
| Place | World `procedural`, x -9487, z -3067 |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit 3f106903b with changes not yet committed |
| Picture | 1920 × 1080, WebGPU on nvidia blackwell, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only savanna
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"procedural","mode":"player","x":-9487,"z":-3067,"yaw":-2.356,"heightAboveGround":1.7,"pitch":-0.06,"fov":68,"hour":12,"weather":"off"})
```
