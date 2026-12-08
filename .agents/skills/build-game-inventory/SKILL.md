---
name: build-game-inventory
description: "Improve inventory and equipment."
---

# build-game-inventory

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Workflow

Separate definitions, instances and UI within existing persistence. Validate stack, equip and drop atomically; preserve IDs and test saves with qa:inventory.

## Upstream

Adapted from [MengTo/Skills](https://github.com/MengTo/Skills/blob/6f5ed48224e2ae56f5f9b18cbbd804dbfc233076/agent-skills/game-development/build-game-inventory/SKILL.md) (MIT). Consult the pinned original for optional examples. No external assets, scripts or dependencies bundled. See `../../licenses/MengTo-Skills.txt`.
