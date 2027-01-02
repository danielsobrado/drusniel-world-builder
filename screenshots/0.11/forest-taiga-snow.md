# forest-taiga-snow

![Taiga while it snows; snow coats on trees and ground](forest-taiga-snow.jpg)

Taiga while it snows; snow coats on trees and ground.

| | |
|---|---|
| Place | World `procedural`, x -7047, z 10475 |
| Time and weather | 12:00, snow |
| Version | 0.11.0, commit 3f106903b with changes not yet committed |
| Picture | 1920 × 1080, WebGPU on nvidia blackwell, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only forest-taiga-snow
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"procedural","mode":"player","x":-7047,"z":10475,"yaw":0.785,"heightAboveGround":1.7,"pitch":-0.06,"fov":68,"hour":12,"weather":"snow"})
```
