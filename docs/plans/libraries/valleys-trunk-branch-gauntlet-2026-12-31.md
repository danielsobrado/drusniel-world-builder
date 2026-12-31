# Valleys Trunk & Branch Polish · Blind Baseline & Gauntlet Loop

**Date:** 2026-12-31 · **Baseline SHA:** `51b3e3d9c` · **Status:** Hold expansion to more Valleys biomes until trunk/branch polish passes ≥ 8.0 / 10.
**Related:** [Visual gauntlet](lab-integration-visual-gauntlet-2026-12-30.md) · [Valleys track](lab-integration-valleys-2026-12-30.md) · [Queue item 97](../../queue/long-run-queue-2026-12-31.md)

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

## 2C. T2 branch candidate · awaiting local review

Use separate clean worktrees at the same revision. Keep the same crown recipe, seeds, lighting, weather and camera paths. Run `node --test test/valleys-branches.test.js` first. In the control run `npm run bake:valleys-trees`. In the candidate run `npm run bake:valleys-trees -- --branches`. Append `--groves` to **both** only for a separate grove comparison. Follow the asset optimization, atlas and registry steps below in each worktree. Keep near meshes in view. Defer the final headed impostor bake to T5 and exclude distant transitions from this verdict.

The candidate uses the Lab's UV seam layout to recover rings. It filters two-ring triangular twigs by estimated attachment and distance to leaf faces. It spends remaining triangles on the thickest forks first, adding a lifted, flared ring and rounding the cross section. No new material or runtime pass. A changed strip layout stops the bake. The attachment and leaf tests approximate visible contact. Check for cut tips, floating leaves, open joins and pinched collars in motion.

Raw wood plus foliage triangle counts from the pinned generator, before GLB optimization, in recipe order:

| Species | Control | Branch candidate | Grove candidate |
| --- | --- | --- | --- |
| Oak | 5888 / 6324 | 6494 / 6486 | 6336 / 6482 |
| Beech | 4940 / 5004 | 5594 / 5682 | 4944 / 5106 |
| Maple | 4146 / 4142 | 4842 / 4880 | 4524 / 4494 |

Compare T1b against T2 first with the blind protocol below. Record separate p50 and p95 frame times over repeated warm walks. These counts increase geometry and do not predict GPU cost. Keep the default off until the walk and pair-4 improve without a repeatable cost regression. Preserve the independent comparison with `?valleys=0` for the release gate. No GLBs, impostors or new critic results accompany this candidate. To revert locally rebuild without `--branches` and repeat optimization, atlas and registry steps.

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
    npm run bake:valleys-trees
    npm run optimize:runtime-assets -- --available-only
    npm run generate:tree-atlas-colors
    npm run assets:registry
    npm run bake:impostors -- --headed   (when silhouette/bark pixels change)
    npm run validate:assets:production
- Capture matched A (?valleys=0) and B (candidate) views:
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
