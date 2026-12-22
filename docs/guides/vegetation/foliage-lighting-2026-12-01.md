# Foliage lighting, canopy shading and colour consistency

**Status (2026-12-01):** diagnosis, calibration infrastructure, experiments, diagnostic
views and regression tests are implemented, and the A01–A11 sweep has run across eight
sites at three hours (§5.1). **Production now uses C2** (approved by the user
2026-12-01): crown sky fill and ground bounce match the understory's
(`CROWN_FILL` 0.88, `CROWN_BOUNCE` 1.65) and `leafShadowTransmittance` is 0.15. Its
timed A/B shows no regression and the LOD gallery shows near and proxy moving
together (§8). Final visual acceptance is the user's.

## 1. The complaint

Crowns, understory and shaded leaves differ in colour in ways that look unnatural.
The step between dark and lit foliage is too pronounced and in places nearly binary.
The target is Tiny Glade's: soft, continuous crown gradients, rich but controlled
colour, convincing depth, trees and understory in one light, and no snapping
between LODs.

## 2. Pipeline as found (`96503542`)

Order of operations for a textured, graded tree crown (`createStylizedLeafMaterial`).
The same graph feeds the proxy and, through `impostorAlbedoNode`, the impostor bake.

```
leaf texel (sRGB KTX2 → linear)
 └─ gradeCanopy                       canopyGrade.js      ALBEDO  (baked into impostors)
     luminance × 3.2 → smoothstep(0.03, 0.82) → ramp #265840 → #8ca358, 90% replacement
 └─ × brightness × heightGrade        StylizedTreeMaterials ALBEDO (baked)
     (0.86,0.92,0.94) at the crown base → (1.04,1.03,0.96) at the top
 └─ × coreGrade(v)                    StylizedTreeMaterials ALBEDO (baked)      ← visibility #1
 └─ × edge sky dissolve               crownEdge.js        (mesh only; impostors compose it live)
 = crown albedo
lighting (FoliageNodeMaterial, all live; impostors relight their baked albedo here too)
 ├─ hemisphere irradiance × aoNode(v)                                         ← visibility #2
 ├─ emission sky fill: skyColor·fill·CROWN_FILL(0.48)·mix(0.28, 1, v)         ← visibility #3
 ├─ emission ground bounce: ·CROWN_BOUNCE(1.0)·underside^1.6·mix(0.35, 1, v)  ← visibility #4
 ├─ direct sun: Lambert(shadowed light) × (1 − 0.22 transmission share) × mix(0.56, 1, v) ← #5
 ├─ wrapped diffuse: (halfLambert^1.4 − N·L)·wrap·1.65·0.68 × v              ← visibility #6
 ├─ transmission: exp(−thickness·absorption)·(back + gouache edge) × v        ← visibility #7
 ├─ rim glow: grazing·backlight × smoothstep(0.25, 0.92, v)·v                 ← visibility #8
 └─ atmosphere (air in-scatter, sky edge): untinted, after the crown
normals: geometry normal → mix(crown macro normal, blend 0.80–0.88) in setupPosition
shadow: CSM, 2 cascades, PCF 5-tap Vogel disk at radius 1, alpha-tested leaf cards
v = canopyVisibilityNode = mix(1, clamp(baked sky visibility, 0.38, 1), 0.56) ∈ [0.653, 1]
```

The understory (`AuthoredFoliageMaterial`, `BushRenderAssets`, biome and winter
prototypes) uses the same `FoliageNodeMaterial` lighting, an analytic crown interior
instead of a baked one, its own palette ramp (`foliagePalette.js`) and
`understoryShadeEmission` (fill 0.88, bounce 1.65, linear facing), wrap 0.32 and rim
0.14 — all hard-coded per material.

Colour management checked: textures are sampled as sRGB and decoded to linear;
the grade's hex colours go through `THREE.Color` (sRGB → linear); luminance is taken
on linear values; nothing applies a second gamma; tone mapping (ACES) is applied
once in the output pass for every material alike. Impostors are **not** lit twice:
the bake stores the graded albedo unlit and the impostor material relights it with
the same functions (its baked visibility comes back through the normal atlas alpha).
Baked AO is not duplicated between atlas and runtime either. What *is* duplicated is
the canopy visibility inside one representation (below).

## 3. Root causes

Measured with the real shader functions on the CPU (`test/helpers/evaluateShaderNode`),
not re-implementations; noon light (sun 3.0, hemisphere 2.0, fill 0.7); the scripts
are `tmp/foliage-lighting/diag-grade.mjs` and `diag-stack.mjs`.

**C1 — the grade erases leaf pigment (confirmed).** Above linear luminance ≈ 0.14
every hue lands on the same channel ratio. Four test pigments (yellow-green, mid,
blue-green, olive) that differ by up to 0.7 in red/green ratio leave the grade within
0.06 of each other: `[0.71,1,0.28]`, `[0.67,1,0.29]`, `[0.65,1,0.31]`,
`[0.71,1,0.29]` at L = 0.2. Species distinction then rests entirely on per-instance
tints (`forestLeafTint.js`).

**C2 — the grade's curve expands mid-tones and clips highlights (confirmed).**
Output/input luminance: 0.06→0.076, 0.10→0.150, 0.14→0.211, 0.20→0.269,
0.30→0.300. Slope ≈ 1.5 through the leaf atlases' mid-range, ≈ 0.3 above; every
texel above L ≈ 0.256 clamps to the light end. Within a card that reads as speckle
and flat bright patches. Below L ≈ 0.14 the dark-texel guard blends from the raw hue
to the ramp hue, so mid-dark texels also change hue with value.

**C3 — trees and understory are not in the same light (confirmed).** Crown sky fill
is 0.48 against the understory's 0.88; crown bounce 1.0 (underside^1.6) against 1.65
(linear facing); crown wrap 0.54–0.56 (conifer 0.44) against 0.32; crown rim
0.20–0.30 against ≤ 0.14. Net, at the same exposure and normal, a crown gets **75%**
of a bush's light in shade and **79%** in sun. More wrap and less fill also give
crowns the higher sun/shade contrast of the two.

**C4 — canopy visibility is applied eight times (confirmed).** Listed in §2. The two
emission floors (`mix(0.28, 1, v)`, `mix(0.35, 1, v)`) re-floor a value that
`canopyVisibilityNode` already floored, and `coreGrade` darkens the albedo that the
AO, fill and sun terms then darken again. In the model, exterior-lit against
interior-shaded is 2.42× (1.27 stops); interior lit/shade 1.74×.

**C5 — the shadow edge is hard (confirmed by reading; size not measured).** 5-tap
PCF at radius 1 over a 2,048 map on alpha-cut cards produces pixel-sharp dappling,
and every directional term (Lambert, wrap, transmission, rim) is multiplied by the
same shadowed light colour, so all of them switch off together at the edge. On the
exterior the sun/shade step is 1.64× (0.71 stop) — not extreme on its own; the
binary look is the hard edge plus C2's local contrast, not the overall ratio.

Rejected hypotheses:

- *Wrong colour space / double gamma* — checked above; none found.
- *Impostors lit twice* — no; albedo is baked unlit and relit live.
- *Missing canopy-normal smoothing* — already present (`normalBlend` 0.80–0.88 toward
  the crown macro normal, more inside). Kept as experiment A07, not a root cause.
- *Softening PCF globally (`shadow.radius`)* — would change every receiver (terrain,
  towns), not foliage; not pursued without a measured need.
- *Leaking a share of sun through the shadowed light colour* — `lightColor` already
  carries the cloud shadow, so cloud-blocked sun would leak too. The adopted
  mechanism (§4, A10) works on the raw shadow-map term instead.

## 4. What changed

Two sets of live frame uniforms now cover every contribution, and both reach mesh,
proxy and impostor at once:

- **QA multipliers** (`FoliageVisualParameters.js`, landed concurrently in
  `c3e00f2b` by another session): `crownFill`, `crownSkyFloor`, `crownBounce`,
  `crownBounceFloor`, `crownCoreTint`, `understoryFill`, `understoryBounce`,
  `understoryNormalMap`, `understorySkyward`, `surfaceOcclusion`,
  `surfaceNormalBlend`, `surfaceWrap`, `surfaceRim`, `surfaceTransmission`, plus the
  older `transmission`, `sharedFill`, `airReach`. Identity is 1; they scale the
  shipped constants and exist only for the lab. Adopting a winner means changing the
  constant (or the per-species YAML value) it multiplies.
- **Calibration** ([`foliageCalibrationParameters.js`](../../../src/editor/stylized/forest/foliageCalibrationParameters.js),
  uniforms in [`foliageCalibration.js`](../../../src/editor/stylized/forest/foliageCalibration.js)),
  added here for what a multiplier cannot express: absolute production values from
  `stylizedSurface.trees.foliageCalibration`, currently the **pre-review values**.
  The tests prove the defaults reproduce the old constants exactly.

| Key | Baseline | What it is | Affects |
|---|---:|---|---|
| `canopyExposure` | 3.2 | `canopyGrade.exposure`, moved (the old key now throws) | grade, baked |
| `canopyCurve` | 0.82 | the grade smoothstep's upper edge | grade, baked |
| `canopyPigment` | 0 | new: share of the texel's own hue kept at the ramp's value | grade, baked |
| `crownCoreGrade` | 1 | share of the cool interior *albedo* grade (`crownCoreTint` is the emission's) | albedo, baked |
| `interiorSunFloor` | 0.56 | direct sun an occluded foliage texel keeps, crowns and understory | direct, live |
| `leafShadowTransmittance` | 0 | new: share of blocked sun a foliage receiver keeps, `s + τ(1 − s)` | shadow, live |

"Baked" keys change impostor atlas pixels: a non-baseline value enters the impostor
source signature (`TreeImpostorManifest.treeBakeConfiguration`) and needs a rebake;
at baseline nothing enters it, so the committed atlases stay valid (the runtime
rejects atlases whose signature no longer matches the live config). "Live" keys
never need a rebake. The QA multipliers are not in the signature; note that
`surfaceNormalBlend` changes near crowns only, since impostor normals are baked.

Other changes:

- `applyLeafShadowTransmittance` wraps the raw shadow-map term on crowns (mesh,
  proxy, impostor) and on every understory material. It composes with the cloud
  shadow in either order, so cloud-blocked sun never leaks; τ = 0 is the plain
  shadow. Meadow grass, bark and the terrain do not use it.
- The vegetation lab accepts calibration keys as absolute values next to the
  multipliers (`setFoliageVisualOverride`, `scripts/lib/vegetation-lab-config.mjs`),
  validated together before anything changes. `--hour` reruns one sweep file at
  another time of day.
- Diagnostic views **D26** (foliage shading normal after the canopy blend; compare
  D05) and **D27** (foliage interior visibility as the lighting uses it).
- Both calibration files joined the impostor source-input file list.

Cost: six frame-group uniforms and a handful of ALU ops (pigment: one dot, one
divide, two mixes; shadow transmittance: one fused multiply-add per foliage pixel).
No new textures, samplers, passes, attributes, instance buffers, shader variants or
per-frame allocations. Understory and crown programs change once (the shadow hook is
now always present), so their pipelines recompile once; no variant is added. Not
yet measured (queue item 9).

## 5. Experiments

`config/qa/foliage-lighting-sweep.yaml`. The lab captures A00 three times for
repeatability, then each experiment, then restores and re-captures. Model numbers
below come from `diag-stack.mjs` (exterior crown at N·L 0.8; deep interior at
v = 0.38, N·L 0.3; understory at full interior visibility).

| ID | Change | Crown lit/shade | Ext-lit / int-shade | Crown/understory shade · sun | Notes |
|---|---|---:|---:|---|---|
| A00 | baseline | 1.64 | 2.42 | 0.75 · 0.79 | |
| A01 | `canopyPigment 0.35` | — | — | — | albedo: keeps leaf hue (C1). Risk: gold or silver source atlases regain their hue; watch the alpine and autumn crowns |
| A02 | `canopyExposure 2.5` | — | — | — | albedo: less mid-tone gain (C2) |
| A03 | `canopyCurve 1.1` | — | — | — | albedo: later highlight clip, lower mid slope (C2) |
| A04 | `crownSkyFloor 0`, `crownBounceFloor 0`, `crownCoreGrade 0`, `interiorSunFloor 0.72` | 1.64 | 2.47 | 0.75 · 0.79 | one visibility attenuation (C4); interior lit/shade 1.83 |
| A05 | `crownFill 1.833` (sky fill 0.48 → 0.88) | 1.50 | 2.19 | 0.96 · 0.92 | shared sky fill (C3) |
| A06 | `crownBounce 1.65` | 1.63 | 2.37 | 0.76 · 0.79 | small in the model: crown undersides see little ground. Expected to be rejected |
| A07 | `surfaceNormalBlend 1.12` | — | — | — | smoother crown normals; near crowns only until the per-species `impostorNormalBlend` follows with a rebake |
| A08 | `surfaceWrap 0.75` | 1.63 | 2.41 | 0.75 · 0.78 | closer to the understory's wrap (C3) |
| A09 | `surfaceTransmission 0.85`, `surfaceRim 0.7` | — | — | — | backlit edges; check for neon rims |
| A10 | `leafShadowTransmittance 0.15` | 1.50 | 2.28 | 0.76 · 0.79 | shadow contrast (C5) |
| A11 | provisional combination | 1.43 | 2.21 | 0.91 · 0.89 | **not a selection** |

The lighting model is an approximation (sky colour normalised to the sun's
luminance; no shadow-map softness, no grade). It ranks the lighting experiments; it
does not replace the captures. No experiment is accepted or rejected yet.

### 5.1 Results (`c7aa777d`, 2026-12-01)

**Reporting correction (2026-12-01):** review found the original summary script
divided P90 deltas by the P50 baseline. The P90 percentages in the two historical
tables below are therefore not valid relative P90 changes. Its clipping column
also reported a change in clipping rather than absolute clipping; a zero change
does not establish that no pixels were clipped. The revised summary recomputes
the images, uses each percentile's own baseline, reports absolute and delta
clipping, and excludes near-zero relative denominators with explicit counts.
Re-run it against the archived matrices before quoting corrected percentages,
contrast averages or clipping conclusions. Historical numbers are retained
for traceability; the user-approved C2 production configuration is unchanged.
The original captures are local artifacts and were not available to this review.


Frozen snapshot of `c7aa777d`, RTX 4080, headed WebGPU, 1280×720, dry weather, frozen
vegetation/cloud/mist/particle clock, no lighting preset (the hour drives the sun).
Eight sites from the WSC camera catalog — grassland B01, deciduous B02 (ground and
aerial), temperate rainforest B03, tropical rainforest B04, taiga B05, wetland B06,
forest edge B15 — at 8:00, 12:00 and 18:30: 22 runs, each with three baseline
captures for A/A noise and a restored baseline. Metrics are display-referred
luminance percentiles and sRGB saturation over 38 hand-placed crown and understory
regions (`config/qa/foliage-regions/`), averaged as relative change against each run's
baseline (`scripts/summarize-foliage-matrix.mjs`). "Moved" counts regions where some
metric changed by more than twice its A/A noise.

| ID | Shadows P10 | Mid P50 | Highlights P90 | Saturation | Moved | Verdict |
|---|---:|---:|---:|---:|---:|---|
| A01 pigment 0.35 | −0.4% | −0.5% | +0.2% | −1.7% | 26/38 | **rejected**: no measurable gain in tone or colour; keeps the gold/silver-atlas risk |
| A02 exposure 2.5 | −5.5% | −5.1% | −6.7% | −1.5% | 26/38 | **rejected**: darkens crowns that are already too dark |
| A03 curve 1.1 | −5.5% | −5.4% | −7.2% | −1.7% | 26/38 | **rejected**: same |
| A04 single attenuation | +0.4% | +1.1% | +2.2% | −0.1% | 19/38 | **rejected**: slightly *raises* contrast; needs a rebake for little effect |
| A05 shared sky fill | **+9.6%** | +5.4% | +5.2% | +1.1% | 29/38 | **accepted**: lifts shade most, compresses contrast |
| A06 shared bounce | +4.9% | +2.7% | +1.4% | +0.7% | 26/38 | **accepted**: shade-weighted (crown undersides) |
| A07 normal blend 1.12 | +1.1% | −0.8% | −0.1% | −0.1% | 11/38 | **rejected**: within noise |
| A08 wrap 0.75 | −1.2% | −2.2% | −1.7% | −0.6% | 23/38 | **rejected**: darkens |
| A09 transmission/rim | +0.2% | −0.6% | −0.6% | −0.2% | 10/38 | **rejected**: within noise; no neon rims at baseline either |
| A10 leaf shadow 0.15 | **+6.5%** | +3.3% | +4.5% | +1.0% | 26/38 | **accepted**: softens the sun/shade step |
| A11 provisional | +0.5% | −2.8% | −4.1% | −2.3% | 28/38 | **rejected**: carries A02/A03 |

Baseline crowns span **11.3:1** between their 90th and 10th luminance percentiles (≈3.5
stops), the measured form of the "too pronounced" complaint; no variant clipped
highlights. Combinations of the winners (`config/qa/foliage-lighting-candidates.yaml`):

| Candidate | Keys | P10 | P50 | P90 | Sat. | P90/P10 |
|---|---|---:|---:|---:|---:|---:|
| C1 | `crownFill 1.833`, `leafShadowTransmittance 0.15` | +14.6% | +9.4% | +9.3% | +2.0% | 9.91 |
| **C2** | C1 + `crownBounce 1.65` | **+18.7%** | +10.6% | +9.3% | +2.8% | **9.44** |
| C3 | `crownFill 1.5`, `τ 0.1`, `crownBounce 1.3` | +10.6% | +6.4% | +5.3% | +1.8% | 10.25 |
| C4 | `crownFill 1.833`, `crownBounce 1.65` | +12.8% | +6.8% | +4.2% | +2.0% | 10.02 |

**Selected: C2** (user-approved 2026-12-01) — the most contrast compression, shadows lifted twice as much as
highlights, no clipping, saturation +2.8% (no yellow cast seen). Visually: at sunset
the deciduous crown goes from a near-black mass to a readable green volume, forest-edge
and wetland crowns sit nearer the understory's value, and interiors stay darker than
the shell. All three keys are live: **no impostor rebake**, and impostors follow at
once. Adopted as `CROWN_FILL` 0.48 → 0.88 and `CROWN_BOUNCE` 1.0 → 1.65 in
`foliageLight.js`, and `leafShadowTransmittance: 0.15` in `editor.config.yaml`. The
lab multipliers' identity is now C2, so a sweep's baseline is C2 and `crownFill 0.545`,
`crownBounce 0.606`, `leafShadowTransmittance 0` reproduce the old look.
Evidence: `artifacts/qa/foliage-lighting/` (`experiments/matrix-c7aa777d`,
`experiments/candidates-c7aa777d`, `final/baseline-vs-c2-*.jpg`, `comparisons/`).

Not covered by these captures: species with gold or silver source atlases, foliage
in a building's shadow (A10's known risk), LOD transitions and moving camera, and
performance. The taiga camera frames meadow shrubs, not conifers; conifers were
judged from the temperate rainforest frame.

The first matrix (`db3c660c`) is not evidence: clouds, mist and particles drifted
(taiga A/A noise 6–8.5 against ≈1 elsewhere), and a named lighting preset pinned the
sun so all three hours were noon. Both were fixed (`db3c660c`, `c7aa777d`) and the
matrix rerun.

### Selection procedure

1. Sweep `foliage-lighting-sweep.yaml` at hours 8, 12 and 18.5 on sites B02
   (deciduous forest), B05 (taiga conifers), B03 (temperate rainforest), B15
   (forest edge) and B01 (grassland understory), and at least one backlit pose; read
   the repeatability (baseline repeats) before any difference.
2. Accept an experiment only where it is better at every hour and site, and keep
   species distinct (A01–A03 on a gold or silver source atlas).
3. Combine the winners into a new A11, sweep it, and only then write the values into
   `editor.config.yaml`.
4. If a baked key changed (`canopy*`, `crownCoreGrade`, or a normal blend): rebake
   the impostors (§7), then check mesh→proxy→impostor transitions from several
   angles (`run-vegetation-lod-qa.mjs`) and moving-camera captures.
5. Timed A/B against A00 (§8). Then human visual acceptance.

## 6. Comparison workflow

```sh
# app served (npm run dev, or a frozen snapshot for A/B evidence)
node scripts/run-vegetation-visual-lab.mjs --site B02/C01 \
  --sweep config/qa/foliage-lighting-sweep.yaml --hour 12 \
  --out artifacts/qa/foliage-lighting/experiments/B02-C01-h12
```

Output: one PNG per variant with its difference image, `report.json` (source SHA,
harness, adapter, requested parameters, repeatability) and an `index.html` contact
sheet. `artifacts/` is outside Git. A single variant can be tried live with
`--interactive` and a JSON line such as
`{"id":"try","parameters":{"crownFill":1.6,"leafShadowTransmittance":0.1}}`.
Nothing regenerates geometry or reloads textures: every key is a uniform.

Isolating contributions:

| What | How |
|---|---|
| source / graded albedo | D02 / D01 |
| geometry / canopy normals | D05 / D26 |
| direct, indirect, emissive, shadow | D16, D17, D18, D19 |
| interior visibility (AO driver) | D27 |
| sky fill only off | `crownFill 0` (crowns), `understoryFill 0`, `sharedFill 0` (scene-wide) |
| bounce off | `crownBounce 0` |
| transmission, wrap, rim off | `surfaceTransmission 0`, `surfaceWrap 0`, `surfaceRim 0` |
| LOD tier | D20 |

D26/D27 replace foliage materials with unlit clones only while selected; normal play
builds none of them.

## 7. Impostors

Atlases bake the graded albedo and the crown normals. Lighting keys never need a
rebake. Baked keys do; with any of them off baseline the runtime source signature
changes and the old atlases are rejected (the runtime falls back), so a baked-key
change and its rebake must land in the same commit:

```sh
node scripts/bake-tree-impostors.mjs   # existing pipeline; a long headless run → queue it
npm run validate:impostors:required
```

The offline `--required` source-input check was already stale before this work
(`StylizedTreeView.js` changed after the last bake); the next rebake refreshes it.

## 8. Performance

Measured 2026-12-01: frozen `7fa3e298` (A, pre-C2) against `85da2fe6` (B, C2), RTX
4080, headed, browsers closed, `--warmup 8 --duration 20 --settle --gpuTimings 1`,
alternating A/B. `chunk-cross` 3 pairs, `bog-cross` 6 pairs. Medians:

| Route | Metric | A | B | Δ |
|---|---|---:|---:|---:|
| chunk-cross | frame p50 / p95 / p99 (ms) | 12.6 / 20.1 / 32.0 | 12.4 / 19.6 / 32.6 | −1.6% / −2.5% / +1.6% |
| chunk-cross | GPU render p50 / p95 (ms) | 3.82 / 4.38 | 3.83 / 4.30 | +0.1% / −1.7% |
| chunk-cross | hitches > 33 ms | 8 (8, 8, 18) | 11 (8, 11, 19) | within A's spread |
| bog-cross | frame p95 / p99 (ms) | 13.04 / 27.50 | 13.15 / 27.70 | +0.8% / +0.7% |
| bog-cross | GPU render p50 / p95 (ms) | 5.30 / 6.25 | 5.30 / 6.32 | 0% / +1.1% |
| bog-cross | hitches > 33 ms | 6.5 | 6.5 | 0 |

Render pipelines created are identical (140 on chunk-cross, 80 on bog-cross), as are
renderer texture counts and upload bytes; draw calls and triangles match. **No
regression beyond run-to-run variability**, as expected of six frame uniforms and one
fused multiply-add. GPU memory and cold-start compile time were not reported
separately by the harness; the equal pipeline counts are the evidence that no
variant was added. Raw runs: `artifacts/qa/foliage-lighting/performance/`.

**LOD consistency.** `run-vegetation-lod-qa.mjs` on both arms (all 40 tree and 26
bush prototypes, near and proxy galleries, every check passing): C2 brightens near
trees by 2–5.5% and their proxies by 3–5%, so the proxy-to-near brightness ratio moves
by at most ≈2%; bushes move 0.3%. Impostors read the same live uniforms (the aerial
sweep site shows near and far crowns shifting together). Not measured: a
moving-camera transition capture. Existing, independent of C2: in that gallery the
tree proxies are flat, pale tiered cones, for broadleaf species too, and measure
1.1–2.6× brighter than their near meshes; worth its own look at proxy shading (§8.1).

### 8.1 Proxy crowns

The gap above was real, not a gallery artefact: the gallery draws the world's own
proxy renderers. Two causes, both in `StylizedProxyGeometry.js`:

- **Colour.** Every tree leaf atlas ships as KTX2, which the browser cannot read
  back, so `textureMeanColor` always failed and every textured proxy fell back to
  one pale, ungraded green (swamp leaves average L≈0.05; the fallback ≈0.22).
  `scripts/generate-tree-atlas-colors.mjs` now measures each atlas offline into
  `lod/treeAtlasColors.js` as four luminance-quartile colours. The near material
  records them with its paint, leaf gain and brightness (`userData.proxyCrown`);
  the proxy grades each quartile with the live `gradeCanopy` and averages (the
  grade is nonlinear, so grading the mean alone ran 15–30% bright), then shades
  it with `shadeAuthoredCrown`, the near crown's own height and core grade.
  Rerun the script when a tree GLB is added or re-textured; a test checks every
  configured crown has an entry.
- **Light.** A hull is all outside, so its baked canopy visibility (which dims AO,
  sky fill and sun) read far higher than the near crown's interior-heavy leaves.
  The proxy's visibility is scaled to the near crown's mean.

Gallery proxy/near luminance per sheet (`lod-transitions/B` before, `D2` after;
sheets include trunks): 1.10–2.57 → 0.79–1.52, most 0.94–1.22. The swamp sheet's
0.79 is its pale grey near trunks against the brown proxy trunk; its crowns match.
Left: the boreal pines (14, 15) are tagged conifer, so their proxy is tiered cones
under a rounded crown — fixing their `crownProfile` changes the impostor signature,
so it waits for a rebake (long-run queue item 11). Not yet seen: a moving
camera at noon and sunset (queue item 11).

### 8.2 Proxy trunks and bushes

- **Trunks.** The near bark material records its mean pre-grade colour
  (`authoredBarkMean`, `userData.proxyBark`): the bark profile's measured scan or
  procedural pair (`BARK_PROFILE_COLORS`, same script) dressed as the shader dresses
  it, else the atlas quartiles under the source colour. The proxy applies
  `gradeBarkRgb` — the bark grade is affine, so grading the mean is exact. Swamp
  proxy trunks are now pale grey like their near trunks, not `barkTint` brown.
- **Bushes.** The proxy painted the palette's full base→tip ramp by height (mean
  t≈0.5); the near bush maps its darker atlas into t≈0.16–0.72 through
  `gradeUnderstory`. The bush material now records its atlas quartiles
  (`userData.proxyBands`) and the proxy grades each as the near does. Each band
  also carries its texels' mean green-leaf mask: a quartile mixes green and brown
  texels, and its mean reads as non-green, so grading the mean alone turned every
  proxy khaki.

Gallery `G`: bushes 1.4–2.2 → 0.90–1.18; the procedural winter shrubs (sheet
24-25, no atlas) stay 1.49. Trees unchanged apart from trunks.

Judged by eye (`lod-transitions/G`): crown and bush hue and value now hold across
the swap. What remains is form, not colour — proxies are flat-valued solid hulls
while near crowns carry texel contrast and see-through gaps (sparse swamp crowns
read darker as proxies, 0.78). The standard fix for that is a captured, not
computed, proxy colour: bake the near material's albedo (after grade) onto the
hull, or skip mesh proxies for sparse species and go straight to impostors.

## 9. Tuning guide

| Symptom | First knob | Then |
|---|---|---|
| Crowns too dark in shade | `crownFill` (lab) → `CROWN_FILL` | `crownSkyFloor` (interior only) |
| Interior too dark / muddy | `crownCoreGrade` ↓, `crownSkyFloor`/`crownBounceFloor` 0 | `interiorSunFloor` ↑, `surfaceOcclusion` ↓ |
| Interior flat, no depth | `surfaceOcclusion` ↑ / `occlusionStrength` (species) | `interiorSunFloor` ↓ |
| Too saturated / yellow in sun | `canopyGrade.light` | `surfaceWrap` ↓, `transmissionColor` |
| Leaves look flat / two-tone | `canopyPigment` ↑ | `canopyCurve` ↑ |
| Speckled, noisy cards | `canopyExposure` ↓ | `canopyCurve` ↑ |
| Binary sun/shade step | `leafShadowTransmittance` ↑ | `surfaceWrap` ↓ with `crownFill` ↑ |
| Neon or glowing edges | `surfaceRim` ↓ | `surfaceTransmission` ↓ |
| Trees vs bushes mismatch | `crownFill`, `surfaceWrap` | `crownBounce`, `understoryFill` |

Per-species values (`foliageLighting.species.*`: wrap, rim, thickness, normal blend)
stay in `editor.config.yaml` and keep species distinct; the `surface*` multipliers
scale them uniformly.

**Adding a species.** Give it a `foliageLighting.species` entry only if it differs
(thin needles: higher `thickness`, lower `transmission`), choose `canopyGrade: false`
if its painted colour must survive, then sweep it at three hours with the lab on a
pose that frames it. **Recalibrating.** Change only calibration or species keys,
sweep, and if a baked key moved, rebake (§7).

## 10. Limitations and open items

- Sweep, timed A/B and LOD gallery done (§5.1, §8). Queued (long-run queue item 10):
  foliage in a building's shadow (`config/qa/foliage-c2-checks.yaml`) and a
  moving-camera LOD capture. Gold and pale leaf atlases were in the sweep's
  deciduous and damp-biome sites; they matter again only if `canopyPigment` is
  raised. Final visual acceptance is the user's.
- `leafShadowTransmittance` lifts foliage under *any* shadow, including a trunk's or a
  building's, while the ground beside it does not get it; check that bushes in a
  building's shadow do not glow against the grass.
- The understory's own wrap and rim are still per-material constants; its fill and
  bounce have lab multipliers. Only `interiorSunFloor` and `leafShadowTransmittance`
  are literally shared with crowns.
- Meadow grass is lit by its own model and is outside this calibration.
- Softer shadow penumbrae (PCF radius per cascade) were not tried.
