---
name: drusniel-azgaar-terrain
description: "Canonical Azgaar import, biome identity, world scale and mountains."
---

# drusniel-azgaar-terrain

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Grounding

Read: AGENTS.md; docs/guides/world/adding-a-biome-2026-12-05.md; docs/guides/qa/perf-qa-2026-12-22.md.

Inspect: src/editor/import/AzgaarJsonImporter.js; AzgaarMacroWorldSource.js; src/editor/world/AzgaarElevation.js; src/editor/world/mountains/AzgaarConstrainedMorphology.js. Short names refer to the preceding directory; locate current equivalents if moved.

## Implementation

Preserve canonical IDs 0–12 in Azgaar order; deterministic persisted custom IDs 32–254. Biome rules are data rows, not shader tile-ID branches. Preserve cities, routes, rivers, lakes and geography. Derive scale and elevation deterministically; check movement, slopes, seams and local overrides. Never change scale implicitly.

## Acceptance

Run tests/biomeContract.test.js and appropriate import, deterministic and playability checks; use qa:mountain:playability, qa:mountain:import and qa:biomes:appearance. Report fidelity and playability separately.

List changes, actual results, evidence and queued/blocked checks. Never claim unrun verification.
