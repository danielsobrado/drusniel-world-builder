# ice-mouth

![The way into an ice cave](ice-mouth.jpg)

The way into an ice cave.

| | |
|---|---|
| Place | Location `showcase-frostgard-refuge`, pose `mouth` |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit 65b0c02b2 |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only ice-mouth
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby&location=showcase-frostgard-refuge` and run this in the browser's console.

```js
__worldVisualQa.setLighting({"hour":12,"weather":"off"}); __editor.playerController.placeAt({"x":0,"y":4.2,"z":17,"yaw":0,"pitch":-0.1})
```
