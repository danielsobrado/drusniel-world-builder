# umbrakor-district

![Homes cut from rock, and glow](umbrakor-district.jpg)

Homes cut from rock, and glow.

| | |
|---|---|
| Place | Location `showcase-umbrakor-cavern`, pose `district` |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit 65b0c02b2 |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only umbrakor-district
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby&location=showcase-umbrakor-cavern` and run this in the browser's console.

```js
__worldVisualQa.setLighting({"hour":12,"weather":"off"}); __editor.playerController.placeAt({"x":10,"y":-6,"z":-108,"yaw":1.5708,"pitch":0.05})
```
