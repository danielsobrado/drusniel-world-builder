# Trade architecture and façade integration

Status: implementation on main; dependency-backed geometry and native visual acceptance pending.

## Changes

- Authored shop, smithy, bakery, tavern (including deck tavern) and warehouse recipes now consume the settlement grammar's entrance treatment through the existing prototype worker and synchronous fallback.
- Trade prototype identity includes only the supported entrance and chimney crown settings, rather than multiplying authored variants by unused wealth-tier roof and wall choices. Warehouses omit the unused chimney setting.
- The entrance builder follows the resolved front-door opening, checks headroom and lateral clearance, and creates a shallow boarded awning, a longer cantilevered porch canopy, or a timber lintel. It never adds posts into the door corridor. Stone steps remain owned by foundation planning.
- Added façade geometry is staged separately and accepted only if its complete bounds are contained by the original house envelope and remain above the doorway head. Rejected candidates are disposed and the authored building retained. This preserves the original recentering for façade additions.
- Trade chimney crown choices adjust the number of flue pots. Forge stacks remain recognizable, double-hearth crowns use two pots, stone-stack crowns use one, and none uses zero pots. Authored masonry chimney bodies remain intact; these options do not create actual additional hearths or remove whole chimneys. Changed crown geometry uses an isolated seed lane and preserves the authored subsequent masonry seed sequence.
- Existing authored roofs, window positions, building plots and ground plan are not redesigned. Existing generated-house roof and upper-wall grammar remains separate.

## Evidence

Three isolated source-level test groups (21 assertions) passed before the final warehouse-key simplification; seven modules passed isolated syntax checks with imports/exports removed. The final warehouse change removes an unused key field and has a corresponding regression. The dependency-backed mesh test in test/settlement-trade-architecture.test.js checks actual shop vertex count, door pivot and horizontal-envelope parity. It has not been executed remotely.

## Native verification

Run npm test, npm run lint, npm run build, and the existing settlement door/window metadata checks. Exercise every authored trade variant across settlement styles and compare actual door positions, horizontal bounds, canopy acceptance, chimney silhouettes, near/far geometry and memory. Confirm no canopy overlaps an opening, obstructs traversal or protrudes beyond the reserved footprint. Verify that additions rejected by the conservative envelope gate fall back to the original design.

Capture street-level and approach views using the existing visual lab. Do not claim a visual-quality or performance improvement until the native comparison passes. Full roof grammar for authored trades, actual hearth construction, regional lighting, architecture-aware distant massing and comprehensive terracing are still pending.

No GitHub Actions used.
