# stonehold-mountains

![Bare mountains of Stonehold](stonehold-mountains.jpg)

Bare mountains of Stonehold.

| | |
|---|---|
| Place | World `ilondar`, x -90198, z -12038 |
| Time and weather | 10:00, clear |
| Version | 0.11.0, commit 65b0c02b2 |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only stonehold-mountains
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"ilondar","mode":"player","x":-90198,"z":-12038,"yaw":0.39,"heightAboveGround":1.7,"pitch":0.06,"fov":68,"hour":10,"weather":"off"})
```
