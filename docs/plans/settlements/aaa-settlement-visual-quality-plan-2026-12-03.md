# AAA Settlement Visual Quality Plan — Corrective Audit & Reopened Roadmap

**Date:** 2026-12-03  
**Baseline:** `f41b5daa` → corrective audit pass after `df4a688d`  
**Status:** **REOPENED** — P0, P1–P3 foundations, P6–P8 baseline passes, and corrective geometry/determinism/harness fixes are landed; **P4 (Architectural Grammar), P5 (Terrain-Aware Urban Morphology), P9 (Walking Pipeline Unification), and P10 (Full-World 1440p Acceptance) remain OPEN**.

---

## 1. Honest Phase Status & Evidence Gate

No phase is marked complete merely because the app builds or a screenshot was captured. Each phase requires its original acceptance criteria to be verified.

| Phase | Status | Landed & Verified | Still Open / Unresolved |
| :--- | :--- | :--- | :--- |
| **P0 — Visual Quality Lab** | **Done (v2 harness)** | 8 plan-derived scenes × 6 conditions, `D28`–`D30` diagnostics, strict locked-camera vs. plan-derived modes, 2560×1440 default viewport, sustained traversal telemetry (`p50`/`p95`/`p99`, hitches, shader stalls, memory), commit SHA & dirty-tree recording. | Full 8-scene × 6-condition 1440p archive capture across multiple realms (beyond burg 18 Golden Street). |
| **P1 — Lighting, Shadows & AO** | **Partial / In Progress** | Decoupled urban `directional.shadow.intensity` (YAML-configured, preserves soft overcast/night & forest canopy floor); reined in unshadowed `buildingShadeEmission` / `PAVING_FILL`; fixed reversed `smoothstep`; moved `archAo` strictly to `aoNode` + indirect shade (no albedo baking or double-darkening). | Precomputed static architectural AO (eave/recess vertex or texture bake) and regional irradiance probes are not yet built. |
| **P2 — PBR Materials & Weathering** | **Partial / In Progress** | YAML-configured per-family roughness (`stone`/`mortar`/`wood`/`roof`), normal relief, mortar/cobble joint depth, and foundation-relative `footHeight` WSC soil/damp contact on retaining plinths. | Full Material Lab audit of every settlement texture set (albedo luminance normalization, height/parallax relief, climate/shade-orientation moss masks, damaged plaster, worn roof edges). |
| **P3 — Roads & Slope Foundations** | **Partial / In Progress** | Junction-tapered road crown & kerb gutters (validated within `(0.03, 0.10)` lift invariants); outward-wound slope-adaptive stone retaining plinths + door-aligned entry steps shared between `SettlementSite` rendering and `SettlementCollisionProvider` walkable colliders. | True physical curbstone geometry, drainage grates, rain-puddle rut accumulation masks, and terraced retaining walls between split-level lots. |
| **P4 — Architectural Grammar** | **OPEN (Not Complete)** | Only setback range widening (`SettlementPlots.js`) was touched — **this does NOT complete P4**. | Full deterministic architectural grammar (see §2 below). |
| **P5 — Urban Morphology** | **OPEN (Not Complete)** | Existing `SettlementSignature` grammars + widened setbacks. | Terrain-aware organic street curvature, courtyards, narrow pedestrian alleys, focal-point intersections, and height-stepped roofscapes (see §2 below). |
| **P6 — Street Storytelling** | **Partial / In Progress** | Domain-separated RNG streams (`SettlementPlanner.js`, `SETTLEMENT_PLAN_VERSION = 20`); street/doorway-cleared trade vignettes (`SettlementDecor.js`). | Deeper district/wealth/climate prop vocabularies (blacksmith forge stock, market awnings/baskets, laundry lines, carts, alley clutter) and economy-driven simulation linkage. |
| **P7 — Settlement Vegetation** | **Partial / In Progress** | Instanced `weedTuft` foundation/corner vegetation (3 variants, independent RNG stream) + raised wall ivy coverage. | Moisture/sunlight/traffic-driven settlement weed distribution, courtyard trees, gutter tufts, and full reuse of the shared meadow/understory vegetation pipeline. |
| **P8 — Clouds & Atmosphere** | **Partial / In Progress** | YAML-configured wider cloud edge detail (`DETAIL_CELLS: 4`, `DETAIL_SWING: 0.14`) and macro-mass-driven cloud self-shadow; reduced daytime street haze (`0.011`, spacing `24 m`). | Multi-weather cloud/fog/aerial-perspective validation across all 6 conditions (`morning`, `midday`, `sunset`, `night`, `overcast`, `rainy`). |
| **P9 — Post-Processing & Polish** | **OPEN** | Existing `cinematicFinish` (god-rays path) and `PostProcessingGraph` (AgX, TRAA, Bloom, GTAO). | Unify the active walking post-processing path so GTAO, AgX exposure, and climate color grading live in one calibrated pipeline without duplicating passes. |
| **P10 — Full-World Acceptance** | **OPEN** | Golden Street 1440p + sustained traversal capture on burg 18. | Multi-realm 2560×1440 RTX 4080 acceptance across `≥ 60 FPS`, GPU `≤ 12 ms`, p95 `≤ 16.7 ms`, p99 `≤ 25 ms`, cold startup `≤ 20 s`, warm `≤ 5 s`, GPU memory `≤ 12 GB`, zero LOD popping, zero exploration shader stalls. |

---

## 2. Grounded Implementation Plan for Unfinished Architectural & Morphology Phases (P4–P5 & Precomputation)

### 2.1 Deterministic Architectural Grammar (P4)
Built strictly on the semantic workshop framework (`docs/guides/workshop/workshop-geometry-framework-2026-08-19.md`), never via mesh-to-component inference:
1. **Semantic Building Grammar Schema (`config/settlement-architecture-grammar.yaml`)**:
   - Define deterministic rules keyed by `(culture, wealthTier, tradeKind, climate)`:
     - **Foundations**: flush sill, raised stone plinth, terraced cellar plinth, timber stilts (wetland/quay).
     - **Wall layering**: full stone, stone-base + half-timber plaster upper, full timber, mixed repair patches.
     - **Roof forms**: gable, hip, cross-gable, shed extension, dormers, varied pitch & ridge orientation.
     - **Openings & entrances**: recessed lintel doors, covered porches, timber awnings, shuttered/arched/lattice windows.
     - **Extensions & chimneys**: lean-to workshops/woodsheds, overhanging jettied upper storeys, stone vs. brick chimneys positioned by hearth room plan.
2. **Semantic Workshop Component Reuse**:
   - Author reusable semantic sub-assemblies (porch, dormer, lean-to shed, jetty overhang, stepped gable, chimney stack) inside `src/editor/workshop/` (`ProceduralWorkshopComposition` → `ResolvedWorkshopModel` → `GeometryPlan`) rather than one-off archetype branches.
   - Keep variant counts bounded per `(style, kind)` pool so `SettlementDrawGroups` (`drawIndirect`) stays under budget while multiplying visual combinations via deterministic per-placement attachment sets and weathering/palette variation.
3. **Roof & Facade Composition**:
   - Enforce architectural proportion rules (e.g., upper-storey jetty overhang only on townhouses/taverns in core/wealthy districts; smithies get wide covered forge lean-tos and heavy stone chimneys; poor cottages stay low single-storey with weathered plaster and patched roofs).

### 2.2 Terrain-Aware Urban Morphology (P5)
Preserving Azgaar burgs, major road graphs, coastlines, and regional identity as canonical truth:
1. **Contour-Following Local Streets**:
   - Bend secondary lanes and ring streets gently along terrain elevation contours when slope exceeds `10%`, eliminating deep artificial cuts and exposed triangular embankments.
2. **Organic Courtyards, Alleys & Setback Hierarchy**:
   - Group core residential blocks around shared interior courtyards accessed via narrow `2.2–3.0 m` pedestrian alleys (`kind: 'alley'`).
   - Drive setbacks by district & trade (flush terraced shops on market approaches; recessed garden-front cottages on outskirts; walled manor/keep courtyards in wealthy quarters).
3. **Landmarks & Visual Focal Points**:
   - Align major street sightlines toward civic landmarks (keep, chapel spire, market hall, fountain, or fortified gatehouse) at primary intersections, with stepped roof heights climbing toward the civic core.

### 2.3 Precomputed Static Detail & Hierarchical LOD (HLOD)
1. **Static Occlusion & Detail Baking**:
   - Bake per-variant architectural cavity/eave/recess AO in `settlementMesh.worker.js` during variant generation (stored in vertex attributes, zero runtime GPU pass).
2. **Seamless HLOD Continuity**:
   - Match far-tier shells and `SettlementSkyline` massing to the exact graded roof/wall palettes and weathering luminance of near-tier variants so approaching a settlement never pops from a bright flat proxy into a darker shaded building.
   - Cluster mid-distance street blocks into merged static HLOD batches (`SettlementDrawGroups` far tier) with conservative frustum + distance culling.

---

## 3. Explicitly Tracked Unresolved Issues

1. **Walking Post-Processing Split:** `editor.config.yaml` routes walking mode through `cinematicFinish` (god-rays pipeline with half-res `contactOcclusion` GTAO) rather than the full `PostProcessingGraph`; unifying both paths is deferred to P9.
2. **High-Slope Embankments Between Lots:** `SettlementFoundationGeometry` grounds individual sloped buildings with stone retaining plinths and walkable steps, but steep road-to-lot cut banks between adjacent buildings still expose bare terrain until P3/P5 terraced retaining walls and contour-following streets land.
3. **Precomputed Irradiance & Cavity AO:** Current urban indirect lighting relies on `SettlementGroundBounce` + `buildingShadeEmission` + screen-space GTAO; baked per-variant architectural AO and regional irradiance probes remain open in P1.
4. **Full 8-Scene × 6-Condition 1440p Matrix:** Only the Golden Street 4-scene midday + traversal verification is run in this pass; full multi-weather, multi-realm 1440p hardware acceptance remains part of P10.
