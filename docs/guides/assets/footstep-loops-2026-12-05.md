# Footstep loops

The player's steps are looping walk and run beds, one pair per ground,
chosen by the biome underfoot and mixed by speed
(`src/editor/audio/footstep_loops.js`).

## Choosing the ground

A biome names its ground in the `footsteps` column of its row in
`config/biome-looks.yaml`. The column is a key of `FOOTSTEP_GROUNDS`
(`src/editor/audio/footstep_surface.js`). `classifyFootstepGround` then lets
the footfall override it:

| Override | Ground |
| --- | --- |
| Wading | `water` |
| Snow cover ≥ 0.5 (the terrain's own accumulation) | `snow`, or `ice` where the row says `ice` |
| Beach band, 0–1.8 m above the sea, except bogs | `sand` |
| Road and bare Stone tiles (13, 15), which are not biomes | `gravel` |
| A tile with no row | `grass` |

| Biome (id) | `footsteps` |
| --- | --- |
| hot desert (1) | `sand` |
| cold desert (2), stonehold badlands (32) | `gravel` |
| savanna (3) | `dry-grass` |
| grassland (4) | `grass` |
| tropical seasonal (5) and temperate deciduous (6) forest | `leaves` |
| tropical (7) and temperate (8) rainforest | `damp-litter` |
| taiga (9) | `needles` |
| tundra (10) | `snow` |
| glacier (11) | `ice` |
| wetland (12) | `mud` |

Marine (0) has no row: you only stand in it wading (`water`) or on the beach
band (`sand`). `tests/biomeContract.test.js` fails if a biome row lacks
`footsteps`, and `tests/footstepLoops.test.js` fails if any ground lacks a loop
file.

## Playback

- The ground is updated at each footfall the hero's stride lands, so a border
  is heard at the first step across it.
- Speed is measured from the player's canonical position every frame and eased
  over 0.15 s. Below 0.6 m/s nothing plays. The walk loop reaches full level by
  half the walk speed. Walk crossfades to run between `player.walkSpeed` (9 m/s)
  and the sprint, `walkSpeed × runMultiplier` (16.2 m/s).
- Each ground and gait is a `BedSet` bed. Its gain eases toward its weight over
  about 0.35 s, so changing gait, crossing a biome border and stopping all
  crossfade instead of cutting.
- A loop is fetched the first time its ground and gait are heard
  (`SampleBank`, root `audio/footstep-loops/`), never at startup. Until it has
  decoded, the existing one-shot `player.footstep.<surface>` steps play
  (`FOOTSTEP_GROUNDS` names the fallback). Once the loop sounds, the one-shots
  for that ground stop, so no step is doubled.
- The loops are not locked to the animation's footfalls: the loop's rhythm is
  its own. Lock playback rate to stride cadence if that ever reads as out of
  step.

## The files

`public/audio/footstep-loops/<ground>-walk.mp3` (3.96 s) and `<ground>-run.mp3`
(2.96 s), 22 files, 0.9 MB. Each is mono, 96 kb/s, at −22 dBFS RMS with peaks
below −1.5 dBFS. Provenance and the processing are in that folder's README.md.

Each generation is a loop-mode take that wraps at its native 4 s or 3 s. Its
steps are too irregular to cut to a whole number of strides by onset detection.
So `scripts/footstep-loopify.py` keeps the native length and folds the last
40 ms over the first 40 ms with an equal-power crossfade. It then decodes the
encoded MP3 back and measures the join. At every join, the jump between the
last and first sample is below the file's own 99.9th-percentile sample step,
so there is no click. No join drops more than 10 dB under the file's median
10 ms level, so there is no gap. The MP3s keep their gapless length through
the round trip.

To add a ground, give it a row in `FOOTSTEP_GROUNDS` with its one-shot
fallback, generate its two takes, run them through the script and add the
files.
