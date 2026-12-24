# LOD Phase 1 native smoke pair and A/B

**Verdict: the gates pass, and `continuousLodTransitions` is on in `main` by the user's decision of the same day.** 2026-12-24, `laptop-rtx5050`, `441aa42f`, 18 of 18 A/B runs and the
smoke pair settled and exited 0. Runs: [metrics.json](metrics.json). The commands are in queue item 6. Medians of three runs, off against on:

| Gate | Result |
|---|---|
| Publications acknowledged, timeouts 0 | Passes: 0 timeouts in all nine runs (148 and 37 a run on 2026-12-22) |
| `lodTransitionReversals` above 0 in every `lod-reversal` run | Passes: 82, 87, 87 |
| No frame over 100 ms that the off arm lacks | Passes: none on `lod-reversal` and `chunk-cross`; 3 to 5 against 4 to 6 on `lod-revisit` |
| Render CPU at most +0.25 ms a frame | Passes: -0.2, +0.2 and -0.1 ms on `lod-reversal`, `lod-revisit` and `chunk-cross` |
| Steady GPU at most +2 % | Passes on `lod-reversal` (+0.2 %) and `chunk-cross` (0.0 %); `lod-revisit` reads -5 % but its runs span 10.0 to 12.0 ms |

- **Look at the reversals:** `lod-reversal` filmed three times each way (`tmp/queue-2026-12-24/video/`). Stills every 0.16 s round one turn of one film
  each way, and every 0.4 s over the walk of the other films, show no tree or bush jumping at a turn. The route has few trees, and the film is too
  compressed to judge the dither of a single fade.
- **Seen in passing, not caused by the switch:** a dead tree near the turning point is missing from one of the three films with the switch off and
  present in the other five. Cause, fixed 2026-12-24: ground pieces and rocks were picked by the order their models loaded in
  (`BiomePrototypeSelector`, `communityKey`), so each load could plant another piece there.
- `lod-reversal` with the switch on has slightly longer slow frames in every run: maximum 77 to 80 ms against 72 to 73 ms.
- A fade waits for its new rows up to 0.9 s on `lod-reversal`, 3.9 s on `chunk-cross` and 5.9 s on `lod-revisit`; the old band stays drawn meanwhile.
- When the route stops, 30 pairs still wait on `chunk-cross` and 56 to 61 on `lod-revisit`: their last rebuild had not committed.
- The processor's speed was sampled only before and after each run and varied between about 30 and 115 %.

The run of 2026-12-22 (`021a3355`) failed because the 2 s limit ran from selection while rebuilds took 1.2 to over 4 s, and because the reversal route
did not cross a chunk border. Both were fixed on 2026-12-23.
