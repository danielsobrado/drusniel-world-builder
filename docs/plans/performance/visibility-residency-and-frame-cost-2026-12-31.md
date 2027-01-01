# Where to save whole frames in World Builder

Proposal for review, 31 December 2026. Code reviewed at [0b8950e](https://github.com/danielsobrado/drusniel-world-builder/tree/0b8950e36a8c4983f0f40c022c75bac8815f8189).
No engine change or new native result accompanies this plan. It extends the [performance plan](performance-plan-2026-12-25.md).
Keep one renderer, one weather and lighting system, both visual finishes and existing fallbacks.

## Decision

Start with a narrow town experiment. Measure **what must be drawn**, **what must stay ready** and **what can wait** independently.
A wall may hide a whole street while that street still casts shadows. A building visible around the next bend may need
to start loading now. Treating those as one decision can make a faster screenshot and a slower walk.

| Priority | Experiment | Evidence and first decision |
|---|---|---|
| 1 | Skip hidden street groups in the colour pass | Two stationary Hatleham views saved 9.7 and 8.2 ms GPU in a prototype that also removed some shadow work. Find out what survives on a walk with correct shadows. |
| 2 | Schedule town assets by time to first use and separate the two mesh tiers | Item 89 saw 34.0–34.2 s of settling after a 10 s approach in two Hatleham runs. Establish which dependency actually blocked display. |
| 3 | Reuse draw lists and unchanged instance ranges along the coast | Item 83 measured about 7 of 11.4 ms CPU issuing draws. GPU p50 improved from 8.2 to 6.1 ms while moving FPS fell from 84 to about 73. |
| 4 | Give grass a guaranteed recovery path and reuse stable placement data | Item 77 and the [defect list](../../status.md#known-defects) flag missing blades after repeated cuts. Preserve coverage before trading it for speed. |
| 5 | Restore the surface in stages during indoor play | Item 59 saw 36–120 s to exit after reloading underground. Full background loading reduced that to about 5 s but caused stutter. |

These are historical observations on different routes and machines. Do not add savings across rows.
See [queue items 59, 66, 77, 83, 89, 92 and 93](../../queue/long-run-queue-2027-01-01.md) and the
[town cost report](../../reports/settlements/settlement-mesh-and-surface-cost-2026-12-30.md).
At 60 FPS a frame has 16.67 ms. The earlier moving-town GPU median of 20.4 ms needs about 3.74 ms back just to reach that budget.
CPU submission and GPU work can overlap. Use presented frames to decide the winner.

## 1. Street visibility with separate shadow coverage

[SettlementView.inView](../../../src/editor/world/settlements/view/SettlementView.js) tests a padded sphere.
[SettlementSelection](../../../src/editor/world/settlements/view/SettlementSelection.js) uses that result for coverage and live rows.
[SettlementDrawGroups](../../../src/editor/world/settlements/view/SettlementDrawGroups.js) already groups compatible materials.
Keep that ownership. Do not introduce another scene traversal per render pass.

1. **Count first.** Collect counts per site and pass, including potential blockers, hidden candidates, shadow-only casters,
   accepted rows, actual indirect draws, covered buildings and CPU time. Record the same route with the detector reporting only.
   A sub-50 ms prototype for one view is too expensive to repeat in a frame.
2. **Derive blockers once.** Use solid wall spans from actual generated designs, inset from their boundaries.
   Exclude windows, open doors, archways, gates, foliage, cutaways, missing meshes, fading buildings and edited or uncertain geometry.
   Intersect blockers across displayed LODs. Transform once per placement revision into site coordinates.
   Use conservative outer bounds for targets, including trim, roof overhangs and animated extents.
3. **Test groups first.** Reuse district membership. Subdivide only oversized districts into street blocks.
   Project a short list of nearby opaque spans front to back into coarse screen tiles. A tile is covered only when a single
   solid span covers its entire area. Keep the nearest conservative far depth of such a blocker. Reject a target only when
   every touched tile is covered strictly in front of its nearest depth. Skip near-plane crossings, self-occlusion and uncertain bounds.
   First suppress props behind complete walls. Enable buildings separately.
4. **Keep moving safely.** For reuse, erode blocker coverage and expand target coverage by conservative projected motion
   over the allowed pose interval. Until that bound is proved, use current-pose results only. Never continue hiding with an expired
   mask. Apply suppression to an already available draw list so invalidation can restore it immediately. On a cut, FOV change,
   rebase, door change, edit, residency change or exhausted CPU budget, draw the ordinary list.
5. **Split passes.** Keep the original shadow, reflection and depth requirements. Where a single submission still feeds
   several passes, retain the union until separate indirect ranges are supported. Exclude only proven hidden targets from
   visible coverage checks. Never let an occluded or absent blocker certify itself as ready.
6. **Then optimise shadows.** Test cheaper stable opaque caster meshes for distant roofs and walls. Retain detailed near
   silhouettes and openings. Test at low sun, in rain and while opening doors. Shadow savings overlap the original occlusion trial.

Proposed first gate on the same hardware and resolution as the baseline: at least 2 ms less moving-town GPU p50,
at most 0.5 ms extra CPU p95 for selection, improved presented frame time and no missing or late geometry.
Treat any incorrect rejection as a blocker. Use a debug object-ID comparison against the full list on a deterministic replay.
Check both directions through alleys, rooftop views, gates, long shadows, teleport and construction edits.

## 2. Start the right work earlier and leave the rest resident only when useful

The pool request in SettlementSelection depends on distance and prior visibility even when the frustum test fails.
[SettlementMeshWorkerClient](../../../src/editor/world/settlements/view/SettlementMeshWorkerClient.js) requests near and far together.
[houses.js](../../../src/labs/houses.js) can already generate a subset. Full street geometry therefore competes with the
first visible middle-distance shell. This is a hypothesis about arrival stalls, not a measured attribution.

- Trace a stable placement ID from request through queue, cache, generation, texture readiness, GPU upload,
  pipeline readiness, publication and first visible frame. Record what the player was waiting for each frame.
  Separate the first playable view, complete street detail and total background settling. Count cancellations and unused bytes.
- **Experiment A** keeps the current meshes. Assign a deadline from distance to the next LOD boundary, approach velocity,
  camera turn envelope and measured p95 readiness by asset class. Prioritise the smallest remaining margin.
  Give entrances, current collisions and missing visible rows precedence. Age background jobs. Never cancel a pooled
  request while another site depends on it. Keep a ready ring around corners and behind the camera.
- **Experiment B** changes the cache unit only if the trace shows a geometry bottleneck. Persist each tier under its
  semantic recipe, generator version, opening layout and tier. Batch misses that want both tiers. Keep the near-first
  path for a spawn in the street. Attach a late near tier atomically without replacing the ready middle mesh.
  Preserve identical door positions and collision. Do not draw duplicate surfaces while switching.
- **Experiment C** shares immutable geometry across regional material variants. Split the geometry key from the dressed
  material key only where geometry, UVs, attributes and baked AO match. Reference-count active users and pending uploads.
  Keep a byte-limited warm set for recently visited sites. Respect buffers owned by draw groups and release after the last GPU use.
  Count decoded CPU arrays, resident GPU bytes, upload staging and retained memory after leaving separately.
  Skip a global town pack until reuse and time saved justify the storage.
- **If pipeline or upload waits dominate**, skip B and first fix admission. [StreamedDrawPreparation](../../../src/render/preparation/StreamedDrawPreparation.js)
  uses a single recent per-mesh cost in its slack test. Keep the existing [publication scheduler](../../../src/editor/performance/StreamingPublicationScheduler.js).
  Learn separate estimates for known draws, first pipeline use and upload-size bands. Charge CPU submission, in-flight
  work and bytes independently. Reset after a device change. Reserve progress for the oldest visible dependency.

Measure Hatleham, Goriedbad and a held-out town. Run cold, return, A–B–A travel, and a fast reversal before the first town settles.
Proposed gate: 20% less p95 time to the first complete visible street, no worse first playable frame or traversal p95,
no extra visible gaps and no accumulating memory after repeated exits. Run items 92 and 93 first to isolate existing improvements.

## 3. Reduce CPU submission along the coast

[DetailVisibility](../../../src/editor/stylized/lod/detail/DetailVisibility.js) already reuses a selection within a motion envelope.
[DetailLevelSelector](../../../src/editor/stylized/lod/detail/DetailLevelSelector.js) writes indirect arguments and offsets
when draw is called. Measure how often identical data is written. Updating fewer plants alone did not fix the coast.

- Group CPU samples by pass, material, geometry layout and visible draw count. Compare stationary, straight travel and turns.
  Identify whether the expensive part is selection, building commands, binding materials, uploading rows or app-side traversal.
- First retain unchanged indirect arguments and offsets. Reuse stable instance slots, patch only changed ranges and keep
  animation and wind in shared uniforms. A changed transform with identical counts still needs an instance update.
- If issuing many small draws dominates, pilot one compatible high-count family using persistent shared geometry pages
  and indirect ranges as in settlement groups. Preserve material, index type, shadow flags and instance semantics.
  Measure actual renderer submissions. Several indirect offsets can still cost several draw commands.
  Fall back to current rendering when first-instance support is absent.
- Invalidate on buffer relocation, LOD change, resource eviction, edits, renderer loss and pass layout changes.
  Keep separate colour and shadow visibility. Keep the change only with lower moving CPU p95 and improved presented FPS,
  with unchanged coverage. Repeat item 83 with cooldowns on the same laptop before claiming recovery there.

## 4. Grass that survives streaming pressure

Instrument [MeadowTileLayer](../../../src/editor/stylized/meadow/MeadowTileLayer.js) before assigning the bug to a particular queue.
Track requested, compacted, uploaded and first-visible revisions per tile. Count work abandoned by each camera cut.
Assert that once the camera settles every eligible near tile eventually reaches its latest revision.

Cache a tile's stable seed sequence, ground eligibility and placement inputs independently of the camera.
Keep the current rank prefix when detail changes. Recompute only visibility and distance-dependent selection.
Key reusable data by world, canonical tile, placement recipe, terrain and edit revisions. Exclude wind, temporary
trampling and current camera state. Keep dynamic effects live. Reject stale completions by generation.
Guarantee a small slice of the existing budget for nearest missing tiles. Never retain a previous world's grass after a cut.
Test repeated cuts followed by a hold, rapid turns, revisits, modified terrain and floating-origin crossings.
Measure time to first blades, time to complete coverage, uploaded bytes and wasted ranks.

## 5. Make exits a staged transition

Use [LocationSurfaceResidency](../../../src/editor/locations/LocationSurfaceResidency.js) and the existing exit warmup.
Keep the global background-load option off for the control. While inside, prepare only the exit neighbourhood's
ground data and cached recipes under measured slack. As the player approaches the exit, restore collision and a
small visible exterior, then nearby detail. Gate crossing on safe footing and coverage. Extend the horizon after
the exit becomes usable. Suspend speculative work immediately on indoor frame pressure. Release it on destination change.
Compare reload-inside, ordinary entry, cancelled exit and repeated entry. Reject if faster exits cost indoor p95 or memory.

## Comparison rules

Use the [Gauntlet and blind critic guide](../libraries/lab-integration-visual-gauntlet-2026-12-30.md).
Freeze a fresh baseline on the target machine. Keep one independent switch per experiment. Run matched routes
in alternating ABBA blocks, isolate cold and warm caches and keep the same seed, renderer, resolution, weather and clock.
Log presented frame p50/p95/p99, frames over 33 and 50 ms, CPU and GPU by pass, memory and visible coverage.
Use four views per isolated trial plus motion. Include a held-out route before combining winners. Preserve Realistic and
Drusniel. Do not use blur, shorter sight distance or reduced density to conceal defects. Do not reopen global Hi-Z,
horizon culling, universal shader warmup or GPU impostor compaction without a new cost breakdown.
