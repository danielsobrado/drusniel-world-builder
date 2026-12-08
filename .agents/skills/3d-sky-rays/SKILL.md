---
name: 3d-sky-rays
description: "Improve occlusion-aware atmospheric sunlight."
---

# 3d-sky-rays

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Workflow

Use existing WebGPU/TSL post pipeline and aligned sun direction; measure reduced-resolution masks, foreground bleed and fullscreen costs. Avoid duplicate scene copies.

## Upstream

Adapted from [MengTo/Skills](https://github.com/MengTo/Skills/blob/6f5ed48224e2ae56f5f9b18cbbd804dbfc233076/agent-skills/3d/3d-sky-rays/SKILL.md) (MIT). Consult the pinned original for optional examples. No external assets, scripts or dependencies bundled. See `../../licenses/MengTo-Skills.txt`.
