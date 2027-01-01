# mine

![A mine gallery; wet rock and timber](mine.jpg)

A mine gallery; wet rock and timber.

| | |
|---|---|
| Place | Location `showcase-deep-workings`, pose `drift` |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit 65b0c02b2 |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only mine
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby&location=showcase-deep-workings` and run this in the browser's console.

```js
__worldVisualQa.setLighting({"hour":12,"weather":"off"}); __editor.playerController.placeAt({"x":0,"y":-1,"z":-40,"yaw":0,"pitch":0})
```
