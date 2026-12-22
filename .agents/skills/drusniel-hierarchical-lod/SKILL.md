---
name: drusniel-hierarchical-lod
description: "HLOD forest, rock, settlement and construction proxies."
---

# drusniel-hierarchical-lod

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Grounding

Read: docs/plans/rendering/hlod-architecture-and-phased-plan-2026-12-08.md; docs/plans/vegetation/foliage-lod-and-shadow-roadmap-2026-12-01.md.

Inspect: src/world-partition/providers/HlodProxyCoordinator.js; src/editor/stylized/hlod/; src/cache/HlodClusterRecipe.js; construction and settlement LOD. Short names refer to the preceding directory; locate current equivalents if moved.

## Implementation

Use parent/child readiness, screen-space error and hysteresis. Never hide a valid child before its parent is ready or vice versa. Preserve silhouette and material identity; keep collision/navigation authoritative independent of proxy. Version recipes, invalidate locally, budget preparation and residency.

## Acceptance

Test approach, retreat, reversal, camera cut, edit and recovery with documented HLOD toggles. Compare draws, GPU time, memory, coverage and temporal stability; do not infer hardware acceptance from implementation.

List changes, actual results, evidence and queued/blocked checks. Never claim unrun verification.
