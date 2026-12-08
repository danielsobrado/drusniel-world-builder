---
name: 3d-high-resolution-textures
description: "Improve PBR materials within memory budgets."
---

# 3d-high-resolution-textures

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Workflow

Choose texture resolution from projected coverage; match texel density, UV scale and color space. Use mipmaps, compression and on-demand residency. Record source license; verify visible gain versus GPU memory.

## Upstream

Adapted from [MengTo/Skills](https://github.com/MengTo/Skills/blob/6f5ed48224e2ae56f5f9b18cbbd804dbfc233076/agent-skills/3d/3d-high-resolution-textures/SKILL.md) (MIT). Consult the pinned original for optional examples. No external assets, scripts or dependencies bundled. See `../../licenses/MengTo-Skills.txt`.
