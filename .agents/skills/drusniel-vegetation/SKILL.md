---
name: drusniel-vegetation
description: "Grass clusters, trees, understory, foliage lighting and LOD."
---

# drusniel-vegetation

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Grounding

Read: docs/plans/vegetation/vegetation-cohesion-2026-12-06.md; docs/guides/vegetation/foliage-lighting-2026-12-01.md; docs/guides/assets/asset-startup-and-variant-residency-2026-07-27.md; docs/guides/world/adding-a-biome-2026-12-05.md.

Inspect: src/editor/stylized/forest/FoliageVisualParameters.js; src/editor/stylized/StylizedVariantResidency.js; config/qa/. Short names refer to the preceding directory; locate current equivalents if moved.

## Implementation

Keep deterministic placement, three plant layers, shared biome ramps, canopy visibility and wind. Tune existing foliage calibration; rebake impostors when baked pixels change. Compare blades vs clusters at equal coverage, measure triangles, overdraw, shadows, uploads and LOD. Append prototypes with prototypeRevision; stream per biome, record licenses, never block startup.

## Acceptance

Use qa:vegetation:lod, qa:vegetation:lab, qa:vegetation:matrix and qa:ez-tree:assets; judge close/mid/far, shaded and border scenes and measure GPU/frame cost.

List changes, actual results, evidence and queued/blocked checks. Never claim unrun verification.
