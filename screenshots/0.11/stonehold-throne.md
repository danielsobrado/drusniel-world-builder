# stonehold-throne

![The throne room](stonehold-throne.jpg)

The throne room.

| | |
|---|---|
| Place | Location `showcase-stonehold-throne`, pose `middle` |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit b29c82194 with changes not yet committed |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only stonehold-throne
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby&location=showcase-stonehold-throne` and run this in the browser's console.

```js
__worldVisualQa.setLighting({"hour":12,"weather":"off"}); __editor.playerController.placeAt({"x":0,"y":0,"z":2.5,"yaw":0,"pitch":0.12})
```
