# Procedural building and prop detail | P0–P9 acceptance

**Status on 2026-12-20** · Implementation on; CPU checks, Marlne candidate check, and native IndexedDB storage QA PASSED (`a7899ec1` / `afa2eae8`); unattended integrated A/B timing & visual comparison pending.
- **2026-12-20 evidence (`laptop-rtx5050`, Chrome `159.0.8154.108`):** `sync-craftsmanship --check` (0), `test/craftsmanship.test.js` (8/8), `check:settlement-doors` (0), `check:settlement-gates` (0), `qa:interiors:check -- --candidate` (0 — tavern 174, chapel 220, house 162 samples), and `qa:interiors:storage` (0 — 24 kills / 19 written, 8 room revisits `183 ms → 4 ms`, 8/8 damaged replaced, 8/8 two-tab safe, small-budget & full-disk quotas passed after wiring `qaBrowserLaunchOptions()` in `afa2eae8`).
- Run one integrated comparison on a free, authorized PC. Use the RTX 4080 desktop first, or the RTX 5050 laptop if necessary. Keep all measurements on one machine. No GitHub Actions, feature branches or worktrees. Coordinate with [the long-run queue, item 72](../../queue/long-run-queue-2026-12-22.md) and follow [the performance guide](../../guides/qa/perf-qa-2026-12-22.md).

## Freeze these revisions

| Role | Full Git SHA |
| --- | --- |
| A · immediately preceding main, including the concurrent test and budget changes | `1db723659770527d451144e8e47a16bcfc5f781b` |
| B · runtime and focused tests, before this documentation commit | `3dced3f4e38ec94bb9d502ef4521e537ca89a575` |

| Commit | Scope |
| --- | --- |
| `edfee92a` | P0–P1 · YAML, indexed surfaces, swept members and pinned cloth |
| `6d20cde2` | P2–P3 · interior furniture, textiles, ironwork, worker inputs and bake schema |
| `dd0212e1` | P4 · plinths, stairs and bridges |
| `f5fe357a` | P5 · workshop and street generators, fences and shared cooperage |
| `01342582` | P6 · shutters, glazing, roof runoff, flues and soot |
| `580d9f36` | P7–P8 · regional profiles, bounded detail and worker telemetry |
| `3dced3f4` | P9 · procedural substitutes for absent scans, pews, hollow profiles and regression tests |

Implementation evidence covers eight focused Node CPU tests with Three r187, syntax checks on 39 changed JS/MJS files and a parsed YAML versus generated settings comparison. No full build, golden approval, final browser, GPU, timing or visual evidence yet. The initial focused check used a partial source checkout. Repeat on the normal complete checkout with the lockfile. The renderer still uses its existing streaming, light channels and detail tiers. No new camera-distance controller or live cloth simulation was added.

**Regression found and fixed on 2026-12-20.** P4 (`dd0212e1`) failed `tests/settlementAaaVisualQuality.test.js` test 6, which the focused set did not include: the bonded masonry is laid ahead of each plinth's own faces, so the test's fixed 10-triangle window never reached the plinth's top. `336e9470` makes the test check every triangle of the plinth; the geometry was right and is unchanged. Run `npm run test:fast` on the candidate, not only the focused tests.

## 1. Prepare and inspect the candidate

Work on a clean current main and record its SHA. Never reset shared work. If later changes touch this area, document the new candidate separately. Keep the A/B below frozen. Record OS, browser, GPU, driver, adapter, backend, power mode, resolution, device scale, map, asset versions, seed and clock. Stop if hardware rendering cannot be proved. Do not mix software fallback measurements into acceptance.

Run these from the root in Bash with Node and npm available. Use the installed lockfile dependencies, or `npm ci` in a clean environment. Verify both objects resolve and use the exact same local runtime assets for A and B. Resolve missing project assets via the existing setup instructions before capturing. Record the scan pack and its checksum. Never regenerate foliage as part of this comparison.

```bash
export BASE=1db723659770527d451144e8e47a16bcfc5f781b
export CAND=3dced3f4e38ec94bb9d502ef4521e537ca89a575
export MACHINE=desktop-rtx4080
export OUT="tmp/procedural-craftsmanship/$CAND/$MACHINE/integrated"
mkdir -p "$OUT"
git status --short
git rev-parse HEAD "$BASE^{commit}" "$CAND^{commit}" > "$OUT/revisions.txt"
git diff --stat "$BASE" "$CAND" > "$OUT/diff.txt"
git diff --check "$BASE" "$CAND"
node scripts/sync-craftsmanship.mjs --check
node --test --test-reporter=spec test/craftsmanship.test.js
git diff --name-only -z "$BASE" "$CAND" -- '*.js' '*.mjs' | xargs -0 npx --no-install eslint
npm run check:settlement-doors
npm run check:settlement-gates
npm run qa:interiors:check -- --candidate
cp tmp/interior-review/marlne.json "$OUT/marlne-candidate.json"
git diff --no-index docs/plans/interior-hybrid-gi/fixtures/marlne.json "$OUT/marlne-candidate.json" > "$OUT/interior.diff" || test "$?" -eq 1
```

Record each exit status. Inspect the JSON per room, including procedural and scanned paths. Expect changes in triangles, bounds and shading. Explain every change in door coverage, collision, sample counts, normals, light paths or material slots. Run `npm test` and `npm run build` once for final QA, preserving both logs. Classify pre-existing failures by reproducing only the failed case on A. Do not overwrite the tracked Marlne baseline, relax snapshots or increase budgets to obtain a pass. Review and approve changed evidence first. The ordinary `npm run qa:interiors:check` also invokes the tavern check after the baseline matches. Track that separately if comparison stops early.

Run `npm run dev -- --host 127.0.0.1 --port 5272 --strictPort` on the candidate-compatible checkout. In a separate shell run `npm run qa:interiors:storage -- --url http://127.0.0.1:5272/`. Record the checkout SHA separately from the frozen pair. Require interruption recovery, damaged-record replacement, quota behavior and two-tab safety. Verify schema 11 entries miss under schema 12, an identical recipe hits, and a changed culture, climate or craft setting cannot reuse stale light channels. Leave user storage untouched. Use isolated QA profiles.

## 2. Serve the frozen pair

Start each in its own shell with the exported variables above. The third argument pins both harnesses to B. Keep identical switch values, seed, weather, app settings and GPU configuration. Use the repository default acceptance preset. Capture the effective settings rather than assuming them.

```bash
node scripts/serve-world-visual-snapshot.mjs "$BASE" 5270 "$CAND"
node scripts/serve-world-visual-snapshot.mjs "$CAND" 5271 "$CAND"
```

In a third shell save both manifests. Require `sourceSha` equal to A and B respectively and `harnessSha` equal to B in both. Check that the B manifest contains the new craft modules. Verify no missing imports, mixed-revision assets, shader errors, device loss, worker errors or failed GLBs before measuring.

```bash
curl -fsS http://127.0.0.1:5270/__worldVisualSource > "$OUT/A-source.json"
curl -fsS http://127.0.0.1:5271/__worldVisualSource > "$OUT/B-source.json"
```

## 3. Capture once, away from timing runs

Use the same world pose on A and B. Save camera position and orientation, site and building IDs, recipe JSON, view distance, time of day and backend with each PNG. Name pairs `<case>-<pose>-<A-or-B>.png`. Use a grazing close view at about 0.6 m, a normal walking view around 3 m and a street view around 15 m where relevant. Include a short moving clip of a doorway and a roofline against the sky. Inspect native resolution. Retain the game's normal antialiasing and exposure for the actual comparison.

| Case | Required observations |
| --- | --- |
| House and chapel | Bed feet rest on the floor, mattress on the frame, pillow and cover against the mattress. Check fur, rug border, banner heading, embroidery and pew joins at grazing angles. No floating strips, planar flashes, holes, crawling fringes or hooked corners through walls. |
| Tavern and kitchen | Check cask staves, hoops, hearth firewood, pot chain, chandelier links, candle drips, sconce and tabletop wicks at noon and dusk. Flames stay on their original emitters. No light jump, ceiling gap, self-shadow stripe or duplicate wick. |
| Shop, store and smithy | Inspect chest lid, straps, ring, floor contact, sacks, anvil horn, polished face and stump. Repeat a single fixture once with scans present and once with a null prop pack via the room builder. Check crate, stool, bucket, basket, plate, bowl and goblet substitutions. Confirm available scans still win. |
| Settlement slope | Use a flat lot, a cross-slope and a steep stepped entrance. Check plinth seams and corners, buried courses, tread noses, landing and threshold. Walk both ways, then turn on the landing. Compare solids, step top heights, door clearance and navigation with A. |
| Bridge | Cross a wet bridge both ways and view its underside. Look for correct winding, wood grain, end grain, waterline and wear in the walking lanes. Inspect the transition after board 80 and a dry ravine span. Dry spans and boards beyond the cap use the original box path. |
| Workshop street | Generate a stall, cart, signpost, fence, forge and standing and horizontal barrels. Inspect ties, cloth, wheel hubs, nails, hanging signs, boards and chocks. Change recipe seed, rotate, mirror where supported, undo, redo, save and reload. All generated pieces must stay with their semantic owner. |
| Envelope | Compare detail 1, 2 and 3. Inspect rectangular and arched glazing, shutter clearance, flue depth and soot, roof runoff and wall timber. Move a host window and roof edge. Require stable unrelated details, opening clearance, no duplicate inserts, leaking seams or dark backfaces. Inspect both village and freeform shape builders. |
| Regional inputs | Reuse a seeded building, vary one factor at a time across port, wetland, cold, maintenance, settlement rank, culture and trade. Compare saved inputs and the resolved finish. Reload after changing only camera, weather and draw order. Persistent wear must return byte-identically for the same recipe. |

Reject visibly detached supports, intersections through traversable openings, inverted faces, clipping into collision space, repeated flashes, missing geometry, loss of component ownership or a visible shift in loose props during a frame swap. Require one paired image showing the intended improvement per row. Mark unavailable cases **blocked**.

## 4. Exercise streaming and record costs

Use the settlement and interior QA controls already described in [queue items 56–58](../../queue/long-run-queue-2026-12-22.md). Record the real active mode. Enter the same room ten times in a single session. Include an immediate reversal, a fast doorway crossing, a teleport to a cold interior and a return after eviction. Exercise standard, nearby frame and light-only updates. Verify the cell worker, frame worker and a single controlled cell-worker fallback. Never force a fault during timing runs.

- Compare emitted positions, normals, indices and vertex ordering for shared cloth, plain and flame streams. Only the replaceable frame roles may change topology. Verify bounce and receiver passes use the same positions and light updates target the original ranges. Reject missing rooms, stale channels, fallback loops, unlit receivers and detached shadows.
- Record cold bake, warm in-memory revisit, IndexedDB revisit, worker-to-main transfer, first visible frame, evictions, resident bytes and worst update. Require no growth trend after the working set stabilizes and no unexpected fallback. Check `interiorStreamingStatus().needed` while interiors are visible.
- Inspect counters with prefixes `interiorCellCraft` and `interiorFrameCraft`. Suffixes are `Bytes`, `Prototypes`, `Hits`, `Misses`, `Evictions`, `GeneratedTriangles` and `PeakRoomTriangles`. Read immediately on valid replies if the report resets frame counters. These are worker-lifetime snapshots. Generated triangles include bounce and repeat emissions. Record renderer triangles independently.
- At shipped limits the typed prototype arrays may retain at most 4,194,304 bytes and 96 entries **per worker**. Additional batch, JS and GPU memory is separate. At most 16 enhanced emissions per room pass and 1,400 triangles per individual prototype. Remaining pieces use existing geometry. Flag any violation. Check surrounding cell and frame budgets independently.

## 5. One integrated native timing campaign

Keep capture and developer overlays off. Run both scenarios in A1, B1, B2, A2 order. Check that the approach actually reaches burg 18 and that the tavern route enters a populated room. Reject wrong adapters, the wrong route, missing assets, unsettled streams, throttling or missing timestamp support for GPU claims. Repeat only an invalid sample after logging why it was invalid.

```bash
for scenario in settlement-approach marlne-tavern; do
  for run in A1 B1 B2 A2; do
    case "$run" in A*) port=5270 ;; B*) port=5271 ;; esac
    args=(--burg 18 --duration 20)
    if [ "$scenario" = marlne-tavern ]; then args=(--tavern open --duration 40); fi
    node scripts/run-perf-qa.mjs --headed --url "http://127.0.0.1:$port/" \
      --qa "$scenario" "${args[@]}" --timeoutMs 900000 \
      --viewportWidth 1920 --viewportHeight 1080 --deviceScaleFactor 1 \
      --warmup 40 --settle --settleTimeout 120 --gpuTimings 1 --hitchMs 16.667 \
      --out "$OUT/$scenario-$run.json" > "$OUT/$scenario-$run.log" 2>&1 || break 2
  done
done
```

Report raw A1/B1/B2/A2 and per-route paired differences, including CPU p50/p95/p99, GPU p50/p95, worst frame with timestamp, frames above 16.667 and 33.3 ms, draw calls, rendered triangles, upload bytes, cold time and resident memory. Separate warmup and steady-state. Apply existing project budgets. Flag a new repeatable hitch or a regression in both pairs beyond A-to-A spread for investigation. Two pairs cannot establish statistical significance. Keep contradictory results **inconclusive**. Perform a separate WebGL compatibility smoke check and label its backend. Never pool timings.

## 6. Isolate a failure only when necessary

First reproduce the failed case on B. Match it on A with the same pose, input and route. For a cost regression, isolate with the ordered commit boundaries above or the groups in `config/craftsmanship.yaml`. Use isolated disposable snapshots outside the shared checkout. The frozen server reads Git objects, so unstaged YAML changes do not affect it. Do not move shared main or publish diagnostic flags.

1. For interiors split `textiles` and `joinery` from `metalwork` and `regional`. For exteriors split `foundations` and `bridges` from `street` and `envelope`. Disable half of the implicated groups and regenerate with `node scripts/sync-craftsmanship.mjs`. Verify with `--check`. Use a fresh cache namespace for each variant and record the YAML diff.
2. Run just the failing pose or short route. Halve the remaining suspect set until the smallest reproducer is known. Because the room budget is shared, disabling a family can admit a later piece. Record piece order and inspect emitted counts before attributing cost. For correctness, keep the same near tier and scan availability throughout.
3. For generation spikes inspect contact capture, bounce tracing, plinth terrain sampling and worker cache churn. For GPU regressions compare real batches, draw calls, triangles, shadow pass cost and shader timings. Separate workshop-only geometry from streamed world assets. Never claim a fix from a changed map or a lower graphics preset.
4. Save `$OUT/report.md` with exact commands, hashes, before/after crops, metrics, errors, isolated family, reproduction steps and a pass/fail/blocked verdict per row. Link the report from queue item 72, list any unverified modes, and return a prioritized fix list. Do not mark unrelated foliage or lighting work accepted. Stop after the integrated campaign and any necessary focused isolation.
