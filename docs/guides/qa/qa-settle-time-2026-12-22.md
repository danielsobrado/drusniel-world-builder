# Where QA settle time goes, and what a load may do about it

Measured 2026-12-22 from reports already recorded on the RTX 5050 laptop. The changes below are tested without a GPU;
their native result is item 76 of the [long-run queue](../../queue/long-run-queue-2026-12-24.md).

## Where the time went

Look runs, 486 timed shots in 98 reports, 46.1 s per shot on average:

| Part | Seconds | Share |
|---|---|---|
| Scenery settle | 23.4 | 51 % |
| Cuts, visual replay, fixed waits and capture (untimed until now) | 18.3 | 40 % |
| Light settle, weather warmup, world load, ground settle | 4.4 | 9 % |

Median settle was 45 s for the first shot, 23 s at a new place and 7.6 s at the same place again. 52 failed shots
took 2.4 h, mostly waiting out the 300 s timeout.

Perf runs (`chunk-cross`, dense forest, `--warmup 40 --settle`; 17 runs on `b925fc7c`) were ready 68 to 101 s after the
page opened, most of them near 71 s. The one traced second by second spent about 14 s on boot, 29 s on placement and
variants, then 28 s in which only draws were left. What held it:

| Cause | Evidence | Change |
|---|---|---|
| The derived cache did nothing | 561 requests, 0 hits, 7 writes | write cost timed without the queue, a stopped domain retries after 10 s, known misses skip the database, a load keeps all it makes |
| Every run began with an empty browser profile | no runner but `run-perf-qa.mjs --user-data-dir` kept one | `scripts/lib/qa-browser.mjs` |
| Almost one draw per preparation pass | 402 draws in 285 passes, about 46 ms each | draws with staged buffers share a pass during a load |
| Two staged buffers a frame | 906 buffers, so at least 453 frames, about 18 s of those 28 | 64 a frame during a load |
| Every frame of the load was drawn in full | about 9 ms of CPU and 27 ms of GPU a frame, as measured once it moved | QA draws one frame in four until the world is ready (`LoadFrameGate.js`) |
| Meadow tiles were published four a frame | 1,563 publications over the whole run | the shared upload and time budgets alone limit a load |
| Two models decoded at once, two settlement meshes revealed a frame | read from the code, share not measured | six and sixteen during a load |
| Rebuilds stopped at 64 steps a frame, budget or not | ground detail alone took about 9 s | the time budget alone ends a turn during a load |
| Placement ran twice | tree manifests 49 → 98, rocks 81 → 162 | a layer waits for its variants during a load |
| Variants came two at a time, one install a frame | 68 took about 22 s | six at a time, installs fill the frame budget |
| The visual gate waited 120 idle frames, then 60 ready ones, with a 6 s floor | 7.6 s at an unchanged place | 60 ready frames and one second |

Placement ran twice because a rock manifest's key includes the number of rock prototypes. A rock variant arriving late
rebuilt every rock manifest, and tree manifests are signed by the rocks they stand clear of, so they followed.

`--warmup 40` is also a floor: a load that is ready sooner still waits it out. Item 76 measures whether 10 s with `--settle`
gives the same frames; until it does, keep comparing runs at the same `--warmup`.

## Rules

- **A load is not play.** `DeferredWorkBudget.setWarmup` is the one switch; the step cap, variant residency, derived
  cache and draw preparation follow it. Per-frame caps for play are unchanged: do not raise one to shorten a load.
- **Readiness decides, not a wait.** `WorldVisualQa.settle` holds the load until every gate is ready. It fails after 60 s
  in which nothing changed at all, naming the gates it waits on (`SettleProgress.js`).
- **Only QA leaves frames undrawn**, and only while it waits. Reflections are captured after a drawn frame, so every frame is
  drawn once only they are missing. `?qaLoadRender=1` draws them all, as the control.
- **A perf measurement starts with no cache writes left** (`cacheWrites` in the settle gate).

## Warm profiles

`openQaBrowser` keeps one profile per browser, window mode and page address under `tmp/qa-profiles/` (the six last used).
It keeps compiled shaders, and the derived data only while the generators are unchanged: the snapshot server hashes what
they import and the settings they read (`generatorSha256`). Worlds, settings and every other database are wiped before
each run. A dev server cannot vouch for its source, so it keeps shaders only.

- Look, vegetation fixture and world-visual runners start warm. `--cold` (look) or `QA_COLD_PROFILE=1` (any) starts empty.
- `run-perf-qa.mjs` stays cold. Its `--user-data-dir` is for an A/B whose arms are both warm; say so in the result.
- `browserProfile`, `derivedCache` and `timeByPhase` in a look report say how a run started and where its time went.

## What other engines do

Unreal keeps derived data in a [cache shared between machines](https://dev.epicgames.com/documentation/en-us/unreal-engine/using-derived-data-cache-in-unreal-engine)
and [compiles pipelines before they are drawn](https://dev.epicgames.com/documentation/en-us/unreal-engine/pso-precaching-for-unreal-engine);
Unity records and [warms a graphics state collection](https://docs.unity.com/en-us/engine/current/script-reference/unityengine/rendering/graphicsstatecollection).
The design here already matched; its cache never filled, and play limits stayed on during loads.

## Tried and dropped

Transforming the module graph when the snapshot server starts saved about 1 s per server start (2.0–2.4 s to 1.0 s for 2,514
modules), so it was left out. Boot's 14 s is elsewhere; `boot` in a look report now breaks it down.

## Left for the timings to decide

The 240-frame visual replay, the 1.5 s wait and the 8 s weather warmup are unchanged: they decide what is in the picture.
`--probe-waits` on a look run captures each settled shot again without the wait and after a 1 s replay, and once more as it
was for its own noise, so one run says whether they can go.
Booting straight at the first pose was not done; it would send startup through the camera cut for an unmeasured gain.
