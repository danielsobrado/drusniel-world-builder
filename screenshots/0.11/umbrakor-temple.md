# umbrakor-temple

![The carved temple city](umbrakor-temple.jpg)

The carved temple city.

| | |
|---|---|
| Place | Location `showcase-umbrakor-cavern`, pose `temple` |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit fbb90a7e3 with changes not yet committed |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only umbrakor-temple
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby&location=showcase-umbrakor-cavern` and run this in the browser's console.

```js
__worldVisualQa.setLighting({"hour":12,"weather":"off"}); __editor.playerController.placeAt({"x":2,"y":8,"z":-55,"yaw":0.1,"pitch":0.3})
```
