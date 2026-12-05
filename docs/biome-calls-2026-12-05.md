# Biome calls

Wildlife and other one-off sounds heard round the player differ by biome and
by day and night: larks over the desert by day, jackals at night, owls in the
woods after dark, ice cracking on a glacier
(`src/editor/audio/biome_calls.js`). They are short one-shots, not loops,
placed 18–50 m away in a random direction and spaced at random intervals.

## Choosing the calls

A biome lists its calls in the `calls` column of its row in
`config/biome-looks.yaml`, one list for `day` and one for `night`. Each name is
a key of `BIOME_CALLS`, which gives its interval range (seconds between calls
at full weight) and level. `resolveBiomeLooks` validates the names and exposes
`biomeLooks.calls.{day,night}[tileId]`.

Every 0.4 s `WorldSoundscape` samples the tiles round the listener. A call's
weight is the share of those tiles whose row lists it for the current period,
×1.4 and clamped to 1, so a call fades in across a biome border instead of
switching. Weather hushes it: rain, falling snow or a gale above 0.5
(`wildlifeHush`) cut it by up to 80 %. Underwater, nothing calls.

| Biome (id) | Day | Night |
| --- | --- | --- |
| hot desert (1) | desert-lark | jackal |
| cold desert (2) | hawk-cry | wolf-howl |
| savanna (3) | hornbill | hyena |
| grassland (4) | skylark | nightjar |
| tropical seasonal forest (5) | parakeets | gecko |
| temperate deciduous forest (6) | woodpecker, songthrush | tawny-owl |
| tropical rainforest (7) | howler-monkey, toucan | potoo, gecko |
| temperate rainforest (8) | wren, raven | screech-owl |
| taiga (9) | woodpecker, raven | wolf-howl, tawny-owl |
| tundra (10) | ptarmigan | wolf-howl |
| glacier (11) | ice-crack | ice-crack |
| wetland (12) | reed-warbler, heron | bittern |
| stonehold badlands (32) | rockfall, hawk-cry | jackal, rockfall |

These calls play alongside the soundscape's older, generic birds and insects;
they add each biome's character and do not replace those.

## Loading

Nothing is fetched at startup. The three takes of a call
(`public/audio/biome-calls/<call>-01..03.mp3`) load the first time its weight
passes 0.02, through the calls' own `SampleBank`; a call whose buffer is not
ready yet is skipped, never queued. A shuffle bag picks the take, with a
small random rate and level change.

## Adding a call

Add its row to `BIOME_CALLS`, put three takes in `public/audio/biome-calls/`
(processed with `scripts/biome-call-trim.py`), and list it in a biome's row.
`tests/biomeCalls.test.js` checks every row has day and night calls and every
call has its files; `tests/biomeContract.test.js` requires the column for a new
biome.
