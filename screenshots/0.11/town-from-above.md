# town-from-above

![A whole town and its land](town-from-above.jpg)

A whole town and its land.

| | |
|---|---|
| Place | World `ilondar`, main street of town 11, 1 of the way out |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit e5e0a3192 |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only town-from-above
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.goTo({"world":"ilondar","mode":"fly","x":-173617.1741180912,"z":-36429.404898021145,"yaw":-2.351676675631367,"heightAboveGround":45,"pitch":-0.45,"fov":68,"hour":12,"weather":"off"})
```
