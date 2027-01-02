# grassland-morning

![Meadow in morning light; grass and mist](grassland-morning.jpg)

Meadow in morning light; grass and mist.

| | |
|---|---|
| Place | World `procedural`, x -1869, z -4003 |
| Time and weather | 07:00, clear |
| Version | 0.11.0, commit 3f106903b with changes not yet committed |
| Picture | 1920 × 1080, WebGPU on nvidia blackwell, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only grassland-morning
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"procedural","mode":"player","x":-1869,"z":-4003,"yaw":2.488,"heightAboveGround":1.7,"pitch":-0.06,"fov":68,"hour":7,"weather":"off"})
```
