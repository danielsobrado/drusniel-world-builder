# LOD Phase 1 native smoke pair and A/B

**Verdict: not accepted; `continuousLodTransitions` stays off.** 2026-12-22, `laptop-rtx5050`, `021a3355`, 20 of 20 runs valid, 0 browser errors.
Runs: [metrics.json](metrics.json). Both arms carried `gpuTimingBurst=16`; the commands are in queue item 6.

| Gate | Result |
|---|---|
| Publications acknowledged, timeouts 0 or explained | **Fails.** `lod-revisit` times out 148 of 208 pairs and `chunk-cross` 37 of 43, the same count in all three runs |
| `lodTransitionReversals` above 0 in the smoke run | **Fails.** 0 pairs in the smoke run and in `lod-reversal-on-2`; 39 reversals in the other two |
| No frame over 100 ms that the off arm lacks | Passes |
| Render CPU at most +0.25 ms a frame | Passes: +0.20, -0.10 and -0.10 ms by route |
| Steady GPU at most +2 % | Passes on `lod-reversal` (-0.5 %) and `chunk-cross` (0.0 %); unresolved on `lod-revisit` (+6.7 %, while its off runs span 9.7 to 11.8 ms) |

A pair that times out fades after 2 s whether or not its new rows were published, which is the fault Phase 1D was meant to remove. Not done: the
frame-by-frame look at reversals, pointless until publications are acknowledged.

**Cause, found 2026-12-23 from these runs' samples.** The publications had not committed yet: rebuilds took 1.2 to over 4 s in both arms, longer than the
2 s limit, which ran from selection. The reversal runs without pairs never crossed a chunk border. Both are fixed on the CPU
(`test/lod-publication-latency.test.js`, `test/lod-baseline-motion-routes.test.js`); the smoke pair and A/B must be repeated (queue item 6).
