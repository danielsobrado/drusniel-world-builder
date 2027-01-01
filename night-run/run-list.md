RUN LIST for tonight, Drusniel World Builder. Starts 11 PM Dubai, Jan 1. Daniel asked for item 110 and "all other pending switches and tests", and is asleep until morning: nobody can answer. Commit nothing, push nothing, change no default or PC setting. "Item" = docs/queue/long-run-queue-2027-01-01.md.

The script `night-run/night.mjs` on this branch runs all of this in order, saves after every run and resumes. This branch is never merged into main.

1. PREPARE
- Freeze one commit: origin/main at 11 PM. Use its full SHA for everything; ignore later pushes. It holds the new test switches and, if it landed, the flicker script.
- `git worktree add --detach ../dwb-night <sha>`, there `npm ci` (Daniel said yes; never `npm install`, which keeps old lab copies). Copy night-run/night.mjs of this branch to tmp/night.mjs in that folder (tmp is git-ignored). Run everything there.
- Mains power, PC unlocked, no game, LM Studio, build, test or other QA running. Don't end programs you didn't start; if one uses the graphics card, stop and report. An idle browser: go on and note it.
- Record GPU, driver, SHA. On the RTX 5050 laptop set QA_BROWSER_CHANNEL=chrome.

2. RUN (alone on the graphics card, test window in front; do nothing else on the PC)
PowerShell, in the run folder:
`Start-Process node -ArgumentList 'tmp/night.mjs','<sha>' -WindowStyle Hidden -RedirectStandardOutput tmp/night.log -RedirectStandardError tmp/night.err`
It goes on if you hit a usage limit, so look after the first 3 runs, then at most once an hour. Results: tmp/pc-run/<sha8>/summary.md, state.json, a .json and .log per run. Same command resumes. A file named STOP there ends it after the current run. It ends by itself at 8:15 AM.
If the first runs fail for the same cause in every run, create STOP, fix only your own setup, delete state.json, start again.

Without the script, by hand: serve `node scripts/serve-world-visual-snapshot.mjs <sha> 5271`, check /__worldVisualSource, then per run:
`npm run qa:perf -- --headed --settle --duration 20 --url "http://127.0.0.1:5271/?<switches>" --qa <route> --out tmp/pc-run/<name>.json`
Routes: town `settlement-approach --burg 21 --warmup 10`; forest `chunk-cross --pose core-rainforest --warmup 8`; coast same with `--pose coast`; land without pose.
With GPU times add `--gpuTimings 1 --gpuTimingBurst 16`.

3. ORDER (A = switch off, B = as shipped; both at the one commit)
a. Two warm-up runs, thrown away.
b. 110, reads: auditTransfers=1 on town, forest, coast, then once with GPU times as the control.
c. 110, all 12 switches off against on: town, forest, coast, ABBABAAB, no GPU times. The switches: gpuDetailRows gpuTownRows gpuStreetGrid gpuWallClip gpuStoneGroups gpuTrimGroups gpuMeadowOrigins gpuMeadowRanks gpuForestPaint gpuTerrainLayers gpuWaterBatches crowdDirtyRows.
d. 110, each switch alone, ABBA, on the route it acts on.
e. 110, GPU and compute times, apart from c and d.
f. 100 streetCull; 103 walking view; 104 grass; 105 trees; 108 plants; 109 all together.
g. 107 castles (here B = townCastles=library, which is NOT shipped); 92 (A = first visit, B = second, same profile).
h. 112 rooms; the flicker script if it is on main; pictures for 104/105/108; people for 102.
i. 103 part by part; 74 bird crash, 12 runs.

4. LIMITS (B against A; noise = larger spread within an arm)
- 110 reads: readMaps, timestampResolves, pixelReads, bufferReads all 0; the control must be above 0. "incomplete" is not a pass.
- 110: the set wins only if frame p95 falls by more than the noise in both halves AND submit95 falls by 15% or 1 ms. Turn-off candidate: slower than the noise at p50, p95 or p99, new renderPipelinesSyncGameplay, or errors only on B.
- 110 was it working? On B gpuDetailDispatches, gpuStreetGroups, streetVisibleBlockers, gpuStreetGridFaces, gpuWallClipInputs, forestGpuPaintBytes, terrainArrayLayerWrites above 0; gpuDetailFallbacks and terrainArrayFallbacks 0. Otherwise "says nothing", not "pass".
- 100: GPU p50 falls, frame p95 within noise, streetCullCpuMs under 0.5 a frame (from countersDelta in the report's samples; the totals in `counters` also hold the warm-up).
- 103: GPU p50 at most +0.6 ms, p95 within noise. 104: +0.2. 105: within noise. 108: town +0.3, meadow +0.2. 109: +1.5 and p95 within noise.
- 107: GPU and frame p50 within noise, no pipeline compiled on the way.
- 92: labCacheReadMs / labCacheHits under 100, and B settles sooner than A.
- 112: GPU p95 at most +2 ms, 60 FPS, no shader error.
- 74: no UniformArrayNode error in 12 runs, distantBirdFlockSpawns above 0 in one.
Exit 1 with a report is often a browser error present in both arms: read it, compare only if both have it. "focus lost" or "not settled" runs don't count. Don't compare with numbers from before today: three.js 0.188 times frames differently. The old baseline 2bb53060 is left out for that reason.

5. REPORT, as your last message, by 8:30 AM: what ran and what didn't; then a line per item: numbers A and B, noise, and keep / turn off / says nothing. Start with 110. Name runs you distrust. Looks can't be passed by you: list the pictures for Daniel. Then check that port 5271 is free and no browser of yours is open. Leave the worktree and results in place.
