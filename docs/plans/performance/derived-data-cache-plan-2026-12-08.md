# Derived Data Cache (DDC) Architecture and Staged Rollout Plan

**Date:** 2026-12-08  
**Baseline:** `main` (`ee979617`)

## 1. Grounding against existing codebase

Inspection of `main` (`ee979617`) confirms Drusniel already maintains a clean boundary between authoritative world state and reproducible derived artefacts, plus one existing persistent derived cache:

- **Authoritative state vs. reproducible pages:** `WorkerBackedWorldStore` (`src/editor/world/WorkerBackedWorldStore.js`) persists only sparse terrain/height overrides, placed objects, forest edits, voxel stamps, and campaign metadata (format v6), while clean `64 × 64` terrain pages regenerate deterministically via `worldChunk.worker.js` / `generateBaseWorldChunk`.
- **Existing persistent derived cache (mountain morphology):**
  - `src/editor/world/mountains/IndexedDbMorphologyStore.js` — IndexedDB store (`drusniel-mountain-morphology`) with LRU cursor eviction (`maxEntries <= 64`), default transaction durability, and entry-count cap.
  - `src/editor/world/mountains/PreparedMorphologyCache.js` — SHA-256 integrity check, decode-on-read via `RegionalMorphologyCodec.js`, disposable fallback on error.
  - Lessons preserved in the general DDC: strict disposability (missing/corrupt record = cache miss), SHA-256 verification, graceful degradation when IndexedDB is unavailable, and explicit codec validation on read. Improvements added by the general DDC: byte-bounded budgets (instead of entry counts), `"relaxed"` IndexedDB durability, binary envelope with magic/schema/payload-hash header, single-flight coalescing, and admission/timing telemetry.
- **Terrain chunk pipeline:**
  - `WorkerBackedWorldStore.requestChunk()` checks its bounded in-memory `cache` (`maxCpuChunks`, default 81), coalesces in-flight requests via `pendingChunks`, and dispatches generation to `WorldChunkWorkerClient`.
  - `generateBaseWorldChunk()` produces a complete CPU-side terrain page containing:
    - Core arrays: `tiles` (`Uint8Array`), `heights` (`Float32Array`)
    - Render pixels: `tilePixels`, `surfaceMaskPixels`, `surfaceMaskTexturePixels`, `snowBiomeCover`, optional `envField`, optional `aridEcotone` (`Uint8Array`)
    - Water fields: `waterFieldPixels` (`Uint16Array`), `waterFlowPixels` (`Uint8Array`), `waterAppearancePixels` (`Uint8Array`), plus scalar dimensions/origin (`waterFieldWidth`, `waterFieldHeight`, `waterFieldSurfaceOrigin`, `waterFlowWidth`, `waterFlowHeight`, `waterFieldRevision`)
    - Optional vegetation scatter: `grassScatter` / `flowerScatter` (`base: Float32Array`, `parameters: Float32Array`, `count`, `minimumHeight`, `maximumHeight`, `clumpsPerCell` / `sampleLimit`)
  - No Three.js/WebGPU handles (`BufferGeometry`, `GPUBuffer`, `Texture`, `Material`) exist on this object, making it an ideal first DDC product.
- **World Partition & Perf QA:**
  - `src/world-partition/providers/TerrainCellProvider.js` delegates terrain residency directly to `WorkerBackedWorldStore`.
  - `src/editor/performance/qa/PerfCounters.js` provides zero-allocation per-frame counter deltas consumed by `scripts/run-perf-qa.mjs`.

## 2. Core DDC design (`src/cache/`)

A small, SOLID, domain-agnostic cache layer:

| Module | Responsibility |
| --- | --- |
| `src/cache/DerivedCacheErrors.js` | Typed non-fatal error hierarchy (`CacheUnavailableError`, `CacheQuotaError`, `CacheCorruptionError`, `CacheVersionError`, `CacheValidationError`). |
| `src/cache/DerivedCacheKey.js` | Deterministic canonical encoding (sorted keys, IEEE-754 float normalization, typed-array support) + SHA-256 recipe hashing into `ddc/<domain>/v<schema>/<hash>`. |
| `src/cache/DerivedCacheRecord.js` | Binary record envelope (`DRSNDDC\0` magic, envelope version, artifact type, codec, header/payload byte lengths, 32-byte `recipeHash`, 32-byte `payloadHash`, schema version, timestamp) with strict untrusted-input decode & SHA-256 verification. |
| `src/cache/MemoryDerivedCache.js` | Byte-budgeted in-memory LRU cache (`maxBytes`) for decoded CPU artefacts. |
| `src/cache/IndexedDbDerivedCacheStore.js` | Byte-budgeted IndexedDB store (`drusniel-derived-cache`) using `"relaxed"` durability, atomic readwrite transactions, high/low watermark LRU eviction, quota-error classification, and clean disposal. |
| `src/cache/DerivedCacheMetrics.js` | Per-product counters and rolling latency/byte telemetry (hits, misses, writes, evictions, corruption discards, quota skips, lookup/decode/generate/encode/write timings, saved generation ms), bridged to `PerfCounters`. |
| `src/cache/DerivedCache.js` | Tiered orchestrator (`MemoryDerivedCache` -> `IndexedDbDerivedCacheStore`), single-flight coalescing, admission policy (`minGenerateMs`, `maxBytes`), corruption quarantine/delete, and non-fatal fallback. |
| `src/cache/TerrainPageCodec.js` | Binary payload encoder/decoder & validator for `WorkerBackedWorldStore` terrain pages (typed arrays + scalar metadata, finite-float validation, dimension bounds). |
| `src/cache/TerrainPageRecipe.js` | Deterministic recipe builder for terrain pages from generator metadata, baseTerrain fingerprint, canonical `(chunkX, chunkZ)`, chunkSize, surfaceMask/seaDiffraction/vegetationScatter configs, and local sparse terrain overrides. |

## 3. Configuration (`editor.config.yaml`)

Opt-in / configurable `derivedCache` block validated by `src/config/validateDerivedCacheConfig.js` (invoked from `validateEditorConfig.js`):

```yaml
derivedCache:
  enabled: true
  memory:
    maxBytes: 67108864
  persistent:
    enabled: true
    backend: indexeddb
    maxBytes: 268435456
    highWatermark: 0.90
    lowWatermark: 0.75
  admission:
    minGenerateMs: 1.5
    maxWriteToGenerateRatio: 0.75
  records:
    maxBytes: 16777216
  integrity:
    hash: sha256
  concurrency:
    reads: 4
    writes: 1
```

## 4. Integration boundaries and invariants

1. **Authoritative state never lives only in DDC:** deleting the entire `drusniel-derived-cache` IndexedDB database changes performance only, never world state.
2. **Epoch & edit-state staleness:** `WorkerBackedWorldStore.requestWorkerPage()` checks `worldStateEpoch`, `baseTerrainRevision`, cancellation, and `pageEditsMatch()` both before and after any asynchronous DDC lookup; stale completions never activate or overwrite newer pages.
3. **Local invalidation:** terrain page recipes hash only the local sparse overrides within `(tileBounds, heightBounds)` for that chunk. Editing one cell invalidates only the pages whose dependency halo overlaps that cell.
4. **Non-blocking async publish:** generated pages return immediately for GPU upload; cache encoding and IndexedDB persistence run asynchronously in the background, gated by admission thresholds.
5. **Mountain morphology coexistence:** `PreparedMorphologyCache` remains intact and tested by `qa:mountain:cache`; future work may migrate it onto `DerivedCache` as its own domain (`drusniel.mountain-morphology`) once terrain-page DDC benchmarks are verified.

## 5. Staged rollout & verification

- **Stage 1 (complete):** Core `src/cache/` module, `derivedCache` config + validation, `TerrainPageCodec` + `TerrainPageRecipe`, `WorkerBackedWorldStore` integration, `PerfCounters` metrics, gzip compression + bomb protection, readonly parallel IDB reads, write backpressure, speculative write gating, and unit tests (`test/derived-cache-core.test.js`, `test/derived-cache-terrain.test.js`).
- **Stage 2 (complete — Chromium QA & 64×64 benchmark; headed WebGPU harness ready):**
  - Real Chromium IndexedDB browser QA (`npm run qa:ddc` / `scripts/run-ddc-browser-qa.mjs`): all 5 checks passing (`coldWriteAndDeterminism`, `warmReloadHits`, `corruptionQuarantineAndRecovery`, `multiTabConcurrentAccess`, `clearAndQuotaFallback`, 0 page errors).
  - Real Chromium 5×5 (25-chunk) `64×64` benchmark (`npm run qa:ddc:bench` / `scripts/run-ddc-bench.mjs`):
    - **Terrain pages (`drusniel.terrain-page`):** 2,977.1 ms cold generate vs 17.6 ms warm IDB lookup+decode (**169.15× faster**, 2,959.5 ms net saved; 641 KB stored, 82.2% gzip savings).
    - **Placement chunks (`drusniel.vegetation`):** 1,011.5 ms cold generate vs 13.4 ms warm IDB lookup+decode (**75.49× faster**, 998.1 ms net saved; 686 KB stored, 56.4% gzip savings).
    - **Total wall time (25 chunks × both domains):** 4,103.3 ms cold vs 35.3 ms warm reload.
  - `scripts/run-perf-qa.mjs` now supports `--ddc 0|1`, `--user-data-dir <dir>` (persistent IndexedDB across headed runs), and captures `report.derivedCache`. Full headed WebGPU A/B capture requires an interactive desktop foreground session on Windows (background sessions cannot steal foreground focus per `perf-browser-focus.mjs`).
- **Stage 3 (placement wired; settlements & HLOD wired):**
  - `PlacementChunkCodec` and `PlacementChunkRecipe` are wired into `PreparedPlacementStore.js` (with canonical override sorting, staleness/edit invalidation, and speculative priority write gating).
  - `SettlementSkylineCodec` / `SettlementSkylineRecipe` are wired into `SettlementPlanPreparation`; `HlodClusterCodec` / `HlodClusterRecipe` are wired into `RockClusterHlodView` and `CanopyStandHlodView`.
- **Stage 4 (correctness & concurrency hardening):**
  - **Immutable memory cache entries:** `MemoryDerivedCache` clones on `put` and `get` via `cloneForCache()` (`structuredClone`), and `DerivedCache.putAsync()` snapshots values before async encoding so downstream mutations (e.g. terrain edits) never alias cached entries; covered by edit/undo regression tests in `test/derived-cache-terrain.test.js`.
  - **Transactional IDB accounting & clear safety:** `IndexedDbDerivedCacheStore` updates `estimatedBytes`/`evictedBytes`/`evictedCount` only after `tx.oncomplete`, aborts writes exceeding `effectiveMaxBytes` via `tx.abort()`, and aborts active write transactions on `clear()`. The byte total is shared across tabs: a `__ddc_totals__` record in the `meta` store (no `lastUsed`, so the LRU index skips it) is read and rewritten inside every `put`/`delete` readwrite transaction, which IndexedDB serializes across tabs; a missing total (new database or after `clear()`) is rebuilt by the eviction scan. Covered by the two-tab test in `test/derived-cache-core.test.js`. `DerivedCache` tracks `clearEpoch` so pre-clear in-flight reads/writes cannot repopulate after `clear()`.
  - **Actual-cost write admission:** `DerivedCache` records actual `encodeMs + writeMs` EWMA per domain and enforces `admission.maxWriteCostMs` (`editor.config.yaml`, default `50` ms) and `maxWriteToGenerateRatio`.
  - **Remaining gaps:** optional OPFS/cloud backends (deferred per YAGNI), and interactive foreground WebGPU warm-vs-cold A/B capture (`npm run qa:perf -- --ddc 0|1`).
