# Reflection stall, shadow shaders and boot

Phase 0B is still partial. Every run below is diagnostic: full headless Chromium
on the RTX 4080's native WebGPU, with other browsers open. None of them are
acceptance runs, and none meet the foreground-focus gate. Servers were frozen
snapshots. Grassland is `chunk-cross` from `x=-1869 z=-4003`, yaw 142.55359,
pitch -4.58366.

Raw reports, screenshots and probe scripts are in
`tmp/lod-phase-0b/boot-2026-11-30/` (not committed).

## Shipped

| Commit | Change |
| --- | --- |
| `d59c0989` | Build streamed rocks' reflection shaders while they load |
| `72e5742f` | Leave opaque colour graphs out of tree and rock shadows |
| `66db18ae` | Opt-in timing for every boot warmup and terrain startup step |
| `6ad91227` | Prepare only the active post-processing graph at boot |

`6ad91227` passes 5,731/5,731 tests, lint, the production build and production
asset validation. None of these changes touch impostor bake inputs.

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

- Long freezes continue for about 20 s after the first frame.
- The first switch to the Low preset froze the game for 30.3 s before `6ad91227`
  and 17.7 s after (one run each).
- The full warmup render takes about 20 s, spell warmup about 10 s and terrain
  startup about 11 s. Terrain shaders reach about 780,000 characters.
- Settling still takes about 47 s on grassland. Raising the draw preparation cap
  during QA warmup has not been tested.
- Foreground acceptance of these commits, and the gaps listed in the
  [current candidate](current-candidate.md).
