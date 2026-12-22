---
name: drusniel-visual-qa
description: "Biome realism, screenshots, A/B and visual regression acceptance."
---

# drusniel-visual-qa

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Grounding

Read: docs/guides/qa/perf-qa-2026-12-22.md; docs/guides/world/biome-looks-2026-11-11.md; docs/guides/world/look-bible-2026-12-02.md.

Inspect: scripts/run-world-visual-qa.mjs; scripts/run-environment-look-qa.mjs; existing biome, vegetation and settlement labs. Short names refer to the preceding directory; locate current equivalents if moved.

## Implementation

Freeze SHA, seed, camera/lens, time/weather, backend, resolution, quality and readiness. Capture matched views and inspect actual images. Score morphology, vegetation, lighting, materials, atmosphere, cohesion, placement/scale, temporal stability and animation separately. Anchor 0 broken, 4 obvious defects, 6 coherent but artificial, 8 reference-quality with minor flaws, 10 indistinguishable for the specified criterion. Proposed target 8 per applicable item; user overrides. Mark N/A with rationale. Performance is a separate mandatory gate.

## Acceptance

Use qa:world:visual, qa:look, qa:biomes:appearance, qa:biome-surface and qa:perf. Cover affected canonical biomes, near/far and movement; record before/after and independent judgment if available.

List changes, actual results, evidence and queued/blocked checks. Never claim unrun verification.
