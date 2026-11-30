# Reflection stall, shadow shaders and boot

Phase 0B is still partial. Every run below is diagnostic: full headless Chromium
on the RTX 4080's native WebGPU, with other browsers open. None of them are
acceptance runs, and none meet the foreground-focus gate. Servers were frozen
snapshots. Grassland is `chunk-cross` from `x=-1869 z=-4003`, yaw 142.55359,
pitch -4.58366.

Raw reports, screenshots and probe scripts are in
`tmp/lod-phase-0b/boot-2026-11-30/` and, from the parallel pipelines section on,
`tmp/lod-phase-0b/pipelines-2026-11-30/` (not committed). The conifer galleries
are `tmp/lod-phase-0b/conifer-gallery*-2026-11-30/`.

## Shipped

| Commit | Change |
| --- | --- |
| `d59c0989` | Build streamed rocks' reflection shaders while they load |
| `72e5742f` | Leave opaque colour graphs out of tree and rock shadows |
| `66db18ae` | Opt-in timing for every boot warmup and terrain startup step |
| `6ad91227` | Prepare only the active post-processing graph at boot |
| `018d61bd` | Reserve overdue reflection captures at frame start |
| `ee729685` | Compile boot and streamed pipelines in parallel |
| `66025601`, `359f5253`, `9c1c074a`, `75fe00b1` | Fit conifer loading proxies to their source crowns |
| `7856c388` | Let the snapshot server find files that only its revision has |
| `7f26a3b0` | Share scene outputs across post-processing topologies |
| `1aea2cf8`, `95d1bf62` | Prepare the render path each view draws with |
| `0131da4a` | Let eight streamed draws compile at once |
| `37767d64` | Finish ground-context rebuilds while the player runs |

`6ad91227` passes 5,731/5,731 tests, lint, the production build and production
asset validation. None of these changes touch impostor bake inputs. 
`b50907a6` has every change above. It passes 5,745/5,745 tests, lint, the natural
UI check, production asset validation and the production build. Logs are in
`tmp/lod-phase-0b/checks-final/`.

**Headless timings are unreliable unless pinned.** On this i7-13700KF, one JS loop
in headless Chromium switched between 106 and 164 ms, even within one run. It took
106 ms every time when limited to the performance cores, and 106–107 ms headed.
Windows was probably moving headless Chromium to efficiency cores. That is also
the likely cause of the slow state, with 45–46 FPS on grassland and a 25–40 s spell
warmup, but this was not tested on the whole game. Tables marked "pinned" set the
test browser's processes to affinity `0xFFFF` right after navigation.

### Reflection stall (`d59c0989`)

Each rock prototype has its own material, and Three keys shader builds by node
identity, so rock builds are never shared. The first cube face near water built
them all. Reducing rock vertex attributes would not have fixed this.

Each streamed rock is now also drawn into a one-texel cube target during its draw
preparation. Three keys render contexts by attachment format, so this prepares
the context the real faces use. `test/render-enhancements.test.js` checks that
the two keys match.

`46aeeb85` against `d59c0989`, in before, after, after, before order. CPU load
was 0–4% at the start of each run:

| Grassland | Before | After |
| --- | --- | --- |
| Longest frame, ms | 309.6, 321.5 | 70.4, 95.7 |
| First reflection capture, ms | 301.0, 302.2 | 44.7, 45.3 |
| Frames over 100 ms | 1, 1 | 0, 0 |
| Average FPS | 77.2, 76.5 | 79.7, 79.0 |
| p99.9, ms | 58.4, 54.3 | 53.1, 64.3 |
| Settle wait, s | 51.0, 50.8 | 51.0, 51.3 |

Earlier runs of `d59c0989` and `72e5742f` reached 41–44 FPS, published no rock
updates, and were slow in unrelated phases too. The same `d59c0989` snapshot later
ran at 79–80 FPS with rock updates, so the slow runs are excluded. Their cause was
not found. Whether a low frame rate alone stops rock updates is untested.

`waterColdRockDraws=1` stays off. In its three native runs on `d7650d59`, the
longest frame was 77.7–98.3 ms, but median p99.9 was 66.2 ms against 45.2 ms for
the default, and two of the three runs completed no cube face. The default run
inspected also did not publish a complete cube on this route. Captures were
deferred for about 9 s of heavy streaming, so reflection freshness is still open.

### Shadow shaders (`72e5742f`)

Three multiplies shadow alpha by `colorNode.a`, so a caster compiles and runs its
colour graph in its shadow. Near tree and rock casters have `vec3` colours, whose
alpha is always 1. They now leave the graph out. Map cutouts, crown masks and
vertex positions are kept. Buildings are excluded because their colour can carry
alpha. `tests/opaqueShadowColor.test.js` checks the colour type of nine caster
kinds with the real shader builder.

For one rock, the fragment shader fell from 30,264 to 1,302 characters and
Three's CPU build from 32.5 to 6.8 ms (medians of 12 offline builds, taken while a
GPU run was in progress).

The fix was switched off in the browser on one snapshot, whose source is identical
to `6ad91227`, in off, on, on, off order. With it off, 0 casters were marked; with
it on, 97 were:

| Grassland | Fix off | Fix on |
| --- | --- | --- |
| Settle wait, s | 51.8, 52.6 | 47.0, 46.9 |
| Draw preparation CPU, s | 17.6, 16.4 | 13.6, 13.5 |
| Shadow CPU per frame, p50 ms | 0.90, 0.90 | 0.60, 0.60 |
| Frozen after first frame, s | 36.2, 37.8 | 31.8, 30.7 |
| Pipelines created by the first frame | 645, 645 | 601, 601 |

Screenshots at the start of the route show no visible shadow difference. Only
this grassland view was compared.

In the `d7650d59` sweep, shadows took about 0.01 ms of GPU time on grassland,
0.2 ms on bog, 0.02–0.05 ms on construction and 1.3 ms in the settlement (about
17% of its GPU frame). Simpler shadow meshes are only worth testing in
settlements. In one settlement pair, shadow GPU p50 was 1.23 ms before this
change and 1.21 ms after. Small building parts that cast shadows are the next
candidate and have not been tested.

### Boot (`6ad91227`)

Every boot compiled and rendered 29 post-processing graphs: one per option and
debug view. After the first, they took about 0.6 s each. Only one graph was left
at the end of both inspected runs, because a display resize discards inactive
graphs.

Each version has three runs. Two of the new runs used a browser patch of
`66db18ae`; the third used the committed code:

| Grassland | Before | After |
| --- | --- | --- |
| First frame, s | 70.5, 71.8, 69.4 | 54.4, 54.1, 54.4 |
| Last freeze over 1 s ends, s | 89.8, 91.5, 89.1 | 73.3, 73.7, 74.7 |
| Measurement starts, s | 123.7, 126.4, 124.1 | 109.0, 108.1, 109.7 |
| Frozen after first frame, s | 30.7, 32.2, 31.6 | 31.6, 31.3, 32.8 |

Freezes are gaps over 250 ms between the first frame and the start of
measurement. Their total did not change, and the longest one varies too much to
compare.

With one run per version, the first switch to Balanced, High or Ultra, depth of
field or screen-space reflections paused 1.8–1.9 s in both. Second switches
stayed under 100 ms.

### Parallel pipelines (`ee729685`)

A Chrome trace of the GPU process (`gpu-trace.mjs`, one run on `018d61bd`)
found the cause of the freezes after the first frame. From the harness being
ready to the end of the last long freeze was 31.5 s:

| Thread | Activity | Time |
| --- | --- | --- |
| GPU process main | `APICreateRenderPipeline`, 261 pipelines | 28.6 s (24.2 s in DXC) |
| Game main | Waiting for command space (`WaitForToken`) | 29.0 s |
| GPU process main | `Queue::Submit` | 0.5 s |

A normal render creates missing pipelines synchronously, and the GPU process
compiled them one at a time. The rejected `compileAsync` trial below created
different pipelines from the ones the game uses. `collectRenderPipelines`
(`src/render/preparation/AsyncRenderPipelines.js`) keeps the real render and
only switches how it requests pipelines. Three skips a draw until its pipeline
is ready. Each launch created 601 pipelines by the first frame, with and
without the change.

A trace of a browser-patched trial of the boot part alone showed the rest came
from streamed scenery. After loading, 32 rock pipelines took 19.7 s, about 0.6 s
each. Two places now use it:

- **Boot** runs the full warmup render once with parallel pipelines, waits for
  them, then runs it again normally.
- **`StreamedDrawPreparation`** keeps a draw in `pending`, and so hidden and not
  ready, until every pipeline it may share has compiled. At most eight draws
  compile at once (four until `0131da4a`). A cancelled draw is never published. A draw whose material
  changed is prepared again.

`018d61bd` against `66025601`, in before, after, after, before order. The second
version also has `66025601`'s conifer change. A log of every process using half
a core or more, taken every 5 s, showed only the test browsers and one 0.5-core
sample from a snapshot server:

| Grassland | Before | After |
| --- | --- | --- |
| Settle wait, s | 46.2, 46.2 | 23.1, 23.1 |
| Harness ready, s | 73.5, 73.5 | 56.8, 57.3 |
| Average FPS | 80.6, 80.1 | 83.0, 81.4 |
| p95, ms | 23.5, 21.5 | 20.0, 20.9 |
| p99, ms | 34.5, 33.4 | 31.5, 32.1 |
| p99.9, ms | 55.6, 86.9 | 40.2, 48.1 |

The probe's harness-ready time includes a GPU adapter request. See the
corrections below.

| Other routes | Before | After |
| --- | --- | --- |
| Bog settle wait, s | 39.5, 29.6 | 24.1, 24.6 |
| Bog average FPS | 90.4, 91.8 | 91.9, 93.5 |
| Settlement settle wait, s | 54.8, 45.9 | 38.6, 38.6 |
| Settlement average FPS | 67.3, 64.7 | 58.3, 65.5 |
| Settlement p99, ms | 38.2, 41.2 | 48.7, 43.3 |

One settlement run was slow, with scenery updates averaging 3.4 ms a frame against
2.1–2.4 ms in the other three. It was first treated as an outlier. The cause was
the ground-context bug below.

Raising the limit from four to eight cut grassland's settle wait from 28.6 and
28.6 s to 26.7 and 26.9 s. Average FPS was 45.2–46.4 and p95 33.5–34.4 ms in all
four runs. These runs were not pinned and were in the slow state.

`018d61bd` against `0131da4a`, pinned, in old, new, new, old order:

| Grassland | Old | New |
| --- | --- | --- |
| Harness ready, s | 77.2, 75.8 | 43.1, 42.7 |
| Settle wait, s | 47.1, 47.5 | 15.4, 15.6 |
| Average FPS | 78.7, 78.5 | 77.6, 78.3 |
| p95, ms | 23.0, 22.4 | 22.2, 23.0 |
| p99.9, ms | 54.1, 54.3 | 44.0, 43.2 |
| Longest frame, ms | 98.7, 78.7 | 120.5, 136.8 |

The longest frame was higher in both new runs. Its cause was not investigated.

In an earlier batch, time frozen after the first frame fell from 31.6 and 33.1 s
to 8.6 and 9.0 s. Another session's test overlapped its first three launches and
the start of the fourth. A repeat is excluded. From about 11:17 to 11:26, startup
work that is the same in both versions took two to three times longer, and the
likely cause is the efficiency-core scheduling above. Both of its changed runs
averaged 45–46 FPS. The logged grassland runs above did not reproduce that.

### Render path preparation (`1aea2cf8`, `95d1bf62`)

The world opens in the editor, whose camera is orthographic. God rays refuse that
camera, so the editor draws with post-processing and four outputs.
`prewarmPostProcessing` stopped as soon as god rays were enabled, even when they
refused the camera.

- **Boot** prepared the player's god-ray path, so the editor's first frames
  compiled their materials again, one at a time. The two largest have about
  700,000 characters of shader code and took 2.1–2.4 s each.
- **Draws streamed in the editor** were prepared only for underwater views, then
  marked ready. In a trace, 13 rocks then compiled one after another and froze the
  editor for 13.7 s. QA runs start walking soon after opening, so they missed it.

Preparation now picks its path as drawing does. Boot prepares the editor's view in
parallel. Draws streamed in the editor are also prepared for the player's view.
The editor camera skips underwater preparation, because only an active player can
submerge. `test/terrain-prewarm-path.test.js` checks both cameras with every
combination of technique, god rays and post-processing.

`edit-walk.mjs` opens the editor, waits 60 s, clicks Walk and clicks the ground.
It fails unless the player is walking and drawing with god rays. `66025601`
against `1aea2cf8`, in old, new, new, old order, not pinned and in the slow state:

| Open in the editor, then walk | Old | New |
| --- | --- | --- |
| Frozen in the editor, s | 35.6, 35.2 | 18.5, 17.3 |
| Longest freeze in the editor, s | 13.3, 12.3 | 2.5, 2.5 |
| Frozen while starting to walk, s | 0.6, 1.3 | 0.0, 0.0 |
| Frozen in the 40 s after that, s | 10.9, 10.9 | 0.0, 0.0 |
| Scene pipelines built one at a time after that | 47, 47 | 0, 0 |

Freezes are gaps over 250 ms. An earlier version of the script never clicked the
ground, so it stayed in the editor. Its "walking" figures are not used.

In QA startup, two runs of `1aea2cf8` had no freeze over 1 s after the first
frame and were frozen for 1.1 s in total. They had no matching control.

### Preset switches (`7f26a3b0`)

Every graph made its own `mrt()` node for the same four outputs. Three keys render
contexts by that node's id. All graphs now share one. On `9c1c074a`, with the
shared node patched in the browser, switching to Low and Balanced in both orders:

| Longest pause, ms | Low first | Balanced first |
| --- | --- | --- |
| Separate nodes, first then second switch | 2,121 then 2,001 | 2,224 then 1,935 |
| Shared node, first then second switch | 2,116 then 979 | 1,856 then 982 |

The first switch still creates about 128 pipelines, whichever preset it is. Earlier
tests put Low first, which made it look like the cause of their 17.7 and 30.3 s
freezes. Those freezes did not recur, but which change removed them was not tested.

### Ground-context rebuilds (`37767d64`)

After a 16 m move, the World Surface Context rebuilds around the player in slices
of up to 4 ms a frame. It followed the player's current 1 m texel, and each new
texel restarted it. A build slower than that never landed, could use 4 ms of every
frame, and left a larger strip to rebuild.

The bug predates this work. Among settlement runs outside the slow state, it
appeared in 3 of 5 on the new versions and 0 of 6 on `018d61bd`. Faster loading
may have made it more likely, but that was not tested. Counters after the first
8 s of movement, comparing three slow runs with five normal ones:

| Per second | Slow runs | Normal runs |
| --- | --- | --- |
| Ground-context CPU, ms | 130–192 | 18–25 |
| Build slices | 30–46 | 3–5 |
| Uploads | 0.6–0.9 | 1.5–2.5 |

A build in flight now keeps its centre while it is within 16 m of the player.
Farther jumps still restart it. The new test in `tests/wscIncrementalRebuild.test.js`
failed before the fix, and checks that the result exactly matches a full rebuild.

Pinned settlement runs. `018d61bd` has three runs from the `0131da4a` batch and
two interleaved with the five `b50907a6` runs:

| Settlement | `018d61bd` | `0131da4a` | `b50907a6` |
| --- | --- | --- | --- |
| Average FPS | 65.3, 61.0, 63.0, 62.6, 57.6 | 60.5, 57.2, 63.1 | 62.2, 62.8, 62.7, 63.9, 63.5 |
| Scenery updates, ms a frame | 2.2–2.4 | 3.3, 3.9, 2.2 | 2.2–2.3 |
| Settle wait, s | 48.3–57.9 | 33.9–35.4 | 35.3–39.3 |

Over the whole route, ground-context work took 13–17 ms per second in the
`b50907a6` runs. The two interleaved `018d61bd` runs took 12 ms per second, but
finished fewer rebuilds: 1.2–1.4 uploads per second against 1.7–2.0.

### Reflection freshness (`018d61bd`)

Captures run after the main draw. Once deferred for `maxCaptureDeferralMs`, a
capture retried the shared frame allowance, which earlier queues had often
spent, so the limit did not bound the wait. An uncontended refusal also reset
it. Every refusal now ages the capture. An overdue capture reserves the same
allowance at the start of the frame, before the other queues.

`58b4ee3b` against `018d61bd`, in before, after, after, before order:

| Grassland | Before | After |
| --- | --- | --- |
| Cubes finished in 20 s | 1, 0 | 9, 9 |
| Planar captures | 0, 0 | 7, 6 |
| Longest run of refused turns | 118, 149 | 3, 3 |
| Average FPS | 70.3, 71.0 | 76.4, 70.4 |
| Frames over 100 ms | 3, 0 | 0, 0 |

Other work was running on the PC, and every run was slower than earlier ones, so
this shows no FPS gain. The bog runs above include this fix in both versions and
finished 10–11 cubes. The settlement route captured no reflections.

### Conifer loading proxies (`66025601`, `359f5253`, `9c1c074a`, `75fe00b1`)

Each side of a conifer tier now reaches as far as the source foliage does at
that height, and the crown and trunk follow the real trunk. A sparse tier becomes
a flatter plate, sized by the cells its foliage covers from two sides. Vertex
counts are unchanged. The proxy files are not impostor bake inputs.

The first version made prototype 32 worse (20.0% fill). The second used summed
leaf area, which counted hidden leaves, and left it at 20.0%. `75fe00b1` sizes
plates by their visible width, uses a finer grid, and takes the trunk's thickness
from the source trunk.

| Gallery fill | Near | Proxy before | `9c1c074a` | `0131da4a` |
| --- | --- | --- | --- | --- |
| Prototype 31 | 10.9% | 17.2% | 13.1% | 11.6% |
| Prototype 32 | 9.5% | 16.6% | 16.2% | 11.2% |

On `0131da4a`, the gallery passes 335/335 checks with no browser errors.
`b50907a6` does not change the proxies. `proxy-fill.mjs` in
`tmp/lod-phase-0b/` compares exported source trees with their proxies from two
sides. Alpha-cut leaves count as whole triangles, so only prototypes 31 and 32,
which have no leaf textures, compare exactly:

| From the two sides | Prototype 31 | Prototype 32 |
| --- | --- | --- |
| Fill ratio before | 1.56, 1.52 | 1.74, 1.54 |
| Fill ratio now | 1.04, 1.00 | 1.10, 1.03 |
| Outline overlap (IoU) before | 0.47, 0.52 | 0.21, 0.33 |
| Outline overlap (IoU) now | 0.54, 0.58 | 0.30, 0.35 |

**Prototype 32's fill is close, but its outline is still rough.** Its gallery width
is 66.2% of the tile, against 59.4% for the near tree, and a small part of the
trunk connector shows between its plates. Building all 19 conifer proxies took
about 0.6 s offline in Node.

The first version failed three `proxy-trunk-width` checks, on prototypes 14, 15
and 32. The check compared bounding boxes, so a leaning trunk counted as a wide
one. It now measures the trunk's widest horizontal slice. The 16% limit is
unchanged.

## Snapshot server (`7856c388`)

`serve-world-visual-snapshot.mjs` loaded files from the frozen revision, but Vite
resolved imports on disk, so a file that only that revision has could not be
found. Those files now resolve to the frozen copy.

## Tried and rejected

| Trial | Result |
| --- | --- |
| Skip the spell and weather scene compiles | First frame 7–9 s later. They do useful work. |
| Compile the revealed scene with `scenePass.compileAsync` before the full warmup render | Last freeze over 1 s ended at 83–87 s instead of 73–79 s. It created 950 pipelines instead of 601, and synchronous shader builds did not fall, so most of its work was probably not reused. |

In one sequence, reusing a browser profile cut a traced boot from 210 to 155 s on
the second launch. That could hide first-use stalls, so acceptance runs use new
profiles.

## Corrections

- **Slow shadow draw time is not shader build time.** It includes waits for the
  GPU process. With the fix on, it ranged from 0.07 to 9.6 s. The first reported
  drop, from 17.6 to 0.1 s, was not all due to the fix. In the on/off test above
  it was 10.9 and 11.4 s with the fix off, and 7.5 and 7.4 s with it on.
- **Slow texture uploads are probably waits too.** A 1024x512 texture took about
  8 s and some 128x128 textures 0.7 s. The calls appear to queue behind other GPU
  work, but that cause is unproven.
- **The probe's 90 s boot included a GPU adapter request.** Timed before that
  request, the harness is ready at about the first frame (about 71 s before
  `6ad91227`).

## Matrix run time

The main pass of the `d7650d59` sweep took a little over two hours for 42 runs. A
grassland run took about 170 s: about 74 s boot, 64 s settle, 28 s warmup and
measurement, and 5 s launch and report. The six 240-second arms matched the
120-second default arms except for the timeout, and their median settle was
67–91 s, so they added no pacing data. Use the longer timeout only to retry a run
that does not settle.

## Still open

- The editor still freezes in its first minute. One profiled run of `95d1bf62`
  had 27 freezes over 250 ms, 12.9 s in total and 2.8 s at most. Boot marks the
  whole starting scene ready, but its full warmup covers only the player's path.
  As trees first appear in the editor, 37 tree and understory pipelines compile
  one at a time, around the longest freezes. This was left alone. Preparing every
  tree for the editor at boot would add an estimated 4 s to each launch. Compiling
  them on first use could hide trees during LOD changes. Queueing them again could
  delay trees for walking players.
- Walking was checked in one area. Moving to other areas, returning to the editor,
  and opening the editor while underwater were not tested.
- The first switch to another preset still pauses for about 2 s.
- The boot figures come from headless runs. The full warmup's parallel step took
  about 15 s outside the slow state, spell warmup about 10 s and terrain startup
  about 11 s. Terrain shaders reach about 780,000 characters.
- Settling still takes about 15 s on grassland and 35–39 s in the settlement. Bog
  was last measured on `66025601`, at 24.1–24.6 s.
- The longest grassland frame was higher in both pinned runs of `0131da4a`.
- Prototype 32's loading proxy outline is still rough.
- The foreground runs have since finished: see the
  [acceptance report](acceptance-2026-11-30.md). Still open are the gaps it lists
  and those in the
  [current candidate](current-candidate-2026-11-30.md).
