---
name: texture-3d-game-landscapes
description: "Improve terrain material transitions and tiling."
---

# texture-3d-game-landscapes

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Workflow

Derive rock from slope, banks from local water, wetness from shared fields and snow from exposure. Separate macro patches, world-space blending and foot-scale detail; filter distant detail. Keep shading, water and gameplay coordinates aligned.

## Upstream

Adapted from [MengTo/Skills](https://github.com/MengTo/Skills/blob/6f5ed48224e2ae56f5f9b18cbbd804dbfc233076/agent-skills/game-development/texture-3d-game-landscapes/SKILL.md) (MIT). Consult the pinned original for optional examples. No external assets, scripts or dependencies bundled. See `../../licenses/MengTo-Skills.txt`.
