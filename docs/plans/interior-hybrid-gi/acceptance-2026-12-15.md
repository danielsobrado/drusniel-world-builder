# Acceptance protocol — interiors

These are proposed targets. Record measured outcomes and decisions in the [implementation tracker](implementation-tracker-2026-12-19.md). Astra may improve the fixture and metrics but should aim for the supplied demo's perceptual fidelity or better in actual gameplay, not merely an improvement over the existing engine. The reference's performance is unknown. Existing project QA rules and the 60 FPS floor remain binding. Use a single deterministic tavern with two rooms, a doorway to an actual exterior, a hearth, timber, stone, plaster, cloth, metal and a limited wet surface. Include a closed dark storage room and saturated diffuse test patch. No bodycam distortion, excessive bloom, artificial darkness or post-processing used to conceal poor geometry.

## Matched visual test matrix
Freeze seed, semantic layout, material assets and revisions, camera transform/FOV, output resolution, exposure/white balance, sky/time, shadow settings, light intensities and renderer backend. Use eye-height first-person views: street approach, threshold looking both ways, main room facing window, opposite wall, hearth, adjoining room, contact details, reflective surface and character crossing sunlight. Capture noon, golden hour and night; later open/closed door, extinguished fire and moving sun. Add walking video/sequence for popping and temporal instability. Capture fixed exposure first, then adaptive exposure transitions. Capture reference render with matching geometry/materials and camera (Cycles or validated alternative) and existing renderer control, direct only, direct+GI, +shadow/contact, +reflection, +volume, final. Save linear HDR diagnostics if supported by offline QA, plus comparable SDR screenshots. Debug views: UV1, normal, roughness, indirect-only, direct-only, probe coverage, shadow and room IDs. Do not use concept art or AI-generated screenshots as evidence of game output.

## Craftsmanship and composition checks

Use the same control and camera for each comparison. Add these checks to the matched visual matrix.

| Check | Evidence required to pass |
| --- | --- |
| Construction | Show neutral grey and finished captures of a table, bench, post joint and doorway at player height and arm’s length. Grazing light reveals bevels and surface changes. No floating joints, repeating identical chips, accidental gaps or visibly warped supports. |
| Material response | Hold the camera still and vary the key direction. Then hold lighting still and move the camera. Inspect timber, plaster, limestone, forged iron, glazed ceramic and wool. Highlights follow the correct source and view. No reversed normals, obvious atlas seams or painted-in moving highlights. |
| Contacts | Inspect feet, table legs, a cup, a barrel and a shelf against the wall. Preserve light under an open table. Check AO-only and direct-only views for doubled darkening. |
| Lighting continuity | Walk through both directions at noon, dusk, night and full cloud. Check real exterior visibility, door motion, patch alignment, moonlit fill, weather consistency and exposure recovery. A flat sky card cannot pass the real exterior test. |
| Variation | Compare the fixed 20-placement series per role with a second seed set. Include top-down solids, doorway contact sheets and repeat-load hashes. Changing loose objects, tint or an entire room’s rotation alone does not count as a new layout. |
| Playability | All tested rooms must retain the entrance, door swing and a traversable return route. Test item support, clipping, ceiling clearance, collision parity, teleport and origin rebasing. Flag any blocked route as a critical defect. |

For the P6 diversity test, group furniture into functional zones in the door-relative frame. Compare the hearth, service counter, major seating groups, altar or work area and walkable connections. Ignore loose props and sub-seat-width jitter. Keep the original ordered signature count as a separate diagnostic. Proposed minimum for a flexible tavern shell is **three visibly different, navigable arrangements in 20 placements**. For a chapel preserve required ritual alignments and demonstrate at least two valid seating or aisle arrangements where the footprint allows them. Document constrained shells and review representative images before accepting an exception. Rebuild each case with an identical seed and require identical plans and solids.

## Rubric (human-reviewed, 0–4)
0 broken; 1 obvious defects; 2 plausible but flat or inconsistent; 3 convincing in normal gameplay; 4 close to chosen matched reference. Record crop and concrete defect for each score, not a single subjective percentage. Require >=3 in every category and mean >=3.5 for the hero fixture as an intermediate gate. Flagship acceptance aims for 4 across the categories (close to the matched high-quality reference); owner must approve actual screenshots and walkthrough. A merely plausible image is not the final goal. No critical defect may be averaged away.

| Category | What reviewers inspect |
| --- | --- |
| Indirect diffuse | Coloured bounce, readable occluded side, dark closet stays dark, no light through opaque wall |
| Direct light and grounding | Window-shaped light and physically plausible falloff, stable penumbrae, grounded furniture and player |
| Materials/geometry | Real scale, consistent texel density, bevel/normal response, nonmetal/metal distinction, believable roughness, no visible UV seams |
| Atmosphere | Shafts originate at apertures, depth-correct occlusion, controlled fog, stable dust/fire, no blanket haze |
| HDR/exposure | Highlight rolloff, shadow detail, correct colour, no pumping when facing door or turning |
| Reflections | Roughness-correct local reflections, no exterior reflection leaking into closed rooms |
| Craftsmanship and composition | Sound joinery, intentional wear and variation, believable object support, legible activity and clear circulation |
| Cohesion and motion | Lived-in fantasy art direction, consistent assets, no obvious pop, flicker or temporal smearing |

Suggested numerical diagnostic: in a closed matte test closet with all emitters off, sample fixed linear irradiance ROIs; leakage <=5% of the corresponding lit-room reference ROI after subtracting known legitimate ambient. Document geometry/units and measurement noise. This is not a universal artistic threshold. Energy accounting fixture: compare white/coloured matte patches and separately toggled direct/indirect terms to detect duplicated irradiance/albedo; specify tolerance against matched reference before implementation. Check normals, shadows and exposure with no GI as control.

## Performance gates
Hardware: owner RTX 4080, headed real WebGPU browser with native focus and no competing GPU workloads; report driver, adapter, browser, OS, resolution, quality tier and exact settings. 1280×720 existing comparable harness first, 2560×1440 high-quality target second. Freeze A/B and repeat A/B/A/B according to [the performance guide](../../guides/qa/perf-qa-2026-12-22.md); reject fallback, focus loss, unsettled start or errors. Use the existing long-run queue and lock (see CLAUDE.md); execute only when the owner authorizes PC availability.

| Metric | Proposed target |
| --- | --- |
| Steady interior frame p95 | <=16.67 ms at flagship 1440p quality on RTX 4080; report p50/p99/max, average FPS and GPU time independently |
| Steady p99 | <=25 ms aspirational; document exceptions rather than hide them |
| Entry/exit frame | no frame >50 ms attributable to interior; track >33.3 ms hitch count |
| Combined interior GPU increment | Proposed maximum +2.00 ms p95 GPU time against the matched control at 1440p. The total frame target still applies. |
| Individual effects | Use the [working allocations](implementation-tracker-2026-12-19.md#cost-envelope-and-release-decision) to diagnose expensive features. Measure the combined path separately. |
| Shader compilation during traversal | zero attributable first-visible compile stalls |
| Exterior regression | existing docs/guides/qa/perf-qa-2026-12-22.md comparison gates; no new startup work when interior feature off |
| Resource bounds | provisional active high-quality data <=128 MiB tracked extra GPU allocation; Astra calibrates against actual baseline and device limits |

Compare each valid A/B pair on identical routes and quality settings. Report the p95 GPU time of the combined candidate minus the p95 GPU time of its control for each pair. Require both pairs to meet the increment and whole-frame targets. Never sum feature percentiles. If GPU timestamps are unavailable, record the GPU increment as NOT RUN and retain the independent frame-time results. Repeat a disturbed run with its cause documented. Keep cold approach, warm revisit, threshold crossing, steady interior and exterior control results separate. Record worker CPU time, main-thread publication, bytes transferred and uploaded, first draw, pipeline creation, peak candidate/control overlap and post-eviction residency.

These are allocation estimates/targets, not measured VRAM. Example RGBA16F 1024² map = 8 MiB base level (~10.67 MiB with full mips); three scenarios cost ~32 MiB before overhead. 8×4×8 probes ×7 RGBA16F texels ≈14 KiB payload, but transient cubemaps, render targets, alignment and shaders can dominate. Measure actual tracked resources and process GPU memory separately; cap cache bytes, in-flight jobs and active rooms. Count bake wall time, queue delay, CPU preparation, GPU render/compute, uploads, compilation, cache hits/misses, first-ready/visible, cancellation, peak/settled memory, disposal and failures.

## Functional and failure tests
- Determinism by world/building seed and canonical coordinates; rotated buildings, origin rebase, reload, teleport, fast reversal, closed doors, visibility through windows, collision and stairs; no geometry mismatch.
- Cache cold/warm, corruption, quota/eviction, offline, cancellation, concurrent deduplication, edit invalidation, renderer epoch loss/recovery, unsupported adapter and resource disposal. No stale GPU object persisted as portable DDC bytes.
- Exterior shadows, reflections, vegetation, water and world streaming unaffected; no culling of required off-camera casters or reflected geometry. Feature disabled means existing control path and no additional whole-frame screen copy.
- Validate YAML, unit/integration tests, lint, production build and relevant asset validation. Reuse existing QA commands and test scripts after checking actual syntax; record exit status and artifacts. If dependencies or GPU unavailable mark NOT RUN/BLOCKED and queue required run, never invent a pass.
- Cold entry fallback: existing intact room remains visible and collidable until all replacement resources/shaders ready; atomic publish at safe boundary without conspicuous lighting jump. If no fallback can meet visibility safety, explicitly block transition rather than expose void or allow falling through geometry.

## Worker evidence template
Phase / baseline SHA / implementation SHA / files / tests and actual outcomes / visual captures with camera metadata / performance A/B reports / resources and limitations / failure cases / regression and rollback / unresolved gates / next action. Astra independently reviews and owner approves before production enablement.
