# Settlement hillside accessibility and house LOD

## Changes

- House far tiers use the same seeded workshop recipe with detail 1 rather than removing wood and other material families from the detailed mesh. Candidate tiers require at least 15% triangle savings, a matching overall envelope, and matching stone, mortar, timber, roof and recess envelopes. The complete near geometry remains available when a reduction is rejected or generation fails.
- Preparation status includes accepted/rejected house LOD counts, rejection reasons and prototype triangle totals. These totals are not per-frame triangle counts.
- Ordinary street-facing buildings may adjust their pad toward the street elevation by at most 0.75 m, subject to a 3.2 m corner cut/fill bound. Flat sites and landmark pads are preserved. Building footprints, street centerlines and the layout epoch are unchanged; derived plan version is 24.
- Foundation planning no longer treats an uphill obstruction as accessible, including when no plinth is required. Valid stair flights expose their final exit position. Entrance walks and decoration clearance use that exit, and unresolved entrances do not receive a misleading paved access route.

## Verification

13 isolated behavioral source checks passed, plus two static integration checks. Regression tests were added to tests/settlementAaaVisualQuality.test.js. The dependency-backed test suite, lint, production build and GPU measurements have not been executed in the remote environment.

## Local acceptance

Run the repository's full tests, lint and build. Run the settlement visual laboratory at 1440p. Inspect the timber-house LOD transition from both directions, compare accepted/rejected prototype counts, worker construction latency, transferred bytes, GPU residency and actual approach frame times. A candidate can satisfy envelope checks yet still have visible differences; an accepted LOD is not visual approval. A rejected candidate retains full geometry and may cost more to render than the former incomplete far shell.

Verify character traversal through stair landings, terrain around the shifted pad, and the full exit-to-street route. Pad adjustment is a bounded first-pass improvement, not a complete terracing or path-routing solver. Remaining blocked entrances must be resolved or reported; route reservation alone does not prove navigability.

No GitHub Actions were used.
