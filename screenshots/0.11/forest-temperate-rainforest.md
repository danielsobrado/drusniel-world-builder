# forest-temperate-rainforest

![Temperate rainforest; moss and ferns](forest-temperate-rainforest.jpg)

Temperate rainforest; moss and ferns.

| | |
|---|---|
| Place | World `procedural`, x 10119, z 5719 |
| Time and weather | 09:00, clear |
| Version | 0.11.0, commit 3f106903b with changes not yet committed |
| Picture | 1920 × 1080, WebGPU on nvidia blackwell, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only forest-temperate-rainforest
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"procedural","mode":"player","x":10119,"z":5719,"yaw":0.785,"heightAboveGround":1.7,"pitch":-0.06,"fov":68,"hour":9,"weather":"off"})
```
