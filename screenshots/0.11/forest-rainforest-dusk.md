# forest-rainforest-dusk

![Tropical rainforest in low sun](forest-rainforest-dusk.jpg)

Tropical rainforest in low sun.

| | |
|---|---|
| Place | World `procedural`, x 12991, z -1419 |
| Time and weather | 18:36, clear |
| Version | 0.11.0, commit 3f106903b with changes not yet committed |
| Picture | 1920 × 1080, WebGPU on nvidia blackwell, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only forest-rainforest-dusk
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"procedural","mode":"player","x":12991,"z":-1419,"yaw":-0.785,"heightAboveGround":1.7,"pitch":-0.06,"fov":68,"hour":18.6,"weather":"off"})
```
