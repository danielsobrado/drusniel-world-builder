---
name: 3d-ultra-realistic-water
description: "Audit water optics, shorelines and foam."
---

# 3d-ultra-realistic-water

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Workflow

Retain ocean FFT and shared water fields; treat upstream Gerstner implementation as reference only. Compare Fresnel, wave filtering, foam, shallow water and rocks under existing reflection budget. Use qa:ocean-fft and qa:water:acceptance.

## Upstream

Adapted from [MengTo/Skills](https://github.com/MengTo/Skills/blob/6f5ed48224e2ae56f5f9b18cbbd804dbfc233076/agent-skills/3d/3d-ultra-realistic-water/SKILL.md) (MIT). Consult the pinned original for optional examples. No external assets, scripts or dependencies bundled. See `../../licenses/MengTo-Skills.txt`.
