# District-level settlement HLOD — implementation and acceptance

Status: implemented as an opt-in experiment on main. Native acceptance pending.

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

## Native verification

- Run npm test, npm run lint and npm run build.
- Capture disabled/enabled A/B on the same large city, hardware, render path, camera poses, weather and viewport at 2560x1440. Include approach, retreat, turning across district boundaries, teleport and floating-origin rebasing.
- Confirm no missing districts, no unacceptable massing overlap, no visible roofline popping, and correct shadowing and collision. Check repeated site adoption and eviction.
- Record skyline district count, visible districts, district proxy targets, house LOD acceptance/rejection reasons, actual draw calls, triangles, frame-time percentiles, worker latency and memory.
- Require a measurable approach improvement with no meaningful near-street regression before enabling the flag by default. This experiment does not establish performance gains yet.

No GitHub Actions were used.
