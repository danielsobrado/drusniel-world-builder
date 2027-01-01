# Walking view • 31 December 2026

Ground relief, soft background and tree hiding, each off and on from the same spot. How they work is in the
[guide](../../guides/rendering/walking-view-2027-01-01.md).

**These are software pictures**: headless Chromium, WebGL fallback on SwiftShader, 960 × 540 a frame, 10 o'clock, in Ilondar. They
show the look, not the speed, and WebGPU on a graphics card is still to be seen
([queue item 103](../../queue/long-run-queue-2027-01-01.md)). Clouds, leaves and animals move between two frames. The far trees
may still be streaming in.

| Picture | Where |
|---|---|
| ![Town](town-soft-background.webp) | Cyvazin, the road out and the gate in it |
| ![Forest](forest-soft-background.webp) | The woods outside it |
| ![Tree hiding](forest-tree-hiding.webp) | The same woods, a trunk between the camera and the player |
| ![Road and slope](road-and-slope-soft-background.webp) | The road of Cyvazin and a rocky slope in the northern mountains |
| ![Ground relief](ground-relief-bench.webp) | Relief off on the left, on on the right: the game's rock and path materials on a bench under one sun |

**Relief has no picture in the world yet.** It leans on the baked ground, which the game switches off on WebGL, the only
way this machine draws the world. The bench runs the same material code, height map and settings.
