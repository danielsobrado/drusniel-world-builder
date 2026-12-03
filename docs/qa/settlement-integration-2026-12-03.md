# Settlement integration follow-up — 2026-12-03

Status: implementation on main; native acceptance pending.

## Changes

- True mono-pitch generated-house roofs, including high-side infill, verges, eaves and tile/batten geometry. Existing authored trade variants remain unchanged. Generated houses with cross wings retain their authored secondary cross roof; inspect the junctions visually.
- Prototype-local cavity visibility uses a bounded sparse surface sample field (0.25 m cells, capped occupancy and deterministic vertex/triangle sampling). This is an approximation, not ray-traced AO. Eave, foot and cavity strengths remain independently artist-tunable in settlement-visual-quality.yaml.
- Offset entrance positions and access reservations are shared by subsequent occupancy-based decoration. Settlement plan version 23 invalidates derived plans without changing the layout epoch. Grammar hashes are independent of trade key insertion order.
- Visual capture uses the actual GpuPassProfiler, explicitly requests WebGPU timestamp queries and measures p95 of fresh sampled render-pass durations. These durations exclude compute and uploads. Renderer-accounted memory is not total driver VRAM.
- Release capture requires the full 8-scene x 6-condition matrix plus 12 diagnostic views (60 captures), screenshot digests, 120 CPU frames per final view, at least 4 fresh GPU timestamp samples per final view, 30-second traversal, unchanged source and explicit visual approval.

## Evidence executed remotely

Sixteen focused JavaScript checks against fetched source passed: mono-pitch geometry in both orientations, legacy gable/hip geometry, cavity visibility and exclusion of foliage, offset entrance reservation, order-independent grammar hashing, artist AO configuration validation, complete capture matrix, duplicate capture rejection, insufficient GPU samples and traversal rejection, unresolved entrances, frozen source identity, and stale/absent GPU timestamp handling.

These are isolated source checks, not the installed project test suite. No native GPU render, dependency-backed tests, lint or production build was executed remotely.

## Local verification

```bash
git pull --ff-only origin main
npm run lint
npm test
npm run build
npm run check:settlement-doors
npm run check:settlement-gates
```

With the QA-capable development server available at the expected URL:

```bash
npm run qa:settlement:lab -- --release-acceptance --all-conditions --full-diagnostics --traversal --frames 120 --traversal-seconds 30 --out tmp/settlement-lab/release-1440p
```

After full-resolution image review, approve the report using scripts/review-settlement-visual-lab.mjs. Approval does not override other failures.

## Open acceptance risks

- Verify roof infill, cross-wing intersections, generated-door and window metadata, and settlement collision with all configured architecture variants.
- Profile cavity field construction and prototype residency on the target machine. Compare worker mesh-build latency, transferred bytes, shader compile time, vertex-buffer use, and city approach frame times. Do not assume faster rendering.
- Verify all door approaches, including the exits of turned staircases; unresolved entrances still block release.
- Authored trade-specific grammar, regional irradiance, connected courtyard/pedestrian networks, terracing fallback and settlement HLOD remain separate implementation work.
- Re-capture baselines after intentional configuration/grammar changes; do not weaken strict comparison contracts to accept incompatible evidence.

No GitHub Actions are used.
