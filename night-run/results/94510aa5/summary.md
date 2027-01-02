# Night run, game at 94510aa5

Stopped by the STOP file. Written 2 Jan, 08:10 in Dubai, 207 of 208 runs.

**28 pass, 9 fail, 6 to look at, 1 say nothing, 1 not run.**

PASS: keep it on. FAIL: turn it off until mended. CHECK: no harm proven, no gain either, or one number to look at.
SAYS NOTHING: the runs vary too much, failed, or the switch was not at work. "off" is without the switch, "on" the game as it is;
"noise" is how far runs of the same kind lie apart, and a smaller difference proves nothing.
Item 107 alone compares the castles as they are (off) with the library's (on), which are not in the game yet.

| Item | Comparison | Verdict | Why |
|---|---|---|---|
| 110 | 110-reads-town | PASS | nothing read back from the graphics card |
| 110 | 110-reads-forest | PASS | nothing read back from the graphics card |
| 110 | 110-reads-coast | PASS | nothing read back from the graphics card |
| 110 | 110-reads-control | PASS | the count does see reads when there are some |
| 110 | 110-all-town | CHECK | not slower, but no proven gain. p50 14.20 ms off, 13.65 ms on (-0.55 ms, noise 0.30 ms); p95 31.54 ms off, 30.10 ms on (-1.44 ms, noise 0.90 ms); submission p95 9.45 ms off, 8.97 ms on (-0.48 ms, noise 0.80 ms) |
| 110 | 110-all-forest | CHECK | not slower, but no proven gain. p50 12.80 ms off, 12.95 ms on (+0.15 ms, noise 0.40 ms); p95 29.70 ms off, 29.80 ms on (+0.10 ms, noise 2.00 ms); submission p95 10.10 ms off, 10.20 ms on (+0.10 ms, noise 0.55 ms) |
| 110 | 110-all-coast | CHECK | not slower, but no proven gain. p50 5.75 ms off, 5.85 ms on (+0.10 ms, noise 0.50 ms); p95 9.55 ms off, 9.80 ms on (+0.25 ms, noise 0.50 ms); submission p95 4.80 ms off, 4.80 ms on (+0.00 ms, noise 0.20 ms) |
| 110 | 110-gpuDetailRows-forest | PASS | not slower. p50 12.80 ms off, 12.95 ms on (+0.15 ms, noise 0.30 ms); p95 29.65 ms off, 29.97 ms on (+0.32 ms, noise 0.50 ms) |
| 110 | 110-gpuDetailRows-coast | SAYS NOTHING | it was not at work: gpuDetailDispatches stayed 0 |
| 110 | 110-gpuTownRows-town | PASS | not slower. p50 13.80 ms off, 13.90 ms on (+0.10 ms, noise 0.40 ms); p95 30.80 ms off, 30.40 ms on (-0.40 ms, noise 1.00 ms) |
| 110 | 110-gpuStreetGrid-town | PASS | not slower. p50 13.85 ms off, 13.80 ms on (-0.05 ms, noise 0.14 ms); p95 30.86 ms off, 30.72 ms on (-0.14 ms, noise 0.31 ms) |
| 110 | 110-gpuWallClip-town | PASS | not slower. p50 13.85 ms off, 13.68 ms on (-0.18 ms, noise 0.15 ms); p95 31.02 ms off, 30.98 ms on (-0.04 ms, noise 0.56 ms) |
| 110 | 110-gpuTrimGroups-town | PASS | not slower. p50 13.90 ms off, 13.90 ms on (+0.00 ms, noise 0.20 ms); p95 31.94 ms off, 30.90 ms on (-1.04 ms, noise 1.20 ms) |
| 110 | 110-crowdDirtyRows-town | FAIL | slower. p50 13.70 ms off, 13.75 ms on (+0.05 ms, noise 0.20 ms); p95 30.58 ms off, 31.21 ms on (+0.63 ms, noise 0.31 ms) |
| 110 | 110-gpuStoneGroups-hold | PASS | not slower. p50 12.65 ms off, 12.60 ms on (-0.05 ms, noise 0.20 ms); p95 25.77 ms off, 27.08 ms on (+1.31 ms, noise 5.53 ms) |
| 110 | 110-gpuMeadowOrigins-reversal | PASS | not slower. p50 12.00 ms off, 11.90 ms on (-0.10 ms, noise 0.40 ms); p95 17.95 ms off, 17.83 ms on (-0.12 ms, noise 0.46 ms) |
| 110 | 110-gpuMeadowRanks-reversal | FAIL | slower. p50 11.75 ms off, 11.75 ms on (+0.00 ms, noise 0.12 ms); p95 17.10 ms off, 17.70 ms on (+0.60 ms, noise 0.40 ms) |
| 110 | 110-gpuForestPaint-forest | PASS | not slower. p50 13.00 ms off, 13.20 ms on (+0.20 ms, noise 0.40 ms); p95 29.70 ms off, 30.20 ms on (+0.50 ms, noise 0.81 ms) |
| 110 | 110-gpuTerrainLayers-land | FAIL | slower. p50 12.95 ms off, 13.10 ms on (+0.15 ms, noise 0.20 ms); p95 26.38 ms off, 27.62 ms on (+1.24 ms, noise 1.19 ms) |
| 110 | 110-gpuWaterBatches-storm | FAIL | slower. p50 6.00 ms off, 6.07 ms on (+0.07 ms, noise 0.06 ms); p95 10.45 ms off, 10.40 ms on (-0.05 ms, noise 0.30 ms) |
| 110 | 110-gpu-town | PASS | within 0.07 ms. GPU p50 4.41 ms off, 4.17 ms on (-0.24 ms, noise 0.07 ms); p95 31.85 ms off, 31.26 ms on (-0.58 ms, noise 0.66 ms) |
| 110 | 110-gpu-forest | PASS | within 0.08 ms. GPU p50 4.49 ms off, 4.51 ms on (+0.02 ms, noise 0.08 ms); p95 30.23 ms off, 30.55 ms on (+0.32 ms, noise 0.46 ms) |
| 110 | 110-gpu-coast | FAIL | slower frames. GPU p50 2.30 ms off, 2.30 ms on (+0.00 ms, noise 0.02 ms); p95 9.75 ms off, 9.95 ms on (+0.20 ms, noise 0.10 ms) |
| 100 | 100-street-culling | CHECK | no clear gain. GPU p50 4.29 ms off, 4.19 ms on (-0.09 ms, noise 0.11 ms); p95 30.64 ms off, 31.66 ms on (+1.01 ms, noise 1.08 ms) |
| 103 | 103-view-town | PASS | within 0.60 ms. GPU p50 4.11 ms off, 4.28 ms on (+0.16 ms, noise 0.04 ms); p95 30.88 ms off, 31.05 ms on (+0.17 ms, noise 0.50 ms) |
| 103 | 103-view-land | FAIL | slower frames. GPU p50 3.64 ms off, 3.71 ms on (+0.07 ms, noise 0.15 ms); p95 25.57 ms off, 29.05 ms on (+3.48 ms, noise 1.85 ms) |
| 103 | 103-evening-air | PASS | within 0.60 ms. GPU p50 4.14 ms off, 4.12 ms on (-0.01 ms, noise 0.10 ms); p95 30.55 ms off, 30.42 ms on (-0.13 ms, noise 0.31 ms) |
| 104 | 104-grass | PASS | within 0.20 ms. GPU p50 3.59 ms off, 3.69 ms on (+0.09 ms, noise 0.20 ms); p95 27.20 ms off, 27.86 ms on (+0.66 ms, noise 4.51 ms) |
| 105 | 105-trees | PASS | within 0.14 ms. GPU p50 3.89 ms off, 3.85 ms on (-0.04 ms, noise 0.14 ms); p95 26.00 ms off, 25.57 ms on (-0.43 ms, noise 2.87 ms) |
| 108 | 108-plants-town | PASS | within 0.30 ms. GPU p50 4.31 ms off, 4.22 ms on (-0.09 ms, noise 0.16 ms); p95 31.74 ms off, 31.57 ms on (-0.17 ms, noise 1.02 ms) |
| 108 | 108-flowers-land | PASS | within 0.20 ms. GPU p50 3.61 ms off, 3.63 ms on (+0.02 ms, noise 0.16 ms); p95 26.73 ms off, 29.27 ms on (+2.54 ms, noise 6.32 ms) |
| 109 | 109-all-land | PASS | within 1.50 ms. GPU p50 3.47 ms off, 3.64 ms on (+0.17 ms, noise 0.33 ms); p95 26.45 ms off, 28.85 ms on (+2.40 ms, noise 5.03 ms) |
| 109 | 109-all-town | PASS | within 1.50 ms. GPU p50 4.19 ms off, 4.22 ms on (+0.03 ms, noise 0.11 ms); p95 31.10 ms off, 31.00 ms on (-0.10 ms, noise 0.75 ms) |
| 107 | 107-castles | PASS | within 0.13 ms. GPU p50 5.03 ms off, 4.98 ms on (-0.05 ms, noise 0.13 ms); p95 33.88 ms off, 33.90 ms on (+0.02 ms, noise 0.60 ms) |
| 92 | 92-second-visit | FAIL | settled in 39.0 s, then 44.8 s; 14.49 ms a read |
| 85 | 85-writes-coast | FAIL | slower. pages lost 105.5 off, 0 on; saved 0 off, 200.5 on; p95 9.60 ms off, 9.70 ms on (+0.10 ms, noise 0.10 ms) |
| 85 | 85-writes-town | PASS | pages lost 180 off, 0 on; saved 0 off, 299 on; p95 31.27 ms off, 30.93 ms on (-0.34 ms, noise 0.67 ms) |
| 85 | 85-reload-coast | PASS | after a reload 253 pages from disk off, 356 on; 209270.20 ms of building off, 137227.20 ms on (one run each) |
| 91 | 91-people-evening | CHECK | only the slowest frames got worse: p99 33.85 ms off, 34.42 ms on (+0.57 ms, noise 0.50 ms). p50 13.25 ms off, 13.20 ms on (-0.05 ms, noise 0.13 ms); p95 30.14 ms off, 30.30 ms on (+0.16 ms, noise 0.40 ms); second visit p50 14.40 ms off, 13.90 ms on (-0.50 ms, noise 0.40 ms) |
| 112 | 112-rooms-11 | PASS | tavern GPU p95 +0.85 ms, frame p50 12.20 ms; house GPU p95 +0.12 ms, frame p50 13.00 ms; shop GPU p95 +0.19 ms, frame p50 11.90 ms; chapel GPU p95 -2.06 ms, frame p50 12.70 ms. Look at the pictures |
| 112 | 112-rooms-17 | PASS | house GPU p95 -0.01 ms, frame p50 12.40 ms. Look at the pictures |
| 114 | 114-flicker-test | FAIL | exit 1.  |
| 114 | 114-flicker | CHECK | 21 of 89 scenes checked: zFighting in 4, shimmer in 0, popping in 13, flicker in 0; 0 could not be looked at. Open index.html there |
| 104, 105 | 104-pictures-without | INFO | pictures for your eyes |
| 104, 105 | 104-pictures-with | INFO | pictures for your eyes |
| 102 | 102-people | INFO | pictures for your eyes |
| 74 | 74-bird-crash | PASS | 12 runs without it, 2 flocks at most |

## Shaders compiled while playing (item 42), most in one run

- renderPipelineMiss:output:stylized-pine-impostor-fallback:unrequested: 10
- renderPipelineMiss:output:stylized-pine-impostor:unrequested: 2
- renderPipelineMiss:output:settlement-smoke:unrequested: 1
- renderPipelineMiss:output:settlement-haze:unrequested: 1
- renderPipelineMiss:output:stylized-bush-proxy:unrequested: 1
- renderPipelineMiss:ocean-fft-displacement:unnamed#ocean-fft-output-complex-0:unrequested: 1
- renderPipelineMiss:ocean-fft-displacement:unnamed#ocean-fft-output-complex-1:unrequested: 1
- renderPipelineMiss:ocean-fft-foam-b:unnamed#ocean-foam-step-0:unrequested: 1
- renderPipelineMiss:ocean-fft-foam-b:unnamed#ocean-foam-step-1:unrequested: 1
- renderPipelineMiss:ocean-fft-foam-a:unnamed#ocean-foam-step-0:unrequested: 1

## Runs with a fault: 4

- 108-plants-town run 1 (B): exit 1. 1 times console: Failed to load resource: net::ERR_NO_BUFFER_SPACE
- 108-flowers-land run 3 (B): exit 1. 2 times console: Failed to load resource: net::ERR_NO_BUFFER_SPACE
- 114-flicker-test run 0 (S): exit 1. 
- 114-flicker run 0 (S): exit 1. 
