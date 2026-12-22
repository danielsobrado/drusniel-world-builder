# Foliage LOD Fidelity & Shadow Separation Roadmap

**Date:** 2026-12-01  
**Baseline:** `eb6437b2` on `main` (C2 foliage lighting retained as production baseline)  
**Related docs:** [foliage-lighting-2026-12-01.md](../../guides/vegetation/foliage-lighting-2026-12-01.md), [long-run queue](../../queue/long-run-queue-2026-12-23.md), [perf-qa-2026-12-22.md](../../guides/qa/perf-qa-2026-12-22.md), [lod-transitions/](../lod-transitions/)

---

## 1. Executive Summary & Baseline Verdict

**C2 is locked as the production foliage lighting baseline** (`CROWN_FILL` 0.88, `CROWN_BOUNCE` 1.65 in [foliageLight.js](../../../src/editor/stylized/forest/foliageLight.js), `leafShadowTransmittance: 0.15` in [editor.config.yaml](../../../editor.config.yaml)). We will not continue tuning global lighting constants.

- **Confirmed C2 performance (RTX 4080, 1280×720 headed WebGPU):** no regression beyond run-to-run noise (`chunk-cross` GPU P50 3.82 → 3.83 ms, frame P95 20.1 → 19.6 ms, P99 32.0 → 32.6 ms; `bog-cross` GPU P50 5.30 → 5.30 ms, frame P99 27.5 → 27.7 ms; 140 render pipelines unchanged).
- **Reporting caveat:** per §5.1 of [foliage-lighting-2026-12-01.md](../../guides/vegetation/foliage-lighting-2026-12-01.md), the historical P90 (+9.3%) and clipping-delta numbers had a summary-script denominator bug; this does not change the C2 approval verdict.
- **Next dedicated phase (P0):**
  1. **Track 1 — Foliage LOD proxy fidelity & near → proxy → impostor transitions** (geometry, silhouette/gaps, baked surface detail, and closing remaining brightness outliers).
  2. **Track 2 — Separating foliage shadow transmission from building shadows** (keeping `leafShadowTransmittance` soft under canopies without lifting foliage standing inside opaque building shadows).

### Key Codebase Finding (Where Proxies Actually Render Today)

An audit of [editor.config.yaml](../../../editor.config.yaml) (`lod.tree` / `lod.bush`) and [TreeLodAssembler.js](../../../src/editor/stylized/TreeLodAssembler.js) reveals an important asymmetry between trees and bushes:

| Asset class | Configured bands (`editor.config.yaml`) | When mesh proxies actually appear in gameplay |
|---|---|---|
| **Trees** | `meshRadius: 1`, `proxyRadius: 1`, `impostorRadius: 5`, `forceNearWithinMeshRadius: true`, `nearPixels: 32`, `proxyPixels: 8`, `impostorPixels: 2` | The normal proxy band is **already collapsed** so validated impostors (`8×2` grid, `128×128` tiles) take over directly after the near ring. Tree mesh proxies ([StylizedProxyGeometry.js](../../../src/editor/stylized/lod/StylizedProxyGeometry.js)) appear only as **fallbacks**: `ageClass === 'dead'`, `foliageDensity < 0.35`, vertical morph `> 1.45` (`isTreeImpostorMorphologyCompatible`), or missing/unloaded impostor atlases. |
| **Bushes** | `meshRadius: 1`, `proxyRadius: 2`, `forceNearWithinMeshRadius: true`, `nearPixels: 12`, `proxyPixels: 3` | **Actively rendered in normal gameplay** across the outer resident ring (`proxyRadius: 2`). Bushes have **no impostors**, so the swap from leaf cards to solid polyhedral hulls ([BushRenderAssets.js](../../../src/editor/stylized/BushRenderAssets.js)) is directly visible in play. |

**Architectural implication:** Before building an expensive baked-hull pipeline for all 40 tree prototypes, we must verify in moving-camera captures how often and at what screen size tree proxies actually appear versus impostors—and weight our P0 proxy-representation investment toward **bushes** (active in ring 2), **tree fallback cases** (sparse/dead/tall), and **near → impostor quality & handoff**.

---

## 2. Phase 0 — Verification Gate (Finish Open Evidence First)

Before committing to shader or asset-pipeline changes, close the two queued QA items in the [long-run queue](../../queue/long-run-queue-2026-12-23.md) (requires user go-ahead when the PC is free for headed GPU runs):

1. **Complete Queue Item 11 (Moving-camera LOD comparison, noon & sunset):**
   - Serve frozen `7fba7fe8` on port `5251`, resume `tmp/item11/motion-B` against `tmp/item11/poses.json`, and run `compare-world-visual-tree-scenes.mjs` against `tmp/item11/motion-A`.
   - **Questions to answer:**
     - Do any moving-camera clips cross a tree-proxy fallback distance, or are visible pops actually **near → impostor** transitions?
     - How prominent are **bush near → proxy** transitions in ring 2 during normal movement?
     - What is the actual screen-space pixel height of proxies and impostors at swap distance?
2. **Complete Queue Item 10 (Building-shadow check on `B18/C01`):**
   - Run `run-vegetation-visual-lab.mjs` on `B18/C01` with `config/qa/foliage-c2-checks.yaml` at hours `9`, `12`, and `16` (C2 `τ = 0.15` vs. `no-leaf-shadow`).
   - **Question to answer:** Do bushes or low crowns standing inside a building or wall shadow visibly glow against adjacent grass? This gates the scope of Track 2.

---

## 3. Track 1 (P0) — Foliage LOD Proxy Fidelity & Transitions

### 3.1 Phase 1A — Close Remaining Static Calibration Outliers (Low Risk, No Pipeline Change)

Target: bring all static gallery proxy-to-near luminance ratios within **0.90–1.10×** (currently 0.78–1.49× across sheets).

1. **Dormant winter shrubs (sheet `24–25`: 1.49× → ~1.0×):**
   - **Root cause:** [winterVegetationPrototypes.js](../../../src/editor/stylized/flora/winterVegetationPrototypes.js) uses procedural vertex colours (`vColor`, dark woody stems + bright snow tufts) with no texture atlas, so `sourceMaterial.userData.proxyBands` is `undefined`. In [BushRenderAssets.js](../../../src/editor/stylized/BushRenderAssets.js) (`createBushProxyMaterial`), the missing bands fall back to the green `resolveFoliagePalette` ramp, brightening and tinting dormant winter shrubs.
   - **Fix:** Compute vertex-colour luminance/saturation bands (reusing [meanVertexColor.js](../../../src/editor/stylized/forest/meanVertexColor.js) or a small quantile helper) on winter prototypes and publish them to `userData.proxyBands` (or a dedicated vertex-coloured proxy path) so the proxy preserves the brown-bark + snow-tuft value balance.
2. **Boreal pine group (sheet `12–15`: 1.32× → ~1.0×):**
   - **Root cause:** Even after switching `boreal-pine.glb` to `crownProfile: broadleaf` (`7fba7fe8`), the rounded solid hull still averages ~32% brighter than the near needle clusters.
   - **Fix:** Audit `tree-proxy-12-15` in `StylizedProxyGeometry.js` (`matchCanopyVisibility` and `proxyCrownBase`) to verify whether the remaining delta comes from needle-card alpha porosity (sky/dark-interior gaps) or `canopyVisibility` scaling, and calibrate accordingly.
3. **Sparse swamp crowns (0.78×):**
   - Solid hulls read darker than airy swamp crowns with see-through gaps; resolved structurally in Phase 1B.

### 3.2 Phase 1B — Proxy Representation Architecture (Precomputed Textured Proxies vs. Hybrid Impostors)

Flat-valued solid hulls lose silhouette irregularity, internal sky gaps, leaf-scale contrast, and curved trunk form. We evaluate three candidate architectures:

| Option | Approach | Pros | Cons / Risks |
|---|---|---|---|
| **P1: Precomputed Textured Proxy Hulls** | Offline bake of near-mesh foliage onto fitted low-poly shells or layered card-shells: packed RGBA maps for graded albedo + pigment variation, alpha-cutout coverage/silhouette gaps, internal occlusion, and macro normals. Dynamic sun, wind, wetness, snow, and WSC contact stay live. | Preserves silhouette, internal gaps, and texture contrast from arbitrary 3D angles (including aerial/steep pitch); works cleanly for bushes (which have no impostors) and mid-range trees. | Requires a new offline baker, UV-unwrapped/layered proxy meshes, extra KTX2 atlas VRAM, and alpha-test overdraw in the proxy pass. |
| **P2: Expanded Impostor Coverage (Near → Impostor for Trees)** | Keep tree `proxyRadius: 1` collapsed. Broaden `isTreeImpostorMorphologyCompatible` (or bake dedicated sparse/dead variants) so almost no live tree falls back to a solid hull. Spend the texture budget upgrading impostor quality (e.g., `256px` tiles or improved normal/alpha encoding and edge dissolve). | Reuses the existing [TreeImpostorBaker.js](../../../src/editor/stylized/impostor/TreeImpostorBaker.js) / [TreeImpostorMaterial.js](../../../src/editor/stylized/impostor/TreeImpostorMaterial.js) pipeline; zero new mesh-proxy shader variants; lowest triangle count and GPU cost. | Does **not** solve bush proxies (ring 2); billboards still show view-angle stepping at steep pitch or very close range if `meshRadius` is small. |
| **P3: Hybrid Strategy (Recommended)** | **Trees:** adopt **P2** as the primary distant/mid representation (eliminate solid-hull fallbacks for sparse/tall trees; refine impostor tile resolution & handoff) + lightweight alpha-cutout/textured card-cluster fallback for dead/missing-atlas trees. **Bushes:** adopt **P1** (alpha-cutout textured proxy shells or crossed foliage cards baked/mapped from the bush's own atlas + internal occlusion) for ring 2 (`proxyRadius: 2`). | Puts GPU and engineering budget where players actually see proxies (bushes + tree fallbacks) without maintaining two redundant full-scale baked pipelines for all 40 trees. | Two distinct paths (bush textured proxy vs. tree impostor), though both share the same live `FoliageNodeMaterial` lighting graph. |

**Decision milestone:** Confirm **P3** (or promote **P1** for trees if Phase 0 moving-camera captures show tree impostor popping at `meshRadius: 1` that requires a true 3D mid-ring proxy).

#### Precomputed Textured Proxy Data Contract (for P1 / Bush Proxies & Tree Fallbacks)

To keep dynamic lighting, time-of-day, weather, and C2 calibration decoupled from baked data:
- **Baked offline (unlit, source-signature-hashed):**
  - `RGB`: graded base albedo with pigment & cluster-scale variation (or pre-grade source albedo if live `canopyGrade` stays dynamic).
  - `A`: leaf coverage / alpha-cutout mask (preserving crown silhouette irregularity and internal gaps).
  - Optional packed auxiliary map (or vertex attributes): internal sky visibility (`canopyVisibility`) + macro normal perturbation.
- **Computed live (never baked):**
  - Direct sun + CSM shadow, `CROWN_FILL` / `CROWN_BOUNCE`, wrapped diffuse, transmission, rim glow, WSC ground contact, wetness, canopy snow, wind sway, and atmospheric perspective.
- **Asset & memory rules:** Pack greyscale channels tightly into KTX2 (matching the repo's texture discipline), load on demand per resident biome variant, and reuse the existing `TreeImpostorManifest` source-signature pattern so stale bakes are caught by CI/validation.

### 3.3 Phase 1C — Near → Proxy → Impostor Transition Polish

Coordinated with [docs/plans/lod-transitions/](../lod-transitions/):
1. **Dithered handoff continuity:** Verify `orientedScreenDitherThreshold` ([screenDither.js](../../../src/editor/stylized/lod/screenDither.js)) and `transitionMs` (`320 ms` trees, `220 ms` bushes) show no double-darkening or haloing when alpha-cutout proxies or impostors cross-fade against near meshes.
2. **Wind & silhouette registration:** Confirm proxy wind sway ([StylizedProxyGeometry.js](../../../src/editor/stylized/lod/StylizedProxyGeometry.js) `foliageWindPosition`) and impostor sway ([TreeImpostorMaterial.js](../../../src/editor/stylized/impostor/TreeImpostorMaterial.js)) match near-mesh amplitude and phase, and verify curved trunks on near trees do not visibly snap to straight cylinders on fallback proxies.
3. **Impostor fidelity check:** Evaluate whether `128px` (`8×2`) impostor tiles are the limiting factor in forest-edge/mid-distance silhouettes; if so, benchmark `192px` or `256px` KTX2 atlases (VRAM + GPU P50/P99) before adding a separate tree proxy tier.

---

## 4. Track 2 (P0) — Separating Foliage Shadow Transmission from Building Shadows

### 4.1 Problem Statement

In [foliageCalibration.js](../../../src/editor/stylized/forest/foliageCalibration.js), `applyLeafShadowTransmittance` wraps `material.receivedShadowNode` on every foliage receiver (tree crowns, proxies, impostors, and all understory materials):

```js
// Current: receiver-side lift on the single scalar CSM shadow term
const soften = shadow => float(1).sub(float(1).sub(shadow).mul(tau.oneMinus())); // s + τ(1 - s)
```

Because [CascadedSunShadows.js](../../../src/render/shadows/CascadedSunShadows.js) renders a single 2-cascade depth-only shadow map (`CSMShadowNode`), the receiver cannot distinguish whether `shadow = 0` was cast by a translucent leaf card or an opaque stone wall/roof. Consequently, a bush standing in a building's shadow gets lifted by `τ = 0.15` while the grass and ground beside it do not.

### 4.2 Candidate Solutions

| Option | Mechanism | GPU / Pipeline Cost | Visual Fidelity & Trade-offs |
|---|---|---|---|
| **S1: WSC Canopy-Gated Receiver Transmittance (Recommended First)** | Modulate `τ` by local canopy context already sampled in [WorldSurfaceContextState.js](../../../src/editor/stylized/worldSurfaceContext/WorldSurfaceContextState.js) (`wsc.canopy`, eco channel `G`, 0..1): `τ_eff = τ * smoothstep(0.05, 0.35, wsc.canopy)` for understory/bush receivers (and optionally gate low tree crowns). | **Zero extra passes, zero extra textures, zero new shader variants** (1–2 ALU ops; `wsc` is already sampled by understory materials). | Immediately eliminates glowing bushes in open town squares / beside walls where `wsc.canopy ≈ 0`, while preserving C2 lift inside forests. *Edge case:* a bush standing simultaneously under a tree canopy *and* in a building shadow still receives `τ`. |
| **S2: Caster-Side Stochastic / Dithered Leaf Shadow Cutout (Fallback / Upgrade)** | Move transmittance from receiver to **leaf casters**: in the shadow-depth pass, discard ~15% of leaf-card shadow fragments using a world-space or cascade-stable blue-noise/hash pattern so PCF averages to ~0.15 transmission, while opaque building casters remain 100% solid. | **Zero extra shadow passes**; small fragment ALU in foliage shadow-depth shader only. | Physically separates foliage shadows from building shadows for **every** receiver (crowns, bushes, trunks, grass, ground). *Risk:* 5-tap PCF at radius 1 on a 2,048 map may show slight speckle or shimmer under camera motion unless paired with softer PCF (P1). |
| **S3: Dual / Coloured Shadow Map (Rejected for P0)** | Separate opaque vs. foliage shadow maps or non-depth VSM/coloured shadow buffer. | High: extra shadow render pass(es) + memory + breaks hardware `textureSampleCompare`. | Exact separation, but incompatible with current GPU budgets (~3.8 ms `chunk-cross`, ~5.3 ms `bog-cross`). Revisit only if both S1 and S2 fail QA. |

### 4.3 Execution Sequence for Track 2

1. **Gate on Phase 0 Item 10 (`B18/C01`) captures.**
2. If bushes in building shadows visibly glow against grass:
   - Implement **S1** first on understory materials (`AuthoredFoliageMaterial.js`, `BushRenderAssets.js`, `biomeUnderstoryPrototypes.js`, `winterVegetationPrototypes.js`), keeping a `foliageCalibration` / lab override to A/B S1 against baseline C2 on `B18/C01` and `B02/C01` (forest interior) + `B15/C01` (forest edge).
   - Verify no darkening regression on forest-edge understory (where `wsc.canopy` transitions from 1 → 0).
3. If `B18/C01` also shows noticeable lift on **tree crowns** next to tall buildings, or if S1 leaves edge-case artifacts where trees overhang towns:
   - Prototype **S2** behind a lab toggle and evaluate stability in motion alongside the P1 PCF softness experiment.

---

## 5. Downstream Scope (P1 & P2 — Sequenced After P0 Acceptance)

Explicitly out of scope for P0 so P0 ships cleanly and measurably:

- **P1 — Crown lighting gradients & volume depth:** reduce flat green-mass appearance in dense deciduous crowns and deep wetlands (macro crown-cluster shading gradients and occlusion contrast without re-darkening shadows).
- **P1 — Species-specific leaf optical properties:** refine per-species `foliageLighting.species.*` entries in [editor.config.yaml](../../../editor.config.yaml) / [speciesOpticalProfiles.js](../../../src/editor/stylized/forest/speciesOpticalProfiles.js) (wrap, rim, thickness, transmission).
- **P1 — Grass & understory lighting coherence:** bring meadow grass into the shared C2 fill/bounce calibration (currently lit by its own model per §10 of [foliage-lighting-2026-12-01.md](../../guides/vegetation/foliage-lighting-2026-12-01.md)).
- **P1 — Softer foliage shadow penumbrae:** experiment with per-cascade PCF radius / tap pattern on `CSMShadowNode` (also synergizes with Track 2 Option S2).
- **P2 — Crown cluster shapes & distant forest depth:** revisit [canopyCluster.js](../../../src/editor/stylized/lod/canopyCluster.js) (`clusterPixels` currently `0`) and distant forest atmospheric colour/depth.

---

## 6. Performance Budgets, QA Harness & Acceptance Gates

All changes must satisfy [perf-qa-2026-12-22.md](../../guides/qa/perf-qa-2026-12-22.md) on the RTX 4080 headed WebGPU harness (`1280×720`, alternating frozen A/B runs, browsers closed):

| Gate | Tool / Command | Acceptance Criteria |
|---|---|---|
| **Static LOD gallery** | `node scripts/run-vegetation-lod-qa.mjs` | 335/335 checks passing; all tree & bush proxy-to-near luminance ratios within **0.90–1.10×** (fixing winter shrubs 1.49× and pines 1.32×); visual review confirms preserved crown silhouettes and internal gaps. |
| **Moving-camera LOD** | `node scripts/run-world-visual-tree-scenes-qa.mjs` + `compare-world-visual-tree-scenes.mjs` | Noon (`day`) and sunset (`low-sun`) clips show no distracting brightness, colour, or solid-hull silhouette snaps across near → proxy → impostor swaps. |
| **Building-shadow check** | `node scripts/run-vegetation-visual-lab.mjs --site B18/C01 --sweep config/qa/foliage-c2-checks.yaml --hour <9\|12\|16>` | Bushes and understory inside building/wall shadows match adjacent grass luminance without glowing; forest-interior (`B02/C01`) and forest-edge (`B15/C01`) C2 shadow lift is preserved. |
| **Impostor & bake integrity** | `npm run validate:impostors:required` + `npm test` | Zero stale source signatures; any baked-proxy or impostor-atlas change lands with its rebake in the same commit on `main`. |
| **Timed A/B performance** | `npm run qa:perf -- --headed --qa <chunk-cross\|bog-cross\|settlement-approach> --warmup 8 --duration 20 --settle --gpuTimings 1` | Stay within C2 baseline (`chunk-cross` GPU P50 ≤ 3.83 ms + 0.20 ms stage cap; `bog-cross` GPU P50 ≤ 5.30 ms + 0.20 ms stage cap; CPU delta ≤ +0.25 ms; no new hitch spikes > 33 ms). |
| **Memory & cold compile** | Record renderer texture count, upload bytes, GPU buffer/atlas VRAM delta, render pipeline count, and cold-start shader compile time | Closes the reporting gap from C2 acceptance: no unbounded pipeline-variant growth (baseline: 140 on `chunk-cross`, 80 on `bog-cross`) and bounded KTX2 proxy/impostor VRAM. |

---

## 7. Recommended Execution Order

1. **Phase 0 (QA Gate):** Finish Queue Item 11 (motion arm B) + Queue Item 10 (`B18/C01` building shadow).
2. **Track 1A (Quick Wins):** Fix winter shrub (1.49×) and boreal pine (1.32×) proxy calibration; verify with static gallery.
3. **Track 2 (Shadow Separation):** Implement Option **S1** (WSC canopy-gated `leafShadowTransmittance`) if Item 10 confirms building-shadow glow; validate on `B18/C01`, `B02/C01`, `B15/C01`.
4. **Track 1B + 1C (LOD Proxy & Transition Upgrade):** Execute **P3** (baked/textured cutout bush proxies in ring 2 + expanded tree impostor coverage / refined near → impostor handoff), followed by full moving-camera and RTX 4080 A/B performance acceptance.
