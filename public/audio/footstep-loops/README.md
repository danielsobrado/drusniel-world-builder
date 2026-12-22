# Footstep loops

Generated 2026-12-05 with ElevenLabs Sound Effects v3 (`eleven_text_to_sound_v3`),
one take each with loop mode on and prompt influence 0.6. Walk takes are 4 s;
run takes are 3 s. They were generated on the account's ElevenLabs flow
"Drusniel footstep loops". These files are not CC0: they fall under the
ElevenLabs terms of the generating account, unlike `../cc0/`.

Prompts follow one pattern: "Footsteps of one person walking at a steady
relaxed pace / running fast on <ground>, leather boots, close-mic, no
background". The grounds are short grass (`grass`), dry savanna grass over
dusty earth (`dry-grass`), loose desert sand (`sand`), coarse gravel and grit
(`gravel`), dry leaves and twigs (`leaves`), a damp mossy rainforest floor
(`damp-litter`), pine needles and twigs (`needles`), fresh powder snow
(`snow`), hard icy crusted snow (`ice`), boggy mud (`mud`) and shallow water
(`water`).

`scripts/footstep-loopify.py` processed them. It decodes each take to mono,
folds a 40 ms equal-power crossfade across the join, normalises it to −22 dBFS
RMS and encodes it as 96 kb/s MP3. Then it decodes the MP3 back and checks the
join for clicks and gaps. Usage, read, and how the game picks them:
`docs/guides/assets/footstep-loops-2026-12-05.md`.
