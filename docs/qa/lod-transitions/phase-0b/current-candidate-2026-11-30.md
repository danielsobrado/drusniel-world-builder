# Phase 0B current candidate

**Latest:** the 15 approved foreground runs on
`49ba31dbccc9f0d41874b41d58c61a712a62f9ff` are all valid. The
[acceptance report](acceptance-2026-11-30.md) covers the results, smaller scope,
regressions, snow-cap fix and open items. Phase 0B still needs the user's
decision, and Phase 1 is still on hold. The sections below are the earlier
history. "Candidate" and "current" there refer to the commits they name.

Phase 1 is still on hold. The earlier gallery, replay and matrix evidence
applies to the source revisions identified in those reports. Main now includes
changes to ground publication, tree demand, auxiliary draw readiness and
draw diagnostics. That runtime needs its own isolated hardware comparison.

The candidate is `c0fdaef3cc9dbca350ae1f3911d5cc38d928b455`. The frozen
runtime and atlas snapshot hash is
`60f4a24faac895918aeee79344d3e768e037cf6bac3614e99a0b91d668bf3328`.

The first full-suite run at `a4aef84f` passed 5,708 of 5,710 tests. Both
failures were in `tests/sceneryScheduling.test.js` with
`TypeError: queue.now is not a function`. The production queue now provides
a clock. Commit `5da14da7` gives the test double the same interface and keeps
the scheduling assertions intact. The five scheduling and queue regressions
pass after the fix. The broader focused run passed all 76 tests.
The isolated full-suite rerun on the rebaked candidate passed 5,710/5,710.
Lint and the production build passed on the candidate.

Production validation detected a stale `StylizedTreeView.js` source hash.
`npm run bake:impostors -- --timeout 900` rendered 40 replacement atlases,
generated mipmaps, encoded six KTX2 levels per atlas and ran required asset
validation. All texture bytes matched the previous bake. The newly generated
manifest is the only asset diff in `c0fdaef3`. Production validation passes
with the regenerated output.

| Bake output | Value |
| --- | --- |
| Manifest SHA-256 | `05782610fa8cb8df3dd670c7b19cddc3bada53598e6f3763d9582633cb907b72` |
| Runtime signature | `tree-impostor-v10-37c40d28` |
| KTX2 files | 40 |
| Total KTX2 bytes | 1,956,437 |

Raw logs are in `tmp/lod-phase-0b/`. Current hardware reports go in
`tmp/lod-phase-0b/current/`. The new frame summarizer includes the first
measured RAF interval in its FPS denominator. An FPS comparison with legacy
reports must account for that change. The earlier frame-time percentiles and
stall attribution are preserved.

The first default grassland run with LOD sampling disabled retained native
foreground focus, settled after 67.5 additional seconds, and passed
collision with zero browser errors. Its p95 was 29.0 ms, p99.9 was
76.033 ms, and maximum was 328.2 ms. The callback preceding that gap
spent 310.9 ms in cube reflection capture, including 270.2 ms attributed
to the `RocksStylized_M` draw. On that face the creation hooks recorded
3.5 ms creating renderer objects, 0.4 ms creating buffers, and 1.4 ms
creating bind groups. No pipeline creation counter advanced in that
callback. This identifies a slow submission with creation timings that
do not explain it. It does not establish a driver cause.

| Grassland arm | Valid runs | Additional settle | p95 | p99.9 | Maximum |
| --- | ---: | ---: | ---: | ---: | ---: |
| Default, sampler off | 1 | 67.5 s | 29.000 ms | 76.033 ms | 328.2 ms |
| Default, sampler on | 1 | 68.0 s | 22.780 ms | 64.289 ms | 341.7 ms |
| All three readiness flags, sampler on | 1 | 57.3 s | 26.485 ms | 73.065 ms | 329.9 ms |

The one gap above 100 ms in each run follows the first reflection face.
The instrumented default run recorded 315.4 ms in capture and 273.6 ms
in the rock draw. With the readiness flags, those figures were 322.0 and
292.2 ms. The longest LOD sample was 0.30 ms in both instrumented runs.
At 67.29 s of settling in the instrumented default run, the late blocker
was one ground-detail job waiting for manifest chunk `-14:32`. The
ready run settled 10.7 s sooner on this pair. A single run per arm does
not establish a stable performance difference.

The [per-run extracts](runs/current-candidate.json) retain the exact
invocations, capture gates, and preceding callback counters.

## Reflection profile and cold revisit

The separate default grassland CPU profile reproduced a 331.0 ms gap after
319.3 ms in reflection capture. The rock draw contributed 277.4 ms. The
largest sampled span with a reflection-controller stack lasted 319.933 ms.
Weighted samples attributed 278.313 ms to Three's node graph build or
cache lookup stack, 6.288 ms to binding updates, and 1.002 ms to pipeline
functions. These are sampled inclusive costs grouped by stack. The current
evidence points to CPU node graph work on the first reflection face, with
the precise cause of the cold cache path still open. The previous broad
async precompile remains rejected.

| Separate CPU profile | Maximum frame interval | Sampled node graph work in longest reflection span |
| --- | ---: | ---: |
| Default | 331.0 ms | 278.313 ms |
| Initial instance slicing only | 325.4 ms | 259.170 ms |
| Initial slicing and sliced publication | 312.1 ms | 256.239 ms |
| Initial slicing, sliced publication and renderer admission | 343.5 ms | 276.774 ms |
| Cube reflections off, attribution control | 51.9 ms | No cube capture |

The reflections-off control held native foreground, passed collision and
reported zero browser errors. It still uploaded 5,680,640 bytes of meadow
data. No interval exceeded 100 ms. Removing cube capture reduced the
maximum by 279.1 ms versus the profiled default. This changes rendering and
is excluded from pacing acceptance. No production flag was promoted.

The sliced-publication profile exercised four adopted initial buffers and
recorded 5,246,976 bytes of meadow uploads in 21 slices. Neither that
profile nor the combined profile recorded resident sliced GPU copy bytes
in the measured interval. The measurements show a persistent cold graph
cost in all three flag combinations and do not establish an effect from
resident copies.

Raw CPU profile
`tmp/lod-phase-0b/current/grassland-default-on-120s-diagnostic-profile.cpuprofile`
has SHA-256
`1c01cfe76441d4061012479847020b0f93a4203fd12daab8f01843487f69e4a7`.

The instrumented cold revisit held native focus, passed collision, and
recorded two origin snaps. At 12.125 s into the cold-region phase, all 49
first-visit terrain keys were absent. All 49 returned during revisit. The
same renderer retained accounting for all 84 tracked resources at all three
checkpoints, and none of the 49 tracked tree manifests dropped from the
cache. This verifies terrain slot turnover and retention for the tracked
set. It cannot establish physical GPU eviction. Its maximum gap was
267.8 ms after a 258.1 ms reflection capture. The previously observed
630 ms cold terrain draw did not recur in this single diagnostic run.

The submission probe also observed 2,262 direct instanced draws with
packed fades and 39,036 logical fading instances across render passes.
It does not measure GPU-visible pixels, indirect submissions, incremental
draws or triangles attributable to the transition, or pinned GPU bytes.
Neither diagnostic run enters the pacing matrix.

## Biome motion checks on `c0fdaef3`

All three clips used procedural seed `918273`, automatic biome weather,
8 s warmup, a separate 240 s settle limit, and 20 s of forward running
with `W` and `Shift`. Each passed native foreground, preparation, collision,
asset integrity and browser error checks. Recording was enabled, so these
reports are excluded from the pacing matrix. The [run index](runs/biome-motion.json)
contains the exact invocations, video paths and SHA-256 hashes under
`tmp/lod-phase-0b/current/videos/`.

| Reviewed route | Canonical spawn X, Z | Yaw / pitch | Player Y first to last | Footage |
| --- | --- | --- | --- | --- |
| Snow and exposed rocks | −4803, 14351 | 133.98638° / −4.58366° | 10.032 to 4.918 m | Snow accumulation, falling flakes and a snow-covered formation are visible [during the run](captures/snow-tundra-motion.png). This recording was originally labeled `mountain`. Measured elevation establishes a tundra crossing. |
| Rejected snow pose | 9647, 1483 | 201.53858° / −4.58366° | 2.994 to 3.750 m | [Grassland end pose](captures/snow-candidate-grassland-route-end.png). |
| Coastal entry | −15817, −3703 | −45° / −4.58366° | 2.195 to −1.276 m | [Shoreline rocks at 2.6 s](captures/coast-entry.png) and [water at the end pose](captures/coast-route-end.png). |

The sampler reported peaks of 13 tree, 14 rock, and 16 bush chunks in
planned transitions on each clip. Tree and bush overlap peaked at six
chunks. The rock overlap counter stayed at zero. Coast and snow footage
show the scenery under motion. The counter identifies planned chunk LOD
activity but cannot identify the onscreen LOD of a specific rock. Mountain
ascent and descent are separate captures on `bef9e176`. Their 20 s run
phases started at `(-7778, -5408)` and `(-8041, -5256)`, with yaws 120°
and 300°, respectively, and pitch −4.58366°. The ascent rose from 18.309 m
to 81.984 m and passed native focus. The descent fell from 88.031 m to
20.942 m and lost foreground to VS Code. The descent recording is retained
for visual inspection and rejected for hardware acceptance. Both collision
gates passed, and both reports show the same peaks for planned transitions
and tree/bush overlap as the earlier biome recordings.

- [Ascent end pose](captures/mountain-ascent-route-end.png).
- [Descent end pose, focus loss](captures/mountain-descent-focus-loss-route-end.png).

## Needle UV correction and rebake

The isolated gallery on `c0fdaef3` passed 335 checks and reported one Three
UV warning. Its attribute probe identified two near snow-conifer needle
meshes (`stylized-pine-near-31-1` and `stylized-pine-near-32-1`) with
vertex colors and no UV attribute. The derivative-based needle direction
now requires the geometry to supply the requested UV channel. Vertex-painted
needles retain foliage and wetness lighting. UV-mapped proxy crowns retain
their needle direction. Coverage includes instanced WebGPU and WebGL shader
builds for the UV-free geometry. Source commits `875967e9` and `ec0ba991`
precede the regenerated asset commit `bef9e176`.

`npm run bake:impostors -- --timeout 900` regenerated 40 atlases through
the repository's bake, mipmap, KTX2 and required-validation pipeline.
All 40 KTX2 files are byte-identical to the previous bake (1,956,437 bytes).
The regenerated manifest has SHA-256
`7b02b662f77655264908d9576b7351a5cf596b2a571ccb6b679a1da58e6e14a9`
and runtime signature `tree-impostor-v10-37c40d28`. Production asset
validation checked source integrity. Raw log `tmp/lod-phase-0b/bake-875967e9.log`.

| Check on `bef9e176` | Result |
| --- | --- |
| Phase 0B, follow-up and needle targeted unit tests | 109/109 |
| Full unit suite | 5,711/5,711 |
| Lint | Passed |
| Production build | Passed |
| Production asset validation | Passed |

The fresh hardware batch uses frozen commit
`bef9e17662b0590d9f6a81a3c3d742910da7d31f` with snapshot SHA-256
`224ec1f4d6ef194114feadde0a39192b1c0e2265302c585a8d6f5e483312d5fc`.

The gallery passed **335/335** checks with all **40 trees and 26 bushes**
loaded, all **132** tiles framed, zero browser errors, and zero candidates
in the missing-UV probe. Other renderer warnings remain in the
[extracted report](runs/needle-candidate.json). A separate Chrome window
opened during the functional gallery. The isolation guard stopped the
batch before any timed run, and timing resumed after that window closed.

Neutral-pose gallery inspection found a remaining shape mismatch in both
snow conifers. For prototype 31, near and proxy fill 10.927% and 17.247%
of the tile, with widths of 45.117% and 47.656%. Prototype 32 fills 9.481%
and 16.643%, with widths of 59.180% and 59.961%. The proxy preserves the
overall frame width and trunk connection. Its solid, symmetric tiers
replace sparse, sometimes one-sided source branches. These are loaded
and framed successfully, with silhouette fidelity still partial.

- Prototype 31 [near](captures/needle-tree-near-28-31.png) and [proxy](captures/needle-tree-proxy-28-31.png).
- Prototype 32 [near](captures/needle-tree-near-32-35.png) and [proxy](captures/needle-tree-proxy-32-35.png).

## Object-level reflection tracing

A diagnostic-only grassland run on `bef9e176` attached the existing Three
node-builder hook to the cube target. The run lost native foreground focus
to the Claude desktop app and is rejected for pacing. The trace still
identifies the synchronous work that executed on face 0 before the largest
gap. Eleven separate `RocksStylized_M` node builds took 258.6 ms in total
(21.1–29.6 ms each), and two ground-detail builds added 18.6 ms. The rock
draws each declared eight geometry attributes, including instance dither,
plant root, surface and biome look. The pinned Three renderer cannot add
the instance matrix to its shared instancing path with that attribute
count. All eleven builds were object-specific. The trace explains why
separate rock draws with similar shader text incurred repeated graph builds.

A separate diagnostic trial let one cold rock graph build per cube capture
turn. It held the first face ten times and deferred 55 draw attempts. Eleven
object-specific rock builds still ran, taking 296.0 ms in aggregate. The
maximum observed frame gap was 85.4 ms, with zero gaps above 100 ms. The
trial lost native foreground focus, so its timing is excluded. The first
complete cube took 9.7747 s from the first hold, and publication waited for
all six faces. The hold latency is a remaining concern for moving routes.

Commit `4c25831b` adds the opt-in `?waterColdRockDraws=1` path, including
held-face and deferred-draw counters. The option defaults to `0`. Candidate
acceptance still requires valid native A/B captures and consistent reflection
freshness. The focused reflection tests passed 22/22 and focused lint passed.

The first uninstrumented grassland pacing attempt on `bef9e176` passed the
browser gates. The harness rejected it because a concurrent full unit test
process appeared by the post-run check. Recorded for diagnosis, the 332.1 ms
gap followed 331.6 ms of reflection capture. Its settling gate completed
in 119.5 s. The [frozen-candidate comparison](runs/needle-matrix-comparison.json)
excludes this run and both object-level diagnostic attempts.

The isolated grassland retry passed all gates on `bef9e176`. Settling
took 70.8 s. Against the original sampler-off median, p95 was
24.680 ms versus 27.500 ms (−2.820 ms), and p99.9 was 61.540 ms versus
223.206 ms (−161.666 ms). The maximum was 312.7 ms versus 289.1 ms
(+23.6 ms). Its preceding reflection capture took 303.1 ms. This is one
accepted run, compared with a three-run Phase 0 median. Commit `3e638aec`
then corrected stale bush LOD plans after manifest preparation. The retry
is retained on its own commit. The full matrix moved to the newer source.

## Bush LOD publication candidate

Commit `3e638aec3334ea8d13574a06668db72aa45b6647` waits for the manifests
needed by the newest bush LOD plan, including arriving chunks at fade zero.
The older ascent footage shows simplified bushes close to the camera. The
same route on `3e638aec` will test the publication correction in motion.

Full unit tests passed **5,713/5,713**. The focused follow-up passed
**25/25**. Lint, production build and production asset validation passed,
including all 40 impostors and their source integrity. Raw output is under
`tmp/lod-phase-0b/latest/`. The native batch is pinned to snapshot SHA-256
`445cb8f68a77bf9966f628982c5b7658b6911ecb93c05f08ed16a4584008a0a9`.

The isolated gallery passed **335/335** checks, framed **132/132** tiles,
loaded **40/40** tree and **26/26** bush prototypes, and reported zero
browser errors and zero missing-UV candidates. The full report and gallery
images are in `tmp/lod-phase-0b/latest/gallery-isolated/`. No competing
processes were detected by the pre-run or post-run guard.

The updated ascent and descent passed native foreground, collision,
preparation and asset gates with zero browser errors. The ascent rose from
18.309 to 81.972 m, and the descent fell from 88.031 to 20.727 m. Both
completed the motion route and show planned LOD activity. The reports and
video hashes are indexed with each tested SHA. [Biome run index](runs/biome-motion.json).

The older ascent published 1,725 bush rows at 3.93 s and 3,477 at
19.69 s. The `3e638aec` ascent started four rebuilds but published **zero
bush row changes** during the recorded motion. The descent also published
zero bush row changes. The newer summit frame shows the older large proxy
bushes gone, with no visible bushes in that part of the view. Total
scene-wide near-bush counts were 939 and 1,418, respectively. Those counts
cannot establish timely publication or pixel coverage at the summit.
Vegetation coverage remains unaccepted on this route.

- [Original ascent end](captures/mountain-ascent-route-end.png).
- [Updated ascent end](captures/mountain-ascent-bush-fix-route-end.png).
- [Updated descent end](captures/mountain-descent-bush-fix-route-end.png).

Commit `42847682` advances all requested bush manifests before waiting on
an unresolved dependency. The staged publication still takes its fades
from the newest plan and commits once its required data are ready. The
regression test checks that a pending entering chunk cannot prevent a
later chunk from being requested. Focused tests passed 13/13 and focused
lint passed. The motion rerun and full matrix are queued on this revision.

The frozen regression candidate is `d7650d598ef13ae34fed70f11bb6ac0e78dca0d6`
(same source as `42847682`), snapshot SHA-256
`bac791bf8609d7fb95cd30ace08e1c009d29f65c2df6ea6bc0f26bd7cc22fc53`.
It passed 5,713/5,713 unit tests, 25/25 focused tests, lint, production
build and production asset validation. Static logs and raw hardware reports
for this snapshot are under `tmp/lod-phase-0b/sweep/`.

The frozen candidate gallery passed **335/335** checks, with all 40 trees,
26 bushes, and 132 framed tiles, zero browser errors and zero missing-UV
candidates. The isolated ascent settled in 73.4 s and published 2,861
changed bush rows at 18.095 s. The summit end pose shows detailed nearby
bushes. The preceding `3e638aec` ascent published no changed bush rows and
its summit view had no visible bushes. This verifies the recovered
publication on one visual replay. [Ascent with manifest sweep](captures/mountain-ascent-manifest-sweep-route-end.png).

The descent on the same snapshot also passed native foreground and
collision. It settled in 72.9 s and published 2,110 changed bush rows at
14.031 s. The end view shows detailed foliage below the snow slope.
The in-motion recovery is now observed in both directions. The broader
in-world pixel coverage check remains open. [Descent with manifest sweep](captures/mountain-descent-manifest-sweep-route-end.png).

The first accepted default grassland run on this snapshot used the
sampler-off arm. Settling completed in 64.3 s. The original Phase 0 median
p99.9 was 223.206 ms and this run measured 58.904 ms. The maximum was
341.0 ms versus the original 289.1 ms median, after a 327.6 ms reflection
capture. The current default still reproduces the blocking stall. The
comparison is a one-run checkpoint while the alternating matrix runs.
[Matrix extracts and original medians](runs/sweep-matrix-comparison.json).

### Grassland matrix, three valid runs per arm

| Arm | Valid | Phase 0 p99.9 | Phase 0B p99.9 | Phase 0 max | Phase 0B max | Phase 0B settle | Phase 0B GPU p50 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Default, sampler off | 3/3 | 223.206 ms | 62.128 ms | 289.1 ms | 336.7 ms | 64.3 s | 4.302 ms |
| Default, sampler on | 3/3 | 237.168 ms | 45.242 ms | 306.7 ms | 344.9 ms | 63.8 s | 4.207 ms |
| Initial sizing, sliced publication and renderer admission | 3/3 | — | 47.685 ms | — | 325.2 ms | 55.2 s | 4.095 ms |

Values are medians of the per-run statistics. With the sampler on,
p95 decreased from 26.690 to 22.595 ms and FPS increased from 71.19 to
74.80. Sampler-off median p99.9 decreased by 161.078 ms, while the median
maximum increased by 47.6 ms. Sampler-on median p99.9 decreased by
191.926 ms, while the median maximum increased by 38.2 ms. The three
readiness flags shortened the median settle by 8.6 s versus the same
snapshot's sampler-on default. One flagged run had a 364.5 ms gap after a
354.7 ms reflection pass. In total eight of nine valid runs had one gap
over 100 ms, all immediately after reflection capture. This grassland
matrix passes capture validity and fails default-path hitch remediation.

The sampler's median amortized CPU time was 0.0111 ms per frame with the
default flags. Its biggest sample was 0.4 ms in that arm and 1.8 ms with
the readiness flags. The earlier 22.1 ms and 19.1 ms spikes did not recur
in these six instrumented runs. [Per-arm and per-run extracts](runs/sweep-matrix-comparison.json).

### Native reflection budget experiment

One `?waterColdRockDraws=1` run on `3e638aec` passed the native foreground,
settle, asset, collision and complete-frame checks. Settling took 71.5 s.
The maximum frame interval was 80.4 ms and p99.9 was 52.053 ms, with zero
intervals over 100 ms. There were ten incomplete face holds and 55 deferred
draw attempts. Face five advanced 3.0503 s after the first face-zero hold.
This is one valid experiment sample. Default behavior and the required
three-run pacing comparison still need separate acceptance.

A `?waterColdRockDraws=2` run on the same snapshot also passed the
measurement gates. It settled in 70.3 s, reached a maximum of 98.5 ms and
p99.9 of 78.487 ms, with zero gaps over 100 ms. The three held face-zero
attempts deferred 21 draws, and **zero faces advanced** during the 20 s
window. Between its second and third hold there were 151 capture
deferrals. The two-draw setting fails the reflection freshness check.
Both settings are opt-in. [Per-run counters and timestamps](runs/latest-candidate.json).

The full frozen-snapshot matrix completed with three valid runs in every arm, including the 240-second settlement and construction arms. Bog sampler-on median p99.9 changed from 37.445 to 36.677 ms and median maximum from 51.5 to 48.2 ms. Settlement sampler-on median p99.9 changed from 83.5005 to 99.712 ms and median maximum from 100.4 to 116.5 ms. The original settlement sampler-on comparison has two valid baseline runs. Construction has no accepted Phase 0 baseline. Rejected attempts and retries are retained in the run extracts. The settlement admission run 2 overlapped a unit suite and its retry supplies the accepted sample. These measurements use frozen commit d7650d59. Later warmup changes need their own acceptance. [Complete matrix](runs/sweep-matrix-comparison.json).

The later warmup candidate was validated at frozen commit 46aeeb8522d3ea4b54d5b6dab65529865e16f722, snapshot 74592a5d58d5ee9c59d1d53bcf3df456cd226a05ceea5385e70939820b6deca1. Full unit tests passed 5717/5717, focused tests 25/25, lint, production build and production asset validation passed. Its fresh hardware batch waits for competing browser sessions to close. The earlier matrix and the warmup A/B in docs/guides/qa/perf-qa-warmup-budget-2026-11-29.md remain separately attributed.
