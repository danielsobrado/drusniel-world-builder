# Acceptance protocol — interiors

Proposed targets, not measurements. Astra may improve the fixture and metrics but should aim for the supplied demo's perceptual fidelity or better in actual gameplay, not merely an improvement over the existing engine. The reference's performance is unknown. Existing project QA rules and the 60 FPS floor remain binding. Use a single deterministic tavern with two rooms, a doorway to an actual exterior, a hearth, timber, stone, plaster, cloth, metal and a limited wet surface. Include a closed dark storage room and saturated diffuse test patch. No bodycam distortion, excessive bloom, artificial darkness or post-processing used to conceal poor geometry.

## Matched visual test matrix
Freeze seed, semantic layout, material assets and revisions, camera transform/FOV, output resolution, exposure/white balance, sky/time, shadow settings, light intensities and renderer backend. Use eye-height first-person views: street approach, threshold looking both ways, main room facing window, opposite wall, hearth, adjoining room, contact details, reflective surface and character crossing sunlight. Capture noon, golden hour and night; later open/closed door, extinguished fire and moving sun. Add walking video/sequence for popping and temporal instability. Capture fixed exposure first, then adaptive exposure transitions. Capture reference render with matching geometry/materials and camera (Cycles or validated alternative) and existing renderer control, direct only, direct+GI, +shadow/contact, +reflection, +volume, final. Save linear HDR diagnostics if supported by offline QA, plus comparable SDR screenshots. Debug views: UV1, normal, roughness, indirect-only, direct-only, probe coverage, shadow and room IDs. Do not use concept art or AI-generated screenshots as evidence of game output.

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
| Cohesion and motion | Lived-in fantasy art direction, consistent assets, no obvious pop, flicker or temporal smearing |

Suggested numerical diagnostic: in a closed matte test closet with all emitters off, sample fixed linear irradiance ROIs; leakage <=5% of the corresponding lit-room reference ROI after subtracting known legitimate ambient. Document geometry/units and measurement noise. This is not a universal artistic threshold. Energy accounting fixture: compare white/coloured matte patches and separately toggled direct/indirect terms to detect duplicated irradiance/albedo; specify tolerance against matched reference before implementation. Check normals, shadows and exposure with no GI as control.

## Performance gates
Hardware: owner RTX 4080, headed real WebGPU browser with native focus and no competing GPU workloads; report driver, adapter, browser, OS, resolution, quality tier and exact settings. 1280×720 existing comparable harness first, 2560×1440 high-quality target second. Freeze A/B and repeat A/B/A/B according to docs/perf-qa.md; reject fallback, focus loss, unsettled start or errors. Use the existing long-run queue and lock (see CLAUDE.md); execute only when the owner authorizes PC availability.

| Metric | Proposed target |
| --- | --- |
| Steady interior frame p95 | <=16.67 ms at flagship 1440p quality on RTX 4080; report p50/p99/max, average FPS and GPU time independently |
| Steady p99 | <=25 ms aspirational; document exceptions rather than hide them |
| Entry/exit frame | no frame >50 ms attributable to interior; track >33.3 ms hitch count |
| GI sampling increment | <=1 ms target |
| Volumetrics increment | <=1.5 ms initially, within existing admission policy |
| Reflection increment | <=2 ms target, only when needed |
| Shader compilation during traversal | zero attributable first-visible compile stalls |
| Exterior regression | existing docs/perf-qa.md comparison gates; no new startup work when interior feature off |
| Resource bounds | provisional active high-quality data <=128 MiB tracked extra GPU allocation; Astra calibrates against actual baseline and device limits |

These are allocation estimates/targets, not measured VRAM. Example RGBA16F 1024² map = 8 MiB base level (~10.67 MiB with full mips); three scenarios cost ~32 MiB before overhead. 8×4×8 probes ×7 RGBA16F texels ≈14 KiB payload, but transient cubemaps, render targets, alignment and shaders can dominate. Measure actual tracked resources and process GPU memory separately; cap cache bytes, in-flight jobs and active rooms. Count bake wall time, queue delay, CPU preparation, GPU render/compute, uploads, compilation, cache hits/misses, first-ready/visible, cancellation, peak/settled memory, disposal and failures.

## Functional and failure tests
- Determinism by world/building seed and canonical coordinates; rotated buildings, origin rebase, reload, teleport, fast reversal, closed doors, visibility through windows, collision and stairs; no geometry mismatch.
- Cache cold/warm, corruption, quota/eviction, offline, cancellation, concurrent deduplication, edit invalidation, renderer epoch loss/recovery, unsupported adapter and resource disposal. No stale GPU object persisted as portable DDC bytes.
- Exterior shadows, reflections, vegetation, water and world streaming unaffected; no culling of required off-camera casters or reflected geometry. Feature disabled means existing control path and no additional whole-frame screen copy.
- Validate YAML, unit/integration tests, lint, production build and relevant asset validation. Reuse existing QA commands and test scripts after checking actual syntax; record exit status and artifacts. If dependencies or GPU unavailable mark NOT RUN/BLOCKED and queue required run, never invent a pass.
- Cold entry fallback: existing intact room remains visible and collidable until all replacement resources/shaders ready; atomic publish at safe boundary without conspicuous lighting jump. If no fallback can meet visibility safety, explicitly block transition rather than expose void or allow falling through geometry.

## Worker evidence template
Phase / baseline SHA / implementation SHA / files / tests and actual outcomes / visual captures with camera metadata / performance A/B reports / resources and limitations / failure cases / regression and rollback / unresolved gates / next action. Astra independently reviews and owner approves before production enablement.
