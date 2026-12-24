# Biome calls

Generated 2026-12-05 with ElevenLabs Sound Effects v3 (`eleven_text_to_sound_v3`),
three takes per call with loop mode off and prompt influence 0.6, 3–5 s each,
on the account's ElevenLabs flow "Drusniel biome calls". These files are not
CC0: they fall under the ElevenLabs terms of the generating account, unlike
`../cc0/`.

Each prompt names one animal or event, where and when it is heard, and ends
with "no background" (for example "A tawny owl hooting at night in a dark
forest … no background").

`scripts/biome-call-trim.py` processed them. It decodes each take to mono,
trims silence quieter than −45 dB below its peak at both ends, adds 30 ms
fades, levels the active part to −20 dBFS RMS with peaks capped at −1.5 dBFS,
and encodes it as 96 kb/s MP3. Usage, and how the game picks them:
`docs/guides/world/biome-calls-2026-12-24.md`.

Calls added on 2026-12-24 come from `config/generated-sounds.yaml` (`npm run generate:sounds`), which levels them
without trimming or encoding them again.
