# World lighting review • 15 December 2026

## Isolated tavern comparison

The largest change is at moonrise. The hearth still lights the floor and rear wall, while the near table and beams fall into shadow. At sunset the right pane picks up the low sun. Cloudy noon keeps the windows lit by the sky.

| Sky | Before · 210db087 | After |
| --- | --- | --- |
| Highfield | ![Noon before](before-highfield.jpg) | ![Noon after](after-highfield.jpg) |
| Full cloud | ![Overcast before](before-cloud.jpg) | ![Overcast after](after-cloud.jpg) |
| Emberfall | ![Sunset before](before-emberfall.jpg) | ![Sunset after](after-emberfall.jpg) |
| Moonrise | ![Night before](before-moonrise.jpg) | ![Night after](after-moonrise.jpg) |

These are 640 × 360 headless Chromium captures using Three.js with the WebGL fallback on SwiftShader. The fixture uses the production room builder and materials, the granite-slate tavern at yaw zero, variant zero, procedural props, and the timber-beam, stone-rubble and plaster-lime sets. It excludes exteriors, scanned props, the full world noise atlas, scene post-processing and streaming. The camera sits at (0, 1.65, −2.14), looking toward (−0.4, 1.13, 1.34), with a 67° vertical field of view. ACES exposure is 1.12 times the preset exposure. The fixture sets the frame time to one second.

## Lighting controls

- In `editor.config.yaml`, `stylizedSurface.sky.groundLightResponse` sets the share of the lower hemisphere tinted by incident light. `overcastShadowRatio` sets shadow contrast under a closed cloud deck.
- In `config/settlement-visual-quality.yaml`, `lighting.roomSkyGain`, `roomSunGain` and `roomNightGain` tune diffuse light through openings, projected direct light and night compensation. `lampFadeSeconds` sets the kit lamp time constant.
- In `config/instanced-locations.yaml`, `carried.sideOffset` moves the lamp along camera right in metres. The cave shader uses aggregate baked illumination to reduce spill. A brightly lit wall can still receive a lamp from the other side.
- The room bake fits doorway weight, two window weights and yaw in four bytes per lit vertex. It approximates incoming light from fixed openings. It does not trace moving shadows through individual panes or simulate a moving door blocking the opening.

## Native GPU review pending

Follow the [long-run queue](../../long-run-queue-2026-12-11.md) and [performance guide](../../perf-qa.md) after approval. Compare the same camera, map, weather, exposure and adapter on the baseline and candidate. Record both SHAs, adapter, captures, frame times and shader compilation events.

- [ ] Walk from meadow to paving at noon, sunset and under full cloud. Check shadow contrast across the boundary, whiteout continuity, stone colour and lamp onset through moonrise.
- [ ] Run the settlement approach and camera-turn revisit. Check frame-time tails, light count and shader churn at a door. Repeat in a kit town with four active street lamps and adjacent interiors.
- [ ] Walk through a procedural tavern, chapel and house with opposite window orientations. Compare texture detail, hearth falloff and glass at all four skies above. Check silhouettes and clipped highlights with the game's full post-processing.
- [ ] Enter a mine, Stonehold and an ice cave from both spawn directions. Turn near a wall, walk between lamps and compare occluded recesses, ice shimmer and wet stone at different frame rates. Cancel a second location load and check that the active scene stays lit.
