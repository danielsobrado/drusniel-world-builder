# Startup Shader & Terrain Pipeline Optimization (2026-12-02)

## Summary of Changes on `main`

Building on `cb5e911c`, `9668d424`, `d37b3279`, and `f868da65`, this pass completes the missing high-priority startup shader roadmap items:

- **P0 — WebGPU Shader & Pipeline Complexity Profiler**: Added [ShaderComplexityProfiler.js](../src/render/diagnostics/ShaderComplexityProfiler.js), attached automatically on WebGPU when `?shaderProfile=1` or `?profile=1` is present (`window.__shaderProfiler.getReport()`), plus the repeatable QA runner [run-shader-profile-qa.mjs](../scripts/run-shader-profile-qa.mjs). Tracks WGSL bytes, function count, texture sample count, variable count, shader source hashes, pipeline descriptor hashes, duplicate shaders/pipelines, and async completion times.
- **P1 — Regional Terrain Profiles Enabled by Default**: Benchmarked `?regionalTerrainProfiles=1` on headed RTX 4080 WebGPU and enabled `regionalTerrainProfiles: true` in [render-enhancements.yaml](../config/render-enhancements.yaml) and [RenderEnhancements.js](../src/config/RenderEnhancements.js) (opt-out via `?regionalTerrainProfiles=0`).
- **P2 — WGSL Deduplication & Regression Fix**:
  - Reverted the broken `bilinearLoadWgsl` `wgslFn` call in [TerrainSlotBindings.js](../src/editor/materials/TerrainSlotBindings.js) (introduced in `f868da65`, which emitted 5 `THREE.TSL: The number of provided parameters is less than the expected number of inputs in 'Fn()'` errors per terrain compile).
  - Shared `powder` and `snowWeight` intermediate variables in [terrainMaterial.js](../src/editor/terrainMaterial.js) across coat coverage, snow lighting, and frost shading.
- **P3 — Terrain Shadow & Reflection Simplification**: Added `'terrain'` to [OpaqueShadowColor.js](../src/render/shadows/OpaqueShadowColor.js) and marked Near, Medium, and Far terrain materials with `markOpaqueShadowColor(material, 'terrain')` so any shadow pass strips the terrain color graph while preserving `positionNode` displacement. Reflection passes already use [TerrainReflectionMaterial.js](../src/editor/materials/TerrainReflectionMaterial.js).
- **P4 — 3-Tier Near / Medium / Far Terrain Shaders**: Added [TerrainMediumMaterial.js](../src/editor/materials/TerrainMediumMaterial.js) (baked macro color, decoded `farNormal`, baked snow/wetness grading, forest floor fill, valley fog, cloud shadows, jungle mist — omitting near-only footprints, puddles, snow deformation, micro-grain, coast swash, and glacier detail) and wired Chebyshev chunk distance selection in [InfiniteTerrainView.js](../src/editor/InfiniteTerrainView.js): Near (`<= 1`), Medium (`=== 2`), Far (`>= 3`).

## RTX 4080 Headed WebGPU Measurements

Captured with `node scripts/run-shader-profile-qa.mjs --headed --url http://127.0.0.1:4189` (fresh browser context, network cache disabled, native WebGPU, zero browser errors):

| Metric | `regionalTerrainProfiles=0` | `regionalTerrainProfiles=1` (now default) | Delta |
| --- | ---: | ---: | ---: |
| **Navigation to first frame** | **21,295.8 ms** (21.30 s) | **16,747.1 ms** (16.75 s) | **-4.55 s (-21.4%)** |
| Navigation to assets ready | 7,427.2 ms | 7,617.5 ms | +0.19 s |
| `terrain.uploads` (spawn ring) | 914.3 ms | 992.7 ms | +0.08 s |
| `warmup.postCompile` | 0 ms (merged into parallel warmup) | 0 ms | — |
| `warmup.parallelPipelines` | 11,756.8 ms | 7,179.7 ms | **-4.58 s (-39.0%)** |
| Slowest async pipeline (`maxAsync`) | 11,152.0 ms | 6,961.9 ms | **-4.19 s (-37.6%)** |
| Largest terrain fragment WGSL | 566.7 KB (4,142 vars, 160 samples) | 341.8 KB (2,391 vars, 130 samples) | **-224.9 KB (-39.7%)** |
| Total WGSL across boot | 8,903.6 KB (433 modules, 3 dup) | 8,366.4 KB (429 modules, 3 dup) | -537.2 KB |
| Total pipelines | 243 (233 unique, 10 dup) | 241 (231 unique, 10 dup) | -2 |

### Reproducing

```powershell
npm run build
npx vite preview --port 4189 --host 127.0.0.1
node scripts/run-shader-profile-qa.mjs --headed --url http://127.0.0.1:4189 --out tmp/shader-profile-default.json
```
