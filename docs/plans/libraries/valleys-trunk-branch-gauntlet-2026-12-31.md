# Valleys Trunk & Branch Polish · Blind Baseline & Gauntlet Loop

**Date:** 2026-12-31 · **Baseline SHA:** `51b3e3d9c` · **Status:** Hold expansion to more Valleys biomes until trunk/branch polish passes ≥ 8.0 / 10.
**Related:** [Visual gauntlet](lab-integration-visual-gauntlet-2026-12-30.md) · [Valleys track](lab-integration-valleys-2026-12-30.md) · [Queue item 97](../../queue/long-run-queue-2027-01-02.md)

[Living forests · F1–F9 and local review prompts](#5-living-forests)

## 1. Matched Game Reference Benchmark

We target **grounded stylized-realistic fantasy woodland** — readable silhouettes and painterly-PBR material restraint rather than noisy photogrammetry, with rock-solid close-up trunk/root/branch craftsmanship:

| Tier | Reference Games | Concrete Visual Traits to Match |
|---|---|---|
| **Primary style match** | **Enshrouded** (Keen Games), **Avowed** (Obsidian — Living Lands), **Windrose** (used in item 77) | Chunky, readable vertical bark plates and fissures; organic flared **branch collars** where primary boughs sweep upward out of the trunk; sculpted **fluted root buttresses** gripping mossy soil; warm-to-cool painterly bark value breakup; lush layered crowns without stiff stick-like branch spikes. |
| **Realism ceiling** | **The Witcher 3: Next-Gen** (Velen / Toussaint oaks & beeches), **Kingdom Come: Deliverance II** (Bohemian oak/beech woods) | Deep bark crevice AO; moisture- and normal-up-driven **moss tufts** breaking irregularly into bark fissures (never a flat horizontal band or airbrushed smear); rain-darkened crevices with subtle grazing ridge sheen; zero cone-on-dirt ground seams. |

## 2. Decoded 3-Blind-Critic Baseline (`51b3e3d9c`)

Three fresh, isolated blind critics reviewed anonymized, caption-stripped, counterbalanced X/Y ballots (`tmp/cohesion/valleys-trunks-baseline/critic-{1,2,3}/`) comparing **A** (`?valleys=0`) vs **B** (current Valleys trees) across noon, dusk, rain, and a close-up trunk crop, plus a standalone HUD-cropped walk close-up (`item97-walk-B.png`).
*Limitation noted per protocol:* all three critics ran in isolated contexts on the same model family.

- **Ballot validity:** 3/3 valid — every critic called the hidden identical control (`pair-5`, B vs B dusk) a high-confidence **`tie`** and gave 100% consistent winners on the reversed noon repeat (`pair-6` vs `pair-1`).

| Pair | View | Critic 1 (A / B) | Critic 2 (A / B) | Critic 3 (A / B) | Unblinded Winner | Median Trunk Score (A → B) |
|---|---|---:|---:|---:|---|---:|
| 1 | `core-deciduous-off-12` (noon) | 6.0 / 3.5 | 5.5 / 3.5 | 6.5 / 3.5 | **A (3–0)** | 6.0 → **3.5** |
| 2 | `core-deciduous-off-18.6` (dusk) | 6.0 / 3.5 | 5.5 / 3.5 | 6.5 / 3.5 | **A (3–0)** | 6.0 → **3.5** |
| 3 | `core-deciduous-rain-12` (rain) | 6.0 / 3.5 | 5.5 / 3.5 | 6.5 / 3.5 | **A (3–0)** | 6.0 → **3.5** |
| 4 | Foreground trunk crop (noon) | 5.8 / 3.0 | 5.0 / 3.0 | 6.5 / 3.0 | **A (3–0)** | 5.8 → **3.0** |
| 5 | Hidden identical control (B vs B dusk) | 3.5 / 3.5 (`tie`) | 3.5 / 3.5 (`tie`) | 3.5 / 3.5 (`tie`) | **Valid tie (3/3)** | — |
| 6 | Reversed repeat (`core-deciduous-off-12`) | 6.0 / 3.5 | 5.5 / 3.5 | 6.5 / 3.5 | **A (3–0, consistent)** | 6.0 → **3.5** |
| Walk | `closeup-walk-trunk.png` vs Reference | **2.5 / 10** | **3.0 / 10** | **3.0 / 10** | **Reject (3/3)** | **3.0 / 10** |

### Unanimous Blocker Defects on Current Valleys Trunks (B)

1. **Clay-smooth, featureless bark (`barkPixels: 512`, flat normal/height relief):** Reads like painted clay/plastic at medium and close range across noon, dusk, and rain; lacks chunky vertical bark plates, deep fissure AO, and rain-wetness roughness contrast.
2. **Unblended, faceted, spike-like branch joins:** Primary boughs poke out of the trunk as rigid low-poly hexagonal/pentagonal cones with harsh dark T-junction creases, zero organic branch-collar flaring, bare needle-sharp tips, and floating twig fragments.
3. **Flat-sliced conical bell-skirt base + protruding hexagonal root stub:** The trunk base flares into an angular smooth cone slicing sharply into flat dirt, and `item97-walk-B.png` exposes a flat-capped orange-brown hexagonal root primitive poking out of the lower trunk.
4. **Blotchy / hard-banded moss & stiff pole silhouettes:** Moss appears as soft-edged painted smears or noisy patches with a sharp horizontal cutoff instead of fissure-hugging tufts, and midground Valleys trunks read as stiff straight poles compared to the old multi-stem forks.

## 2B. Round T1 Results (Bark PBR Relief & White-Washout Fix)

- **Attempt T1a** (`editor.config.yaml`: added `barkProfile: pine/beech/pine`, `barkScale: 0.75/0.7/0.65`, `barkSeed` to the three Valleys rows): **3/3 valid blind critics** (`3/3` tie on control `pair-5`, `3/3` consistent on `pair-6`) showed **zero score gain** (`3.5` noon/dusk/rain, `3.0` crop, `2.5` walk) and diagnosed a real shader bug: Valleys GLBs leave `baseColorFactor` at `#ffffff` (multiplier for `baseColorTexture`), so `TreeBarkMaterial.js` mixed **28% pure white** into the scanned bark profile, washing crevices to chalky pale grey.
- **Attempt T1b** (`src/editor/stylized/forest/TreeBarkMaterial.js`: added `profileBaseColor()` so textured white-factor barks fall back to `FALLBACK_PROFILE_COLOR` `#6b4a30` in both shader and `authoredBarkMean`; tuned `barkScale` to `0.9 / 0.85 / 0.85`; evidence in `docs/qa/valleys-trunks-round-1/`): **3/3 valid blind critics** (`3/3` tie on control `pair-5`, `3/3` consistent on `pair-6`; all three on same model family). Every view improved by **+0.5** (and up to +1.0 on Critic 1), chalky-grey washout was eliminated, and perf held flat (`77.3 FPS`, GPU p50 `3.89 ms` vs `3.78 ms` baseline, zero extra VRAM).

| Pair | View | Critic 1 (A / B) | Critic 2 (A / B) | Critic 3 (A / B) | Unblinded Winner | Median Trunk Score (Baseline → T1b) |
|---|---|---:|---:|---:|---|---:|
| 1 | `core-deciduous-off-12` (noon) | 6.5 / 4.5 | 6.5 / 4.0 | 6.0 / 4.0 | A (3–0) | 3.5 → **4.0** (+0.5) |
| 2 | `core-deciduous-off-18.6` (dusk) | 6.5 / 4.5 | 6.5 / 4.0 | 6.0 / 4.0 | A (3–0) | 3.5 → **4.0** (+0.5) |
| 3 | `core-deciduous-rain-12` (rain) | 6.5 / 4.5 | 6.5 / 4.0 | 6.0 / 4.0 | A (3–0) | 3.5 → **4.0** (+0.5) |
| 4 | Foreground trunk crop (noon) | 6.5 / 4.0 | 6.0 / 3.5 | 5.5 / 3.5 | A (3–0) | 3.0 → **3.5** (+0.5) |
| 5 | Hidden identical control (B vs B dusk) | 4.5 / 4.5 (`tie`) | 4.0 / 4.0 (`tie`) | 4.0 / 4.0 (`tie`) | Valid tie (3/3) | — |
| 6 | Reversed repeat (`core-deciduous-off-12`) | 6.5 / 4.5 | 6.5 / 4.0 | 6.0 / 4.0 | A (3–0, consistent) | 3.5 → **4.0** (+0.5) |
| Walk | `closeup-walk.png` vs Reference | **3.5 / 10** | **3.5 / 10** | **3.0 / 10** | Keep & advance to T2 | 3.0 → **3.5** (+0.5) |

*Remaining blockers unanimous across all 3 T1b critics:* (1) unblended horizontal branch cylinder & detached flat-capped faceted branch joins (**Round T2**), and (2) smooth conical bell-skirt trunk base with protruding flat-capped hexagonal root stub (**Round T3**). Note: tree impostor signature shifted (`tree-impostor-v10-ddbbc1f7`); impostor rebake is deferred to Round T5 after geometry changes land so we only rebake once.

## 2C. Round T6 Results (Simplified & Softer Blurred Oval Shadows — Executed Early)

Executed ahead of T2 after inspecting `core-deciduous-off-12.png`, where `leafSunFleck: 1` (with a hard `0.06` smoothstep band), `leafShadeDepth: 2.2`, and `leafShadowEdge: 0.3` broke the ellipsoid caster's smooth oval into harsh, jagged, high-frequency patches:

- **`src/editor/stylized/forest/crownShadowCaster.js`:** Simplified ellipsoid geometry from `14×9` → `8×6` segments (~3.15× fewer shadow-pass triangles/tree) and widened rim feathering (`rimStart: 0.06`, `rimEnd: 0.88`).
- **`src/editor/stylized/forest/understoryShadowTransmittance.js`:** Softened `sunFleckField` smoothstep band from `[cutoff, cutoff + 0.06]` → `[cutoff - 0.14, cutoff + 0.18]`.
- **`editor.config.yaml`:** Set `leafShadowEdge: 0`, `leafSunFleck: 0.35`, `leafShadeDepth: 1.35`, `shadowMapSize: 1024` (4× fewer shadow texels), and `shadowRadius: 4.0` (wider PCF blur).
- **Verification (`docs/qa/valleys-trunks-round-6-shadows/`):** All jagged cutout patches replaced by smooth, softly blurred woodland oval shadows; `chunk-cross --speed walk` held `77.47 FPS`, `hitchCount: 9` (down from 12), `dt p99: 33.07 ms` (down from `34.47 ms`), `0` browser errors.

## 2D. T2 branch candidate · awaiting local review

Run sequentially in the same main checkout at one revision. Archive the control captures and asset signatures before the candidate bake. Keep the same crown recipe, seeds, lighting, weather and camera paths. Run `node --test test/valleys-branches.test.js` first. In the control run `npm run bake:valleys-trees`. In the candidate run `npm run bake:valleys-trees -- --branches`. Append `--groves` to **both** only for a separate grove comparison. Follow the asset optimization, atlas and registry steps below in each worktree. Keep near meshes in view. Defer the final headed impostor bake to T5 and exclude distant transitions from this verdict.

The candidate uses the Lab's UV seam layout to recover rings. It filters two-ring triangular twigs by estimated attachment and distance to leaf faces. It spends remaining triangles on the thickest forks first, adding a lifted, flared ring and rounding the cross section. No new material or runtime pass. A changed strip layout stops the bake. The attachment and leaf tests approximate visible contact. Check for cut tips, floating leaves, open joins and pinched collars in motion.

Raw wood plus foliage triangle counts from the pinned generator, before GLB optimization, in recipe order:

| Species | Control | Branch candidate | Grove candidate |
| --- | --- | --- | --- |
| Oak | 5888 / 6324 | 6494 / 6486 | 6336 / 6482 |
| Beech | 4940 / 5004 | 5594 / 5682 | 4944 / 5106 |
| Maple | 4146 / 4142 | 4842 / 4880 | 4524 / 4494 |

Compare T1b against T2 first with the blind protocol below. Record separate p50 and p95 frame times over repeated warm walks. These counts increase geometry and do not predict GPU cost. Keep the default off until the walk and pair-4 improve without a repeatable cost regression. Preserve the independent comparison with `?valleys=0` for the release gate. No GLBs, impostors or new critic results accompany this candidate. To revert locally rebuild without `--branches` and repeat optimization, atlas and registry steps.

### Decoded 3-Blind-Critic Results for Round T2 (`--branches`, including leaves & crowns)

All three T2 sub-rounds ran on the RTX 4080 against the matched `3df282be7` Control (T1b bark PBR + T6 soft blurred oval shadows, without `--branches`), with **3/3 valid ballots** in every sub-round (`3/3` tie on hidden identical control, `3/3` consistent on reversed repeats; all critics on the same model family). Critics scored both **(a) trunks/bark/roots/branch joins** and **(b) leaves/crowns/coherence**.

| Sub-round | Change in `scripts/lib/valleys-branches.mjs` | Wide (`core-deciduous`) (a) | Crop (`pair-4` / `pair-2`) (a) | Walk close-up (a) | Leaves & Crowns (b) | GPU p50 / FPS | Verdict |
|---|---|---:|---:|---:|---:|---:|---|
| **T2a** (`3627f108c`) | Original `--branches` (`addCollar` at `rings[1]`, `flare: 0.18`, `sweep: 0.28`) | **5.3** vs 5.0 (2–1 B) | **5.0** vs 4.5 (2–1 B) | **4.5** vs 3.5 (2–0–1 B, **+1.0**) | 5.0–5.5 (tie) | 66.9 FPS (single noisy run) | Win, but all 3 critics noted bulbous/pinched collar cap on upper-left hero limb |
| **T2c** | Unconditional `rings[0]` flare + extended bare-twig pruning (`rings.length <= 4`) | 4.0 vs 5.5 (0–3 A) | 3.5 vs 5.0 (0–3 A) | 2.5 vs 3.5 (0–3 A) | 5.0–5.5 (tie) | `3.93 ms` / `77.5 FPS` | Reject — flaring vertical trunk continuations created a jagged overhang lip below the fork |
| **T2d** (`docs/qa/valleys-trunks-round-2/`) | `parentRadiusAt()` bound (`horizontal >= 0.45`, max `0.90 × parentRadius`) + monotonic taper | 4.5 vs 5.0 (1–2 A) | 4.0 vs 5.0 (0–3 A) | **3.5** vs 2.5–3.0 (**3–0 B**, **+0.5 to +1.0**) | 5.0–5.5 (tie) | `3.92 ms` / `76.7 FPS` (`ShadowMap p95: 0.370 ms`) | Keep default **off** per §2D gate; keep `parentRadiusAt()` & bare-twig pruning in opt-in `--branches` |
| **T2e** (`a77831110` control) | Ascending-gated `sweep` + `sides <= 4` spike pruning | 5.0 vs **5.5** (0–3 A) | 4.5 vs **5.0** (0–3 A) | 3.5 vs **4.0** (0–3 A) | 5.0–6.0 (tie) | `3.96 ms` / `74.7 FPS` | **Reject & stop T2 offline post-process** — modifying `rings[0]` / tube normals on detached Valleys tubes creates horizontal collar seams; real branch collars & root buttresses must be built inside `@drusniel/procedural-valleys` |

## 2E. Round T3 Results (`577b1e17e` + `b16d4e0ba` vs `?valleys=0` — Unanimous 3–0 Sweep)

Matched RTX 4080 captures (`docs/qa/valleys-trunks-round-3/`, `assetIntegrity.ready: true`, `0` browser errors) comparing **A** (`?valleys=0`) vs **B** (current `main` Valleys with `flutes: 5` 3D buttressed trunks, upward `54°/50°/48°` boughs, high-contrast leaf atlas `toneBase: 0.08 / toneReach: 0.92`, deadwood trunk clearance `1.15`, soft blurred oval shadows, closer woods, and F1–F7/F9). **3/3 fresh blind critics** passed ballot validity (`3/3` tie on hidden control `pair-5`, `3/3` consistent on reversed noon repeat `pair-6`; all 3 on the same model family).

| Pair | View | Critic 1 (a / b) A → B | Critic 2 (a / b) A → B | Critic 3 (a / b) A → B | Winner | Median Trunks (a) | Median Leaves & Crowns (b) |
|---|---|---:|---:|---:|---|---:|---:|
| 1 | `core-deciduous-off-12` (noon) | 4.0→**5.5** / 3.5→**6.5** | 4.5→**5.5** / 4.0→**6.8** | 4.0→**5.5** / 3.5→**6.5** | **B (3–0)** | **5.5** (+1.5 vs A, +2.0 vs baseline) | **6.5** (+3.0 vs A) |
| 2 | `core-deciduous-off-18.6` (dusk) | 4.0→**5.5** / 3.5→**6.5** | 4.5→**5.5** / 4.0→**6.8** | 4.0→**5.5** / 3.5→**6.5** | **B (3–0)** | **5.5** (+1.5 vs A, +2.0 vs baseline) | **6.5** (+3.0 vs A) |
| 3 | `core-deciduous-rain-12` (rain) | 4.0→**5.5** / 3.5→**6.5** | 4.5→**5.5** / 4.0→**6.5** | 4.0→**5.5** / 4.0→**6.5** | **B (3–0)** | **5.5** (+1.5 vs A, +2.0 vs baseline) | **6.5** (+2.5 vs A) |
| 4 | Close-up crop (noon) | 4.0→**5.5** / 3.0→**6.5** | 4.2→**5.3** / 3.8→**6.5** | 3.5→**5.5** / 3.0→**6.0** | **B (3–0)** | **5.5** (+1.5 vs A, +2.5 vs baseline) | **6.5** (+3.5 vs A) |
| 5 | Identical control (B vs B dusk) | 5.5/5.5 (`tie`) | 5.5/5.5 (`tie`) | 5.5/5.5 (`tie`) | **Valid tie (3/3)** | — | — |
| 6 | Reversed repeat (`noon`) | 4.0→**5.5** / 3.5→**6.5** | 4.5→**5.5** / 4.0→**6.8** | 4.0→**5.5** / 3.5→**6.5** | **B (3–0, consistent)** | **5.5** | **6.5** |
| 7 | `walk` close-up | 3.5→**5.0** / 3.5→**6.0** | 3.5→**5.5** / 4.8→**7.0** | 3.0→**4.5** / 3.5→**6.5** | **B (3–0)** | **5.0** (+1.5 vs A, +2.0 vs baseline) | **6.5** (+3.0 vs A) |

- **Performance (`chunk-cross --speed walk`):** A (`?valleys=0`) = `71.6 FPS`, `dt p50: 12.4 ms`, `gpuP50: 5.15 ms`, `hitches: 17` vs B (Valleys) = `68.7 FPS`, `dt p50: 12.6 ms`, `gpuP50: 5.51 ms` (`+0.36 ms`), `hitches: 17`.
- **Remaining gaps to push `5.5 / 6.5` → `8.0+ / 10` (unanimous across all 3 critics):**
  1. **Abrupt horizontal dark/reddish base band** on lower foreground trunks (soften/break up the lower-trunk weathering band with noise/crevice height so there is no horizontal cutoff line).
  2. **Stronger 3D root buttresses + deeper bark fissure normal/AO + crevice-hugging moss (T4)** and organically flared branch collars.
  3. **Backlit leaf translucency (SSS) & finer secondary twigs** bridging limbs into leaf clusters.

## 2F. Six-Round Full-Scene Gauntlet Results (R1–R6, 2027-01-02 — Unanimous 18–0 Sweep)

Executed six single-variable full-scene polish rounds on top of `b16d4e0ba` (RTX 4080, archived in `docs/qa/valleys-trunks-round-6-full-scene/`):

- **R1 (Horizontal trunk band fix + crevice moss):** Widened `LICHEN_GROWTH.edge` (`0.06 → 0.24`), capped lichen blend (`0.8 → 0.45`) in `barkCharacter.js`, added multi-frequency noise + bark-fissure cavity offset to `baseShade` in `barkWeathering.js`, and enabled `creviceMoss: true` in `editor.config.yaml`. Completely eliminated the sharp horizontal lower-trunk cutoff band.
- **R2 (Bark fissure relief & crevice AO):** Deepened `PROFILE_HEIGHT_SHADE` (`[0.45, 0.68] → [0.64, 0.48]`, `PROFILE_ALBEDO_GAIN: 1.38`) and raised height bump (`0.025 → 0.048`) in `TreeBarkMaterial.js`.
- **R3 (Stronger 3D fluted root buttresses):** Deepened `fluteDepth` (`oak: 0.42`, `beech/maple: 0.34`) and `flare` (`1.25 / 1.05 / 1.0`) in `config/valleys-trees.yaml` and rebaked `oak/beech/maple.glb` (zero extra triangles).
- **R4 (Backlit crown translucency, internal AO & wet leaf sheen):** Raised `crownLighting` (`transmission: 0.86`, `rim: 0.68`, `clusterContrast: 0.72`, `skyGradient: 0.52`) and `foliageLighting` (`transmission: 0.92`, `rimGlow: 0.38/0.42`, `occlusionStrength: 0.68`, `minimumVisibility: 0.30`, `wetStrength: 0.72`) in `editor.config.yaml`.
- **R5 (Velvety dappled woodland contrast):** Tuned `leafSunFleck: 0.65`, `leafShadeDepth: 1.72`, `shadowIntensity: 0.52` (keeping `leafShadowEdge: 0`, `shadowRadius: 4.0`, `shadowMapSize: 1024`, soft `0.32` smoothstep band).
- **R6 (Full-scene 3-blind-critic verification, Pre-R1 `b16d4e0ba` vs Post-R5):** **3/3 valid ballots** (`3/3` tie on hidden control `pair-5`, `3/3` consistent on reversed repeat `pair-6`; all 3 on the same model family). **Unanimous 3–0 win on all 6 non-control pairs (18–0 total)**, **0 blockers**, and **lower GPU p50 (`5.30 ms` vs `5.51 ms`, `-0.21 ms`)**.

| View | Winner | Trunks/Roots (a) Pre-R1 → R6 | Leaves/Crowns (b) | Color/Light/Shadows (c) | Full-Scene Cohesion (d) |
|---|---|---:|---:|---:|---:|
| `core-deciduous-off-12` (noon) | **R6 (3–0)** | 4.5 → **6.5** (+2.0) | **6.5** (C2: 6.8) | **7.1** (C1: 7.2) | **7.0** |
| `core-deciduous-off-18.6` (dusk) | **R6 (3–0)** | 4.5 → **6.5** (+2.0) | **6.5** (C2: 6.9) | **7.3** (C3: 7.5) | **7.0** (C2: 7.1) |
| `core-deciduous-rain-12` (rain) | **R6 (3–0)** | 4.5 → **6.5** (+2.0) | **6.5** (C2: 6.6) | **6.5** (C2: 6.8) | **6.5** (C2: 6.9) |
| Close-up trunk & crown crop | **R6 (3–0)** | 4.0 → **6.5** (**+2.5**, C2: 7.0) | **6.0** (C2: 6.9) | **7.0** (C2: 7.1) | **6.6** (C2: 7.1) |
| `walk` close-up | **R6 (3–0)** | 3.5 → **5.5** (+2.0, C2: 6.2) | **6.5** (C2: 6.7) | **6.8** (C2: 7.0) | **6.3** (C2: 6.7) |
| `edge-deciduous-grassland` (standalone) | — | 5.0 (C2: 5.5) | **6.8** | **7.2** (C1: 7.3) | **6.6** (C2: 6.8) |

- **Post-R6 bonus bugfix caught by all 3 R6 blind critics:** All 3 critics noticed **horizontally striated bark** on the ±X faces of thick oaks in `edge-grassland.png` and `walk.png`. Traced to `positionGeometry.yz` (instead of `zy`, Y-up) in `TreeBarkMaterial.js` (`sampleTreeBark` & `barkProjection`) — fixed immediately (`yz → zy`), `34/34` bark/Valleys/clearance tests pass. Impostor rebake (`npm run bake:impostors -- --headed`) pending once the other session's uncommitted collision work settles.

**Root cause & key takeaways from the 3 blind critics:**
1. **Walk close-up (`3–0` unanimous win for T2d):** Rounding primary boughs (`sides: 9`) eliminated the harsh faceted chisel/wedge overhang on the forward-facing dark limb and background-left fork, with zero GPU p50 regression (`3.92 ms` vs `3.89 ms`).
2. **Why `pair-2` (hero upper-left horizontal branch crop) still showed a bulbous hump:** `addCollar` lifts `rings[1].center.y` upward by `sweep: 0.28` while `rings[0]` stays down at the trunk wall, creating an upward dome on horizontal branches right next to the trunk. Zeroing vertical `sweep` on near-horizontal boughs (or shifting `rings[0].center.y` smoothly) will close the last T2 gap.
3. **Unanimous leaves & crowns critique (`(b) = 5.0–5.5 / 10`):** Crowns currently read as matte, uniform olive-green blobs lacking strong internal canopy self-shadowing/AO, sunlit subsurface translucency, per-cluster hue/value breakup, and finer secondary twigs bridging bare limbs into leaf clusters (plus bare leafless needle-spikes with >4 rings or `sides > 3` still present on the walk hero tree).
4. **Unanimous #1 trunk blocker (Round T3):** The smooth conical bell-skirt base and the **protruding flat-capped orange-brown hexagonal root stub** (`x=55–59%, y=71–77%` in `walk.png`) remain the single biggest drag on close-up scores.

## 3. Single-Variable Gauntlet Rounds (T1–T5)

Change **one** variable per round. Re-bake, validate, capture matched noon/dusk/rain/walk views, and run **3 fresh blind critics** after each round. Keep the strongest passing revision; stop on target (**≥ 8.0 / 10** median, **≥ 2/3 win over `?valleys=0`** on all views, **0 blockers**, **≤ 6,500 tris/tree**, **GPU p50 within noise**) or two rounds without gain.

| Round | Single Target | Concrete Changes (Valleys Lab + World Builder) | Acceptance Gate |
|---|---|---|---|
| **T1** | **Bark PBR relief & rain wetness** | Upgrade Valleys bark material to high-relief fissured oak/beech/maple bark (bind scanned/procedural bark normal + roughness + cavity AO, or raise `barkPixels` to `1024` with deep fissure normal/AO + rain-wetness crevice darkening & ridge sheen). | Critics confirm readable bark plates/fissures at noon, dusk, rain, and walk-up; no clay-smooth shading. |
| **T2** | **Organic branch collars & bough geometry** | In `@drusniel/procedural-valleys` (or `bake-valleys-trees.mjs` recipe), raise radial segments on primary boughs to remove hexagonal faceting, add flared branch collars / acute upward bough sweep, remove bare needle-tip spikes and disconnected floating twig shards. | Zero T-junction creases, faceted branch prisms, bare wooden spears, or floating twigs in `pair-4` and `walk-B`. |
| **T3** | **3D root buttresses & stub removal** | Fix/remove the clipping flat-capped hexagonal root stub at the trunk base; replace the smooth conical bell-skirt with fluted 3D buttress roots that taper organically into uneven terrain. | Zero protruding root stubs; trunk base reads as grounded buttress roots rather than a flat-sliced cone. |
| **T4** | **Crevice-driven moss & lichen** | Drive moss on Valleys bark via fissure cavity + upward normal + `surfaceCharacter.gradedMossGrowth` so moss breaks into organic tufts in crevices and root shoulders with no horizontal cutoff band. | No blotchy green airbrushing or hard horizontal tonal band on lower trunks. |
| **T5** | **Multi-stem silhouette & impostor parity** | Tune species seeds/shapes (`config/valleys-trees.yaml`) for natural curved/forked deciduous trunks, rebake impostors (`npm run bake:impostors -- --headed`), run `npm run validate:assets:production`, and verify GPU p50 + walk-through LOD transitions. | Median **≥ 8.0 / 10**, **≥ 2/3 win** over `?valleys=0` on all views, 0 blockers, ≤ 6,500 tris/tree, GPU p50 within noise. |
| **T6** | **Simplified & softer shadows (perf + blur)** | Simplify `crownShadowCaster.js` ellipsoid (`SEGMENTS: { width: 8, height: 6 }` vs `14×9`, ~3× fewer shadow tris/tree, wider rim fade `rimEnd: 0.85`), soften sun shadow blur (`shadowRadius` `2.4` → `3.6–4.0` in `editor.config.yaml` / `SkyPresets.js`), and A/B test `shadowMapSize: 1024` vs `2048` (4× fewer shadow texels) so shadows read softer/more blurred while cutting shadow-pass GPU cost. | Shadow pass GPU time drops, softer penumbras pass blind critics with 0 shadow-aliasing/peter-panning regressions in woods and towns (Hatleham + `core-deciduous`). |

## 4. Gauntlet Loop Prompts

### A. Lead Builder Session Prompt (paste to start the polish loop)

```text
Polish the Valleys deciduous tree trunks and branches (oak, beech, maple) until they reach Enshrouded /
Avowed / The Witcher 3 Next-Gen woodland quality and decisively beat ?valleys=0 under 3 fresh blind
critics. Follow AGENTS.md, .agents/skills/3d-realism-with-dream-loop/SKILL.md,
.agents/skills/drusniel-vegetation/SKILL.md, and docs/plans/libraries/valleys-trunk-branch-gauntlet-2026-12-31.md.

Baseline to beat (51b3e3d9c):
- 3/3 valid blind critics scored current Valleys trunks 3.0–3.5/10 (vs 5.8–6.0/10 for ?valleys=0) and
  3.0/10 on closeup-walk-trunk.png.
- Unanimous blockers: (1) clay-smooth bark with no fissure relief or rain wetness, (2) faceted low-poly
  branch spikes stabbed into trunks with zero collars and floating twig shards, (3) smooth conical
  bell-skirt base with a protruding flat-capped hexagonal root stub, (4) blotchy moss with a sharp
  horizontal cutoff band.

Hard constraints:
- Work only in main; keep deterministic placement (no tree moves between ?valleys=0 and default).
- Triangle budget: <= 6,500 triangles per tree (wood + leaves); GPU p50 on core-deciduous within noise
  of ?valleys=0 (~3.8 ms on RTX 4080).
- Change ONE round target at a time (T1 Bark PBR -> T2 Branch collars/geometry -> T3 3D root buttresses
  & stub fix -> T4 Crevice moss -> T5 Silhouette & impostor parity -> T6 Simplified & softer shadows for perf).
- After each geometry/bake change run:
    npm run bake:valleys-trees   (use -- --branches for the T2 candidate per §2C and if retained)
    npm run optimize:runtime-assets -- --available-only
    npm run generate:tree-atlas-colors
    npm run assets:registry
    npm run bake:impostors -- --headed   (at T5 for the accumulated changes, then for later silhouette or bark changes)
    npm run validate:assets:production
- For T2 use §2C first. Keep a separate release comparison of A (?valleys=0) and B (candidate). Capture:
    core-deciduous-off-12, core-deciduous-off-18.6, core-deciduous-rain-12 + walk close-up (chunk-cross --speed walk).
- Strip caption bars & metadata, randomize X/Y per critic with a hidden identical control and reversed
  repeat, and run 3 FRESH isolated blind critics with the critic prompt in Section 4B. Never show critics
  code, commit SHAs, or prior scores.
- Stop when median trunk score >= 8.0/10, >= 2/3 critics prefer B over ?valleys=0 on every view, zero
  blockers remain, and perf/asset gates pass — or after 2 successive rounds without score gain.
- Save decoded verdicts and PNG evidence under docs/qa/valleys-trunks-round-<n>/ and update
  docs/plans/libraries/valleys-trunk-branch-gauntlet-2026-12-31.md before pushing to main.
```

### B. Fresh Blind Critic Prompt (paste into each of 3 isolated critic sessions)

```text
You are judging anonymous views of a playable fantasy deciduous woodland.
Scene goal: believable stylized-realistic deciduous tree trunks, deep fissured bark relief, sculpted
root-to-ground buttresses, crevice-hugging moss, flared branch-to-trunk collars, and canopy coherence at
the level of Enshrouded, Avowed, and The Witcher 3: Next-Gen.

Read ONLY the PNGs in your assigned critic directory (pair-1-X/Y through pair-6-X/Y and closeup-walk.png).
Do NOT read any JSON, parent folder, code, or git history. Do NOT guess which build is newer. Prefer a
tie to an invented difference (one pair is a hidden identical control).

Score each side 0–10 on: (a) trunk/bark/root realism & branch joins, and (b) overall woodland silhouette
& coherence (0 broken, 4 distracting defects, 6 coherent but artificial, 8 strong with minor faults,
10 exemplary). Return pair ID, X and Y scores, winner (X/Y/tie), confidence, strongest visible evidence
with exact image region, any blocker defect, and the single most important remaining gap to reach
Enshrouded / Avowed / Witcher 3 Next-Gen. Finally score closeup-walk.png 0–10 and list its top 3
concrete trunk/branch defects with exact screen locations.
```

## 5. Living forests

**First milestone after tree polish — F1–F3.** Walk from a sunny meadow into mature woodland. Grass gives way to litter and shade-tolerant plants, soil darkens under the crown, and the clearing stays bright. Cut a tree, revisit the chunk and check that light and ground cover respond to the same opening. Keep the trunk close-up as a separate quality gate.

### Entry and ownership

1. Resolve T2 with the matched branch comparison in §2D. Carry only accepted changes forward. For T3 trace the flat cap to its generator before changing it. Grow asymmetric buttresses from trunk rings, taper into sampled soil and check uphill, downhill and exposed roots. Budget roots inside 6,500 triangles by displacing hidden detail. Preserve shared geometry by baking root weights and adapting only the foot to local ground where necessary. Check shadow alignment.
2. Complete the T4 moss and T5 silhouette comparisons. Test T6 caster geometry, blur and shadow resolution individually. Keep the established shadow settings if savings or visual quality fail. Hold biome expansion until the tree gate passes. A failed round never becomes the next control.
3. Valleys owns plant shapes and ecological responses. Houses supplies footprints, entrances and disturbance masks. Textures owns soil, bark and litter material responses. World Builder owns placement, streaming, shared fields, style selection and integration with existing PBR, light, weather and wind systems. Preserve Realistic as a control and isolate Drusniel styling. No second renderer or weather simulation.

### Local run for the T3–T5 and F1–F3 candidates

All trials start off. Use the same checkout, seed, camera and time for both sides. Save the control before each change. Revert a failing trial before starting the next. No biome expansion.

1. Run `node --test test/living-forest.test.js test/valleys-branches.test.js`. Start with the T2 procedure in §2D. Keep `--branches` only if accepted.
2. T3 adds `--roots` to `npm run bake:valleys-trees -- --roots`. Also set `stylizedSurface.trees.grownRootFlutes: true` in `editor.config.yaml` for these GLBs. The Lab adds asymmetrical flutes on the trunk rings. This switch skips the runtime add-on fins for grown trees. Keep the existing root fitter. Neither the Lab's open ring strips nor the added fin strips prove where the apparent cap in the capture came from. Check the base in wireframe and on slopes. Reject exposed ends, a sunken trunk, a disconnected shadow or any remaining cap.
3. T4 toggles `stylizedSurface.trees.weathering.creviceMoss` in a fresh session. This changes weathered bark generally. Compare an authored tree as well as a grown tree. Check the snow line and shadowed side. T5 adds `--silhouettes` to the accepted bake flags. It changes fork height, sweep and gnarl per species. Raw combined T3 + T5 counts without branches or groves, from the pinned generator, are oak 6062/6380, beech 5282/5280 and maple 4174/4108. Recount the actual selected combination.
4. After each geometry bake run `npm run optimize:runtime-assets`, `npm run generate:tree-atlas-colors` and `npm run assets:registry`. Restart the editor. For the final combination run `npm run bake:impostors -- --headed` and `npm run validate:assets:production`. Walk across both LOD boundaries in both directions. To roll back, remove the flags, reset the matching editor switches and repeat the asset steps. No generated assets were changed with this code.
5. In `editor.config.yaml` under `stylizedSurface.trees.forestFloor.living`, enable only `enabled` for F1. Restart after every change. Compare `size: 64` and `128`. Inspect `terrainView.slots` in the debugger. A ready slot has `livingForest.tile.data` with eight bytes per sample in the order shown below. Compare shared edges, the same route in reverse, warm buffer identity and memory after repeated teleports. Replace one tree without changing the count, fell one across a border and re-enter. The terrain and scatter must fall back while any of nine tree manifests is unavailable. Check for visible changes at that boundary. F1 alone must leave pixels unchanged.
6. F2 adds `lighting: true`. All three terrain materials read sky from the existing floor alpha. Check midday, dusk, wet ground, snow, towns, interiors and grazing camera transitions. F3 adds `scatter: true` for meadow blades/cards, flower ranks, fern colonies and the litter mask. Compare against F1 alone as well. Confirm unchanged tree anchors, no path incursions, stable counts after cuts and no persistent meadow rebuild queue. Record worker turnaround, upload bytes, memory, overdraw and p50/p95 for each switch. Use the blind protocol below. Disable `enabled` and restart for full rollback.

Implementation scope. One dedicated module worker rasterizes the immutable halo after manifests exist. A slot retains one interleaved CPU tile (32 or 128 KiB) and reuses the floor upload budget. Additional meadow worker copies count separately. Climate reuses prepared regional habitat, slope and road/settlement clearance at the existing coarse sample spacing. Sky uses four canopy taps and a slope estimate, not a terrain horizon trace. Disturbance does not yet resolve individual doorways. Cache lifetime is the terrain slot, with no disk persistence. No extra GPU texture. Native timing, visual acceptance and unloaded-neighbour transitions remain open.

### F1 field contract

Inventory existing terrain, canopy, placement, wind and moisture data first. Reuse equivalent channels. Treat this layout as a prototype ceiling. Store settings, regional coefficients, limits and independent switches in YAML. Log the resolved profile and schema in each run.

| Proposed linear RGBA8 map | R | G | B | A |
| --- | --- | --- | --- | --- |
| Structure | Projected crown cover | Root influence | Stand maturity | Human disturbance |
| Habitat | Baseline moisture | Open sky exposure | Organic accumulation | Wind exposure |

- Normalize values to [0,1]. Derive cover from overlapping crown footprints using one minus the product of their transmittances. Use a distance falloff for roots. Estimate sky exposure from surrounding canopy and terrain over several directions. Keep current sun, rainfall and gusts dynamic so time changes never invalidate the cache.
- Freeze the deterministic tree inventory before generating fields. Derive maturity from the stand and litter from canopy, slope and disturbance. Feed only downstream scatter and shading. Never use the resulting density to regenerate its own source trees. F5 uses the frozen neighbour list.
- Sample a common world-space grid at texel centres. Include neighbouring contributors out to their maximum influence radius, then crop to owned cells with a filtering border. Use identical world coordinates and interpolation on CPU and GPU. Test opposite load orders, negative coordinates, chunk corners and unloaded neighbours.
- Build in existing workers. Key cached tiles by world seed, coordinates, resolution, schema, regional profile, terrain and relevant tree and disturbance revisions including neighbours. On edit invalidate the union of old and new footprints plus falloff. Drop stale completions. Publish matching field versions together under existing upload budgets. Use the current path on misses and release textures on eviction or device loss.
- Two 128 × 128 RGBA8 interiors cost **128 KiB per chunk** before borders, mipmaps, CPU copies and staging. At 64 resident chunks that is 8 MiB of base texels. Compare 64² and 128², record actual peak residency and select the smallest resolution that passes. Allocate no unused textures. Inspect individual channels in QA only.

### Experiments in order

Each row has its own switch. Compare against the previous accepted build. Split subchanges when they affect different passes.

| Round | Priority | Change | Check before keeping |
| --- | --- | --- | --- |
| F1 | P0 | Generate, cache and inspect fields with consumers off. | Identical scene output, repeatable tile hashes, warm reuse, bounded memory, no seams or stale edits. No visual win required. |
| F2 | P0 | Attenuate indirect skylight under crowns. Add restrained soil and foliage bounce using existing light colours. Leave direct sun to existing shadows. | Open sky stays stable. Check shade detail, dusk, rain, snow, town edges and indoor transitions for double darkening, tint or exposure jumps. |
| F3 | P0 | Thin sun-loving blades under closed crowns and near roots. Favour ferns in damp shade, flowers at edges and grasses in clearings. Use stable seed ranks, continuous LOD and the existing blade budget. | Compare visible blades, overdraw, grass recovery after camera cuts, path readability and transitions during a walk. No density rings or changes to tree placement. |
| F4 | P1 | Blend regional litter, needles, stones and exposed soil into terrain PBR. Add sparse instanced deadwood and debris near the camera. | Check slopes, roads, doors, edits and wet surfaces for floating props, clipping and repeated patterns. |
| F5 | P1 | Bake reusable age, fork, lean and damage variants. Orient toward gaps using neighbour competition and wind exposure. Test cluster normals and transmitted leaf light separately. | No movement of tree anchors, lighting discontinuities or visible silhouette jumps. Refresh affected impostors and check shadow proxies. |
| F6 | P1 | Modulate existing haze, shafts and sparse pollen with sky exposure and weather. | Check occlusion behind ridges, trunks and buildings, night brightness, fog stacking and motion trails. |
| F7 | P2 | Drive crowns, understory and blades from shared gusts with species stiffness and shelter. | Inspect matched moving clips for synchronized swaying, root sliding, LOD phase jumps and chunk seams. |
| F8 | P2 | Trial opt-in cinematic depth of field with filtered focus and camera-cut reset. | Compare sharp and focused clips. Reject focus hunting, leaf halos, HUD blur or lost interaction cues. Default gameplay stays sharp. |
| F9 | Release | Tune all ten existing regional profiles. Budget screen-space detail, shared distant proxies and HLOD canopy averages. | Validate each region, both finishes, near-to-far transitions, fallbacks and cumulative cost. Roll out only passing profiles. |

Use Lumeshire for golden edges and lush openings, Frostgard for wind exposure, needles and snow, and Umbra'kor for damp shade and restrained fungi. Derive remaining profiles from their existing palettes and climate. Dry or treeless areas may legitimately contribute zero. Reuse fields around cottages, paths, cave mouths and settlements without forcing woodland vegetation into them.

### Local run for F4–F6

Use the same main checkout for each comparison. Run `node --test test/living-forest.test.js test/living-forest-effects.test.js`. In `editor.config.yaml`, under `stylizedSurface.trees.forestFloor.living`, set `enabled: true`. Leave F2 and F3 in the same state for both sides. Restart the editor between runs. All new switches default off. Save the exact config, seed, asset signatures, camera path and capture times with each run.

| Trial | Change only this | Inspect |
| --- | --- | --- |
| F4a | `substrate.enabled: true` | Walk from broadleaf litter into conifer duff and back, then cross wet stones, a snow edge, a dirt path and an entrance. Inspect albedo, roughness, normals and prints. Check the 22–50 m fade in motion. The stone flecks are shading detail. The material uses the existing B channel, including ordinary litter when a field is missing. |
| F4b | `substrate.debris: true` | Check seated fallen branches, logs, stumps and leaf drifts on both sides of a seam and on steep slopes. This filters existing nearby instances. It cannot populate a biome with no eligible deadwood. Watch the rebuild queue and nurse-log flora after felling. |
| F5a | Add `--stand` to the accepted Valleys bake flags | Two reusable recipes per species use the same six asset slots. One has older, leaning stems and dead boughs, the other younger, straighter growth. Keep T5's `--silhouettes` to include fork changes. Repeat the geometry, atlas, registry, headed impostor and production validation steps above. Check exposed branch tips and reject any asset above 6,500 triangles. |
| F5b | `competition.enabled: true` | Compare anchors, IDs, root seating, wind phases, proxy shadows and impostors on an out-and-back walk. Approach the same edge in reverse load order. Fell a neighbour and inspect the refreshed crown angle. The one-chunk spacing halo precedes root rejection and excludes manually planted trees. Planted trees keep their own orientation. Wind uses the configured prevailing direction. The owned-only candidate cache is bypassed for this trial, so inspect generation p95. |
| F5c | In `stylizedSurface.trees.foliageLighting.species.broadleaf`, compare `normalBlend` 0.82 vs 0.88. Restore it, then compare inherited transmission with `transmission: 0.70`. | Use separate backlit, side-lit, rain and dusk pairs. Check crown facets, glow and the near-to-impostor handoff. Restore both controls unless their own comparison passes. |
| F6 | `atmosphere.enabled: true` | Use the same low-sun walk into a clearing, then rain, night, a ridge, a doorway, underwater and a teleport. For separate comparisons zero two of `haze`, `shafts` and `pollen` at a time. Check for jumps or a second fog layer. Existing occlusion, preset and particle budgets remain active. This samples the camera's local field and modulates existing passes, without a new volumetric pass. |

Record cold generation, warm p50/p95 frame and GPU times, maximum terrain uploads, active particle counts, resident geometry and blind scores. Use the rejection criteria below. Revert each failed runtime trial by turning off its switch and restarting. Remove `--stand` and repeat all asset steps to restore the earlier geometry. No generated assets or visual approvals accompany the implementation.

### Local run for F7–F9

Run `node --test test/living-forest.test.js test/living-forest-effects.test.js test/living-forest-finish.test.js`. Use one revision and restart after each YAML change. Preserve the same camera track, resolution, wind, time, weather and seed. Keep each trial separate before measuring the combined cost. No new switches are on by default.

**F7 · shared gusts.** Under `stylizedSurface.trees.forestFloor.living` in `editor.config.yaml`, enable `enabled` and then compare `gusts.enabled` off and on. Leave V06 off. V06 takes priority when selected and has a separate cost history. The wind pass samples a 128² R8 shelter map into its alpha channel. Plants read that channel alongside their gust vector. An upload is 16 KiB plus staging. Two CPU buffers are used once the window slides. Verify first draw, unchanged frames, fast movement, a floating-origin reset, a tree edit, missing neighbours and camera cuts. Compare ground movement with tree tips, bark with crowns, blades with cards and near trees with impostors. Existing growth profiles, plant compliance and trunk thickness supply stiffness. Check root drift, gust phase and the transition to open wind outside the 384 m window. Measure wind CPU, uploads, GPU pass time and vertex cost.

**F8 · cinematic focus.** Independent of F1. Under `stylizedSurface.postProcessing.depthOfField` enable `enabled`, choose `focusMode: centre-raycast` and compare `cinematicFocus` off and on. Use the same blur radius and tap count. Centre picking uses the current terrain, object and construction resolver. It cannot directly focus individual procedural leaves. Check selection and player modes too. The filter samples up to 15 times per second, takes a three-hit median, ignores changes within 4 percent and smooths inverse distance. Manual mode keeps its existing behaviour. Cut to a near subject, look at empty sky, teleport, resume after a pause and change cameras. Check focus, HUD edges, transparent leaf fringes and frame time. Restore `enabled: false` for play.

**F9 · regions.** Enable the living master and `regions.enabled`. With `?finish=drusniel`, set `regions.override` to each of `village`, `lumeshire`, `stonehold`, `frostgard`, `zuraldi`, `contia`, `elenoria`, `grukmar`, `umbrakor` and `wyrmreach`. Use F3, F4, F6 and F7 as individual consumers. Compare the same route with `?finish=realistic`, which skips the regional coefficients. Return the override to YAML null. Automatic blending uses nearby imported settlement identities within 1,800 m, with a neutral village fallback beyond their influence. This approximates visual regions independently of political borders. Check overlapping catchments, empty maps, dry hills, bogs, clearings, seams and snow. The coefficients are candidates. Record the accepted values per region.

**F9 · distance.** Compare `distant.enabled` off and on. Leave `hlod.options.publishedHandoff` off. Check cold, warm and previously edited stands. Resident trees and synthetic stands use crown-area-weighted colour, density and snow. Regional warmth uses the same settlement blend where enabled. The additional index range shares the stand's vertices and material. Full and coarse lobes draw 21 and 12 triangles respectively. The extra 36 indices cost 72 or 144 bytes per lobe depending on index width. Compare `canopyStandHlodsVisible` and `canopyStandHlodsCoarse` across zoom, resolution changes and slow reversals. Verify actual draw ranges in a native capture. Watch the largest stand for gaps, shadow discontinuity, flat slabs, handoff flicker and missed cache invalidations. Count peak resident bytes and frame p50/p95. Lower triangle counts alone do not establish a speedup.

Rollback each switch independently and restart. Restore the override to null and disable depth of field explicitly. Apply the blind review and budget gates below before promoting any settings.

### Local Gauntlet Loop for F1–F9

**Lead prompt**

```text
Read the current status and the accepted T-round evidence. Run one forest experiment at a time.
Record the control and candidate SHAs, switches, seeds, asset signatures, adapter, renderer,
resolution, quality tier, time, weather, wind clock and camera track. Keep unrelated switches fixed.
Use the same main checkout sequentially. Save control captures before switching. Keep the original
accepted pre-F1 build as a cumulative control. Keep ?valleys=0 as a separate release comparison.
Replay the noon, dusk, rain and walk views from §4A. Add a clearing-to-canopy crossing, a sloping
root close-up, a settlement edge and a chunk boundary. Replay a tree removal and a warm revisit.
Save the exact transforms and frame indices. Use matched clips for wind, LOD, shafts and focus.
For each visual experiment send independently randomized X/Y sets to three fresh critics.
Strip metadata, captions and filenames that reveal variants. Include an identical pair and a
reversed repeat. Keep the key private until all verdicts arrive. Replace invalid ballots that
invent differences on the identical control or contradict a decisive reversed vote.
Archive anonymous media, mapping, decoded verdicts, timings and config under
docs/qa/valleys-forest-round-<n>/ and update docs/status.md with the decision and evidence link.
After two attempts without gain stop and diagnose. Disable any failed experiment independently.
```

**Blind critic prompt**

```text
Inspect only the supplied anonymous views and clips. Do not infer which version is newer.
For each pair score both sides from 0–10 for tree craftsmanship and overall woodland coherence.
Judge how roots meet soil, how light relates to canopy, how plants group around paths and
clearings, and whether depth and motion remain legible. Give X, Y or tie, confidence, precise
screen location or timestamp, strongest evidence and any blocker. Prefer ties when indistinguishable.
Score the walk separately. Name the single change most likely to improve the weaker view.
```

**Proposed local acceptance gates**

- Keep a visual round only with at least two of three valid votes on each targeted view and no regression on protected views. Require parity plus measured savings for cost-only changes. At release require median close-up and woodland scores of at least 8/10, two of three wins per release view against the legacy control, and no visible floating roots, LOD pops or other blockers.
- Run at least three matched warm walks per variant in alternating order on the same native GPU. Compare median run GPU p50 and CPU p95 frame times against both previous and cumulative controls. Target at most 3% increase for each metric. Retain the stricter T5 noise gate for trees. Repeat inconclusive runs. Missing GPU timing means unverified.
- Report GPU p95, draw calls, triangles, overdraw, cache hits, upload bytes, peak memory, cold settle and worst chunk crossing separately. Allow zero new per-tree draws. Validate production assets after final bakes. Keep the full local run separate from focused field, invalidation and budget tests.
