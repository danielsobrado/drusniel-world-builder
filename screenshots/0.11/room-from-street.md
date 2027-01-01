# room-from-street

![From the door into a room](room-from-street.jpg)

From the door into a room.

| | |
|---|---|
| Place | Town 11, building 15, seen from `threshold` |
| Time and weather | 12:00, clear |
| Version | 0.11.0, commit 4f0e6cef7 |
| Picture | 1920 × 1080, WebGPU on nvidia lovelace, settings as shipped |

Take it again with `npm run dev` running:

```sh
npm run screenshots -- --only room-from-street
```

Or by hand: open `/?qaVisual=1&interiorGI=nearby` and run this in the browser's console.

```js
await __worldVisualQa.loadStillmeadow(11); await __worldVisualQa.setLighting({"hour":12,"weather":"off"}); await __worldVisualQa.cut({"mode":"player","x":-173392.08287909807,"z":-36196.18419624852,"heightAboveGround":1.7,"fov":68,"yaw":2.367355520144164,"pitch":-0.10791248881667627})
```
