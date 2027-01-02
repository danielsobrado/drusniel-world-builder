# forest-night

![Night sky and moonlit forest](forest-night.jpg)

Night sky and moonlit forest.

| | |
|---|---|
| Place | World `procedural`, x 3135, z 7229 |
| Time and weather | 21:00, clear |
| Version | 0.11.0, commit 3f106903b with changes not yet committed |
| Picture | 1920 × 1080, WebGPU on nvidia blackwell, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only forest-night
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"procedural","mode":"player","x":3135,"z":7229,"yaw":1.782,"heightAboveGround":1.7,"pitch":-0.06,"fov":68,"hour":21,"weather":"off"})
```
