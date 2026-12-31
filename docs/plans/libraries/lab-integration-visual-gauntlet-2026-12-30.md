# Visual gauntlet for Drusniel

[Visual cohesion](lab-integration-visual-cohesion-2026-12-31.md) · [Integration plan](lab-integration-plan-2026-12-30.md) · [Native run queue](../../queue/long-run-queue-2026-12-31.md)

Use this for PRs 32–40. It adapts Matt Shumer's [original prompt](https://github.com/mshumer/Claude-of-Duty/blob/main/prompt.md)
and [Gauntlet Loop guide](https://somethingbig.ai/gauntlet-loop). The independent reviews against a real reference
come from that method. The additional control, thresholds, stopping rules and performance tests below are proposed
for this project. Freeze them before the first comparison.

## P0 local run sheet · 2026-12-30

The main build starts in Drusniel. Use the World menu after saving, or set the URL before loading.
The menu clears individual trial flags and reloads. Save the exact URL with every run. Keep the same
seed, camera, Three revision, device, world cache state and asset set within a runtime pair.

### Prepare the machine

1. Use a clean local checkout with the full asset library and installed locked dependencies. Record the
   source SHA, browser, adapter, driver, resolution, DPR and quality preset. Run the following quick checks.

```sh
node scripts/generate-visual-finish.mjs --check
node --test test/visual-finish.test.js test/house-parts.test.js test/visual-gauntlet.test.js
```

2. Tree shading inputs changed. Rebuild stale impostors with `npm run bake:impostors -- --headed`
   on native hardware, then run `npm run validate:impostors` and `npm run validate:assets:production`.
   Stop on stale signatures, software fallback or missing assets. Record the atlas hash. Keep local
   bake outputs separate from source changes. The snapshot server reads Git revisions. Use a local
   commit containing the reviewed outputs and matching source for each frozen bake, without pushing it.
   Verify that the served source and atlas match those revisions.
3. Start the snapshot server from the frozen checkout. In another terminal capture arm A, then repeat
   with `&crowns=1` appended inside the quotes and a fresh output directory for B.

```sh
node scripts/serve-world-visual-snapshot.mjs HEAD 5271
```

```sh
npm run qa:look -- --url "http://127.0.0.1:5271/?finish=realistic" --only core-deciduous-off-12,core-rainforest-off-12,edge-deciduous-grassland-off-12,core-taiga-snow-12 --out tmp/cohesion/C3/A1
```

This isolates shading on the same baked assets. Preserve the pre-P0 revision `86477be1` and its original
assets for the final regression check. Realistic on the new build shares the new adapter and whatever
trees are installed. It cannot restore an old bake. Use the original revision for historical timings.

### Change one variable per pair

Use `?finish=realistic` as A and append one switch below for B. To remove one feature from the combined
build, start with `?finish=drusniel` and set that switch to zero. Verify the final page URL, visible
subject and loaded tier before counting the run. Reject identical images where a change was expected
until the material path or fixture is confirmed.

| Trial | B | What to inspect or measure |
|---|---|---|
| C1 | Separate grove bake below | Grouped bough silhouettes, sky gaps, conifer tiers unchanged, triangle cap |
| C2 | `&crownFilter=1` | Oblique leaf filtering, alpha crawl and GPU time. This switch only changes anisotropy |
| C3 | `&crowns=1` | Bough shading, harsh plane boundaries and interior creases. Keep V04 off |
| C4 | `&woodland=1` | Impostor foliage loses a little saturation over 220–560 m. Check hue jumps, gaps and wind in both directions |
| G1 | `&grassGroup=1` versus 4, 8 and 16 independently | Compare actual visible blades, coverage, overdraw and GPU milliseconds at equal density. Group size stays manual |
| G2 | `&grassDetail=1` | Hold grouping fixed. Check the four-segment cap and triangle count against the original, especially on slopes |
| G3 | `&blades=1` | Curvature, tip sheen in low sun, gusts, trampling and snow |
| G4 | `&grassFade=1` | Cross every band slowly and at speed, inspect density pulses, double coverage and horizon shimmer |
| 32 | `&palette=1`, then separately `&finishAir=1` | Nine realm keys plus Hearth fallback. Check neutral materials, regional distinction, weather and climate boundaries |
| 33 | `&envelope=1`, then separately `&craft=1` | Use library houses. Inspect detail at street distance, fallback above 60k triangles, mortar, weathering, middle-tier tile and log relief, cache reuse and draw count |
| 34 | `&panes=1`, then separately `&rooms=1` | Check window parallax, upper floors, day/night and 14–42 m fade. Confirm doors stay clear, real interiors take precedence and opening bounce and shafts do not leak |

For C1 use two separate local worktrees with identical input assets. In A omit `-- --groves` on the
first line. In B run the block as written. Inspect the output diff before staging generated files.
Keep both runs on the same finish. Reject any tree above 6,500 triangles or changed placement IDs.
Only the existing Valleys recipes participate. Do not infer regional coverage from the deciduous sample.

```sh
npm run bake:valleys-trees -- --groves
npm run optimize:runtime-assets -- --available-only
npm run generate:tree-atlas-colors
npm run bake:impostors -- --headed
npm run assets:registry
npm run assets:stage
npm run validate:impostors
npm run validate:assets:production
```

Keep existing cutouts and mip generation for the filtering comparison. Dedicated coverage-preserving
mips and multisample variants need separate evidence. Record unavailable variants as untested.
Use four views per arm until the combined milestone. Give the critics only anonymised media and the
brief below. Lock their votes before exposing the key or timings. Record each decision with its SHA,
asset digest, URL pair, worst view, raw votes, p50/p95 and next change. Never promote a visual win on
triangle counts alone. Edit `config/visual-finish.yaml` in JSON-compatible YAML and regenerate with
`node scripts/generate-visual-finish.mjs` after tuning.

## Start with two questions

1. **Did the game improve?** Compare the same World Builder scene with one change, blinded. This pair decides
   regression and preference. Only matched game runs can decide performance.
2. **Did the look survive?** Compare the strongest candidate with a real Lab reference in a separate blind review.
   Match subject, distance, light and framing as closely as possible. Ask about the targeted trait alone.
   A win over a weak control can still fall short of the Lab. Record that gap. Never infer equivalent FPS or
   pixel accuracy across different scenes.

| Subject | Concrete visual reference | Ask the reviewer to inspect |
|---|---|---|
| Street and threshold | [Houses V0.3 showcase](https://github.com/danielsobrado/drusniel-procedural-houses/blob/554f0cbd1d41bf4d86f8103d0b428f8347496006/docs/images/v0-3-showcase.jpg) and [details](https://github.com/danielsobrado/drusniel-procedural-houses/blob/554f0cbd1d41bf4d86f8103d0b428f8347496006/docs/images/v0-3-details.jpg) | Roof line, material restraint, lit depth, foundation and opening |
| Grass and plant edges | [Lumeshire](https://github.com/danielsobrado/drusniel-procedural-valleys/blob/d13698fce3bbcbef838fba404b19616e59214e98/docs/images/v0-6-grain-march.jpg) and [silver grass](https://github.com/danielsobrado/drusniel-procedural-valleys/blob/d13698fce3bbcbef838fba404b19616e59214e98/docs/images/v0-2-silver-grass.jpg) | Taper, sun through tips, spacing and soil between clumps |
| Crowns | [Valleys crowns](https://github.com/danielsobrado/drusniel-procedural-valleys/blob/d13698fce3bbcbef838fba404b19616e59214e98/docs/images/v0-5-crowns.jpg), [Elenoria](https://github.com/danielsobrado/drusniel-procedural-valleys/blob/d13698fce3bbcbef838fba404b19616e59214e98/docs/images/v0-6-elenoria.jpg) and a fresh House grove orbit | Light across masses, edge softness, species, gaps against sky |
| Severe conditions | [Frostgard](https://github.com/danielsobrado/drusniel-procedural-valleys/blob/d13698fce3bbcbef838fba404b19616e59214e98/docs/images/v0-6-2-fjord.jpg), [Umbra'kor](https://github.com/danielsobrado/drusniel-procedural-valleys/blob/d13698fce3bbcbef838fba404b19616e59214e98/docs/images/v0-6-fungus-deep.jpg) and [Wyrmreach](https://github.com/danielsobrado/drusniel-procedural-valleys/blob/d13698fce3bbcbef838fba404b19616e59214e98/docs/images/v0-6-2-storm-coast.jpg) | Snow, darkness, wind, navigation and regional identity |
| UI | Fresh [House Lab](https://github.com/danielsobrado/drusniel-procedural-houses/tree/554f0cbd1d41bf4d86f8103d0b428f8347496006) editor capture, dock and menu open | Hierarchy, affordances, focus, contrast, space left for play |

Preselect references and crop regions before tuning. Capture the standalone House grove with its meadow active
and focus both on and off. A screenshot from the README cannot establish wind or shimmer. If no comparable
reference exists, record the gap and request a matching capture in the report. Never invent a review.

## Paste into the lead session

```text
Make the walk from open country into a Drusniel workshop look as coherent in motion as the best House and
Valleys Lab references in docs/plans/libraries/lab-integration-visual-gauntlet-2026-12-30.md. Preserve each
realm's identity and make the game faster. Follow AGENTS.md, the linked integration plan and the native queue.
Start with the first authorised comparison. Freeze the control, real reference, four views, routes and gates.

Split the work into independently testable changes. Give each a builder and separate fresh blind critics.
Let the builder choose the smallest effective change. Keep visual judging separate from implementation and
timing. Compare real captures against the control and separately against the reference. Return the largest
visible gap with its location to the builder. Repeat on that gap. Keep the strongest passing revision.
Follow the stopping and promotion rules below. Retest the combined result in held-out regions and on the move.
Report losses, ties, regressions, evidence paths and untested cases as carefully as wins. Do not run unapproved
headed or long jobs. If captures or independent critics are unavailable, leave that decision open.
```

## First comparison and order

**Start with the canopy.** For an immediate comparison with no implementation change, follow item 97.
A is `?finish=realistic&valleys=0`, B is `?finish=realistic` on the same revision. The question is whether the existing six grown variants belong in
the deciduous forest. It says nothing about the newer House grove. For C1 reset A to the current game and
B to the same placement with only the grouped silhouette changed. Repeat for C2–C4. Use the House grove
as the separate reference, never as the timed B build.

Then test G1–G4, the street, panes, room light, contact, planting, town LOD and proxies independently.
Run the D0–D3 focus comparisons last. UI can run separately. Keep one frozen original and a best passing
revision. A new round must beat the best on its target and remain safe against the original. If two changes
appear to interact, run neither, each alone and both. Retain the simpler version on a tie.

| Isolated comparison | Four views per arm | Movement check on the same subjects |
|---|---|---|
| Crowns | `core-deciduous-off-12`, `core-rainforest-off-12`, `edge-deciduous-grassland-off-12`, `core-taiga-snow-12` | Pan across sky, gust, approach and reverse through impostors |
| Grass and understory | `grassland-off-7`, `edge-deciduous-grassland-off-12`, `wetland-rain-12`, `core-taiga-snow-12` | Walk uphill, trample, turn, rebase and revisit |
| Architecture and ground | Hatleham main street, Hatham square, a steep Lonsnesber stair, a planted wall at dusk | Walk in from 400 m, reverse near each switch, cross the path |
| Glass and light | Same workshop at noon, oblique at dusk, open door at night, inside looking out | Strafe, open and enter, turn and exit, confirm actual room readiness |
| Focus and woodland | Meadow vista, canopy against sky, occupied street, doorway with distant target | Shift focus, rotate quickly, reveal a small target and cross the threshold |
| Editor | Idle toolbar, selected wall, open finish menu, narrow layout with keyboard focus | Find build, select a wall, change finish, dismiss and return to play |

Where a feature only exists in one biome, mark unaffected views as **controls** before capture. A tree absent
from a snow scene cannot win it. Choose a visible subject for every target and record its placement ID.
Use the queue's exact poses for its historic checks. These four-view trials are additional experiments.

**Combined milestone only.** Run the existing 24-pose vegetation release set from item 68, then fill gaps in the
[nine-realm and fallback table](lab-integration-visual-cohesion-2026-12-31.md). Include both Grukmar cultures,
at least one region border and a custom biome. Map actual Azgaar IDs 0–12 and affected custom IDs independently
of realm. Use marine, barren and underground scenes as negative controls where appropriate. Keep one second
seed and one previously unseen approach per affected realm out of tuning. Verify both finishes on the same route.
Do not equate `qa:look --matrix` with the 24 poses. It expands a different, larger fixture.

## Capture a valid pair

- Follow the [performance guide](../../guides/qa/perf-qa-2026-12-22.md) and queue preconditions, including
  PC availability, approved hardware, clean QA ports, foreground focus and cleanup. Use local runs only.
  The RTX 4080 is the native target. Keep approved laptop, software and WebGL fallback observations separate.
- Freeze commit, dependency pins, scene and asset hashes, full resolved settings, seed, burg, placement IDs,
  camera path/lens, weather, clock, wind phase, temporal history, render scale, viewport, adapter, driver and
  browser. Use the [vegetation fixture](../../../config/qa/vegetation-response.yaml) where applicable. Fix exposure
  for material comparisons. Replay normal adaptation for doorway and gameplay checks.
- Require identical residency and settled generation on both sides. Confirm grass actually drew after cuts,
  the selected tree variant loaded, doors have interiors and the intended feature is active. Reject partial
  scenery, silent fallback, lost focus, thermal throttling, changed scale, errors or mismatched paths. Preserve
  the rejected run and reason. Do not reject a genuine candidate hitch.
- Capture clean PNGs and matching unedited clips separately from timing. Use equal duration, frame rate and
  compression. Check full frames before matched crops. Keep HUD hidden except in UI and gameplay-readability
  checks. Reuse a prepared scene for scouting only after restoring state. Confirm finalists in fresh profiles.
- Use three control repeats to establish image noise. Compare masks for grass coverage, crown outline, sky holes,
  roof edges and pane occupancy. Flag differences beyond repeat noise for inspection. A pixel change has no vote.

### Existing commands for an approved run

Replace `<url>` with the frozen server URL including only the intended override. Give every output a unique
`<run>` containing trial, arm, block and repetition. The first command is a four-view crown capture. The
remaining commands are route examples. Follow items 47, 95 and 97 as written for those specific decisions.

```sh
npm run qa:look -- --url "<url>" --only core-deciduous-off-12,core-rainforest-off-12,edge-deciduous-grassland-off-12,core-taiga-snow-12 --out "tmp/cohesion/<run>/look"
npm run qa:perf -- --headed --url "<url>" --qa chunk-cross --pose grassland --warmup 40 --duration 20 --settle --vegetation-census --gpuTimings 1 --out "tmp/cohesion/<run>/grass.json"
npm run qa:perf -- --headed --url "<url>" --qa settlement-approach --burg 21 --warmup 10 --settle --gpuTimings 1 --out "tmp/cohesion/<run>/town.json"
npm run qa:perf -- --headed --url "<url>" --qa post-processing-route --settle --gpuTimings 1 --lodSubmissionDiagnostics 1 --out "tmp/cohesion/<run>/focus.json"
```

Use `settlement-approach` for imported towns. Resolve the current burg and route from the map. Do not place
an imported town on a procedural chunk-cross route. Record new regional camera paths in a dated QA manifest
before comparison. New trial names such as C1 and D2 are experiment labels, not existing URL switches.

## Prepare three blind ballots

For an isolated four-view trial use the current QA runner for both captures. The server may serve a
different frozen revision. Keep coverage, output scale, fixture and device identical. The runner now
records the requested shots, navigation query and raw PNG hashes. The example below completes the
C3 pair started above. Use a fresh output directory per round.

```sh
npm run qa:look -- --url "http://127.0.0.1:5271/?finish=realistic&crowns=1" --only core-deciduous-off-12,core-rainforest-off-12,edge-deciduous-grassland-off-12,core-taiga-snow-12 --out tmp/cohesion/C3/B1
node scripts/prepare-visual-gauntlet.mjs tmp/cohesion/C3/A1 tmp/cohesion/C3/B1 tmp/cohesion/C3/round-1
```

For grass substitute `grassland-off-7,edge-deciduous-grassland-off-12,wetland-rain-12,core-taiga-snow-12`
on both commands above and use the relevant G switch. Verify each capture query against the trial before
sharing. Compare the two reports for the intended single change. Review movement separately.

The packer checks frozen sources, passing gates, camera poses, canvas sizes, adapter identity, asset
readiness and file hashes. It ignores extra dependency shots. It refuses to overwrite a prior round.
Keep `PRIVATE.json` and both raw reports with the coordinator. Inspect PNGs for visible debug overlays
before distribution. Send each reviewer only their own `critic-1`, `critic-2` or `critic-3` directory,
six pairs numbered 1–6, plus the prompt. File metadata is removed. Use separate contexts with no access
to the parent folder. The order of the six entries in each private ballot matches those numbers.
For example, sides BA means X is B and Y is A. Only the four main entries count after the two controls
pass. A failed capture stays in the log. Never use a bypassed gate as acceptance evidence.

## Blind review protocol

A coordinator keeps the mapping outside the critics' workspace. Randomise left/right independently by scene
and critic, counterbalance order across the set and record the shuffle seed privately. Give each critic only
anonymous X/Y files, the neutral scene goal and the prompt below. Strip metadata, filenames, build stamps,
timestamps, FPS, debug panels and captions. Use the raw PNG from `qa:look`, never its stamped JPEG.
Preserve the tested interface in UI trials. Do not provide code, prior scores, builder arguments or timing.

Use three fresh reviewers per pair. Each sees the same criteria. Include a hidden identical pair and a reversed
repeat from the same four views. A claimed concrete difference on identical images or contradictory confident
winners invalidates that ballot. Replace it before unblinding. Save all votes, including invalid ones. If the
reviewers share a model, report that limitation. One reviewer repeated in the same context is one opinion.

### Paste into each fresh critic session

```text
You are judging two anonymous views of a playable fantasy world. The scene goal is [neutral goal].
Review the entire frame, then matching details and movement if supplied. Do not guess which build is newer.
For each side score the visible criteria independently from 0 to 10. Judge regional coherence, silhouette,
material and light, contact and scale, depth, motion stability and ability to read the route or target.
For UI pairs judge hierarchy, label clarity, selected and disabled states, focus and obstruction instead.
Use 0 broken, 4 distracting defects, 6 coherent but artificial, 8 strong with minor faults, 10 exemplary.
Mark unsupported criteria N/A and say why. A still cannot verify motion. Do not infer performance.
Return pair ID, X and Y scores, X/Y/tie/invalid, confidence, strongest visible evidence with location or
timecode, any blocker, and the single most important remaining gap. Prefer a tie to an invented difference.
```

Lock ballots before decoding. Run the reference comparison in a new context so it cannot identify the game
candidate in the matched pair. For each loss give the builder one reproducible defect, the affected crop or
timecode, and a requirement to preserve the strongest existing trait. Repeat with a new shuffle.

## Performance and decisions

**Timing is independent.** Alternate A1 B1 B2 A2 in three blocks, using fresh profiles for cold comparisons and
matched prewarmed returns for warm ones. Keep those populations separate. Include a forest, grassland, coast,
town approach, turnaround and indoor/outdoor traversal as applicable. Measure per route, device and backend.
Never average a slow region away.

Record GPU p50/p95, CPU p95, frame p50/p95/p99 and worst frame, hitches over 16.667 ms, cold start, time to
ready, shader compiles during motion, uploads, draw calls and triangles by pass, overdraw, peak and retained
memory and preparation spikes. Missing GPU timers mean no GPU verdict. Add pass-specific grass time, crown
coverage, proxy build time, DoF targets or input-to-paint latency as appropriate.

For each lower-is-better metric in a block, compute `gain = mean(A1,A2) − mean(B1,B2)` and
`noise = max(abs(A1−A2), abs(B1−B2), timer resolution)`. A measurable gain exceeds noise. Predeclare GPU p50
or frame p95 as the primary whole-game metric. Require the same direction beyond noise in all three blocks.
For an ambiguous result extend once to five and require four wins. Unresolved results are inconclusive.
Apply the existing queue and YAML limits as well. These comparisons cannot relax an existing failure.

| Decision | Proposed rule |
|---|---|
| Visual win | At least two of three choose the candidate on each targeted view, median target score at least 8/10 and no unresolved blocker. No majority loss on a control. Report reference wins, ties and remaining gaps separately |
| Common default | Visual win plus repeatable whole-game speedup in every affected region, no regression beyond noise on controls, tails or memory, and all existing gates passed. The matched Lab trait must win or tie by majority wherever a comparable reference exists |
| Regional option | Only certain species, regions or quality tiers pass. Keep the proven scope explicit in YAML. Do not change unrelated realms |
| Optional finish | Visual win, performance within budget but no measurable speedup. Label as a preference. Keep gameplay focus independently switchable |
| Performance only | Faster and visually tied. Report separately as an optimisation candidate. No claim that the look improved |
| Reject or hold | Missing evidence, worse readability, motion artifacts, popping, broken traversal, new walking compiles, or any failed cost gate. Retain the last passing option and record why |

For UI require zero new task failures, clipping or lost keyboard focus, no worsening of task time or input latency
beyond noise and no gameplay loading regression. Judge this separately from 3D speed. Confirm on narrow touch,
desktop and enlarged text. A pretty still cannot pass an interaction test.

**Stop** on a verified win, a hard regression requiring redesign, two successive rounds without improvement,
or the agreed run limit. A stopped trial is not a pass. On a combined failure remove one winning feature at a
time to locate the interaction. Preserve the user preference and revert only the failing scope.

**Evidence.** Store raw captures, anonymised pairs, ballots, private key, settings, commands and timing JSON in
separate local directories under `tmp/cohesion/<sha>/<trial>/`. Publish the decoded decision table in a dated
`docs/reports/libraries/` report and update [status](../../status.md). Each row needs realm, biome, seed,
pose or route, change, control, majority, reference result, largest defect, A/B timings, noise, evidence path,
decision and rollback. Mark missing evidence explicitly. No blind comparisons or timing results are implied by this plan.
