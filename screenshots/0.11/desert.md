# desert

![The hot desert of Stonehold, in the lee of its mountains](desert.jpg)

The hot desert of Stonehold, in the lee of its mountains.

| | |
|---|---|
| Place | World `ilondar`, x -136528, z -9290 |
| Time and weather | 16:00, clear |
| Version | 0.11.0, commit 65b0c02b2 |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only desert
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"ilondar","mode":"player","x":-136528,"z":-9290,"yaw":0.785,"heightAboveGround":1.7,"pitch":-0.06,"fov":68,"hour":16,"weather":"off"})
```
