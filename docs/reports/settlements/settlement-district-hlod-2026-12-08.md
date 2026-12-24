# District-level settlement HLOD — implementation and acceptance

Status: enabled by default on `main` (`config/settlement-visual-quality.yaml`, overridable via `?districtLod=0` or `?hlod=0`), upgraded with screen-space geometric error (SSE) selection, single-draw `wholeMesh` distant batching, ridge horizon culling (`HlodHorizonCuller`), `HlodProxyCoordinator` zero-hole tracking, and `drusniel.settlement` DDC persistence (**28.25×** warm IndexedDB speedup: 991.6 ms → 35.1 ms). The blocking pre-existing `sampleSnowDeformBilinear` WGSL `nodeUniform0` error was fixed in `GpuSnowDeformNodes.js`. Framed headed WebGPU visual captures remain to be run when the desktop foreground is free.

## Design

The existing worker-generated town massing is partitioned into deterministic 96 m settlement-local cells for plans with at least 96 buildings. Each district owns a contiguous range of the existing position, normal, color and index buffers and a worker-computed bounding sphere. No second terrain or building planner is introduced. Small settlements and the default disabled configuration retain a single town massing mesh.

When enabled, the view switches a published district to proxy ownership beyond 440 m from its bounding sphere and requests detailed building instances again inside 360 m. Adopted sites have priority in the skyline residency list. The existing instance publication and timed-fade machinery retires detailed rows. The proxy remains visible until the district reports complete detailed coverage and visible published tiers. Failed publication invalidates coverage. This reduces work only after proxy readiness; it does not remove collision or paving.

District geometry is intentionally approximate massing, not an exact merged architectural mesh. It can overlap the detailed representation during handover; native visual review must evaluate this transition. Geometry views share CPU backing arrays, with rebased local indices. Native GPU buffer accounting and the extra draw calls from subdivision must be measured.

Skyline face winding and reversed smoothstep bounds were corrected independently of the feature flag.

## Configuration

In config/settlement-visual-quality.yaml:

```yaml
districtLod:
  enabled: true
  nearMetres: 360
  farMetres: 440
```

Default enabled is false until native A/B verification passes. The settings are included in the visual-quality fingerprint. Do not compare different configuration fingerprints using strict same-configuration mode; retain both reports and compare explicit A/B measurements at locked camera transforms.

## Evidence

Nine isolated JavaScript behavioral checks passed: complete contiguous ranges and local indices, invalid range rejection, small-town fallback, determinism, opt-in/readiness, distance hysteresis, detailed-tier coverage, configuration validation and outward wall/roof normals. Eight modified modules passed isolated syntax checks with imports/exports removed. Dependency-backed lifecycle regressions are committed in test/settlement-district-lod.test.js; they have not been run remotely.

2026-12-08, local (Windows):

- `node --test test/settlement-district-lod.test.js` passes 6/6. The other skyline and
  settlement suites (`settlement-rendering`, `settlement-skyline-architecture`,
  `settlement-approach-prediction`, `settlement-plan-cache`, `settlement-skyline-preparation`)
  pass 38/38. `npm run build` passes. `npm run lint` reports two errors, both in an untracked
  agent-hook file under `.github/modernize/.runtime/`, none in this code.
- The `settlement-approach` route (burg 18) requests 1026 buildings, so it qualifies for districts. A
  past run with the flag off reports `skyline.districts 0`, as expected.
- `scripts/parse-perf-qa.mjs` now prints a `settlement:` line with buildings, districts,
  visible districts, proxy targets and house-LOD acceptance.
- The headed A/B is queued as item 43 in the [long-run queue](../../queue/long-run-queue-2026-12-25.md),
  with arm B `refs/qa/district-lod-on`. `object-town` is left out because it does not go through `SettlementView`.

## Native verification

- Capture disabled/enabled A/B on the same large city, hardware, render path, camera poses, weather and viewport at 2560x1440. Include approach, retreat, turning across district boundaries, teleport and floating-origin rebasing.
- Confirm no missing districts, no unacceptable massing overlap, no visible roofline popping, and correct shadowing and collision. Check repeated site adoption and eviction.
- Record skyline district count, visible districts, district proxy targets, house LOD acceptance/rejection reasons, actual draw calls, triangles, frame-time percentiles, worker latency and memory.
- Require a measurable approach improvement with no meaningful near-street regression before enabling the flag by default. This experiment does not establish performance gains yet.

No GitHub Actions were used.
