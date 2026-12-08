---
name: 3d-realism-with-dream-loop
description: "Improve realism with matched reference and A/B iterations."
---

# 3d-realism-with-dream-loop

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Workflow

Use drusniel-visual-qa. Set one target per component, change one component at a time, capture matched frames and independently judge where possible. Prefer licensed assets when procedural detail plateaus. Preserve continuous simulation; do not install Dream Loop or implement idle-only rendering automatically.

## Upstream

Adapted from [MengTo/Skills](https://github.com/MengTo/Skills/blob/6f5ed48224e2ae56f5f9b18cbbd804dbfc233076/agent-skills/mac-development/3d-realism-with-dream-loop/SKILL.md) (MIT). Consult the pinned original for optional examples. No external assets, scripts or dependencies bundled. See `../../licenses/MengTo-Skills.txt`.
