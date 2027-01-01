# mine-mouth

![Daylight at the mouth of a mine, seen from inside](mine-mouth.jpg)

Daylight at the mouth of a mine, seen from inside.

| | |
|---|---|
| Place | Location `showcase-deep-workings`, pose `exit8m` |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit 65b0c02b2 |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only mine-mouth
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby&location=showcase-deep-workings` and run this in the browser's console.

```js
__worldVisualQa.setLighting({"hour":12,"weather":"off"}); __editor.playerController.placeAt({"x":0,"y":-0.3,"z":-8.5,"yaw":3.1416,"pitch":0.02})
```
