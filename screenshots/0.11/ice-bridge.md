# ice-bridge

![Ice walls, a bridge and crystals](ice-bridge.jpg)

Ice walls, a bridge and crystals.

| | |
|---|---|
| Place | Location `showcase-frostgard-refuge`, pose `bridge` |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit 65b0c02b2 |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only ice-bridge
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby&location=showcase-frostgard-refuge` and run this in the browser's console.

```js
__worldVisualQa.setLighting({"hour":12,"weather":"off"}); __editor.playerController.placeAt({"x":-6.75,"y":-2,"z":-39.5,"yaw":-0.52,"pitch":0.2})
```
