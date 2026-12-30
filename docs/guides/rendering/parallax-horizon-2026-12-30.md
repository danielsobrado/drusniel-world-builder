# Parallax mountain horizon

Use an imported Azgaar world in perspective mode. In `editor.config.yaml` set
`world.farTerrain.vista.horizon.quality` to one of the values below. Restart after edits.
The master `enabled` switch turns off the entire horizon while retaining the existing vista.

| Quality | Rendering | Default profile payload |
|---|---|---|
| `original` | Four rings, legacy colour and proxy fog | 16 KiB |
| `balanced` | Four rings, virtual-distance atmosphere, world-oriented lighting and snow | 16 KiB |
| `high` | 2048 columns, paired profiles, blocking, cloud shade, relief and origin blending | 64 KiB active, 64 KiB previous and 16 KiB relief |

These sizes exclude driver overhead, staging buffers and CPU sampling arrays. Leaving quality
unset or omitting the shared SunHazeFog uses original lighting. The standalone sky direction
is still required. Terrain publishes first. The horizon then runs on the far-terrain scheduler,
checking the deadline every 16 columns. High additionally checks sliceMs, so one batch may
overshoot. Forest-only updates reuse the profile. On a nearby origin change the previous mesh
stays in world space until the replacement is ready. High blends the two projections for
transitionMs. A teleport of at least one quarter of the vista radius clears history.
All-water profiles hide immediately. The orthographic proxy collapses. The parent participates
in exterior visibility, and enhanced modes follow underwater blend and suppress non-sky fog.

## Local comparison

1. Run `node --test test/horizon-profile.test.js test/parallax-horizon.test.js tests/biomeContract.test.js` and
   `npm run build`. Start the editor with `npm run dev`. Use an imported Azgaar map
   in perspective player mode with the stylized sky and vistas enabled.
2. In `editor.config.yaml`, start with `quality: original` and capture the baseline.
   Repeat with `balanced` and `high` at the same resolution,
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
   `terrainView.macroFarTerrain.getPreparationStatus().horizon`. Inspect quality, bytes, allocatedBytes,
   generation, samples, cpuMs, worstSliceMs and uploads. Uploads counts requested profile uploads,
   including history copies. Confirm actual device transfers in the capture.
6. Compare three warmed 60-second runs per setting using the same route. Record median
   and p95 GPU time, CPU p95, worst origin rebuild, draws and uploads. Separate cold shader
   compilation from steady movement. Check that stationary frames do not upload the profile.
   Repeat with the horizon obscured by a building. Save paired captures and timings with
   GPU, backend and resolution. If visual defects or persistent frame regressions appear,
   disable just the horizon switch and retain the ordinary vista.

## Diagnosing a result

In a development build append `?horizonDebug=layer` or add the parameter to an existing query.
Enhanced modes accept `coverage`, `layer`, `distance`, `air`, `normal`, `snow` and `direct`.
Remove the parameter before timing. Air displays transmission, with black indicating extinction.
Change only the far clip at a fixed camera while keeping both values beyond the terrain.
Enhanced mountain shading should remain stable.

Use a glacier saddle at low side sun, a clear midday valley gap, a cloudy lake at dusk and
an ocean headland in a storm. Check for a white outline at midnight, stair steps at the
azimuth wrap, shadows following the camera, distant land showing through rain, and double
peaks during origin transitions. Repeat a lateral walk in reverse. Dive and return to land.
Use the [movement harness](../qa/perf-qa-2026-12-22.md) for paired measurements.

For High, isolate costs by switching off `mist`, `relief`, then `cloudShade`. Set
`radialSearchMeters: 0` to skip the two extra samples on each land column of the nearest
two rings. Set `transitionMs: 0` to remove the history textures and second projection.
A single broad cloud octave approximates the sky's movement. Blocking angles only cover
neighbouring columns on each ring. Mist modulates valley extinction, with no volumetric pass.
The clear-air adjustment reduces the baseline density above valleys, retaining the excess
weather density. Set `clearDensityScale: 1` to compare the unadjusted virtual-distance result.

Proposed 1440p p95 GPU increases over original are at most 0.15 ms for balanced and 0.35 ms
for high. Report main and reflection costs and compare full frame time. Aim for p95 CPU bake
slices under 0.30 ms. Include shader warmup time and worst origin change separately.
These are targets. Retain the original setting if image quality or timing regresses.
