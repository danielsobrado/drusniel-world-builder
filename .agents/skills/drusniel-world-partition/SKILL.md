---
name: drusniel-world-partition
description: "Predictive streaming, residency, readiness and teleports."
---

# drusniel-world-partition

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Grounding

Read: docs/guides/qa/world-partition-browser-qa-2026-12-08.md; docs/guides/qa/perf-qa-2026-12-22.md; docs/guides/gameplay/player-entry-2026-12-18.md.

Inspect: src/world-partition/WorldPartitionManager.js; StreamingSourceTracker.js; CellPriority.js; StreamingScheduler.js; CellRecord.js; providers/. Short names refer to the preceding directory; locate current equivalents if moved.

## Implementation

Keep canonical world state distinct from cell residency. Reuse providers and scheduler. Prioritize immediate player needs over predicted movement; bound hysteresis, cancel stale work after cuts/edits and retain fallback until replacement draw readiness. Release control only via PlayerEntryTransition.

## Acceptance

Test sprint, reversal, 360-degree turn, teleport, stationary settle, revisit and pressure. Use qa:world-partition and qa:world-partition:compare; report p95/p99, readiness, queue age, misses and memory at matched anchors.

List changes, actual results, evidence and queued/blocked checks. Never claim unrun verification.
