---
name: drusniel-derived-data-cache
description: "Deterministic DDC recipes, codecs, invalidation and eviction."
---

# drusniel-derived-data-cache

Read root AGENTS.md and CLAUDE.md before work. Project-specific skills and current source/configuration override upstream examples. Use existing systems and YAML configuration; work only in main, no GitHub Actions. Follow long-run queue rules; do not start GPU/browser runs or install dependencies merely because a skill suggests them. Report actual checks and remaining blockers.

## Grounding

Read: docs/plans/performance/derived-data-cache-plan-2026-12-08.md.

Inspect: src/cache/DerivedCache.js; DerivedCacheKey.js; DerivedCacheRecord.js; IndexedDbDerivedCacheStore.js; MemoryDerivedCache.js; recipe/codec pairs. Short names refer to the preceding directory; locate current equivalents if moved.

## Implementation

Cache only reproducible data, never authoritative edits or saves. Include every output-affecting input/version and relevant local edits in canonical keys. Validate envelopes, coalesce identical requests, bound bytes and evict. Corrupt/stale/missing/unavailable entries are recoverable misses. Preserve cancellation and publication semantics.

## Acceptance

Test cold/warm parity, changed recipes, local edits, corruption, quota, disabled storage, concurrent reads and eviction. Use qa:ddc and qa:ddc:bench; report latency, hits, bytes and equivalence.

List changes, actual results, evidence and queued/blocked checks. Never claim unrun verification.
