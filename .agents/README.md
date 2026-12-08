# Drusniel agent skills

Canonical instructions: `.agents/skills/<name>/SKILL.md`. Claude discovery adapters: `.claude/skills/`. Edit canonical skills only; synchronize adapter descriptions when triggers change. Load the narrowest relevant skill on demand. Project rules override upstream examples. Future gameplay skills are references, not authorization to add features. No GitHub Actions, bundled external assets or runtime dependencies. Dream Loop is a method, not an installed dependency.

Upstream adaptations are pinned to [MengTo/Skills 6f5ed482](https://github.com/MengTo/Skills/tree/6f5ed48224e2ae56f5f9b18cbbd804dbfc233076) and retain the [MIT license](licenses/MengTo-Skills.txt). These are project-specific adaptations, not verbatim mirrors.

## project

- [drusniel-world-partition](skills/drusniel-world-partition/SKILL.md) — Predictive streaming, residency, readiness and teleports.
- [drusniel-shader-precache](skills/drusniel-shader-precache/SKILL.md) — WebGPU pipeline compilation, warmup and runtime misses.
- [drusniel-frame-budget](skills/drusniel-frame-budget/SKILL.md) — Frame-budgeted loading, work scheduling and GPU uploads.
- [drusniel-derived-data-cache](skills/drusniel-derived-data-cache/SKILL.md) — Deterministic DDC recipes, codecs, invalidation and eviction.
- [drusniel-hierarchical-lod](skills/drusniel-hierarchical-lod/SKILL.md) — HLOD forest, rock, settlement and construction proxies.
- [drusniel-azgaar-terrain](skills/drusniel-azgaar-terrain/SKILL.md) — Canonical Azgaar import, biome identity, world scale and mountains.
- [drusniel-vegetation](skills/drusniel-vegetation/SKILL.md) — Grass clusters, trees, understory, foliage lighting and LOD.
- [drusniel-visual-qa](skills/drusniel-visual-qa/SKILL.md) — Biome realism, screenshots, A/B and visual regression acceptance.
- [drusniel-memory-management](skills/drusniel-memory-management/SKILL.md) — Resource ownership, disposal, pressure, eviction and leaks.

## core

- [optimize-threejs-games](skills/optimize-threejs-games/SKILL.md) — Profile and optimize Three.js gameplay.
- [test-playable-web-games](skills/test-playable-web-games/SKILL.md) — Verify deterministic browser gameplay.
- [3d-realism-with-dream-loop](skills/3d-realism-with-dream-loop/SKILL.md) — Improve realism with matched reference and A/B iterations.
- [workflow-score-to-target](skills/workflow-score-to-target/SKILL.md) — Score and improve quality against anchored rubrics.
- [no-ai-design-slop](skills/no-ai-design-slop/SKILL.md) — Remove incoherent generic UI patterns without erasing identity.
- [3d-kasumidera-ultra-realism](skills/3d-kasumidera-ultra-realism/SKILL.md) — Improve walkable landscape and architecture realism.
- [workflow-progress-screenshots](skills/workflow-progress-screenshots/SKILL.md) — Capture real visual progress evidence.
- [iterate-until-verified](skills/iterate-until-verified/SKILL.md) — Iterate within explicit acceptance criteria.

## environment

- [texture-3d-game-landscapes](skills/texture-3d-game-landscapes/SKILL.md) — Improve terrain material transitions and tiling.
- [forest-floor-specimen](skills/forest-floor-specimen/SKILL.md) — Improve ferns, moss and understory assets.
- [threejs-landscape](skills/threejs-landscape/SKILL.md) — Reuse scalable grass and landscape techniques.
- [3d-four-seasons](skills/3d-four-seasons/SKILL.md) — Coordinate seasonal foliage, ground and lighting.
- [3d-high-resolution-textures](skills/3d-high-resolution-textures/SKILL.md) — Improve PBR materials within memory budgets.
- [3d-sky-background](skills/3d-sky-background/SKILL.md) — Align sky, horizon haze and environment lighting.
- [3d-sky-rays](skills/3d-sky-rays/SKILL.md) — Improve occlusion-aware atmospheric sunlight.
- [3d-ultra-realistic-water](skills/3d-ultra-realistic-water/SKILL.md) — Audit water optics, shorelines and foam.
- [3d-underwater-god-rays](skills/3d-underwater-god-rays/SKILL.md) — Audit underwater caustics and scattering.
- [threejs-weather](skills/threejs-weather/SKILL.md) — Improve coherent localized weather.
- [3d-falling-leaves](skills/3d-falling-leaves/SKILL.md) — Add scalable seasonal leaf motion.
- [animate-procedural-birds](skills/animate-procedural-birds/SKILL.md) — Improve wildlife silhouettes and flight.

## assets

- [3d-modular-buildings](skills/3d-modular-buildings/SKILL.md) — Improve human-scale modular architecture.
- [site-3d-game-structures](skills/site-3d-game-structures/SKILL.md) — Fit structures to terrain and navigation.
- [build-hybrid-game-assets](skills/build-hybrid-game-assets/SKILL.md) — Choose procedural or imported runtime assets.

## ui

- [build-wayfinder-hud](skills/build-wayfinder-hud/SKILL.md) — Improve fantasy HUD, compass and map.
- [build-game-map-editor](skills/build-game-map-editor/SKILL.md) — Improve editor without duplicating world authority.
- [interactive-topography](skills/interactive-topography/SKILL.md) — Improve relief and geographic inspection.
- [build-game-camera-controls](skills/build-game-camera-controls/SKILL.md) — Improve camera smoothing, collision and inputs.

## gameplay

- [build-rigged-game-assets](skills/build-rigged-game-assets/SKILL.md) — Integrate validated character and monster assets.
- [build-game-monster-system](skills/build-game-monster-system/SKILL.md) — Design shared creature contracts.
- [build-threejs-enemy-systems](skills/build-threejs-enemy-systems/SKILL.md) — Design scalable enemy behavior.
- [build-first-person-spellblade](skills/build-first-person-spellblade/SKILL.md) — Improve first-person action feedback.
- [build-elemental-spells](skills/build-elemental-spells/SKILL.md) — Improve elemental spell effects.
- [build-game-inventory](skills/build-game-inventory/SKILL.md) — Improve inventory and equipment.
- [build-game-farming](skills/build-game-farming/SKILL.md) — Design agriculture when explicitly requested.
- [build-game-fishing](skills/build-game-fishing/SKILL.md) — Design fishing when explicitly requested.
- [build-game-cooking](skills/build-game-cooking/SKILL.md) — Design recipes when explicitly requested.
- [author-game-foley](skills/author-game-foley/SKILL.md) — Improve environmental and action audio.
