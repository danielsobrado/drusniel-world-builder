---
name: drusniel-frame-budget
description: "Frame-budgeted loading, work scheduling and GPU uploads."
---

# drusniel-frame-budget

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Grounding

Read: docs/guides/qa/perf-qa-2026-12-22.md; docs/guides/qa/perf-qa-warmup-budget-2026-11-29.md; docs/reports/frame-budget/renderer-admission-budget-2026-11-26.md.

Inspect: src/world-partition/StreamingScheduler.js; src/editor/performance/StreamingPublicationScheduler.js; src/editor/stylized/SceneryWorkScheduler.js; src/render/preparation/StagedGeometryUploads.js; StagedTextureUploads.js. Short names refer to the preceding directory; locate current equivalents if moved.

## Implementation

Reuse shared admission/deferred budgets. Separate CPU milliseconds, uploads, counts, compile concurrency and fixed work. Slice resumable jobs, prioritize readiness and prevent starvation; reject stale work and avoid unbounded drains. Keep QA warmup budget distinct from gameplay; use matching warmup settings.

## Acceptance

Test simultaneous terrain, vegetation, settlement and upload work, movement and settle. Use qa:perf; report frame distributions, severe hitches, queue age and CPU/GPU/upload/compile attribution.

List changes, actual results, evidence and queued/blocked checks. Never claim unrun verification.
