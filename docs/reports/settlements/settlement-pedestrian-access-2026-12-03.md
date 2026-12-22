# Pedestrian access and courtyard morphology

Status: implemented on main; native acceptance pending.

## Implementation

- Entrance access uses the real door or final stair exit. A recessed doorway first leaves its reserved plot through a short outward corridor. A staircase path begins in its exit direction rather than crossing the last tread backwards.
- A bounded deterministic local search attempts direct routes and lateral detours. Full-width corridor footprints are checked against occupied plots, fields and staircases; center and edge terrain samples reject invalid land, non-finite heights and excessive longitudinal or cross slope. Initial policy: 1.6 m nominal width, 0.75 m sample spacing, maximum 40% grade, maximum 36 m path. These values are centralized in SettlementPedestrianRoutes.js, not yet externally configurable because the planner needs identical worker and main-thread inputs.
- Valid paths reserve access before decoration. A failed route is omitted and its building index is reported in unresolvedAccessRoutes. Release QA requires this evidence and rejects unresolved routes in the evaluated settlement.
- Existing pedestrian alley ends may connect to a nearby street (within 24 m of the end), or, when space is available, a small paved courtyard. Both the existing alley and the new link must pass corridor tests. Courtyards have a 3.5 m nominal radius and the existing 2.2 m paved apron, with at most four new courtyards per settlement. They use the existing paving and terrain coverage pipeline, with access reservations excluding subsequent decoration.
- Major roads, building footprints, settlement anchors, original market squares and the layout epoch are unchanged. Derived settlement plan version is 26.

## Verification

Five isolated behavioral test groups passed with 17 assertions, using the fetched geometry, occupancy, pedestrian route and courtyard source modules. Eleven modules passed isolated syntax checks before the final small validation adjustment; the changed route and courtyard modules were then loaded and exercised again. The first four groups are committed as test/settlement-pedestrian-routes.test.js.

## Acceptance requirements

Run npm test, npm run lint and npm run build. Compare plan fingerprints, generation time and unresolved access counts on representative flat, coastal, mountainous and dense settlements. Inspect the entire corridor in native gameplay, including stair exits, paved junctions, near-building occlusion and vegetation clearance. Verify the new courtyard discs do not create surface overlap or terrain artifacts.

This is not a general navigation mesh, wheelchair-accessibility standard, terrain terracing solver or guarantee of reachability across the whole city. Existing unwalkable alleys are not extended but are not removed or rebuilt; stairs and blocked routes still need a more comprehensive repair strategy. Actual path search cost and visual improvement have not been measured locally. No GitHub Actions used.
