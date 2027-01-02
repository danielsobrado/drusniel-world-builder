# Night run, game at 94510aa5

Finished. Written 2 Jan, 07:07 in Dubai, 64 of 64 runs.

**9 pass, 2 fail, 0 to look at, 0 say nothing, 0 not run.**

PASS: keep it on. FAIL: turn it off until mended. CHECK: no harm proven, no gain either, or one number to look at.
SAYS NOTHING: the runs vary too much, failed, or the switch was not at work. "off" is without the switch, "on" the game as it is;
"noise" is how far runs of the same kind lie apart, and a smaller difference proves nothing.
Item 107 alone compares the castles as they are (off) with the library's (on), which are not in the game yet.

| Item | Comparison | Verdict | Why |
|---|---|---|---|
| 103 | again-103-view-land | PASS | within 0.60 ms. GPU p50 3.62 ms off, 3.64 ms on (+0.02 ms, noise 0.26 ms); p95 27.81 ms off, 25.50 ms on (-2.31 ms, noise 7.41 ms) |
| 110 | again-110-gpuTerrainLayers-land | PASS | not slower. p50 13.10 ms off, 12.85 ms on (-0.25 ms, noise 0.60 ms); p95 26.41 ms off, 26.49 ms on (+0.08 ms, noise 4.58 ms) |
| 110 | again-110-crowdDirtyRows-town | PASS | not slower. p50 13.80 ms off, 13.90 ms on (+0.10 ms, noise 0.50 ms); p95 31.24 ms off, 30.84 ms on (-0.41 ms, noise 0.50 ms) |
| 110 | again-110-gpuMeadowRanks-reversal | PASS | not slower. p50 11.80 ms off, 11.65 ms on (-0.15 ms, noise 0.50 ms); p95 17.15 ms off, 17.39 ms on (+0.24 ms, noise 1.11 ms) |
| extra | v06-old-and-new | PASS | within 0.22 ms. GPU p50 4.62 ms off, 4.53 ms on (-0.09 ms, noise 0.22 ms); p95 30.60 ms off, 30.36 ms on (-0.24 ms, noise 0.75 ms) |
| extra | v06-off-and-new | PASS | within 0.10 ms. GPU p50 4.48 ms off, 4.43 ms on (-0.05 ms, noise 0.10 ms); p95 30.45 ms off, 30.20 ms on (-0.25 ms, noise 0.30 ms) |
| extra | two-shadows-town | FAIL | over its limit of 0.04 ms. GPU p50 4.28 ms off, 4.57 ms on (+0.29 ms, noise 0.04 ms); p95 31.66 ms off, 32.75 ms on (+1.08 ms, noise 0.67 ms) |
| extra | two-shadows-land | FAIL | browser errors only with it on: console: THREE.WebGPURenderer: Uncaptured WebGPU GPUValidationError: The number of sampled textures (#) in the Fragment stage exceeds the maximum per-stage limit (#). This adapter supports a higher maxSample |
| extra | far-shadow-less-often-town | PASS | within 0.09 ms. GPU p50 4.52 ms off, 4.46 ms on (-0.06 ms, noise 0.09 ms); p95 32.64 ms off, 32.60 ms on (-0.04 ms, noise 0.33 ms) |
| extra | far-shadow-less-often-land | PASS | within 0.12 ms. GPU p50 4.01 ms off, 4.04 ms on (+0.03 ms, noise 0.12 ms); p95 31.15 ms off, 31.71 ms on (+0.56 ms, noise 1.31 ms) |
| extra | measured-admission-town | PASS | within 0.13 ms. GPU p50 4.57 ms off, 4.57 ms on (-0.00 ms, noise 0.13 ms); p95 33.25 ms off, 32.86 ms on (-0.39 ms, noise 0.34 ms) |

## Shaders compiled while playing (item 42), most in one run

- renderPipelineMiss:ocean-fft-displacement:unnamed#ocean-fft-output-complex-0:unrequested: 1
- renderPipelineMiss:ocean-fft-displacement:unnamed#ocean-fft-output-complex-1:unrequested: 1
- renderPipelineMiss:ocean-fft-foam-b:unnamed#ocean-foam-step-0:unrequested: 1
- renderPipelineMiss:ocean-fft-foam-b:unnamed#ocean-foam-step-1:unrequested: 1
- renderPipelineMiss:ocean-fft-foam-a:unnamed#ocean-foam-step-0:unrequested: 1
- renderPipelineMiss:ocean-fft-foam-a:unnamed#ocean-foam-step-1:unrequested: 1
- renderPipelineMiss:output:stylized-pine-impostor:unrequested: 1
- renderPipelineMiss:waterReflectionCube0:face1:stylized-aquaticPlant-0-1-0-auxiliary:unrequested: 1
- renderPipelineMiss:waterReflectionCube0:face1:stylized-aquaticPlant-0-0-0-auxiliary:unrequested: 1
- renderPipelineMiss:waterReflectionCube0:face1:stylized-aquaticPlant-0-2-0-auxiliary:unrequested: 1

## Runs with a fault: 6

- two-shadows-land run 1 (B): exit 1. 15 times console: THREE.WebGPURenderer: Uncaptured WebGPU GPUValidationError: The number of sampled textures (33) in the Fragment stage exceeds the maximum per-stage limit (32). This adapter supports 
- two-shadows-land run 2 (B): exit 1. 15 times console: THREE.WebGPURenderer: Uncaptured WebGPU GPUValidationError: The number of sampled textures (33) in the Fragment stage exceeds the maximum per-stage limit (32). This adapter supports 
- far-shadow-less-often-land run 0 (A): exit 1. 15 times console: THREE.WebGPURenderer: Uncaptured WebGPU GPUValidationError: The number of sampled textures (33) in the Fragment stage exceeds the maximum per-stage limit (32). This adapter supports 
- far-shadow-less-often-land run 1 (B): exit 1. 15 times console: THREE.WebGPURenderer: Uncaptured WebGPU GPUValidationError: The number of sampled textures (33) in the Fragment stage exceeds the maximum per-stage limit (32). This adapter supports 
- far-shadow-less-often-land run 2 (B): exit 1. 15 times console: THREE.WebGPURenderer: Uncaptured WebGPU GPUValidationError: The number of sampled textures (33) in the Fragment stage exceeds the maximum per-stage limit (32). This adapter supports 
- far-shadow-less-often-land run 3 (A): exit 1. 15 times console: THREE.WebGPURenderer: Uncaptured WebGPU GPUValidationError: The number of sampled textures (33) in the Fragment stage exceeds the maximum per-stage limit (32). This adapter supports 
