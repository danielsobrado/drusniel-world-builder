# mining

![A desert rock broken with a pickaxe; its pieces, broken faces and turquoise veins](mining.jpg)

A desert rock broken with a pickaxe; its pieces, broken faces and turquoise veins.

| | |
|---|---|
| Place | World `ilondar`, x -136553.15, z -9190.67 |
| Time and weather | 14:00, clear |
| Version | 0.11.0, commit bd441506a |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only mining
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"ilondar","mode":"player","x":-136553.15,"z":-9190.67,"yaw":2.894,"heightAboveGround":1.7,"pitch":-0.507,"fov":68,"hour":14,"weather":"off"})
// Then mine the rock ahead until it breaks, with a pickaxe in hand.
```
