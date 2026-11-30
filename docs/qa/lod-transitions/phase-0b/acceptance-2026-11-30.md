# Phase 0B foreground acceptance runs, 2026-11-30

**All 15 approved runs are valid. Phase 0B is not accepted yet.** The user still
has to decide on the open items below. Phase 1 has not started.

## What ran

| Item | Value |
| --- | --- |
| Commit | `49ba31dbccc9f0d41874b41d58c61a712a62f9ff` |
| Frozen snapshot SHA-256 | `f8b856bd1b143a196a2f58b234b5db991dbcb8abc04a075d11f963df46ba7922` |
| Hardware | RTX 4080, native WebGPU (NVIDIA lovelace, no fallback), 1280x720 |
| Each run | Headed, native foreground focus, 8 s warmup, 20 s measured, 120 s settle limit |
| Time | 19:46:17 to 20:09:08 local time, 23 minutes |
| Output | `tmp/lod-phase-0b/acceptance-49ba31db/` (raw), [extracts](runs/acceptance-49ba31db.json) |

Before the runs, lint, the natural UI check, production asset validation, the
build and 5,765/5,765 tests passed on this commit. HEAD and status did not change
during those checks. The logs are in `tmp/lod-phase-0b/checks-49ba31db/`. An
earlier pass on `5312f415` was rerun because a pull moved HEAD to `49ba31db`. The
only change was the Phase 5 plan.

Chrome had already closed. Five background Edge processes were force-closed with
the user's approval. The run script asked Windows to keep the display on, because
it was set to turn off after 15 minutes. Power settings were not changed.

`f8b856bd…` covers the served game. The harness scripts ran from the shared
checkout, where HEAD was `49ba31db` at the start and end. `run-matrix.mjs` is
untracked. Before the runs, its process check was changed to also catch a bare
`node --test`.

## Approved smaller scope

The user chose 15 runs instead of the 36-run version of the matrix. Sampler-on
ran three times on each of the four routes. Grassland also ran three times with
the sampler off, alternating which arm went first. These parts of the written
plan were skipped:

- the experimental admission arm
- the sampler-off arm on bog, settlement and construction
- the separate 240 s arms, which only repeat the 120 s runs with a longer limit

All 15 runs settled within 120 s, so no 240 s retries were needed.

## Validity

All 15 runs passed every check, with no retries or rejected runs. The checks were:

- exit code 0, with the expected commit and snapshot hash
- no competing browser or matched test/build process before or after each run
- native focus held throughout, on the expected adapter with WebGPU
- assets ready, zero browser errors, and a complete frame buffer with no dropped
  frames
- settled, with preparation ready at the start of measurement
- the collision gate passed, and the sampler state matched the arm

**No capacity drops:** the forest and impostor counters were 0.
`stylizedInstancesDroppedByCapacity` was absent from every report, which means it
did not increase after the harness started. It does not cover earlier loading.

Each sampler-on run saw tree, rock and bush transitions. The peaks were 13–20
tree, 14 rock and 16 bush chunks. Tree and bush overlap peaked at 6, and rock
overlap stayed at 0. These are planned states, not proof of what was drawn. The
handoff timeout counter did not increase in any sampler-on run.

## Results

Each figure is the median of the per-run values. **Each version ran in its own
batch, so differences between versions are not an alternating A/B.** Phase 0 FPS
also used an older calculation that left out the first measured interval, so
treat those FPS differences as approximate.

| Route | Version (valid runs) | FPS | p95 | p99 | p99.9 | Max | Settle | GPU p50 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Grassland, sampler off | `49ba31db` (3) | 81.43 | 18.465 | 32.148 | 43.999 | 55.8 | 13.7 s | 4.085 |
| | `d7650d59` (3) | 70.33 | 26.625 | 34.972 | 62.128 | 336.7 | 64.3 s | 4.302 |
| | Phase 0 (3) | 71.41 | 27.500 | 33.874 | 223.206 | 289.1 | 72.5 s | 4.193 |
| Grassland, sampler on | `49ba31db` (3) | 83.38 | 17.400 | 31.002 | 42.881 | 85.8 | 13.5 s | 3.996 |
| | `d7650d59` (3) | 74.80 | 22.595 | 32.700 | 45.242 | 344.9 | 63.8 s | 4.207 |
| | Phase 0 (3) | 71.19 | 26.690 | 34.463 | 237.168 | 306.7 | 92.3 s | 4.149 |
| Bog, sampler on | `49ba31db` (3) | 97.94 | 12.900 | 27.150 | 34.968 | 41.6 | 20.2 s | 5.245 |
| | `d7650d59` (3) | 89.52 | 15.055 | 28.380 | 36.677 | 48.2 | 63.9 s | 5.393 |
| | Phase 0 (3) | 92.69 | 14.090 | 27.648 | 37.445 | 51.5 | 65.5 s | 5.391 |
| Settlement, sampler on | `49ba31db` (3) | 66.40 | 30.345 | 35.545 | 76.552 | 100.4 | 32.7 s | 7.646 |
| | `d7650d59` (3) | 62.02 | 31.455 | 44.461 | 99.712 | 116.5 | 91.4 s | 7.673 |
| | Phase 0 (2) | 69.46 | 28.310 | 36.773 | 83.501 | 100.4 | 115.2 s | 7.058 |
| Construction, sampler on | `49ba31db` (3) | 71.27 | 23.500 | 33.500 | 48.558 | 99.3 | 13.5 s | 3.826 |
| | `d7650d59` (3) | 66.67 | 29.000 | 34.668 | 42.774 | 49.3 | 66.7 s | 3.859 |

Frame and GPU times are in milliseconds. Construction has no accepted Phase 0 runs.

- **The long grassland stalls are gone from these runs.** Across all six, the
  longest frame was 87.2 ms. Earlier medians were 289–345 ms.
- **Average FPS was above 60 in all 15 runs**, with a low of 65.64. That is not a
  steady 60 FPS. Every route still had frames over 16.667 ms. The typical count
  was 45 in bog, 98–106 on grassland, 153 in construction and 184 in the
  settlement.
- **Settling is 2.8–4.9 times faster** than on `d7650d59` in every compared arm. It
  now takes 13.5–32.7 s.

## Regressions and unexplained results

- **Construction's longest frame is worse.** It was 99.3, 96.4 and 99.8 ms,
  compared with a median of 49.3 ms on `d7650d59`. The median p99.9 also rose,
  from 42.8 to 48.6 ms. Every longest frame came right after 83–85 ms of
  reflection CPU work. Almost all of it went on drawing face 0 of a water cube,
  about 14.3 s into the run. A second capture in each run also took over 30 ms. In
  runs 1 and 3 it was face 1 of the same cube; run 2's was not identified. The
  reflection changes made since `d7650d59` may have caused this, but that has not
  been tested.
- **Grassland's longest frame was worse with the sampler on.** It was 74.3, 87.2
  and 85.8 ms with it on, compared with 53.0, 64.8 and 55.8 ms with it off. The
  ranges do not overlap. All six frames came right after a face-0 reflection.
  Reflection CPU work took 58–71 ms with the sampler on and 44–52 ms with it off.
  The longest sampler call took 1.5 ms, so its direct CPU time does not explain
  the difference. An indirect effect has not been ruled out. Average FPS and p95
  were slightly better with the sampler on.
- **Settlement is still slower than Phase 0.** FPS is 4.4% lower, p95 is 7.2%
  higher, and GPU p50 is 8.3% higher. Phase 0 has only two valid settlement runs.
  Every median in the table improved on `d7650d59`, although GPU p50 improved by
  only 0.4%. Two of the three runs had one frame over 100 ms (102.5 and 100.4 ms).
  The timed phases and reflection work recorded around those two frames do not
  explain them.

The earlier headless `0131da4a` runs had longest grassland frames of 120.5 and
136.8 ms. None of the six foreground grassland runs went over 100 ms.

## Sampler cost

| Check | Limit | Result |
| --- | --- | --- |
| Average CPU per frame, all sampler-on arms | 0.25 ms | Pass: medians of 0.008–0.014 ms |
| GPU p50 with the sampler on, grassland only | 2% slower | Pass: 2.2% faster, 3.996 and 4.085 ms |

The longest sampler call was 2.0 ms, in the settlement. The plan treats these
limits as prompts to investigate, not as proof of equal performance. Bog,
settlement and construction had no sampler-off runs to compare. The longest-frame
difference on grassland is still open.

## Snow caps

`001789d0` is part of the tested commit. The nine snow-cap meshes kept a capacity
of 16 each, because staged variant installs did not copy `snowCapCapacity` back to
the live view. Rocks stayed visible but lost their caps. Each mesh now holds
5,832, so it can match the near-rock meshes. This adds a calculated 4.61 MiB to
each of the CPU and GPU copies.

These are separate, pinned, headless **diagnostic runs, not acceptance runs**. They
alternated between versions on the snowy `mountain` pose `(-4803, 14351)`, with
three clean runs each:

| | `a0d354d2` | `001789d0` |
| --- | ---: | ---: |
| Caps drawn at the end | 144 | 1,473 |
| Drop counter after the harness started | 7,867–7,939 | none |
| Mean FPS | 121.3 | 120.4 (0.7% lower) |
| Mean p95 | 13.7 ms | 14.1 ms (3.4% higher) |
| Mean p99 | 22.8 ms | 23.2 ms (1.7% higher) |

- The p95 ranges do not overlap. P1's limit needs at least five pairs, so the fix
  has not been tested against it. No acceptance route covers this area.
- In an earlier set, two runs of the fix overlapped another session's tests. The
  timings from the first were not used. The second lost its GPU instance while
  Windows was reporting low virtual memory. Low memory is the likely cause, but
  this is unproven, and the fix is not fully ruled out. The clean set did not
  lose the GPU.
- With the fix, one run each in biome 6 and the taiga had no drops. There were no
  runs of the old version there, so any change in speed is unknown.
- Four rocks were matched in close-up views. Three gained a cap, and the fourth
  had one in both versions. Images were compared for two of the three. Their caps
  fit the rocks.
- Older mountain reports also show capacity drops, but do not name the meshes.
  One matching count strongly suggests that they were caps.

The raw files are in `tmp/lod-phase-0b/snowcaps-2026-11-30/`.

## Changes since the last reviewed candidate

Before the runs, `main` gained QA-only lighting multipliers in `foliageLight.js`
and QA-only functions in `WorldVisualQa.js`. The multipliers default to 1 and do
not change the shader code. They were reviewed in the source and were part of the
tested build. Their cost was not measured separately.

## Open for the 0B decision

**From these runs**

- The construction, settlement and sampler results above.
- The snow-cap p95 change and the one GPU loss.

**Required evidence still missing or partial**

- Incremental GPU cost of transitions, pinned transition bytes, and automated
  missing-pixel coverage in the world.
- Cold terrain submission, and the remaining motion and readiness evidence. These
  15 runs did not repeat the reversal, revisit, rotation, flight, snow, coast or
  mountain checks.
- A visual check for missing geometry on this commit. These were timing runs
  without screenshots or video.

**Other known issues**

- Tree 32's loading proxy still has a rough outline.
- The editor still freezes early in a session, and the first preset switch pauses
  for about 2 s. Walking in other areas, returning to the editor, and opening it
  underwater are untested.
- Terrain shader complexity, the remaining warmup time, and leaving small building
  parts out of settlement shadows.
- `formationPrototypeIndices` is not published after a staged rock install, so
  rock formations may use excluded rocks. A cancelled install may leave entries in
  three unlisted snow-cap arrays. Neither has been reproduced. Fixing the first
  would change rock placement and could affect collision, so it needs approval.
