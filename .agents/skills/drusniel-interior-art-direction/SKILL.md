---
name: drusniel-interior-art-direction
description: "Design believable playable fantasy interiors, doorway composition, environmental storytelling and visual QA."
---

# drusniel-interior-art-direction

Adapted from [MengTo/Skills build-a-cyberpunk-room](https://github.com/MengTo/Skills/blob/cca600cf28d1787f155074d1e623317a72bfe113/agent-skills/3d/build-a-cyberpunk-room/SKILL.md), MIT, Copyright (c) 2026 Meng To; see .agents/licenses/MengTo-Skills.txt. Project-specific guidance; no upstream example assets or scripts imported.

Read root AGENTS.md and CLAUDE.md and the relevant project skills before work. Use current code, YAML configuration, existing ownership and QA. Work only in main; no GitHub Actions, unauthorized dependencies or long GPU/browser runs. These are adaptable techniques, not a feature authorization or a prescribed architecture. Follow the interior programme at docs/plans/interior-hybrid-gi/ and report actual evidence and blockers.

## Intent
A room belongs to someone. Derive a few meaningful activities, objects and signs of use from culture, occupation, wealth and building role. Use these as deterministic layout inputs rather than random clutter. Aim for handcrafted cohesion across the view, not uniform detail everywhere.

## Composition and playability
- Block metres, actual player eye height, doorway silhouette, near framing, midground focal activity and far-wall depth together. Test movement and return route, door swing, stair access, chair and furniture clearance before dressing. Avoid designing only a screenshot.
- Place practical sources and their physical fixtures together: window direction, hearth, lantern, aperture and occluders. Use warm/cool contrast when motivated, not a mandatory orange/blue grade. The outside view, weather and light must agree with the shared world clock.
- Make the room readable by silhouette and function before texture detail. Leave deliberate negative space and variation. Reserve distinctive props for meaningful close views.
- For procedural settlements inspect SettlementInteriorGeometry.js, interior/RoomPlan.js, InteriorBuilder.js and the prefab-town path in docs/guides/settlements/towns-2026-10-21.md; retain canonical collision and doorway dimensions. Prefer rules and shared assets to one-off decorative branches.
- Measure real navigation-to-movement readiness, geometry, decoding, compilation and first draw separately. Cache stable data with existing mechanisms. No blanket additional lighting passes.

## Evidence
Use existing interior-lighting and visual-QA skills. Capture fixed doorway, focal point, back corner and looking outside at noon/dusk/night; walk and turn at real eye height. Check route, clipping, believable furniture, material/light continuity, exposure and frame-time tails. Compare same seeded fixture and reference. Astra may choose a stronger scene or approach.
