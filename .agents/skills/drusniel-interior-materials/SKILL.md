---
name: drusniel-interior-materials
description: "Improve close-range fantasy props and surfaces using PBR, geometry detail, motivated wear and bounded asset cost."
---

# drusniel-interior-materials

Adapted from [MengTo/Skills model-retro-consoles](https://github.com/MengTo/Skills/blob/cca600cf28d1787f155074d1e623317a72bfe113/agent-skills/3d/model-retro-consoles/SKILL.md), MIT, Copyright (c) 2026 Meng To; see .agents/licenses/MengTo-Skills.txt. Project-specific guidance; no upstream example assets or scripts imported.

Read root AGENTS.md and CLAUDE.md and the relevant project skills before work. Use current code, YAML configuration, existing ownership and QA. Work only in main; no GitHub Actions, unauthorized dependencies or long GPU/browser runs. These are adaptable techniques, not a feature authorization or a prescribed architecture. Follow the interior programme at docs/plans/interior-hybrid-gi/ and report actual evidence and blockers.

## Craftsmanship
- Block recognizable silhouettes and construction logic first; bevel edges that catch light, recess joins, add hinges, pegs, fasteners, thickness and underside detail only where they matter. Check at arm's length and from the doorway.
- Give iron, timber, ceramic, stone, cloth and leather distinct material responses. Use roughness variation and fine relief at physical scale; wear where hands, feet, water, tools or heat actually affect a surface. Keep seams and grime localized; avoid all-over grunge, uniform gloss and noise.
- For close objects check multiple angles, dark/light surroundings and grazing reflection. Metalness describes material, not brightness. Use existing PBR/surface assets; verify linear data channels, sRGB albedo, UV direction and mip padding. Avoid doubling AO or baking highlights into albedo.
- Inspect existing InteriorMeshes.js, RoomProps.js, the settlement surface recipes and Blender interior props pipeline. The current unlit room path does not respond like PBR: evaluate improvements with the interior lighting plan rather than assuming a normal map suffices.
- Share texture atlases, pack channels and instance repeated detail when compatible. Hero assets may have higher detail within measured residency and draw budgets; retain economical distant assets. No new asset library by default; document source/license, use compatible original or CC0 content.
- Ground objects physically, with correct contact and collision from semantic plans, not black decals hiding gaps.

## Evidence
Review doorway and close-up images with labels disabled where useful, warm and cool practical lighting, grazing angles and roughness/normal debug. Compare baseline and candidate at matched settings; record triangles, draws, texture bytes, preparation and GPU cost. Do not equate high polygon count with quality.
