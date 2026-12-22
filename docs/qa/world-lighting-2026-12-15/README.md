# World lighting review • 15 December 2026

## Side window projection in a chapel

The sun casts the crossed bars and diagonal leading onto the aisle. Raising it pulls the patch toward the window. Under full cloud the room keeps the diffuse light without the projected pattern. At night a small amount of bounced sky light helps separate pews from the floor.

| Controlled comparison | Reference | Candidate |
| --- | --- | --- |
| Same sun and exposure | ![Projection disabled](chapel-no-patch.jpg) | ![Projection enabled](chapel-low.jpg) |
| Higher sun and full cloud | ![Higher sun](chapel-high.jpg) | ![Overcast](chapel-overcast.jpg) |
| Moonrise | ![No moonlit bounce](chapel-before-moon.jpg) | ![Moonlit bounce](chapel-moon.jpg) |

The isolated chapel ran on software WebGPU with Chromium, Vulkan and Google SwiftShader at 640 × 360 with antialiasing. The camera sits at (0, 1.75, −1.85) and looks toward (0.8, 0.25, 0.25). The chapel uses granite-slate variant zero at yaw zero. To isolate the projection, the first pair uses the Emberfall palette with an override for the direction toward the sun, normalized from (1, 0.53, 0). The higher sun uses (1, 0.78, 0). Overcast and night use the first direction with full-cloud Highfield and Moonrise respectively. The two night images differ only in the added diffuse bounce. No WebGPU validation errors were reported during the successful captures.

## Isolated tavern comparison

The largest change is at moonrise. The hearth still lights the floor and rear wall, while the near table and beams fall into shadow. At sunset the right pane picks up the low sun. Cloudy noon keeps the windows lit by the sky.

| Sky | Before · 210db087 | After |
| --- | --- | --- |
| Highfield | ![Noon before](before-highfield.jpg) | ![Noon after](after-highfield.jpg) |
| Full cloud | ![Overcast before](before-cloud.jpg) | ![Overcast after](after-cloud.jpg) |
| Emberfall | ![Sunset before](before-emberfall.jpg) | ![Sunset after](after-emberfall.jpg) |
| Moonrise | ![Night before](before-moonrise.jpg) | ![Night after](after-moonrise.jpg) |

These are 640 × 360 headless Chromium captures using Three.js with the WebGL fallback on SwiftShader. The fixture uses the production room builder and materials, the granite-slate tavern at yaw zero, variant zero, procedural props, and the timber-beam, stone-rubble and plaster-lime sets. It excludes exteriors, scanned props, the full world noise atlas, scene post-processing and streaming. The camera sits at (0, 1.65, −2.14), looking toward (−0.4, 1.13, 1.34), with a 67° vertical field of view. ACES exposure is 1.12 times the preset exposure. The fixture sets the frame time to one second.

## How the projection works

The two parallel side windows share an analytic projection. The vertex shader selects the side facing the sun and projects each surface toward its pane. The fragment shader softens the bars using distance and pixel coverage. The packed room geometry still occupies 60 bytes per lit vertex before indices. Four normalized tint and mask bytes plus eight bytes of pane coordinates replace twelve float colour bytes. Six spare mask bits refine the angle to 14 bits.

The mask reuses existing furniture shadow tests toward each opening. It approximates visibility at the vertices and can miss fine occluders, moving objects and obstructions outside the building. Extra shader work and the corrected triangle count for flames and sparks need native performance checks.

## Lighting controls

- In `editor.config.yaml`, `stylizedSurface.sky.groundLightResponse` sets the share of the lower hemisphere tinted by incident light. `overcastShadowRatio` sets shadow contrast under a closed cloud deck.
- In `config/settlement-visual-quality.yaml`, `lighting.roomSkyGain`, `roomSunGain` and `roomNightGain` tune diffuse light through openings, projected direct light and night compensation. `roomWindowGain` tunes the direct pattern and `roomNightBounce` controls the additional moonlit fill. `lampFadeSeconds` sets the kit lamp time constant.
- In `config/instanced-locations.yaml`, `carried.sideOffset` moves the lamp along camera right in metres. The cave shader uses aggregate baked illumination to reduce spill. A brightly lit wall can still receive a lamp from the other side.
- The room bake stores three diffuse opening weights and coarse yaw in four bytes. Doorway light is diffuse and assumes a fixed open door.

## Native GPU review pending

Follow the [long-run queue](../../queue/long-run-queue-2026-12-23.md) and [performance guide](../../guides/qa/perf-qa-2026-12-22.md) after approval. Compare the same camera, map, weather, exposure and adapter on the baseline and candidate. Record both SHAs, adapter, captures, frame times and shader compilation events.

- [ ] Walk from meadow to paving at noon, sunset and under full cloud. Check shadow contrast across the boundary, whiteout continuity, stone colour and lamp onset through moonrise.
- [ ] Run the settlement approach and camera-turn revisit. Check frame-time tails, light count and shader churn at a door. Repeat in a kit town with four active street lamps and adjacent interiors.
- [ ] Walk through a procedural tavern, chapel and house with opposite window orientations. Compare texture detail, hearth falloff and glass at all four skies above. Check silhouettes and clipped highlights with the game's full post-processing.
- [ ] Enter a mine, Stonehold and an ice cave from both spawn directions. Turn near a wall, walk between lamps and compare occluded recesses, ice shimmer and wet stone at different frame rates. Cancel a second location load and check that the active scene stays lit.
