# Parallax mountain horizon

The perspective Azgaar view projects terrain beyond the outer vista onto one open cylinder.
Each row of an RGBA8 texture represents a virtual radius. The channels store crest height above
sea, signed slope, snow retention and cavity light. Each column takes one macro sample at the
configured radius. Narrow peaks between samples can be missed. Heights saturate at ceilingMeters.
Open water samples have zero height. Land beyond a stretch of water can still be visible.

The profile follows the last published floating origin. Forest-only refreshes reuse it.
Sampling and shading yield every 16 columns when the caller supplies a deadline. The old
texture stays live until the terrain and horizon publish together. The current pass camera
drives the ray and proxy. The cylinder shrinks to the visible elevation band, with bandSlope
as a hard limit. Orthographic projection collapses it. No extra light, shadow, physics or
streaming entities are created.

## Local comparison

1. Run `node --test test/horizon-profile.test.js tests/biomeContract.test.js` and
   `npm run build`. Start the editor with `npm run dev`. Use an imported Azgaar map
   in perspective player mode with the stylized sky and vistas enabled.
2. In `editor.config.yaml`, switch only `world.farTerrain.vista.horizon.enabled` to
   false, restart and capture the baseline. Repeat with true at the same resolution,
   weather, clock, player positions and camera headings. Keep the ordinary vista on.
3. Find a high overlook with mountainous terrain 65–113 km away. Walk sideways, yaw slowly
   through the negative X direction, then fly across two origin changes in both directions.
   Check relative motion, thin ridges, seam lines, jumping silhouettes and clipping.
   A new origin resamples the rings. Compare the before and after frames carefully.
4. Inspect a clear ocean sector, a glacier at dawn, midday valleys, storm snow, dusk,
   night and a planar lake reflection. Check for a bright waterline, inverted slopes,
   fog washing out every layer, or mountains drawing over opaque ground, trees or windows.
   Switch to map view and back. Reload a different world and check for stale scenery.
5. Repeat on WebGPU and the WebGL2 fallback. Inspect the console for shader and binding
   errors. Capture a frame and locate `macro-parallax-horizon`. Expect one draw per
   participating perspective pass with land, 96 triangles, no depth writes and no shadow
   draw. All-water profiles should hide the mesh. In the debugger inspect
   `terrainView.macroFarTerrain.getPreparationStatus().horizon`. The default texture
   payload is 16,384 bytes, excluding driver overhead and CPU buffers.
6. Compare three warmed 60-second runs per setting using the same route. Record median
   and p95 GPU time, CPU p95, worst origin rebuild, draws and uploads. Separate cold shader
   compilation from steady movement. Check that stationary frames do not upload the profile.
   Repeat with the horizon obscured by a building. Save paired captures and timings with
   GPU, backend and resolution. If visual defects or persistent frame regressions appear,
   disable just the horizon switch and retain the ordinary vista.
