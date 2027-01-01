# glacier-front

![The glacier front](glacier-front.jpg)

The glacier front.

| | |
|---|---|
| Place | Location `showcase-frostgard-glacier`, pose `cliff` |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit 65b0c02b2 |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only glacier-front
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby&location=showcase-frostgard-glacier` and run this in the browser's console.

```js
__worldVisualQa.setLighting({"hour":12,"weather":"off"}); __editor.playerController.placeAt({"x":4,"y":2,"z":-13,"yaw":0.1,"pitch":0.3})
```
