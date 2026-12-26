# Interior realism implementation plan and progress tracker

**Updated 19 December 2026 · Owner Daniel · Branch `main` · P0 and P3 wait for native review · CPU work in P4**

Build one convincing medieval tavern that holds up at eye height, from the street and at arm’s length. Use it to develop reusable geometry, materials and lighting for the rest of the world. The player should be able to tell who uses the room, what the surfaces are made of and where the light comes from.

**Next without the GPU · P4** — Review [multi-height contacts and directional surfaces](fixtures/bearings/README.md). Check [worktop contact and vessel finishes](fixtures/worktops/README.md) in motion, profile the slowest bakes and review light spill at seams. The [per-wick study](fixtures/emitters/review-2026-12-18.md) passed the size check but missed the timing target. The [floor seam and CPU study](fixtures/seams/review-2026-12-19.md) found a slow repeat in shop variant 0. Profile the worker and test oblique seams on native hardware before widening the trial. [Indoor visibility and shafts](fixtures/indoor/review-2026-12-17.md) await full-world profiling. [Wall contacts and fitted shelves](fixtures/walls/review-2026-12-17.md) are ready for review. [Sunlight, cold rooms and storage](fixtures/sunlight/review-2026-12-16.md) are measured.

**Next on the RTX 4080: P0.4b, then [queue items 56–58](../../queue/long-run-queue-2026-12-26.md)** — Verify [mantel clipping and the timed walkthrough](fixtures/walk-2026-12-15.md) in game after hardware approval. Compare [brass and wet stone](fixtures/surfaces/README.md) with the original open room, then compare the [joined furniture](fixtures/joinery/README.md) with the same brass and stone. Review [procedural frames and regional finishes](fixtures/construction/review-2026-12-16.md) in a separate run. Calibrate the [six paired previews](fixtures/cycles/comparison-2026-12-15.md) separately.

[Current captures](../../qa/world-lighting-2026-12-15/README.md) · [Acceptance criteria](acceptance-2026-12-15.md) · [Programme and review process](README.md) · [Performance guide](../../guides/qa/perf-qa-2026-12-22.md) · [Long-run queue](../../queue/long-run-queue-2026-12-26.md)

## Live status

| Phase | Deliverable | State | Evidence or next action |
| --- | --- | --- | --- |
| P0 | Baseline and matched reference | In progress | P0.1–P0.3 passed. Camera alignment and 18 CPU walks passed. A close-up clips the mantel at the player camera default. Lighting calibration and native review pending. |
| P1 | Constructed shapes and contact details | In progress | Shared framing, plinths, openings, tables and counters have an opt-in comparison. Check braces, door edges and contact in motion. |
| P2 | Directional material response | Partial prototype | [Mapped wood and stone](fixtures/bearings/README.md) under low sun and dim fill. Test moving cameras, grazing highlights and fire. |
| P3 | Visibility, residency and entry | In progress | [One nearby room](fixtures/residency/review-2026-12-16.md) shares standard batches. [Standard rooms by cell](fixtures/cells/review-2026-12-16.md) removes most up-front generation as a second QA mode. Detail now [dissolves in and out](fixtures/handoff/review-2026-12-16.md). Decide cell size against draws on native hardware, then judge the dissolve in motion. |
| P4 | Indirect light and grounding | In progress | [P4.1 decided](fixtures/bounce/review-2026-12-16.md): a traced bounce shared by 0.2 m patches, in the existing vertex channels. The probe grid and directional coefficients are rejected. Its [mood differs by realm and building](fixtures/moods/review-2026-12-16.md). One approached room can now fade to traced lighting in QA. [Emitter controls, finer contacts and durable reuse](fixtures/revisit/review-2026-12-16.md) ready for review. [Baked sun directions rejected](fixtures/sunlight/review-2026-12-16.md), cold rooms 18 % faster. |
| P5 | Local reflections and atmosphere | Partial prototype | Test reflections, shafts and dust independently before combining. |
| P6 | Distinct layouts and lived-in rooms | Planned | Reuse the P0 fixture set to measure meaningful diversity. |
| P7 | World rollout and acceptance | Planned | Expand only after the flagship room clears the visual and hardware gates. |

**Progress rule.** Update this file in the same change as the work. Check a task when its stated outcome has evidence. Use Planned, In progress, In review, Blocked or Accepted for a phase. A merged implementation can remain In review. Record failed attempts and unresolved defects. Keep prior evidence when replacing a candidate. The original [phase ideas](phases-2026-12-15.md) remain available for design alternatives.

### What waits for what

| Needs the RTX 4080 or an owner decision | Can continue on the CPU |
| --- | --- |
| P0.4b native stills, movement baseline and calibrated references | P4.3 adjacent-room leakage across multiple layouts |
| P1 and P2 close-range review in motion | P4.4 contact shapes for legs, casks and tableware, closer vertices on broad walls |
| P3 cell size against draws, dissolve in motion, uploads and first-visit compilation | P6.1–P6.3 layouts and their tests |
| P4.1 look of the bounce and of each realm's mood under the game's exposure | |

### Evidence log

| Date | Scope and revision | Verified | Outstanding |
| --- | --- | --- | --- |
| 2026-12-15 | [580b682](https://github.com/danielsobrado/drusniel-world-builder/commit/580b682940c09ad7a4f9e2c5f54b297fd0ff292a) | Sky and weather response, opening weights, town lamps and cave lighting landed. | Native performance and outdoor continuity. |
| 2026-12-15 | [0b888e7](https://github.com/danielsobrado/drusniel-world-builder/commit/0b888e747e405f625489aa01239428fe97f71460) | Side-window projection, moonlit fill, flame indices and lamp handoff. [Isolated software WebGPU chapel and WebGL tavern](../../qa/world-lighting-2026-12-15/README.md). 180 regression tests, lint and build passed in that implementation run. | Full gameplay, matched reference, RTX 4080 timings and owner review. |
| 2026-12-15 | P0.1 · 0b888e7 | Repeated the four layout samples and geometry counts below. Focused Node suite passed 38/38. | P0.2–P0.4. No production quality approval yet. |
| 2026-12-15 | P0.2 · control c35a2f1 | [Marlne](fixtures/README.md) · PASS on two full imports, 16 cameras, 556 round-trip movement samples, 186 tests, targeted lint, production build and isolated software WebGPU geometry parity. | Native and visual acceptance NOT RUN. Investigate the clipped tavern ornament. P0.3 is next. |
| 2026-12-15 | Hearth correction · control 48bfc20 | [Matched isolated captures](fixtures/README.md#hearth-correction) · PASS on 188 tests, targeted lint, production build and full Marlne check. Initial vertex test caught a double translation. Fixed and rerendered. House fallback lost 4 triangles, all other counts stable. | Motion and native timing NOT RUN. Preserve original controls for P0.3. |
| 2026-12-15 | P0.3 · control 5b637f0 | [Two-room tavern and 12 isolated WebGPU views](fixtures/tavern-2026-12-15.md) · PASS on 201 focused tests, targeted lint, build and full map checks. Fixed a blocked aisle, floor gaps, overlapping trim and light leaking onto the partition. | P0.4 NOT RUN. Review the exterior bank, dark metal, wet stone and stock visibility. CPU, GPU and memory costs unmeasured. |
| 2026-12-15 | P0.4a · control ce368ab | [Six comparisons](fixtures/cycles/comparison-2026-12-15.md) · PASS on 13 camera projections, 204 focused tests, targeted lint, full map checks and production build. Increased preview samples from 8 to 32 after heavy noise. Repeated reverse view matched pixel for pixel. | P0.4b NOT RUN. Emitter calibration, noise, visible fire clipping, full game reflections and native costs remain open. |
| 2026-12-15 | P0.4b preflight · control 107ef73 | [Walk and HDR evidence](fixtures/walk-2026-12-15.md) · PASS on 12 full-map physics replays, 251 focused tests, targeted lint and build. Fixed an early turn in the narrow aisle. Configured HDR restores some brass detail. | Isolated mantel clipping at 0.50 m, missing candle reflection and flat wet patch. Native traversal, timing, memory and calibrated reference NOT RUN. |
| 2026-12-15 | P0.4b material study · control 83343e9 | [Brass and threshold evidence](fixtures/surfaces/README.md) · PASS on 256 focused tests, 15 full-map physics checks, lint, build and frozen reference export. Added opt-in daylight and moonrise comparisons. | One extra draw from the front of the cup. Dark lower body and approximate sky reflection. Native timing, motion, memory, matched candidate reference and artistic acceptance NOT RUN. |
| 2026-12-15 | P0.4b construction study · control 4f255b0 | [Matched tavern and grey views](fixtures/joinery/README.md) · PASS on 261 focused tests, 18 full-map walk checks, lint, build and frozen reference export. The table and bench add 396 triangles with the same draw counts in eight daylight views. | Native performance, close-range shimmer in motion, calibrated comparison and owner review NOT RUN. Remains opt-in. |
| 2026-12-16 | P0.4b procedural study · control 31a849a | [Evidence and reproduction](fixtures/construction/review-2026-12-16.md) · PASS on 467 tests, 134 catalog combinations, 354 generated interiors in four towns, 21 CPU walks, frozen export, lint and build. Fixed floor and plaster gaps, sconce conflicts and disposed surface cancellation. | Whole-town preparation is costly. Native GPU, independent review, second full map and rollout NOT RUN. |
| 2026-12-16 | P3.1 · control a555517 | [Nearby construction](fixtures/residency/review-2026-12-16.md) · 478 tests, 161 room and threshold pairs, 354 unchanged-role checks, 21 CPU walks, frozen export, lint and build. Three extra draws in six software views. Incremental geometry arrays and backup 25.30 → 0.92 MB for one detailed tavern versus all 161 rooms. | QA only. No native peak memory, cold/warm gameplay test, second map or rollout. |
| 2026-12-16 | P3.3 · control ced0b9e | [Standard rooms by cell](fixtures/cells/review-2026-12-16.md) · Identical 1,453,035 triangles, generation before installation 2,761 → 102 ms, held arrays 178.5 → 20.1 MB plus a 38.9 MB median in town. Light bake about a third faster with identical bytes, on by default. Fixed nearby detail expiring for a player standing still. Full suite 6,987/7,003, the same 16 failures as the control, changed-file lint, build, frozen walks and a software WebGL comparison. | Streaming is QA only: median room draws 23 → 58 before frustum culling. Native timing, uploads, teleport entry, pressure and a second town NOT RUN. |
| 2026-12-16 | P3.3 · control 0f1faea | [Dissolve between standard and detailed room](fixtures/handoff/review-2026-12-16.md) · Software WebGPU and WebGL: every pixel belongs to one of the two rooms (one exception in one WebGL frame), exact restoration, settled draws unchanged, six more than standard for 0.35 s. Full suite 6,991 of 7,007, the same 16 failures as the control. Changed-file lint, production build, frozen interior walks, nearby-detail and cell checks passed. | QA only. 0.6 MB more for the one detailed room. Native motion, antialiasing, first-visit compilation and timing NOT RUN. |
| 2026-12-16 | P4.1 · control 3e06e6b | [One bounce, four ways to store it](fixtures/bounce/review-2026-12-16.md) · 23 rooms against 1,536-ray gathers. Error of the total light: standard 11–12 %, 6 × 4 × 6 grid 6–7 %, patches 4–5 %, limit of vertex storage 4–5 %. No GPU cost, default bytes unchanged. Full suite 6,999 of 7,015, the same 16 failures as before this work. Lint on changed files, production build, frozen interior walks, nearby-detail and standard cell checks passed. | QA only and for stills: 0.28 s per room makes streamed cells late. Native view, exposure, calibrated reference and owner review NOT RUN. |
| 2026-12-16 | P4.1 · control 77d4ed3 | [Moods by area](fixtures/moods/review-2026-12-16.md) · Owner asked for configurable light that differs between areas. Rows for nine lore realms and seven building kinds in YAML, no GPU cost, standard bytes unchanged. Full suite 7,005 of 7,021, the same 16 failures as before this work. Changed-file lint, production build, frozen interior walks, bounce comparison and standard cell check passed. | Values are proposals. Native view and owner review per realm NOT RUN. Flames keep their colour. |
| 2026-12-16 | P4.2 · control 7518aee | [Approach comparisons](fixtures/approach/review-2026-12-16.md) · Standard cells first, one worker trace per selected building, regional flame colour and reversible shared ranges. Missing regional identity falls back safely. 511/511 focused tests, changed-file lint, build with chunk warnings, frozen walks and standard cell simulation passed. | Software WebGPU only. Check dark pews, fast entry, upload traffic and cancellation under item 58. |
| 2026-12-16 | P4.2–5 · control 41dc9be | [Transport and reuse](fixtures/transport/review-2026-12-16.md) · 515 focused tests, 134 catalog bakes, frozen walks, 23-room bounce comparison, lint and production build passed with build warnings. Six of six software revisits hit. | Cold tracing remains expensive. Live emitter response, small contacts, durable cache and native acceptance remain open. |
| 2026-12-16 | P4.2–5 · control 2aa47b0 | [Revisit evidence](fixtures/revisit/review-2026-12-16.md) · 519 focused tests, 134 lighting and 134 detailed catalog checks, 23-room ray comparison, frozen walks, lint and build passed with build warnings. Six of six worker restarts restored from disk. Fixed stray sparks, empty shared ranges and an oversized unlit warehouse. | Cold outliers, native GPU uploads, dynamic sun and visual sign-off remain open. |
| 2026-12-16 | P4.2, P4.5 · control 4180f8f | [Sunlight, cold rooms and storage](fixtures/sunlight/review-2026-12-16.md) · Sun-patch bounce scored against a traced, energy-balanced reference in 16 rooms and left out. Cold lighting 43.5 → 35.6 s for 161 rooms with identical bytes. Real IndexedDB survived kills, damage, two tabs, eviction and refusal. Full suite 7,015 of 7,031, the same 16 failures as before. | Device loss, native timing and owner review NOT RUN. Sun through an open door and paler materials not scored. |
| 2026-12-16 | P4.2 · control 9533c74 | [Enchanted sunlight by realm](fixtures/glow/review-2026-12-16.md) · Owner asked for the exaggerated patch glow as a distinction of magical areas. Three of nine realms, 182 of 453 towns. No draws, scene lights or baked data, other towns' shaders unchanged. Full suite 7,020 of 7,036, the same 16 failures as before. Changed-file lint and production build passed. | QA only with the moods. Values are proposals. Native look, exposure and GPU time NOT RUN. |
| 2026-12-16 | P4.2 · control a4b52b8 | [Contian glass keeps the day](fixtures/glow/review-2026-12-16.md#contia-after-dark) · Owner approved the Contian glow in stills and asked for it after dark. A faint afterglow from both panes at night, one YAML row. The Elenorian and Umbra'kor glows are withdrawn: one is elven, the other underground. Full suite 7,021 of 7,037, the same 16 failures as before. Changed-file lint and production build passed. | QA only with the moods. Native look, night exposure and GPU time NOT RUN. |
| 2026-12-16 | P4.2–4 · control 0691df6 | [Cold generation, small contacts and moving sunlight](fixtures/return/review-2026-12-16.md) · 534 focused tests, 21 simulated walks, both 134-room catalog modes, lint and build passed with chunk warnings. Lower p95 in both lighting runs, variable maxima. QA only. |
| 2026-12-17 | P4.3–4 · control 73153a8 | [Partition visibility and wall contacts](fixtures/walls/review-2026-12-17.md) · 556 focused tests, 21 simulated walks, 536 catalog updates with procedural and scanned props, lint and build passed with chunk warnings. Fitted shop shelving and matched software views. |
| 2026-12-17 | P4.4 and P5.1 prototype · control 59ea64e | [Geometry contacts and reflected windows](fixtures/geometry-response/review-2026-12-17.md) · 560 tests, 21 walks, 536 catalog cases, changed-file lint and build passed with chunk warnings. Native review pending. |
| 2026-12-17 | P3 and P5.2 · control 85aa2db | [Indoor visibility and window shafts](fixtures/indoor/review-2026-12-17.md) · 563 focused and 40 outdoor regression tests, 21 simulated walks, lint and build with chunk warnings. Identical culling-only JPEGs in three isolated views. Full-world GPU savings unverified. |
| 2026-12-17 | P3 and P5.1–4 · integrated over ce7e7a5 | [Room colour, dust, exposure and land updates](fixtures/indoor/air-2026-12-17.md) · 14 focused checks and three isolated WebGPU views on the da4e65d prototype. Four logic checks repeated with stand-ins after integrating. Merged build, full suite and native review pending. |
| 2026-12-17 | P3 visibility · control 4fefa27 | [Vista and regional proxy recovery, floor coverage](fixtures/indoor/proxies-2026-12-17.md) · 673 tests, 21 simulated walks, 134 detailed scanned updates, lint and production build passed. Zero remaining misses in the sampled shell test. Native exit timing and WebGPU captures pending. |

For every subsequent review append a dated row and, when needed, a linked evidence report. Record baseline and candidate SHAs, asset and config hashes, commands, captures, adapter and settings, CPU/GPU/memory results, regressions, rollback, reviewer, owner decision and next task. Mark each gate PASS, FAIL, BLOCKED or NOT RUN. Never infer a visual or hardware pass from unit tests.

## Starting point and investment priorities

The default path is [SettlementSite](../../../src/editor/world/settlements/view/SettlementSite.js) → [SettlementInteriorGeometry](../../../src/editor/world/settlements/view/SettlementInteriorGeometry.js) → [interior builders and shaders](../../../src/editor/world/settlements/view/interior/). The optional [kit towns](../../../src/editor/towns/TownRuntime.js) have a separate renderer. Test both. Paths in the tasks below are relative to the interior directory unless linked elsewhere.

| Priority for visual return | Change | Expected incremental runtime cost |
| --- | --- | --- |
| Highest | Directional normals, roughness and material-specific highlights | Low to moderate shader cost |
| Highest | Edge bevels, joined furniture, believable silhouettes | Low if restricted to visible edges and nearby rooms |
| Highest | Baked colour bounce and precise contact shading | Low sampling cost, preparation and storage must be measured |
| Highest | Deterministic room composition and motivated wear | Mostly generation time |
| Next | Interior textures, cloth, reflection environments, window shafts | Texture residency, shading and overdraw depend on coverage |
| Selective | Dust, hero assets and animated details | Apply only where the effect reads in motion |
| Research | Full real-time global illumination | Defer unless cheaper approaches miss a documented visual requirement |

### Reproducible baseline

Granite-slate variant 0, fixed yaw, 20 coordinate samples per building type. Geometry is one room at the origin, including its doorway, with the procedural prop fallback. Batch counts are generated groups, not measured GPU draws.

| Building | Distinct placement signatures / 20 | Vertices | Triangles | Groups |
| --- | ---: | ---: | ---: | ---: |
| Tavern | 1 | 14,401 | 6,985 | 13 |
| House | 18 | 14,275 | 6,933 | 13 |
| Shop | 17 | 17,680 | 8,724 | 10 |
| Chapel | 1 | 12,114 | 6,042 | 11 |

The signature includes ordered object types, positions, longitudinal extents and facing. Moving a cup can change the count. P6 adds a second measure for major furniture and circulation. Repeat the geometry comparison with the scanned pack before budgeting production rooms.

| Tavern furniture | Triangles |
| --- | ---: |
| Hearth | 1,102 |
| Four casks | 816 |
| Cooking pot | 322 |
| Two tables | 152 |
| Three benches | 120 |
| Counter | 50 |

The casks alone use more than twice the triangles of the tables, benches and counter together. Prioritize silhouettes and contact edges in the foreground. Test a **10,000–18,000 triangle** nearby tavern as an experiment after P3. A cheaper result with equal quality wins. Keep the original cost for distant rooms.

<details>
<summary>Reproduce the CPU survey from the repository root with installed dependencies</summary>

```bash
node --input-type=module <<'JS'
import { buildingDoor } from './src/editor/world/settlements/SettlementBuildingCatalog.js';
import { houseShell, settlementInteriorArrays } from './src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { planRoom } from './src/editor/world/settlements/view/interior/RoomPlan.js';
import { InteriorBuilder } from './src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { drawPiece } from './src/editor/world/settlements/view/interior/RoomFurnitureMesh.js';

const triangles = groups => groups.reduce((n, g) => n + g.indices.length / 3, 0);
for (const kind of ['tavern', 'house', 'shop', 'chapel']) {
  const door = buildingDoor('granite-slate', kind, 0);
  const building = { kind, variant: 0, x: 0, z: 0, pad: 0, yaw: 0, door };
  const shell = houseShell(building);
  const plans = Array.from({ length: 20 }, (_, i) =>
    planRoom({ ...building, x: 19 * i, z: 13 * i }, shell, Math.min((door.ceiling ?? 2.7) - 0.11, 2.7)));
  const layouts = plans.map(({ pieces }) => JSON.stringify(
    pieces.map(p => [p.type, p.x, p.z, p.z0, p.z1, p.facing])));
  const groups = settlementInteriorArrays({ buildings: [building] });
  const vertices = groups.reduce((n, g) => n + g.positions.length / 3, 0);
  console.log(kind, new Set(layouts).size, vertices, triangles(groups), groups.length);
  if (kind !== 'tavern') continue;
  const byType = {};
  for (const piece of planRoom(building, shell, 2.59).pieces) {
    const builder = new InteriorBuilder();
    builder.enter(building);
    drawPiece(builder, piece, 0.05, 2.59, null);
    byType[piece.type] = (byType[piece.type] ?? 0) + triangles(builder.arrays());
  }
  console.log(byType);
}
JS
```

Focused regression check in Bash

```bash
node --test test/{hearth-fire,interior-*,plank-floor,room-*,settlement-interior-*,world-lighting-response}.test.js
```

</details>

## P0 · Freeze the control

- [x] **P0.1** Record source revision, existing images, geometry counts and repeatability. Keep the pre-upgrade results above unchanged.
- [x] **P0.2** [Marlne controls](fixtures/README.md) · Pick a reproducible Azgaar burg, tavern, chapel and house. Save map hash, canonical IDs, seed, floor height, yaw, eye height, camera transforms, FOV, pack versions, material set, renderer and exact sky/exposure settings. Record procedural and scanned variants separately.
- [x] **P0.3** [Fixture and evidence](fixtures/tavern-2026-12-15.md) · Build the flagship fixture with a street-facing entrance, adjoining dark store, hearth, reflective metal, cloth, coloured matte swatches and a small wet surface. The original control uses street and sky cards behind masonry. Provide a real opening or an equivalent verified view through the shell before judging exterior continuity. Preserve canonical movement and collision.
- [ ] **P0.4** Capture the [matched reference and native baseline](acceptance-2026-12-15.md) after the GPU queue is approved. Record corner, doorway, reverse view, tabletop, hearth and walk-through. Match a Cycles reference to the same geometry, camera and light state. Identify defects by crop.
  - [x] **P0.4a** Export the generated scene, test the camera transform and inspect [six paired CPU Cycles and software WebGPU previews](fixtures/cycles/comparison-2026-12-15.md).
  - [x] **P0.4b preflight** Check the configured HDR, compare clipping planes and validate [four routes at three simulation rates](fixtures/walk-2026-12-15.md).
  - [x] **P0.4b material study** Compare an [open brass cup and a wet threshold](fixtures/surfaces/README.md) with the frozen room. Keep both versions available.
  - [x] **P0.4b construction study** Compare [joined boards and supported furniture](fixtures/joinery/README.md) against the surface study in daylight, moonrise and neutral grey. Preserve the control and the movement route.
  - [x] **P0.4b procedural study** Compare the [shared frame and regional finish rules](fixtures/construction/review-2026-12-16.md) across ordinary buildings and an isolated two-room fixture. Verify generated variants and record per-room CPU and array costs.
  - [ ] **P0.4b** Capture calibrated high-sample references, native stills and the full movement baseline. Keep the [acceptance gates](acceptance-2026-12-15.md) unchanged.

**Exit** — Another developer can reproduce the scene, camera route, counts, quality scores and baseline timings. Missing assets or an isolated room-only render leave the corresponding gates open.

## P1 · Replace box silhouettes with believable construction

The [Marlne construction study](fixtures/joinery/README.md) prototypes part of P1.1–P1.3. It tests a shared board profile and two supported pieces in one review room. The [procedural construction study](fixtures/construction/review-2026-12-16.md) extends P1.1–P1.4 to normal generated buildings behind a QA switch. The two-room plan and cameras remain fixtures. Shared construction uses shell and room data. Shelves, cloth, end grain, object-family timings and P1 review remain open.

- [ ] **P1.1** Extend `InteriorBuilder.js` with reusable profiled edge and board primitives. Reuse `ChippedStone.js` and `PlankFloor.js`. Split out `BevelledTimber.js`, `WeatheredPlank.js`, `HandCutStone.js`, `ForgedMetal.js` or `SoftFurniture.js` only when a distinct recipe warrants it. Continue emitting into existing indexed material batches.
- [ ] **P1.2** Start with a single bevel segment and face-weighted normals. Clamp radius against the shortest incident edge. Preserve hard face boundaries, UV scale, mirrored winding and clean end caps. Skip hidden edges. Test split batches, negative coordinates and grazing sunlight.
- [ ] **P1.3** In `RoomFurnitureMesh.js`, build tables from joined boards with pegs, end grain, braces and a worn lip. Give benches supported seats, door planks hinges and straps, and counters recessed joints. Keep load-bearing connections aligned. Add underside detail only where a player can see it.
- [ ] **P1.4** In `SettlementInteriorGeometry.js`, vary whole-member bow, taper, twist and tool marks with a stable component seed. Anchor beam ends and post feet. Recess plaster beside timber, stagger stone faces, deepen mortar and expose plausible roof joints. Let cloth drape and rugs curl at selected corners. Keep walking surfaces, headroom and portal bounds invariant.

Proposed starting ranges in millimetres. Validate at gameplay resolution before assigning defaults.

| Edge | Radius | Edge | Radius |
| --- | ---: | --- | ---: |
| Tabletop | 4–9 | Bench | 5–12 |
| Structural timber | 8–22 | Door frame | 5–14 |
| Stone | 10–35 | Metal fittings | 1–3 |
| Shelf | 3–6 | Fine cuts and scratches | Normal or roughness map |

**Exit** — A neutral grey material pass reveals plausible joinery and highlights. No broken joints, visible repetition of identical chips, warped supports, invalid normals or new collision failures. Log triangles and generation time by object family.

## P2 · Recover the material information already available

`InteriorMeshes.js` currently uses `MeshBasicNodeMaterial` for the room. Its relief term samples normal blue and packed AO red. The scanned pack in `RoomProps.js` exposes an albedo atlas. A new light alone cannot give those surfaces directional highlights.

- [ ] **P2.1** Create one shared TSL surface evaluator for lit room roles. Decode albedo as sRGB and normal/ARM as linear data. Verify channels against the actual recipes. Build an orthonormal tangent frame from UV and position derivatives or authored tangents. Check mirrored UVs, handedness and degenerate UV fallback.
- [ ] **P2.2** Split diffuse fill, directional opening light, fire and specular terms in `OpeningLight.js` and `InteriorMeshes.js`. Reuse `WindowProjection.js` for aperture visibility. Separate the existing cosine term before applying a BRDF to avoid counting it twice. Compare one dominant local direction per receiver against the current RGB fire bake. Preserve a diffuse fallback where no direction is reliable.
- [ ] **P2.3** Evaluate filtered GGX highlights, Fresnel and energy-conserving diffuse response for direct sources. Apply roughness floors and normal variance filtering to prevent sparkle. Keep AO on indirect light and local contacts. Current occlusion is multiplied into vertex tint, so separate or replace that term before adding another AO contribution.
- [ ] **P2.4** Add close-range processing in [settlement surface recipes](../../../src/editor/world/settlements/surfaces/SettlementDressing.js) and [the texture loader](../../../src/editor/world/settlements/surfaces/SettlementSurfaceLibrary.js). Retain the exterior palette. Compare less-filtered interior normals and roughness against the existing 1K, seven-pixel median treatment. Align grain to construction, match metres per tile and pad atlas mips.
- [ ] **P2.5** Extend [the Blender pack builder](../../../tools/blender/interior_props/build_interior_props.py) and `RoomProps.js` with matching normal and ARM atlases. Validate UV correspondence, mesh scale, provenance, licences, atlas bleed and missing-map fallbacks. Keep shared ownership and procedural fallbacks. Test with the pack present, missing and corrupt.

| Material | What should change as the viewer moves |
| --- | --- |
| Old oak and structural timber | Dry cross-grain relief, worn edges and softer highlights where hands touch |
| Waxed tabletops | Broad reflections interrupted by scratches and joins |
| Limestone, damp stone and plaster | Chalky pores, localized wet sheen and gentle trowel relief |
| Iron and copper | Worn metallic edges, blackening, coloured reflection and localized oxidation |
| Ceramic | Glazed highlights over a rougher unglazed foot |
| Leather and wool | Broad creased highlights and restrained grazing fibre sheen |

**Exit** — Moving a lamp or camera changes the highlights correctly. Metal, wood and cloth remain distinguishable in greyscale. No seams, duplicate irradiance or global exterior material changes. Compare shader compilation, texture bytes and GPU time before enabling more rooms.

## P3 · Spend detail only where it can be seen

The existing `InteriorBatchStore.js` groups rooms by material and 256 m cell. `SettlementSite.cullInteriors` checks batch bounds. Turning a whole batch off for one room can remove neighbouring rooms. Drawing an upgraded room on top of it can cause flicker and double shading.

- [x] **P3.1** Compare a room-to-index-range table with a small independently batched doorway neighbourhood. Measure extra draws, index updates and culling time. Preserve shared material and texture ownership. Exclude exactly the replaced geometry at publication.
  - [x] Compare [shared ranges and independent batches](fixtures/residency/review-2026-12-16.md). Keep the standard room through worker completion and draw preparation. Test range restoration including page splits and zero-copy tail removal.
- [x] **P3 indoor study** Suppress outdoor draws and auxiliary passes only with a published room, safe camera clearance and the doorway outside the padded frustum. Restore on turn, approach and render failure.
- [ ] **P3.2** Predict entry using camera direction, walker velocity, portal proximity and visibility from the street. Use separate enter/leave thresholds. Keep the occupied room, visible adjacent spaces and necessary shadow and reflection contributors. Avoid one GPU light, material or draw per object.
- [ ] **P3.3** Schedule decoding, mesh generation, uploads and warmup with [existing draw preparation](../../../src/render/preparation/) and `SettlementSite.js`. Keep the old collidable room ready until candidate resources and pipelines are complete. Publish atomically. Use a generation token and renderer epoch to reject stale results.
- [ ] **P3.4** Release evicted geometry, textures and probe references exactly once. Exercise rapid reversal, rebase, teleport, late worker completion, memory pressure and device loss. Record peak overlap of control and candidate assets.

The optional nearby mode covers the first P3.2–P3.4 prototype. The next checks are actual street visibility, pressure and re-entry with the full render pipeline. Judge the [dissolve](fixtures/handoff/review-2026-12-16.md) in motion and measure the worker's scan copy. The standard settlement bake dominated initial CPU time; [building rooms by cell](fixtures/cells/review-2026-12-16.md) moves it to a worker on approach, pending native acceptance.

| Feature | Distant | Approaching or visible through a door | Occupied |
| --- | --- | --- | --- |
| Geometry and décor | Simplified shell and essential silhouettes | Standard furnishings, high detail preparing | Selected detailed meshes and dressing |
| Materials and indirect light | Existing inexpensive treatment | Hybrid response and baked fill | Directional response and local bounce |
| Reflection and contact | Shared environment, basic grounding | Shared environment, baked contact | Local environment and refined contact |
| Atmosphere | Off | Limited to visible openings | Budgeted local effects |

**Exit** — No duplicate rooms, holes, late material changes, blocked exits, first-visible compilation stalls or retained resources after eviction. Pass cold and warm routes before increasing the default triangle budget.

## P4 · Bake indirect light and ground objects

- [x] **P4.1** Compare the existing vertex bake, directional vertex coefficients and a room-local 6 × 4 × 6 grid (144 sample points). Begin with one diffuse bounce. Choose the simplest approach that improves matched reference crops within budget. Keep direct window patterns separate.
  - [x] [Comparison and decision](fixtures/bounce/review-2026-12-16.md). Scored against a traced reference on the CPU. Matched Cycles crops wait for P0.4b.
  - [x] [Moods by realm and building kind](fixtures/moods/review-2026-12-16.md), at the owner's request.
- [ ] **P4.2** Refine the approached room and separate its light sources.
  - [x] Independently adjust the selected room’s candle and hearth classes including bounce, flame cards, ember glow and sparks without retracing.
  - [x] Independent daylight, hearth and candle bounce gains in the mood YAML. Warm contributions combine after tracing.
  - [x] [Single-room scheduling and fade](fixtures/approach/review-2026-12-16.md). Reuse P3 selection and timing for fire, sky and flame tint. Keep whole-cell tracing for stills.
  - [x] Sky by opening, hearth and candles are separate. [Sun directions measured and rejected](fixtures/sunlight/review-2026-12-16.md): the light a sunny patch sends back is 2.6 % of sunlit daylight, and 20 baked suns recover little of it. Sunlight keeps following the opening weights and the live sun. Native look remains under item 58.
  - [x] [Optional moving sun return](fixtures/return/review-2026-12-16.md) follows the beam using existing vertex inputs. Keep off pending judgement of cost and visible benefit.
  - [x] [Enchanted sunlight](fixtures/glow/review-2026-12-16.md) in Contia, by day and after dark, at the owner's request. An art effect with one YAML row per realm.
- [ ] **P4.3** Reject samples through solid walls and across unrelated rooms. Compare visibility-weighted interpolation and per-room boundaries. Include a closed dark store and an open doorway. Limit high-frequency fire flicker in bounced light.
  - [x] Both partition axes with open and closed passages, including direct projection beyond diffuse range and the standard builder.
  - [x] Trace through the actual partition openings, reject hidden corners and check patch visibility. Open and closed divider regression passed.
- [x] **P4.2 and P4.4 study** [Recess the floor seal and measure room bakes](fixtures/seams/review-2026-12-19.md) at `c8eee07`. The standard and fitted tavern passed the 16-view software coverage test. Schema 11. The peak update remains 2,044,258 bytes. Worst-case generation remains open.
- [x] **P4.2, P4.4 and P2 study** [Per-wick firelight, floor seams and grazing reflections](fixtures/emitters/review-2026-12-18.md) at `e9c0b32`. Schema 10. Peak detailed update 2,044,258 bytes. Keep opt-in while the slowest bakes and native visual review remain open.
- [ ] **P4.2 timing** Both first bakes improved against `6ca9ea8` for the granite house and low-roof shop. Profile the 507 ms uncached shop repeat, separating compilation, tree construction, tracing and allocation. Measure production worker startup and repeat the timing comparison without lowering ray counts.
- [x] **P4.4, P4.2 and P2 study** [Worktops, ray traversal, vessel finishes and fire phase](fixtures/worktops/README.md). Schema 9. Two scanned detail runs at 187 ms median, 296 and 330 ms p95. Worst cases increased. Keep opt-in pending native review.
- [x] **P4.4 study** [Fit shelf wares and stacked bowls to measured surfaces](fixtures/scan-support/README.md) with local receiver samples and closed vessel profiles. Streamed QA with prop pack only. Schema 8. Peak detailed update 2,029,700 bytes across 134 rooms. Review generation tails and the extra shelf batch before rollout.
- [x] **P4.4 and P2 study** [Separate bearing planes and normal response](fixtures/bearings/README.md) for nearby QA. Scanned detail peak 2,030,404 bytes. Schema 7. Native review pending.
- [x] **P4.4 study** Measure actual bearing edges and short two-sided occlusion in detailed rooms. Reduce weak fire flicker in streamed bounce QA.
- [ ] **P4.4** Extend `RoomOcclusion.js` and `RoomShadow.js` with visual contact proxies independent of gameplay solids. Use foot-sized shapes for table legs, a base ring for barrels, narrow contact under cups and plates, and localized shading at shelf, beam, mortar and rug joins. Split receiver faces only where vertex spacing misses the gradient. Compare small shared masks on broad surfaces.
  - [x] [Plaster, frame and shelving](fixtures/walls/review-2026-12-17.md) with shelf gaps, fitted low runs under windows and scanned catalog validation.
  - [x] [Small contacts](fixtures/return/review-2026-12-16.md#small-contacts) from model bases on supported floor planks and joined tops, shared vertices and bounded darkening.
  - [x] Finer receiver grid at joined tabletops and floor planks touching furniture footprints in nearby detail. Check finer-than-grid props at arm’s length.
  - [x] Reuse short hits from actual mesh geometry for local contact. Check receiver spacing before adding extra geometry.
- [ ] **P4.5** Cache portable bake data by map and building identity, layout and geometry digest, relevant material reflectance, emitter and aperture layout, bake schema and quality. Exclude instantaneous clock values and floating-origin offsets. Test cold/warm parity, edits, corrupt entries, quota limits, cancellation and eviction. Rebuild GPU resources after device loss.
  - [x] IndexedDB records for both modes with schema, input and prop digests, corruption fallback and a storage budget. [Killed workers, two tabs, damage, a small budget and a full disk](fixtures/sunlight/review-2026-12-16.md) passed in headless Chromium. Repeat device loss on hardware.
  - [x] Bounded worker-local cache of transferable bake results. Tested input edits, detached transfers, eviction and prop replacement.

**Exit** — A lit hearth warms the floor and nearby undersides. The closed store stays dark. Shadowed furniture remains readable, cups sit on the table and thin walls block unrelated sources. Pass the energy, leakage and cost checks in [acceptance](acceptance-2026-12-15.md).

## P5 · Match reflections and atmosphere to the room

- [x] **P5.1 study** Reflect visible side panes using the live sky, viewing angle and surface roughness in streamed bounce QA.
- [ ] **P5.1** Start with shared prefiltered environments for taverns, chapels, noble residences, forges, timber dwellings, stone rooms and underground halls. Select by room and tint to actual illumination. Sample by roughness, blend near openings and suppress outdoor sky in closed rooms. Compare a local baked probe only for important locations. Avoid per-frame cubemap captures.
- [x] **P5.2 study** Clip shafts analytically against the eye segment, glazing bars and pane visibility in nearby sunlight QA. Check motion, occluders and outdoor pass handoff on hardware.
- [ ] **P5.2** Prototype an inexpensive shaft volume clipped to the opening, receiver depth and room bounds. Share direction, visibility and cloud attenuation with `WindowProjection.js`. Fade it at grazing angles and occluders. Reuse an existing depth source where available. Do not introduce a whole-scene copy solely for shafts.
- [x] **P5.3 study** Clip drifting dust to the shaft and receiving surface, including cloth. One layer only.
- [ ] **P5.3** Limit dust to lit volumes and use shared particle budgets. Differentiate kitchen smoke, clean chapel air and a busy tavern. Test shafts without dust and dust without shafts. Reject particles visible through walls, excessive bloom and flat fog.
- [x] **P5.4 study** Blend camera exposure in stops using clearance, retaining the sky scale and both tone mapping paths. Native exit review pending.
- [ ] **P5.4** Compare fixed exposure before evaluating adaptation. Retain the outdoor clock, sky colour and exposure owner. Test walking into sunlight, facing a dark wall, turning back and extinguishing the hearth.

**Exit** — A metal mug reflects the room. Glazed ceramic, cloth and damp stone stay distinct. Shafts start at the pane and end at geometry. No reflection jump, pulsing exposure or visible particle boundary during traversal.

## P6 · Give each room a purpose and history

The opt-in [finish rules](../../../config/interior-construction.yaml) use canonical location, climate, terrain height, cultural tradition, size and upkeep. The same building repeats across reloads. Changing visual settings leaves the room plan and solids alone. This is finish and structural variation only. Functional layout diversity remains open.

- [ ] **P6.1** In `RoomPlan.js`, derive persistent sub-seeds from world identity, stable settlement/building IDs and component role. Use available culture, trade, wealth and occupation data with documented deterministic defaults. Separate layout, finish and clutter streams so adding a mug never moves a door or bed.
- [ ] **P6.2** Author alternative functional layouts. For a tavern test a hearth-centred common room, side counter with a service aisle and communal long table. For a chapel preserve ritual orientation while varying seating banks, side shrines and aisle structure. Score doorway views, focal hierarchy, daylight use, circulation and empty space.
- [ ] **P6.3** Validate placement as groups. Reserve the entrance, door swing, routes to work surfaces and return path before placing loose items. Require supporting surfaces, stable heights, sane overhang and non-intersection. Share the resolved solids with `roomSolids` and collision. Reject invalid candidates deterministically and retain a tested fallback.
- [ ] **P6.4** Tie wear to use. Polish paths and handles, darken hearth stone with soot, concentrate dampness at the threshold after rain and put repairs at plausible breaks. Vary completeness of a meal, the position of a chair, stacked deliveries, folded cloth, merchant ledger and firewood as activity groups.
- [ ] **P6.5** Compare the 20-building series below and review side-by-side doorway views. Record rejected layouts and fallback frequency. Repeat with a second cultural style and a narrower shell.

| Tavern identity | Construction and furniture | Light and objects |
| --- | --- | --- |
| Roadside inn | Patched plaster, worn floor, mismatched repaired benches | Hearth, sparse candles, clay bowl and a half-finished meal |
| Merchant tavern | Maintained boards, substantial counter and clear service route | Lanterns, glazed ceramics, ledger and deliveries |
| Noble establishment | Joined and carved timber, rugs, textiles and polished edges | Chandelier, sconces, fine metal and glass, cleaner air |

### Asset production split

| Generate or assemble in the engine | Author once and reuse |
| --- | --- |
| Beams, planks, plaster, wall courses and structural joints | Trim sheets, carvings, hinges and fasteners |
| Parametric tables, fitted counters, shelves and modular casks | Chair families, selected barrels, food, bottles, ceramics and chandeliers |
| Deterministic placement, tint, wear, support and contact masks | Pre-draped curtains, blankets, rugs, statues and distinctive trophies |

Use original or documented compatible assets. Record licence and source per pack. Reuse atlases and batch or instance compatible pieces. Avoid a new asset download at startup for a room the player may never visit.

**Exit** — A reviewer can distinguish activities and room identities without labels. Meaningful layouts vary while replaying the same seed reproduces the same geometry, wear and collision.

## P7 · Roll out in controlled steps

- [ ] **P7.1** Review the flagship tavern against the matched reference at gameplay distance and during traversal. Record the owner decision in the log.
- [ ] **P7.2** Validate chapel, house, shop, forge and noble residence. Then test a second cultural or racial architecture, underground halls and cave thresholds. Preserve the 13 canonical Azgaar biomes and local material palettes.
- [ ] **P7.3** Test procedural settlements and the optional kit-town route independently. Check WebGPU and WebGL fallback, low and high tiers, offline assets, long travel, edits, save/reload and eviction. Check nearby terrain, vegetation, water reflections and shadow casters.
- [ ] **P7.4** Record accepted settings, performance evidence, known limitations and rollback instructions. Promote only tiers with evidence. Keep a working fallback for unsupported hardware.

## Configuration and rollback

Use [settlement-visual-quality.yaml](../../../config/settlement-visual-quality.yaml) and [SettlementVisualQualityConfig.js](../../../src/config/SettlementVisualQualityConfig.js). Preserve the current `lighting.roomSkyGain`, `roomSunGain`, `roomWindowGain`, `roomNightGain`, `roomNightBounce` and `lampFadeSeconds` controls.

Proposed keys below are a design example. Add them with the relevant implementations, defaults, range and unit validation, profile hashing and tests. Do not copy unimplemented keys into production YAML.

```yaml
interiors:
  craftsmanship:
    enabled: false
    tabletopBevelMm: [4, 9]
    beamBevelMm: [8, 22]
  directionalMaterials: false
  nearRoomDetail: false
  indirect:
    enabled: false
    probeGrid: [6, 4, 6]
  contactDetail: false
  localReflections: false
  windowShafts: false
  dust: false
  layoutVersion: 1
```

Keep tuning values in YAML and shader structure in code. Reject reversed ranges, non-finite gains, unsupported tiers and excessive grid allocations. Keep shading toggles independent of persistent layout version. Disabling a visual feature must restore the control and release its resources. Preserve the saved layout and collision when reverting rendering. Version layout changes separately and test old saves before any migration.

## Cost envelope and release decision

These are proposed incremental GPU allocations for the same occupied-room view at 2560 × 1440 on the RTX 4080. No row is a measured saving or guarantee.

| Component | Working allocation |
| --- | ---: |
| Materials | 0.65 ms |
| Baked indirect sampling | 0.35 ms |
| Additional geometry | 0.25 ms |
| Contact shading | 0.15 ms |
| Reflections | 0.30 ms |
| Shafts and dust | 0.30 ms |
| **Combined target** | **2.00 ms** |

Measure the combined candidate directly. The individual allocations guide trade-offs. Use the tighter limit when the baseline has less spare frame time. The 60 FPS floor, entry stability, exterior checks and [acceptance protocol](acceptance-2026-12-15.md) still apply. If the combined candidate misses, isolate the expensive term, reduce visible coverage or residency first, and compare again. Do not conceal a regression by changing resolution, exposure or the camera route.
