---
name: optimize-threejs-games
description: "Profile and optimize Three.js gameplay."
---

# optimize-threejs-games

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Workflow

Freeze map, seed, route, hardware, quality, backend and warmup. Separate CPU, GPU, uploads, compilation and memory. Fix measured bottlenecks; compare p50/p95/p99, hitches, draws, memory and visuals on the same route using qa:perf.

## Upstream

Adapted from [MengTo/Skills](https://github.com/MengTo/Skills/blob/6f5ed48224e2ae56f5f9b18cbbd804dbfc233076/agent-skills/game-development/optimize-threejs-games/SKILL.md) (MIT). Consult the pinned original for optional examples. No external assets, scripts or dependencies bundled. See `../../licenses/MengTo-Skills.txt`.
