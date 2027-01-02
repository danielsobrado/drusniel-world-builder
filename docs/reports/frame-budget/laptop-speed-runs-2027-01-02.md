# Speed runs on the RTX 5050 laptop, 2 January 2027

The 48 runs of [item 117](../../queue/long-run-queue-2027-01-02.md#117-speed-runs-on-the-rtx-5050-laptop), at `47b3fd5604562566377fd9fc121c8930b161d17d`, from 11:48 to 13:24. RTX 5050 Laptop (`nvidia blackwell`), installed Chrome,
mains power, no other browser open; WhatsApp was open at the start. All 48 runs count: none ran on the Intel graphics, lost the focus or had a processor speed 15 % off the others of its comparison. The first warm-up gave no report
and was run again. Raw files stay on the laptop in `tmp/long-runs/47b3fd56/`, which git ignores.

These times are never compared with the RTX 4080's. "Noise" is how far runs of one kind lie apart; a smaller difference proves nothing.

## Decisions

| Comparison | Result | Switch |
|---|---|---|
| `116-water-storm` | Passed: p50 level. p95 +2.39 ms lies inside a wide noise of 6.63, so a small cost is not ruled out. It was at work: 311 swash submissions against 867 | `gpuWaterBatches` on |
| `116-gpu-coast` | Passed: GPU p50 and p95 level | All stay on |
| `116-admission-reads` | Passed, but it could not have failed: see below | |
| `116-admission-town` | Passed: GPU p50 +0.10 ms (noise 0.34), GPU p95 +0.16 (noise 0.17), frame p95 -0.07 (noise 0.60) | `measuredGpuAdmission` on |
| `116-v06-forest` | Not passed. The graphics card's limits hold; the processor's says nothing: see below | V06 stays off, no pictures taken |
| `99-street-first` | Says nothing: houses ready +0.09 s (noise 2.07), frame times level. No gain shown, no harm | `streetTierFirst` stays on |
| `102-people-293`, `-364` | Above 16.7 ms: frame p50 17.25 and 21.10 ms. A note only, with nothing to compare with | |

## V06 by hand

Limits of item 68, V06 against off, medians of four runs each:

| Measure | Difference | Limit | Noise | |
|---|---|---|---|---|
| GPU p50 | -0.02 ms | +0.50 | 0.11 | holds |
| GPU p95 | -0.13 ms | +0.75 | 0.42 | holds |
| CPU p95 (`cpuUpdate`) | +1.36 ms | +0.30 | 3.73 | over the limit, within the noise |
| Frame p95 | +4.97 ms | the noise | 8.25 | within the noise |

The script's own PASS does not read the CPU limit. The cheaper V06 no longer costs the graphics card anything here (it was +1.4 ms). For the processor the runs vary twelve times more than the limit, so
this route cannot prove 0.3 ms. Three of the four V06 runs have a higher frame p95 than every run without it, so a cost is not ruled out either.

| Run | Arm | GPU p50 | GPU p95 | CPU p95 | Frame p50 | Frame p95 |
|---|---|---|---|---|---|---|
| 1 | off | 11.23 | 16.51 | 32.12 | 18.00 | 36.10 |
| 2 | V06 | 11.13 | 16.29 | 33.55 | 17.80 | 36.42 |
| 3 | V06 | 11.25 | 16.71 | 36.20 | 17.50 | 42.77 |
| 4 | off | 11.25 | 16.66 | 34.33 | 17.60 | 37.53 |
| 5 | V06 | 11.24 | 16.57 | 35.94 | 18.00 | 44.67 |
| 6 | off | 11.19 | 16.49 | 35.10 | 17.50 | 39.14 |
| 7 | off | 11.27 | 16.81 | 35.38 | 17.70 | 38.27 |
| 8 | V06 | 11.20 | 16.33 | 37.29 | 17.20 | 42.96 |

## Measured admission

- **It does nothing in normal play.** It needs GPU timings, and `gpuTimingRequested` (`src/config/GpuTimingPolicy.js`) allows those only on a test page with `gpuTimings=1`. The run that counts reads asks for none, so the switch was idle in it.
- **In the timed runs it was at work, and the two arms did not draw the same.** Without it the light shafts ended at 12 samples in all four runs; with it at 24, their full quality.
- **Timed test runs therefore draw fuller light shafts than the game does** from now on. Add `measuredGpuAdmission=0` to time what a player sees.

## The script's verdicts

"Without" is A, "with" is B.

| Item | Comparison | Verdict | Why |
|---|---|---|---|
| 116 | 116-water-storm | PASS | not slower. p50 10.30 ms without, 10.30 ms with (+0.00 ms, noise 1.40 ms); p95 18.59 ms without, 20.98 ms with (+2.39 ms, noise 6.63 ms) |
| 116 | 116-gpu-coast | PASS | within 0.24 ms. GPU p50 7.26 ms without, 7.26 ms with (+0.01 ms, noise 0.24 ms); p95 15.79 ms without, 15.75 ms with (-0.04 ms, noise 1.00 ms) |
| 116 | 116-admission-reads | PASS | nothing read back from the graphics card |
| 116 | 116-admission-town | PASS | within 0.34 ms. GPU p50 7.94 ms without, 8.05 ms with (+0.10 ms, noise 0.34 ms); p95 35.43 ms without, 35.36 ms with (-0.07 ms, noise 0.60 ms) |
| 116 | 116-v06-forest | PASS | within 0.50 ms. GPU p50 11.24 ms without, 11.22 ms with (-0.02 ms, noise 0.11 ms); p95 37.90 ms without, 42.87 ms with (+4.97 ms, noise 8.25 ms) |
| 99 | 99-street-first | CHECK | no clear gain. houses ready p95 6946.55 ms without, 7033.75 ms with (+87.20 ms, noise 2067.00 ms); p95 35.23 ms without, 35.34 ms with (+0.12 ms, noise 0.69 ms); over budget 5895.81 ms without, 5908.83 ms with (+13.02 ms, noise 316.13 ms) |
| 102 | 102-people-293 | CHECK | frame p50 17.25 ms, p95 34.85 ms, GPU p50 12.58 ms; nothing to compare with |
| 102 | 102-people-364 | CHECK | frame p50 21.10 ms, p95 39.52 ms, GPU p50 9.91 ms; nothing to compare with |

## Every run

| Run | Processor speed, % | Counts | Fault |
|---|---|---|---|
| warm-town 0B | 93 | yes |  |
| warm-coast 0B | 101 | yes |  |
| warm-forest 0B | 113 | yes |  |
| 116-water-storm 0A | 118 | yes |  |
| 116-water-storm 1B | 121 | yes |  |
| 116-water-storm 2B | 125 | yes |  |
| 116-water-storm 3A | 127 | yes |  |
| 116-water-storm 4B | 129 | yes |  |
| 116-water-storm 5A | 128 | yes |  |
| 116-water-storm 6A | 126 | yes |  |
| 116-water-storm 7B | 133 | yes |  |
| 116-gpu-coast 0A | 128 | yes |  |
| 116-gpu-coast 1B | 125 | yes |  |
| 116-gpu-coast 2B | 127 | yes |  |
| 116-gpu-coast 3A | 131 | yes |  |
| 116-gpu-coast 4B | 124 | yes |  |
| 116-gpu-coast 5A | 131 | yes |  |
| 116-gpu-coast 6A | 128 | yes |  |
| 116-gpu-coast 7B | 131 | yes |  |
| 116-admission-reads 0B | 126 | yes | console: Failed to load resource: net::ERR_CONNECTION_REFUSED |
| 116-admission-town 0A | 130 | yes |  |
| 116-admission-town 1B | 134 | yes |  |
| 116-admission-town 2B | 132 | yes |  |
| 116-admission-town 3A | 133 | yes |  |
| 116-admission-town 4B | 132 | yes |  |
| 116-admission-town 5A | 131 | yes |  |
| 116-admission-town 6A | 134 | yes |  |
| 116-admission-town 7B | 129 | yes |  |
| 116-v06-forest 0A | 132 | yes |  |
| 116-v06-forest 1B | 135 | yes |  |
| 116-v06-forest 2B | 134 | yes |  |
| 116-v06-forest 3A | 135 | yes |  |
| 116-v06-forest 4B | 135 | yes |  |
| 116-v06-forest 5A | 131 | yes |  |
| 116-v06-forest 6A | 133 | yes |  |
| 116-v06-forest 7B | 132 | yes |  |
| 99-street-first 0A | 133 | yes |  |
| 99-street-first 1B | 134 | yes |  |
| 99-street-first 2B | 133 | yes |  |
| 99-street-first 3A | 129 | yes |  |
| 99-street-first 4B | 133 | yes |  |
| 99-street-first 5A | 132 | yes |  |
| 99-street-first 6A | 131 | yes |  |
| 99-street-first 7B | 133 | yes |  |
| 102-people-293 0B | 130 | yes |  |
| 102-people-293 1B | 134 | yes |  |
| 102-people-364 0B | 131 | yes |  |
| 102-people-364 1B | 134 | yes |  |

## Every number

| Comparison | Measure | Without | With | Difference | Noise |
|---|---|---|---|---|---|
| warm-town | p50 | - | 22.7 | - | 0 |
| warm-town | p95 | - | 38.12 | - | 0 |
| warm-town | p99 | - | 50.69 | - | 0 |
| warm-town | longest | - | 65 | - | 0 |
| warm-town | hitches | - | 123 | - | 0 |
| warm-town | submit95 | - | 16.92 | - | 0 |
| warm-town | processor95 | - | 35.7 | - | 0 |
| warm-town | settle | - | 54.2 | - | 0 |
| warm-town | streamedDrawAtomicOverrunMs | - | 6227.06 | - | 0 |
| warm-town | coastalSwashActive | - | 0 | - | 0 |
| warm-town | coastalSwashComputeDispatches | - | 0 | - | 0 |
| warm-town | renderPipelinesSyncGameplay | - | 4 | - | 0 |
| warm-town | streetVisibleBlockers | - | 323 | - | 0 |
| warm-town | townStreetReadyP95Ms | - | 8268.3 | - | 0 |
| warm-coast | p50 | - | 16.5 | - | 0 |
| warm-coast | p95 | - | 34.43 | - | 0 |
| warm-coast | p99 | - | 52.67 | - | 0 |
| warm-coast | longest | - | 85 | - | 0 |
| warm-coast | hitches | - | 85 | - | 0 |
| warm-coast | submit95 | - | 13.2 | - | 0 |
| warm-coast | processor95 | - | 22.5 | - | 0 |
| warm-coast | settle | - | 42 | - | 0 |
| warm-coast | streamedDrawAtomicOverrunMs | - | 5551.63 | - | 0 |
| warm-coast | swashComputeSubmissions | - | 1314 | - | 0 |
| warm-coast | coastalSwashActive | - | 1 | - | 0 |
| warm-coast | coastalSwashComputeDispatches | - | 2 | - | 0 |
| warm-coast | coastalSwashStateBytes | - | 1048576 | - | 0 |
| warm-coast | coastalSwashWindowResets | - | 0 | - | 0 |
| warm-coast | coastalSwashInputRebuilds | - | 2 | - | 0 |
| warm-coast | coastalSwashActiveTexels | - | 65536 | - | 0 |
| warm-coast | renderPipelinesSyncGameplay | - | 14 | - | 0 |
| warm-forest | p50 | - | 19.5 | - | 0 |
| warm-forest | p95 | - | 34.99 | - | 0 |
| warm-forest | p99 | - | 52.4 | - | 0 |
| warm-forest | longest | - | 249.4 | - | 0 |
| warm-forest | hitches | - | 87 | - | 0 |
| warm-forest | submit95 | - | 17.59 | - | 0 |
| warm-forest | processor95 | - | 30.19 | - | 0 |
| warm-forest | settle | - | 50.9 | - | 0 |
| warm-forest | streamedDrawAtomicOverrunMs | - | 7094.37 | - | 0 |
| warm-forest | coastalSwashActive | - | 0 | - | 0 |
| warm-forest | coastalSwashComputeDispatches | - | 0 | - | 0 |
| warm-forest | renderPipelinesSyncGameplay | - | 22 | - | 0 |
| 116-water-storm | p50 | 10.3 | 10.3 | 0 | 1.4 |
| 116-water-storm | p95 | 18.59 | 20.98 | 2.39 | 6.63 |
| 116-water-storm | p99 | 42.16 | 48.95 | 6.8 | 20.48 |
| 116-water-storm | longest | 91.4 | 81.9 | -9.5 | 35.1 |
| 116-water-storm | hitches | 30.5 | 36 | 5.5 | 23 |
| 116-water-storm | submit95 | 8.25 | 8.17 | -0.09 | 0.96 |
| 116-water-storm | processor95 | 15.9 | 16 | 0.1 | 2 |
| 116-water-storm | settle | 26.85 | 27.35 | 0.5 | 4 |
| 116-water-storm | streamedDrawAtomicOverrunMs | 4992.02 | 4619 | -373.02 | 523.85 |
| 116-water-storm | swashComputeSubmissions | 867 | 310.5 | -556.5 | 60 |
| 116-water-storm | coastalSwashActive | 0 | 0 | 0 | 0 |
| 116-water-storm | coastalSwashComputeDispatches | 0 | 0 | 0 | 0 |
| 116-water-storm | coastalSwashStateBytes | 1048576 | 1048576 | 0 | 10485.76 |
| 116-water-storm | coastalSwashWindowResets | 0 | 0 | 0 | 0 |
| 116-water-storm | coastalSwashInputRebuilds | 2 | 2.5 | 0.5 | 2 |
| 116-water-storm | coastalSwashActiveTexels | 65536 | 65536 | 0 | 655.36 |
| 116-water-storm | renderPipelinesSyncGameplay | 10 | 12 | 2 | 12 |
| 116-gpu-coast | p50 | 10.6 | 10 | -0.6 | 3.2 |
| 116-gpu-coast | p95 | 15.79 | 15.75 | -0.04 | 1 |
| 116-gpu-coast | p99 | 32.56 | 31.6 | -0.96 | 3.82 |
| 116-gpu-coast | longest | 72.7 | 64.15 | -8.55 | 27.9 |
| 116-gpu-coast | hitches | 14 | 15.5 | 1.5 | 13 |
| 116-gpu-coast | submit95 | 8.08 | 7.75 | -0.33 | 0.8 |
| 116-gpu-coast | processor95 | 14 | 13.95 | -0.05 | 1.18 |
| 116-gpu-coast | gpu50 | 7.26 | 7.26 | 0.01 | 0.24 |
| 116-gpu-coast | gpu95 | 8.38 | 8.34 | -0.04 | 0.68 |
| 116-gpu-coast | settle | 26.15 | 26.75 | 0.6 | 2 |
| 116-gpu-coast | streamedDrawAtomicOverrunMs | 4657.61 | 4856.68 | 199.07 | 511.81 |
| 116-gpu-coast | swashComputeSubmissions | 872 | 887 | 15 | 46 |
| 116-gpu-coast | coastalSwashActive | 1 | 1 | 0 | 0.01 |
| 116-gpu-coast | coastalSwashComputeDispatches | 1 | 2 | 1 | 2 |
| 116-gpu-coast | coastalSwashStateBytes | 1048576 | 1048576 | 0 | 10485.76 |
| 116-gpu-coast | coastalSwashWindowResets | 0 | 0 | 0 | 0 |
| 116-gpu-coast | coastalSwashInputRebuilds | 2 | 2 | 0 | 0.02 |
| 116-gpu-coast | coastalSwashActiveTexels | 65536 | 65536 | 0 | 655.36 |
| 116-gpu-coast | renderPipelinesSyncGameplay | 8.5 | 8 | -0.5 | 3 |
| 116-admission-reads | p50 | - | 18.4 | - | 0 |
| 116-admission-reads | p95 | - | 36.1 | - | 0 |
| 116-admission-reads | p99 | - | 52.41 | - | 0 |
| 116-admission-reads | longest | - | 66.2 | - | 0 |
| 116-admission-reads | hitches | - | 139 | - | 0 |
| 116-admission-reads | submit95 | - | 15.1 | - | 0 |
| 116-admission-reads | processor95 | - | 32.88 | - | 0 |
| 116-admission-reads | settle | - | 54.7 | - | 0 |
| 116-admission-reads | streamedDrawAtomicOverrunMs | - | 6139.53 | - | 0 |
| 116-admission-reads | coastalSwashActive | - | 0 | - | 0 |
| 116-admission-reads | coastalSwashComputeDispatches | - | 0 | - | 0 |
| 116-admission-reads | renderPipelinesSyncGameplay | - | 4 | - | 0 |
| 116-admission-reads | streetVisibleBlockers | - | 108 | - | 0 |
| 116-admission-reads | townStreetReadyP95Ms | - | 7875.8 | - | 0 |
| 116-admission-town | p50 | 19.3 | 19.15 | -0.15 | 1.4 |
| 116-admission-town | p95 | 35.43 | 35.36 | -0.07 | 0.6 |
| 116-admission-town | p99 | 51.59 | 51.25 | -0.34 | 2.48 |
| 116-admission-town | longest | 69.15 | 69.25 | 0.1 | 20.7 |
| 116-admission-town | hitches | 133.5 | 139 | 5.5 | 31 |
| 116-admission-town | submit95 | 13.51 | 13.19 | -0.32 | 1 |
| 116-admission-town | processor95 | 29.34 | 28.24 | -1.09 | 2.68 |
| 116-admission-town | gpu50 | 7.94 | 8.05 | 0.1 | 0.34 |
| 116-admission-town | gpu95 | 11.63 | 11.79 | 0.16 | 0.17 |
| 116-admission-town | settle | 50 | 50.15 | 0.15 | 1 |
| 116-admission-town | streamedDrawAtomicOverrunMs | 5810.44 | 5698.03 | -112.4 | 300.48 |
| 116-admission-town | coastalSwashActive | 0 | 0 | 0 | 0 |
| 116-admission-town | coastalSwashComputeDispatches | 0 | 0 | 0 | 0 |
| 116-admission-town | renderPipelinesSyncGameplay | 4 | 4 | 0 | 0.04 |
| 116-admission-town | streetVisibleBlockers | 278.5 | 428.5 | 150 | 680 |
| 116-admission-town | townStreetReadyP95Ms | 6850.1 | 7014.1 | 164 | 725.9 |
| 116-v06-forest | p50 | 17.65 | 17.65 | 0 | 0.8 |
| 116-v06-forest | p95 | 37.9 | 42.87 | 4.97 | 8.25 |
| 116-v06-forest | p99 | 66.02 | 67.66 | 1.65 | 7.19 |
| 116-v06-forest | longest | 174.8 | 179.85 | 5.05 | 67.3 |
| 116-v06-forest | hitches | 126 | 129 | 3 | 21 |
| 116-v06-forest | submit95 | 19.5 | 19.55 | 0.05 | 3.92 |
| 116-v06-forest | processor95 | 34.71 | 36.07 | 1.36 | 3.73 |
| 116-v06-forest | gpu50 | 11.24 | 11.22 | -0.02 | 0.11 |
| 116-v06-forest | gpu95 | 16.58 | 16.45 | -0.13 | 0.42 |
| 116-v06-forest | settle | 38.55 | 38.1 | -0.45 | 10 |
| 116-v06-forest | streamedDrawAtomicOverrunMs | 6635.12 | 6649.63 | 14.51 | 875.1 |
| 116-v06-forest | coastalSwashActive | 0 | 0 | 0 | 0 |
| 116-v06-forest | coastalSwashComputeDispatches | 0 | 0 | 0 | 0 |
| 116-v06-forest | renderPipelinesSyncGameplay | 8 | 7 | -1 | 18 |
| 99-street-first | p50 | 19.6 | 19.1 | -0.5 | 1 |
| 99-street-first | p95 | 35.23 | 35.34 | 0.12 | 0.69 |
| 99-street-first | p99 | 51.65 | 52.26 | 0.61 | 1.31 |
| 99-street-first | longest | 75.45 | 80.4 | 4.95 | 35.7 |
| 99-street-first | hitches | 134 | 141 | 7 | 30 |
| 99-street-first | submit95 | 13.47 | 13.11 | -0.36 | 0.8 |
| 99-street-first | processor95 | 29.55 | 29.26 | -0.3 | 3.59 |
| 99-street-first | gpu50 | 8 | 7.98 | -0.02 | 0.2 |
| 99-street-first | gpu95 | 11.83 | 11.79 | -0.04 | 0.26 |
| 99-street-first | settle | 50.45 | 50.45 | 0 | 0.7 |
| 99-street-first | streamedDrawAtomicOverrunMs | 5895.81 | 5908.83 | 13.02 | 316.13 |
| 99-street-first | coastalSwashActive | 0 | 0 | 0 | 0 |
| 99-street-first | coastalSwashComputeDispatches | 0 | 0 | 0 | 0 |
| 99-street-first | renderPipelinesSyncGameplay | 4 | 4 | 0 | 0.04 |
| 99-street-first | streetVisibleBlockers | 308.5 | 100 | -208.5 | 682 |
| 99-street-first | townStreetReadyP95Ms | 6946.55 | 7033.75 | 87.2 | 2067 |
| 102-people-293 | p50 | - | 17.25 | - | 0.1 |
| 102-people-293 | p95 | - | 34.85 | - | 0.3 |
| 102-people-293 | p99 | - | 53.95 | - | 1.8 |
| 102-people-293 | longest | - | 188.15 | - | 0.1 |
| 102-people-293 | hitches | - | 112 | - | 10 |
| 102-people-293 | submit95 | - | 14.41 | - | 0.14 |
| 102-people-293 | processor95 | - | 28.73 | - | 0.7 |
| 102-people-293 | gpu50 | - | 12.58 | - | 0.82 |
| 102-people-293 | gpu95 | - | 17.09 | - | 0.45 |
| 102-people-293 | settle | - | 37.1 | - | 0.6 |
| 102-people-293 | streamedDrawAtomicOverrunMs | - | 5348.34 | - | 4.37 |
| 102-people-293 | coastalSwashActive | - | 0 | - | 0 |
| 102-people-293 | coastalSwashComputeDispatches | - | 0 | - | 0 |
| 102-people-293 | renderPipelinesSyncGameplay | - | 14 | - | 0 |
| 102-people-293 | streetVisibleBlockers | - | 0 | - | 0 |
| 102-people-293 | townStreetReadyP95Ms | - | 13006.7 | - | 536.6 |
| 102-people-364 | p50 | - | 21.1 | - | 0.2 |
| 102-people-364 | p95 | - | 39.52 | - | 1.43 |
| 102-people-364 | p99 | - | 53.02 | - | 0.17 |
| 102-people-364 | longest | - | 102.85 | - | 3.7 |
| 102-people-364 | hitches | - | 122 | - | 14 |
| 102-people-364 | submit95 | - | 17.33 | - | 0.55 |
| 102-people-364 | processor95 | - | 37.77 | - | 0.88 |
| 102-people-364 | gpu50 | - | 9.91 | - | 0.12 |
| 102-people-364 | gpu95 | - | 14.31 | - | 0.13 |
| 102-people-364 | settle | - | 54.4 | - | 0.2 |
| 102-people-364 | streamedDrawAtomicOverrunMs | - | 6220.77 | - | 69.2 |
| 102-people-364 | coastalSwashActive | - | 0 | - | 0 |
| 102-people-364 | coastalSwashComputeDispatches | - | 0 | - | 0 |
| 102-people-364 | renderPipelinesSyncGameplay | - | 13.5 | - | 1 |
| 102-people-364 | streetVisibleBlockers | - | 551.5 | - | 263 |
| 102-people-364 | townStreetReadyP95Ms | - | 7197.5 | - | 929.8 |

## Not checked

- The look of V06 and its new motion.
- Water batches in reflections, and their look.
- What the page could not reach in the run that counts reads (`ERR_CONNECTION_REFUSED`, 18 times).
