# ice-vault

![The sealed vault, grown over by crystals](ice-vault.jpg)

The sealed vault, grown over by crystals.

| | |
|---|---|
| Place | Location `showcase-frostgard-refuge`, pose `vault` |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit 65b0c02b2 |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only ice-vault
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby&location=showcase-frostgard-refuge` and run this in the browser's console.

```js
__worldVisualQa.setLighting({"hour":12,"weather":"off"}); __editor.playerController.placeAt({"x":6,"y":-3,"z":-87,"yaw":0,"pitch":0.1})
```
