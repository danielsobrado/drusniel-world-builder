---
name: drusniel-shader-precache
description: "WebGPU pipeline compilation, warmup and runtime misses."
---

# drusniel-shader-precache

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Grounding

Read: docs/guides/rendering/pipeline-precache-2026-12-25.md; docs/reports/performance/startup-shader-optimization-2026-12-02.md; docs/guides/qa/perf-qa-2026-12-22.md.

Inspect: src/render/preparation/StreamedDrawPreparation.js; AsyncRenderPipelines.js; DrawPreparationPriority.js; SceneWarmup.js. Short names refer to the preceding directory; locate current equivalents if moved.

## Implementation

Prepare actual main, shadow, reflection and post passes asynchronously; compileAsync alone misses shadows. Bound concurrency and variants; retain old draws until ready and invalidate on recovery. Treat renderPipelinesSyncGameplay as a miss; inspect renderPipelineMiss:<pass>:<family>:<reason>. Fix preparation, not blanket startup warmup. Gate costly viewport texture TSL nodes at build time.

## Acceptance

Compare startup, camera cuts, first visible variants, shadow/reflection passes and recovery. Use qa:perf and scripts/run-shader-profile-qa.mjs; report sync gameplay misses and cold/warm conditions separately.

List changes, actual results, evidence and queued/blocked checks. Never claim unrun verification.
