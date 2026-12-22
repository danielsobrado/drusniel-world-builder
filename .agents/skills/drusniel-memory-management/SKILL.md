---
name: drusniel-memory-management
description: "Resource ownership, disposal, pressure, eviction and leaks."
---

# drusniel-memory-management

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Grounding

Read: docs/plans/memory-optimization/memory-optimization-plan-2026-12-01.md; docs/plans/memory-optimization/movement-memory-retention-plan-2026-12-02.md; docs/guides/qa/perf-qa-2026-12-22.md.

Inspect: src/world-partition/ResidencyBudget.js; ResourceRefCache.js; RendererMemoryPressure.js; providers/ResourceMemoryDiagnostics.js. Short names refer to the preceding directory; locate current equivalents if moved.

## Implementation

Define ownership of geometry, materials, textures, GPU buffers, workers and tasks. Dispose shared resources only after last release; follow renderer disposal contracts, not scene removal alone. Bound CPU/GPU/DDC separately, protect visible/readiness-critical resources, cancel stale work and avoid unbounded listeners, caches and retries.

## Acceptance

Measure revisit anchors after saturation, JS/ArrayBuffer/GPU gauges, counts and retention slopes. Test unload, world switch, pressure and device recovery via qa:world-partition, qa:perf and qa:recovery. Never infer leak-free from short runs.

List changes, actual results, evidence and queued/blocked checks. Never claim unrun verification.
