---
name: build-elemental-spells
description: "Improve elemental spell effects."
---

# build-elemental-spells

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Workflow

Read docs/guides/gameplay/spell-vfx-2026-11-03.md; reuse instanced atlas, virtual effect lights and spell marks. Verify cost, hits, cooldown, variants and qa:spells.

## Upstream

Adapted from [MengTo/Skills](https://github.com/MengTo/Skills/blob/6f5ed48224e2ae56f5f9b18cbbd804dbfc233076/agent-skills/game-combat/build-elemental-spells/SKILL.md) (MIT). Consult the pinned original for optional examples. No external assets, scripts or dependencies bundled. See `../../licenses/MengTo-Skills.txt`.
