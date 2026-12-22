# Close foliage geometry and lighting

**Implementation brief · 19 December 2026 · PARTIAL VERIFICATION**

20 December update — CF01–CF10 code is present. Start with the [testing handoff and commit ledger](../../reports/vegetation/close-foliage-2026-12-20.md). The geometry packs, V04 bake, production switches dependent on those assets and native acceptance remain open. The specification below is the target for review.

Reviewed on main at `6d115d51c787577c11197368bb4b2bb42e1501ef`. This document specifies a candidate. All settings and new limits below are engineering decisions for the first integrated build. None is a measured speedup or a claim that the reported defect has been reproduced.

## Start here

Implement CF01 through CF10 in order on main in one uninterrupted development pass. Deliver the code, generated data, tests and evidence described below. Keep commits individually buildable. Do not pause after a milestone for aesthetic choices, approval of the next step, or a full QA run. Make one integrated native acceptance campaign after implementation. If it fails, isolate the failed case using section 9 before doing any more broad testing.

The player should see coherent masses of leaves in shade, distinct sprays and curved blades at arm's length, partial sky through irregular gaps, visible attachment to twigs and stable colour when walking beside a shrub or looking up through a canopy. Preserve strong directional sunlight, the dark inner canopy, luminous thin leaves, and the difference between pine and broadleaf. Reject smooth green balloons, painted triangles, bright outlines, flat black cards, detached leaf confetti and visible bands of changing detail.

1. Read [AGENTS.md](../../../AGENTS.md), [CLAUDE.md](../../../CLAUDE.md), the [vegetation guide](../../../.agents/skills/drusniel-vegetation/SKILL.md), [performance guide](../../guides/qa/perf-qa-2026-12-22.md), [vegetation response](vegetation-lighting-and-motion-2026-12-18.md), its [evidence](../../reports/vegetation/vegetation-response-2026-12-22.md) and the current long-run queue linked from CLAUDE.md. Follow current repository rules for CPU tests, data provenance, GPU availability and publication. Use no Actions, branches, worktrees, force pushes or changes to unrelated work.
2. Run `git status --short --branch`, `git fetch origin main`, `git log -12 --oneline origin/main` and `git diff --stat 6d115d51c787577c11197368bb4b2bb42e1501ef..origin/main`. Work from synchronized main using fast-forward only. Preserve uncommitted changes. Pin the full parent immediately before CF01 as BASE in the progress ledger. Verify Node against package.json and use the locked dependencies. Reuse newer implementations if the tests below already pass. Record the superseding path and commit instead of duplicating a subsystem.
3. Read the actual settings and prototype inventory. Run the existing CPU-only `node scripts/run-vegetation-response-qa.mjs --validate-only`, `npm run validate:impostors`, `npm run validate:impostors:required`, `npm run validate:tree-atlas-colors` and `npm run validate:bush-proxy-lobes` once as preflight. Save status and raw diagnostics under `tmp/close-foliage/<BASE>/preflight/`. Source failures block publication of dependent outputs only. Continue with synthetic fixtures and available models.
4. Work in the existing Three.js r187 path. Preserve the WebGL fallback, terrain IDs 0–12 and custom 32–254, the ground-cover/ground-plant/shrub layers, biome ramps, canopy field, cached placement, wind, weather, doors, collisions, paths, clearances and simulation. Do not change global exposure, fog density, FOV, population density, visibility distances or world scale to disguise the issue. No new dependency or general-purpose scene graph.
5. Where this plan names a new file, create it. Paths below are relative to the repository, with **S** = `src/editor/stylized` and **F** = `src/editor/stylized/forest`. Put numeric art controls in YAML, validation and typed defaults alongside the existing settings. Keep shader math in small pure functions with a matching CPU reference. Existing owners retain lifecycle and scheduling. Use the existing logger and structured reasons, once per distinct asset/error. Never log in a per-frame loop.

## 1. What to fix and how to prove it

At review, `editor.config.yaml` ships V01–V03 and V05–V09. V04 is disabled awaiting queue item 70. It cannot explain the current picture. Current broadleaf normalBlend is 0.82. The pending V04 near row and softness rule would weight an exposed raw leaf by `0.55 + 0.45 × (1 − 0.82) = 0.631` instead of 0.18 at neutral lab settings. Two synthetic opposing X normals with shared +Y shape give roughly 119° instead of 25° separation. Retain this negative fixture. It demonstrates sensitivity, not a measured scene seam.

Additional suspects are the multiplication of both colour and fill by `crownClusterTint` in S/lod/StylizedDitheredMaterial.js, high height grading, alpha-tested contours, face-dependent normal maps, analytic ellipsoids on shrubs and early proxy selection. Existing canopy smoothing already exists. The [earlier calibration](../../guides/vegetation/foliage-lighting-2026-12-01.md) found a blanket smoothing increase inconclusive. Address each mechanism separately in code and measure the combined result.

**CF01 must add diagnostics before changing the picture.** Reuse the current visual QA hooks. For each fixed pose capture the following debug buffers sequentially outside timing. Do not ship diagnostic render targets or shader variants into normal play.

| Evidence | Interpretation and required regression check |
|---|---|
| D02 source and D01 graded colour | A planar boundary already present here is pigment, atlas bleed or vertex grading. Compare flat-grey and normal grading with identical geometry. |
| D05 geometry and D26 actual shading normal | Show both sides of each part. Verify D26 includes wind, instance transforms, grounding and authored map correction. Add a dedicated final-normal output if the debug clone skips them. |
| D16 direct, D17 indirect, D18 emission, D19 shadow, D27 visibility | Identify double darkening or fill tinted twice. Include an unshadowed directional control and an opaque blocker. |
| D20 representation, stable placement ID, part ID, cutout coverage | Detect a flat proxy standing in for a nearby source, a partial transition, or a missing hero. Report source, selected tier, fallback reason and projected size. |
| Final linear colour, depth, leaf mask, sky mask, wireframe | Distinguish internal planes from proper silhouette contrast. Include an identical view against a grey wall. A bright line on the wall is a failure. |

Use the same world seed, exposure, simulation tick, camera matrices, resolution, season, weather, asset hashes and wind sequence for both arms. Never compare two unrelated bushes. Save these fields and the effective switch set with every capture.

## 2. Commits and runtime isolation

Create `docs/reports/vegetation/close-foliage-2026-12-20.md` as a short evidence ledger in CF01. Each row has ID, parent SHA, implementation SHA, effective groups, changed assets, focused command, result, remaining blocker and evidence path. Write a commit's SHA in the next commit. Use the final evidence commit to close the last row. No blank PASS cells.

| ID and commit subject | Required delta | Smallest check before proceeding |
|---|---|---|
| CF01 · Freeze foliage controls and measurements | Inventory, QA-only selector, masks, scoring fixtures, counters, frozen server support, ledger | Parser rejection, identical-frame zero, seam/halo negatives, snapshot identity |
| CF02 · Balance live crown and shrub colour | Live pigment, fill, sky and edge changes in section 3 | Neutral multipliers, linear bounds, night, blocked sky, cutout and mask tests |
| CF03 · Stabilize leaf, spray, branch and crown normals | V04 math, fallback paths, distance and handoff in section 4 | Numeric fixtures, existing V04 suite, WebGPU and WebGL node graph checks |
| CF04 · Separate diffuse, highlight and transmission response | Optical directions, wind and snow routing in section 4 | Two-sided, hemisphere energy, wet/needle, terrain contact, clone/dispose |
| CF05 · Generate deterministic branch and spray scaffolds | CPU generator, family profiles and tooling in section 5 | Fixed-seed output, connectivity, transform, clipping and growth caps |
| CF06 · Build close foliage geometry and metadata | Shaped leaves, understory, donor conversion, coverage validation and pack writer in section 5 | Repeat build, normal packing, UVs, no degenerates, real donor and synthetic fixture |
| CF07 · Stream close variants and bound their cost | Tree and shrub selection, publication, eviction, motion and telemetry in section 6 | Replay approach, reversal, cancellation, rebase, missing pack and budget exhaustion |
| CF08 · Complete integrated capture and attribution | Real fixture and clip driver, scoring, cumulative selectors, asset-aware frozen comparisons and tests | Dry run, corrupt-report negatives, one CPU replay per group |
| CF09 · Publish compatible foliage data and configuration | One coherent data release per section 7, enable ready groups, full CPU integration check and build | Complete manifests, source signatures, checksums, test/build record |
| CF10 · Record integrated acceptance | One native campaign or exact queued commands and blockers, then report | Verify evidence completeness, accepted groups and remaining work |

Use the following target shape in `editor.config.yaml`. The unmodified keys in section 3 remain the control. Resolve the candidate overrides into existing runtime owners without mutating the source config or bake inputs. The example is the intended fully published state. On absent configuration all new groups are disabled.

```yaml
# Under stylizedSurface
closeFoliage:
  tone: true
  edge: true
  hierarchy: true
  optics: true
  shrubDetail: true
  treeDetail: true
  toneValues:
    clusterContrast: 0.20
    skyGradient: 0.26
    softness: 0.90
    newGrowth: 0.42
    nearCrownHeightGrade: 1.60
  edgeValues: {air: 0.35, cap: 0.12}
  normals:
    metres: [2, 6, 22, 50]
    rows: [[0.20, 0.35, 0.30, 0.15], [0.12, 0.28, 0.40, 0.20], [0.05, 0.15, 0.45, 0.35], [0, 0.05, 0.30, 0.65]]
    atlas: [0, 0, 0.20, 0.80]
    flatLeafCap: 0.08
  opticsValues: {highlightDetail: 0.30, transmissionDetail: 0.45, mapLimit: 0.20}
  budget:
    triangles: 98304
    gpuBytes: 25165824
    cpuBytes: 33554432
    uploadBytesPerFrame: 524288
    pendingReads: 2
    extraDraws: 8
    transitionSeconds: 0.20
  tiers:
    tree: {extraTriangles: 6144, count: 8, pixels: [360, 288], metres: [5, 7], prefetch: 12}
    shrub: {extraTriangles: 1536, count: 32, pixels: [160, 128], metres: [4, 5.5], prefetch: 9}
    ground: {extraTriangles: 384, count: 48, pixels: [96, 76.8], metres: [2.5, 3.5], prefetch: 6}
```

Validate through `src/config/validateEditorConfig.js` and a pure F/closeFoliageSettings.js. Reject unknown keys, non-finite numbers, negative budgets, non-integral counts and byte limits, reversed hysteresis, prefetch shorter than exit, and invalid weight rows even when disabled. Zero budgets disable new allocations. The shrub group includes leafy ground plants. Use strict booleans `tone`, `edge`, `hierarchy`, `optics`, `shrubDetail`, `treeDetail`. Resolve once before material construction using the same QA-entry restriction as F/vegetationResponse.js. Record a digest of defaults, resolved values, parent V04 state and data version. No per-frame URL parsing. Only construct selected graph branches. Keep V01–V09 independently addressable.

For diagnostics add `closeFoliage=0..6` as a **cumulative prefix** of the six groups in that order. Reject any other value including duplicates. Also allow `closeFoliageOmit=<group>` on the all-on QA candidate for a one-group subtraction. Reject conflicting selectors. Disabled hierarchy uses the pre-CF normal path including BASE's V04 state. Optics can use its existing normal when hierarchy is absent. Geometry can run with analytic normals. A missing pack cannot count as a successful geometry comparison. Report requested, effective and exercised groups separately. No selector in the release A/B. Explicit historical `vegetationResponse=off` bypasses new groups unless a close-foliage QA override is supplied. Preserve the historical V00 control and its separately frozen assets. Explicit legacy single-effect, p0 and all selectors also use the historical groups unless the new selector is provided. Only when isolating a new V04 failure, compare `vegetationResponse=V04&closeFoliage=3` against `vegetationResponse=off&closeFoliage=2` to hold tone and edge fixed. For the pre-existing item 70 comparison use its original off/V04 arms separately. Do not mix those results.

Commit complete independent changes as they are ready. Keep bake-dependent outputs in staging until CF09. Enable completed live-only candidates in main per repository policy. Never publish a config pointing at stale or partially written data. CF09 may combine baked changes, so group-level runtime isolation and matched data snapshots are mandatory even if all commits compile.

## 3. CF02 · Colour, density and the horizon

Use existing F/crownLighting.js, F/crownEdge.js, F/foliageLight.js, F/UnderstorySurface.js, S/StylizedTreeMaterials.js, S/lod/StylizedDitheredMaterial.js and S/impostor/TreeImpostorMaterial.js. Read existing family profiles from S/flora/shrubFamilyProfiles.js. Keep the existing noise, visibility and ground-contact samples.

| Existing key under stylizedSurface | Reviewed | First integrated candidate |
|---|---:|---:|
| crownLighting.clusterContrast | 0.55 | 0.20 |
| crownLighting.skyGradient | 0.44 | 0.26 |
| crownLighting.skyScatter | 0.28 | 0.28 |
| understory.softness | 0.83 | 0.90 |
| understory.newGrowth | 0.55 | 0.42 |
| understory.skyLift | 0.64 | 0.64 |
| foliageCutoutEdgeAir | 0 | 0.35 on eligible tree and shrub cutouts only |
| trees.foliageCalibration.crownHeightGrade | 2.50 | **Keep 2.50 in the bake**. Apply the live adjustment below. |

- Keep the original values addressable in control data. Use the existing calibration and uniform paths. Add a family mask for the edge candidate so grass, flowers, bark, roofs and water remain identical. Keep shader build-time gating. Scope new multipliers to foliage. No second colour management conversion.
- For leaf-only cluster tint `T`, compute `Y=dot(T,[0.2126,0.7152,0.0722])` in linear space. Apply `T / max(Y,1e-4) * clamp(Y,0.94,1.06)` to leaf pigment exactly once. Keep the current broad spatial field and its 18–50 m fade. Apply to reflected colour and to the pigment-dependent portion of fill once each. Keep atmosphere, emissive sky, snow, bark and weather out. Retain season, biome and instance coefficients. Never re-tint the entire combined emission.
- Soften the exposed tree height grade with the ratio of the existing authored tree height factor evaluated at 1.60 to the factor evaluated at the shipped 2.50, componentwise with denominator floor 0.1. Apply only on graded tree leaves after extracting clean bake albedo. Weight the ratio by `1−smoothstep(8,18,d)` and by the live near representation's full-detail share. Fade to identity before the first outgoing proxy blend, including early projected-size transitions. Use the existing grade function in F/authoredCrownShade.js. Leave shrub volume grading, core occlusion and baked colour untouched. Do not apply a fake height gradient to ungraded donors.
- Use the existing derivative-based `cutoutFringe` with the material's actual final cutoff and original alpha. Evaluate derivatives before discard. Combine the old fringe and new one by maximum, cap the added contribution at 0.12, mask by leaf fraction, visibility, clear-of-snow fraction and `smoothstep(-0.2,0.2,sunElevation)` using the existing normalized sun Y. For shrubs also multiply by baseRamp. Reuse the resolved sky/air light. Exchange an equal fraction of original surface energy. No additive white outline, extra depth read, screen copy, sorted transparency, temporal random coverage or forced MSAA. Keep silhouette opacity, stable alpha test, shadow and depth decisions unchanged for shipped assets.
- Preserve the existing clear-sky/backlight relationship. At night the new solar contribution is exactly zero. Do not reduce all sky contrast. At the close edge against neutral masonry the outer background stays unchanged. Record the view-angle response near edge-on, in rain and under snow.

## 4. CF03–04 · Direction fields, lighting and wind

### Data contract

Extend F/distanceNormals.js, F/vegetationResponseSettings.js, F/vegetationResponse.js, F/TreeFoliageSurface.js, F/UnderstorySurface.js, F/FoliageNodeMaterial.js and their clone paths. Keep V04's existing three-component rows for old inputs and its historical QA arm. Put the following **final** four-component weights under `closeFoliage.normals`. Use Vector4 uniforms for this separate four-channel schema. Do not feed a vec4 into the current vec3 publisher. Validate finite nonnegative components, sum within 1e-6, ordered positive distances and zero unavailable atlas components.

| Knot in render metres | L leaf | S spray | B supporting branch | C crown envelope |
|---|---:|---:|---:|---:|
| 2 | 0.20 | 0.35 | 0.30 | 0.15 |
| 6 | 0.12 | 0.28 | 0.40 | 0.20 |
| 22 | 0.05 | 0.15 | 0.45 | 0.35 |
| 50 | 0 | 0.05 | 0.30 | 0.65 |
| paired atlas endpoint | 0 | 0 | 0.20 | 0.80 |

Interpolate neighbouring rows with smoothstep using the existing world-space instance pivot and camera, clamped outside the knots. Compute in the vertex graph. For hero selection only, use the screen-space calculation in section 6. No per-fragment distance queries.

1. L is the original local blade normal after curvature. S points from the parent spray centre toward the leaf centre plus 0.35 times the spray's outward direction. B points from the supporting branch centreline's nearest point toward the spray centre plus 0.25 times the branch's outward direction. C is the existing unpuffed species envelope or rounded shrub envelope. Normalize each with a finite length guard of 1e-5. Fall back S → B → C → local up. Orient B toward C and S toward B with soft alignment `normalizeSafe(n * clamp(3*dot(n,parent),-1,1) + parent * (1-abs(clamp(3*dot(n,parent),-1,1))), parent)`. Never flip a crown normal because the camera sees the other side.
2. Keep the raw L for fine optics. For diffuse, align L to S with that same function. The family factor `s` is the current calibrated shape blend clamped to [0,1] before combining normal rows. For shaped leaves transfer `wL*(1-s)` from L to S. For flat cards cap the remaining L at 0.08 and transfer the excess to S. For solid low-poly hulls transfer all L to S. Do not send a suppressed weight back to L. Disable the old blend on this route. Apply grounding exactly once afterward. Preserve exposed roots, rock, wood and flower normals with the existing masks.
3. For an unannotated tree, B is the existing puffed profile and S=B. For shrubs with fitted lobes, evaluate the nearest two normalized ellipsoid distances in prototype space at preparation time, use the two outward gradients with weights proportional to `1/max(0.01,distance²)` and normalize. Use stable lobe index to break ties. S=B=that result. If no fit exists or metadata cannot be loaded, S=B=C=existing analytic shrub normal. For low plants that currently have no volume keep their grounded skyward path. Never sample all lobes in a fragment or create synthetic wood normals.
4. Calculate `D=normalizeSafe(wL*Laligned+wS*S+wB*B+wC*C,C)`. During paired fade, transfer L and S smoothly to the existing V04 atlas endpoint using the actual complementary fade progress, independent of direction. Keep the packed snow channel, fade direction and ID stable. At the endpoint evaluate the existing atlas-compatible field for both sides on the canonical constant-patch fixture. Preserve the atlas bark mask. Do not bake a camera pivot, wind time or transition state. Do not apply 80% crown smoothing twice.
5. Apply deformation and the correct inverse-transpose normal transform once, including nonuniform scales and mirrored instances. Reject zero-scale inputs in preparation. Keep the existing instance anchor during origin shifts. Carry only the directions required by enabled consumers. Verify the extra data fits actual vertex attribute and varying limits on both backends. On insufficient capacity use the analytic fallback, emit a reason and fail the required hero coverage check on acceptance hardware.
6. In F/FoliageNodeMaterial.js keep Three's base diffuse on D. Use `normalizeSafe(0.75*C+0.25*B,C)` for sky-facing fill and the new edge weighting, leaving snow accumulation on the existing geometric up field. Use `normalizeSafe(0.70*D+0.30*Laligned,D)` for the custom wet/needle highlight and `normalizeSafe(0.55*D+0.45*Laligned,D)` for leaf transmission. Multiply fine coefficients by `1−smoothstep(6,22,d)`, transferring the remainder to D. Preserve needle tangent response. Keep wrap and rim on D. Do not add a second PBR specular lobe.
7. For mapped understory, compute the authored map perturbation relative to an unperturbed normal in the same view space. Limit its magnitude to 0.20, use it for the fine direction only and fade with distance. Use the existing texture fetch. No repeated perturbation in `applySkywardNormal` after plant motion. Preserve V03 energy reservation, blocker/shadow factor, canopy visibility, atmospheric fill and the existing snow and wet films. Do not add sunlight in emission.
8. Keep branch and spray bending tied to the existing wind field. Use one stable phase for siblings on a spray, with phase derived from parent ID. Pin the petiole, interpolate to full tip response with `t²` along the blade, attenuate by the existing shelter factor. Rotate the fine normal by the same local bend. No additional global wind clock or object-specific uniform. Keep trunk joints fixed, expand culling bounds by the maximum existing displacement plus the generated blade reach.

**Tests.** Retain the historical negative case. With common +Y parent fields and opposing ±X leaves the corrected diffuse separation must be ≤5°. With a tilted S, leaf tips must retain finite local variation. Sweep 0–65 m in 0.25 m steps, both fade directions, degeneracies and rotated/mirrored nonuniform transforms. Unit error ≤1e-4. Crossfade constant-patch seam ≤5°. Verify clone, instancing, proxy, fallback, snow, rebuild, map/no-map and bake routes. Preserve the 64-direction V03 energy test, ≤2% integrated increase and ≤0.5 percentage point increase in clipped pixels.

## 5. CF05–06 · Generate geometry once per prototype

Create `scripts/build-close-foliage.mjs` with pure modules under `scripts/lib/close-foliage/` for inventory, scaffold, blade, conversion, packing and validation. Add `npm run build:close-foliage` and `npm run validate:close-foliage`. Use the existing Node dependencies, Three math, glTF Transform and the repository's asset decoders. Use `config/close-foliage.yaml` for build profiles. Generate into `tmp/close-foliage/stage/`. Publish validated, content-addressed geometry sidecars and a sorted manifest under `public/assets/close-foliage/` using the repository's tracked generated-asset conventions. Keep source GLBs, licenses and editor-authored geometry intact. Do not require a Blender process during gameplay or installation of another asset library.

### Inventory and deterministic input

- Enumerate the actual tree prototype order, authored part IDs, generated species, bush families and authored leafy ground plants from the production loaders. Include S/StylizedTreeView.js, F/ForestSpeciesGeometry.js, S/StylizedTreePrototypes.js, S/StylizedPrototypeBake.js, S/BushRenderAssets.js, F/AuthoredBushLods.js and S/AuthoredFoliageMaterial.js. Preserve exclusions and palette overrides. Resolve IDs using the production ID/scene + root + mesh + primitive. Record original node transform, material group, coverage channel, texture rect, bounds, triangle count, SHA-256, license and provenance. Fail duplicate keys and transformed geometry whose source hash cannot be reproduced.
- Classify each leaf part in order. Authored blade geometry with nonplanar outline → preserve shape and derive anchors. Isolated planar components with ≤4 vertices and cutout material → curved card conversion. Generated lobes → scaffold route below. Mixed wood/leaf surfaces → operate only on triangles whose three sampled existing foliage mask values are ≥0.9. Leave mixed triangles and all unclassified real geometry in place, record the affected area. An unknown part must never become a generic ball. Emit a sorted coverage report. Every eligible species must have a result or a specific blocker. Missing donors do not become silently accepted substitutes.
- Bake variants indexed `0=sheltered`, `1=open` using the same stable production placement identity. Seed a local deterministic stream per part and per operation from the low unsigned 32 bits of SHA-256 of UTF-8 `schema|sourceHash|species|part|variant|operation|index`, final four bytes big endian. Use Mulberry32 and stable numeric then lexical ordering. No random calls driven by iteration over an unordered catalogue. Quantize generated positions to 1e-5 prototype metres before serialization. Sort output by key and primitive. Exclude timestamps and absolute paths. Two clean builds must yield byte-identical packs.
- Choose one exposure variant at placement resolution. Use the existing forest density sampled from the stable scatter input before adding the current plant. Open when density <0.5. If unavailable, use the low bit of the stable placement hash and record fallback. Never resample a seasonal, animated or camera-dependent field to select a variant. Age `a` is a deterministic per-prototype scalar in [0,1] from the age stream. Apply a length factor `0.88+0.20*a` and twig droop factor `0.85+0.30*a`. Stay inside the original crown, collision and clearance envelope.

### Growth architecture

Reuse `buildCrownBranchSkeleton`, `tieredCrown` and the existing trunk profile in F/ForestSpeciesGeometry.js. Expose read-only segment endpoints and lobe descriptors to the offline builder. Preserve original runtime output and seeded random channels. For authored trees derive the anchor from the nearest point on the matching woody primitive via the installed mesh BVH. For segmented shrubs use the original connected stem component. If no stem data exists retain the original card base as attachment and bend that card only. Do not generate a floating replacement branch.

Apply a bounded species grammar followed by space colonization. Do not build an L-system interpreter. Each scaffold root starts at an existing branch endpoint or attached shrub stem. For trees process at most 12 visible outer lobes per prototype, for shrubs at most 6. Sort by descending normalized radial distance plus 0.3 times normalized height, then stable ID. Keep the remaining interior material. In lobe-normalized ellipsoid coordinates use these exact inputs.

| Profile | Parent architecture | Attraction count per lobe | Step | Up bias | Tip droop | Divergence | Leaves per spray |
|---|---|---:|---:|---:|---:|---:|---:|
| temperate | rounded forks | 48 | 0.16 | 0.20 | 0.12 | 137.508° | 7 |
| tropical | layered fans | 56 | 0.15 | 0.28 | 0.24 | 137.508° | 5 |
| boreal | descending whorls | 36 | 0.18 | 0.06 | 0.32 | 72° | 6 |
| dry | sparse forks | 24 | 0.20 | 0.10 | 0.09 | 144° | 5 |
| savanna | horizontal fans | 28 | 0.18 | 0.03 | 0.06 | 120° | 5 |
| wetland | multiple arching stems | 40 | 0.16 | 0.18 | 0.34 | 137.508° | 7 |
| alpine | compact wind-swept forks | 24 | 0.14 | 0.04 | 0.18 | 90° | 5 |
| tundra | low lateral mat | 18 | 0.13 | 0.02 | 0.08 | 120° | 4 |

Bind the profile in build data per prototype, never in the fragment shader. Conifers use boreal except explicit alpine. Use existing crown, species and shrub profile declarations before biome defaults. Bind savannaThorn to savanna, borealJuniper to boreal, swampButtonbush to wetland, tallCane and broadleafCrown to tropical, uprightSapling and default to temperate, lowMound to tundra. For remaining entries map rainforest to tropical, wetland to wetland, savanna to savanna, steppe/desert/mediterranean to dry, taiga to boreal, tundra to tundra, alpine/glacier to alpine and all other IDs to temperate. Preserve custom biome palette selection. A biome with no vegetation stays empty.

1. Sample points uniformly by volume using rejection in the unit sphere, accept radius [0.35,1], limit trials to 32 times the requested count. Sheltered variants scale XZ by 0.78 and move Y upward by 0.10. Open variants retain full spread. Compress Y by 0.50 for savanna and 0.35 for tundra. Shift alpine X by `0.18*max(y,0)` along the prototype's prevailing wind axis. Reject out-of-envelope points. Store in creation order.
2. Remove points within 0.20 of a node. Assign each remaining point to its closest node within 0.85, ties to lower node ID. Compute all proposals from the previous iteration. Direction is the normalized sum of mean unit attraction, 0.30 parent direction, profile up bias, 0.12 outward to light and downward `droop*depthFraction²`. Use local lobe outward as the fixed open-sky direction. Scale primary step by 1.10, lateral step by 0.85. When a node has ≥6 assigned points split once by the sign along its local right axis if both sets have ≥3. Primary takes the larger set, tie to positive. Remaining nodes emit at most one continuation.
3. Reject zero length, proposals outside the source bounds and new tips closer than 0.08 to existing or earlier accepted nodes. Cap at 10 iterations, 32 added segments per lobe, depth 8, two children per node. Stop when no valid proposal remains. With zero growth use the existing attached endpoint. Store parent index and cumulative arc length. Run parallel transport along the twig with least-aligned Cartesian axis as initial frame. No frame flips. Radius at a leaf tip is 0.006 times lobe minor radius. Parent radius is the square root of summed squared child radii capped at 0.04 times that radius. Use tapered four-sided twigs merged into the existing woody group. If there is no compatible wood material, use attached original stems and omit new naked extension geometry.
4. Place leaves successively along the last 60% of the supported twig using `t=0.4+0.6*(i+0.5)/N` and the profile divergence with seeded ±6° jitter. Rotate each blade outward 35° from the tangent plus ±8°. Scale length by 0.85–1.15 per leaf. Blade nominal length is 0.38 times lobe minor radius clamped to 0.04–0.18 m, tropical maximum 0.36 m. Width is 0.42 of length, tropical 0.55 and needle spray 0.24. Never turn needles into broad leaves. Prioritize lower exposed branches in the player-height band from 0.5 to 2.5 m, then descending radial exposure, then stable ID. Trim entire lowest-ranked sprays before breaking attachments.
5. For generated solid lobes with supported replacements, contract the exposed outer surface by 8% toward its centre in the detailed mesh only, preserving the original interior. Fill the space with supported tips. For authored geometry replace selected outer cards in the same primitive, never overlay another full crown. Require actual silhouette gaps from at least two orthogonal views. Keep trunks, base rings, trunk-to-root joints and source pivot fixed.

### Blade topology and understory

Follow the existing `shaped_leaf` and `fern_frond` conventions in `tools/blender/biome_understory/aaa_geometry.py`. Implement the headless build equivalent once in the Node generator. For a shaped blade use one shared base and tip and left/rib/right columns at each interior row. With N longitudinal segments this yields `4*(N−1)` triangles. Use N=2 small leaf, 3 temperate, 4 tropical, 5 large tropical >0.24 m. Half-width at t is `0.5*width*sin(πt)^0.8`. Multiply one side by 0.94 and the other by 1.06 with a stable swapped sign. Along the leaf normal displace rib by `0.10*width*sin(πt)` and all columns by `−droop*length*t²`. Twist the cross section by up to ±12° times t. Weld the rib, smooth within blades, preserve attachment splits and generate consistent winding. Store continuous base-to-tip UVs and tangent handedness.

For original textured quads keep the full four UV corners. Split into two transverse cells and three longitudinal cells, 12 triangles. Bilinearly interpolate positions, UVs and colour and apply the same shallow rib, droop and twist with the base fixed. Use the original texture rectangle, padding, sampler, material and alpha cutoff. Derive the base from the edge closest to the attachment, breaking ties by lowest local Y then source index. Never stretch a multi-leaf spray texture over one shaped blade. For generated blades reuse an existing compatible single-leaf region where declared, otherwise use the current vertex-colour foliage material. No new leaf atlas.

| Understory | Geometry rule |
|---|---|
| Ferns | Keep the arching rachis. Use 7 opposite leaflet pairs from t=0.15 to 0.90, taper by 55% toward the tip and add a terminal leaflet. |
| Woody shrubs | Grow from 3–5 existing stems in stable order, use the family table, retain open lower gaps and shade the foot once. |
| Broadleaf rosettes | Use 7 leaves around the source root, 137.508° apart, varying height by the existing root scale. |
| Canes and saplings | Preserve the stem, alternate leaf nodes, use 5 supported sprays on the upper 65%. |
| Conifers | Keep whorls and use 3 folded needle sprays per exposed tip. Preserve directional sheen. |
| Low mats | Replace up to 6 exposed cards per clump, preserve ground conformity and original footprint. No new placement or density layer. |

Use special topology only when its input anatomy is present. For baked donor cards use the bend route. For real authored fronds keep the original blade shape. Maintain one morphotype per source and log route counts per family.

**Pack contract.** Use a versioned little-endian binary with a JSON manifest. Each record includes key, source/config/generator hashes, version, original prototype and part index, exposure, material slot, counts, bounds, byte ranges, layout, SHA-256 and license reference. Store indexed replacement geometry and inherited attributes in source prototype coordinates. Pack S and B together as octahedral pairs in one normalized signed 8-bit four-component attribute, excluding −128. Decode and normalize before interpolation. Keep L in the existing normal slot. Store spray phase and blade t in one normalized two-byte attribute only on detailed assets. Preserve existing wind and canopy visibility attributes. Validate offsets, counts, strides, finite values, UV islands, index ranges, nonzero areas, outward orientation, attachment distance ≤1 mm, octahedral round-trip error ≤1.5°, bounding volumes and absence of duplicate triangles. Fail corrupt packs before allocating GPU resources.

Use a deterministic CPU rasterizer on eight azimuths 45° apart at elevations 0° and 30°, 256², actual alpha cutoff. Require median projected leaf coverage within ±5% of source, each view within ±10%, and no wholly empty formerly occupied quadrant. On failure halve the number of substituted sprays in reverse priority and regenerate until valid. Zero replacements is a reported failure for an eligible family. Preserve silhouette holes. No cutout texture rewrites in this batch. If a generated mip is needed by existing baking, preserve alpha-test coverage per tile with the existing mip path, including gutter dilation and normal re-normalization. Do not loosen the prototype 16 mip 5 gate.

## 6. CF07 · Spend geometry only where the player can see it

Keep current near/proxy/impostor/cluster ranges and the existing HLOD path. Introduce a close replacement **within near**. Avoid a second world traversal. Read candidates from existing near publications in S/TreeLodAssembler.js, S/StylizedTreeView.js, S/StylizedBushView.js and S/StylizedGroundDetailView.js. Use S/lod/ScatterInstanceRows.js and existing publication and cancellation contracts. A tree's trunk and shadow caster stay owned by the original placement. Replace only eligible foliage and attached detail parts.

**Fixed limits in `editor.config.yaml`.** All triangle caps below are additional submitted triangles relative to the original near parts. Compute the actual total including transitions, replacement twigs and instance count. Log total triangles separately so zero-delta substitutions remain visible.

| Constraint | Trees | Shrubs | Leafy ground plants |
|---|---:|---:|---:|
| Maximum additional triangles per instance | 6,144 | 1,536 | 384 |
| Maximum concurrent promoted instances | 8 | 32 | 48 |
| Enter / leave projected diameter at 1080p | 360 / 288 px | 160 / 128 px | 96 / 76.8 px |
| Enter / leave nearest bound distance | 5 / 7 m | 4 / 5.5 m | 2.5 / 3.5 m |
| Prefetch distance | 12 m | 9 m | 6 m |

- Use the world-space transformed foliage bounding sphere, camera-space positive depth z, projection vertical scale Pyy, viewport height H. Projected diameter is `H*abs(Pyy)*r/max(z,nearPlane)` in perspective, `H*abs(Pyy)*r` in orthographic. Compare against thresholds multiplied by H/1080. Distance is `max(0,length(camera−centre)−r)`. Require frustum intersection, near-only representation, both entry tests and a valid resident pack. Retain until either exit condition fails, near is retiring, or budget is lost. No close upgrades on the map overview, shadow-only passes or reflection-only cameras.
- Rank deterministically by decreasing projected diameter divided by entry threshold, multiplied by 1.15 for existing residents, then smaller nearest distance, then canonical stable placement ID. Recompute on existing publication, relevant asset arrival, FOV/viewport change, teleport, 0.25 m travel or 5° view rotation. Use a bounded top-K selection on visible near rows and reuse scratch arrays. No sorting the entire forest per frame.
- Hard global caps are 98,304 extra submitted triangles, 24 MiB additional resident GPU geometry including pending publications, 32 MiB retained CPU detail data, 512 KiB newly uploaded per frame, 2 in-flight reads, and at most 8 extra visible instanced material draws in the full geometry candidate. Count overlap against every cap. Do not spend the original visual response's zero-extra-draw allowance on lighting. Report geometry draws separately and report any violation of the older aggregate zero-draw goal explicitly. No new pass, shadow draw, material per plant, viewport copy or persistent GPU texture. Keep the existing shared scheduler's stricter remaining budget when smaller.
- Batch by existing prototype, material slot, exposure and representation. Use mesh replacement rows in the existing instance pools. Move a promoted ID out of the base foliage batch atomically. During transition use the same stable seed and complementary oriented fade over 0.20 seconds. Handle reversal by preserving progress and reversing velocity. Do not stack with an existing near→proxy fade. Demote before the outgoing transition, or snap to its matching near row within that same atomic publication at a teleport. Never fade two full independent opacity masks or duplicate trunks. If overlap would exceed a limit, defer promotion. Evict lowest-ranked unused packs first with lexical key tie-break. Pinned transition and submitted resources remain referenced until release. Preserve last-known-good rows on cancellation.
- Integrate with S/StylizedVariantResidency.js, S/VariantInstallation.js, InstancePoolGrowth, InstancePublicationPlan, InstanceAnchor and StreamedDrawPreparation. Maintain a separate append-only detail lookup keyed to base indices. Never insert into the base prototype array, reorder biome palettes or shift impostor IDs. Increment the relevant revision on successful publication only. Validate world epoch, device owner, source hash and revision before and after each await. Drop stale results and release only owned buffers. Share original texture references. Never synchronously generate geometry, compile a new pipeline or await a detail pack on the first frame.
- Stream the smallest manifest index after base readiness. Request only visible and prefetched variants using existing biome residency. An absent, corrupt, stale or over-limit replacement keeps the original fully shaded near row. Retry transient I/O once after the next residency change. Quarantine validation errors until the content key changes. Record reason, asset key and occurrence count. Test cold cache, warm cache, missed file, world teardown during decode, ten world switches, device replacement, pressure, immediate reversal and floating origin shift.

## 7. CF08–09 · Integrate data and verify cheaply

### Development loop

Use the existing test layout. Add one suite per topic under `test/close-foliage/` with files `controls.test.js`, `colour.test.js`, `normals.test.js`, `optics.test.js`, `growth.test.js`, `geometry.test.js`, `residency.test.js` and `acceptance.test.js`. Run only the matching file as each change lands, plus direct existing dependencies when touched. Use fixtures rather than copying the shipped catalogue into assertions. No per-commit browser sessions, screenshot sweeps, full performance matrix or automatic native benchmark. Keep the full CPU safety check for a shared-code push as required by AGENTS.md. Group local commits for one integration push where possible.

Add `scripts/run-close-foliage-qa.mjs` and `config/qa/close-foliage.yaml`. Implement the command interface in section 8. Reuse the production V10 runner modules, frame capture, existing score functions, environment look fixture, vegetation LOD measurements and perf harness. Supply the currently missing real fixture/clip execution required for these cases. No PASS from synthetic-only or skipped captures. Validate the dry plan, schema, versions, duplicate keys, unavailable adapter, zero samples, stale snapshot, corrupt mask, control-noise failure, missing row and absent positive work without launching a browser.

Add the following to the existing QA counters and export per capture and per timed route. Use counters only during QA and exclude diagnostic passes from timings.

- Selected, ready, published, transitioning and rejected counts by family and reason. Distinct updated placement IDs, fallback duration and projected sizes.
- Current and peak index, vertex, CPU staging and upload bytes. Resident and evicted packs, failed reads, shader variants, synchronous compile misses, reuse and cold-start timings.
- Visible triangles by tier, extra triangles versus source, visible draws and shadow draws. Use a separate diagnostic overdraw capture with opaque depth and alpha tests held fixed. Record fragment coverage and overdraw distributions. Do not label triangle count or alpha area as measured GPU time.
- CPU, GPU and frame p50/p95, hitches and worst 10 frames with route position, streaming backlog and publication work. Record missing GPU timestamp support as BLOCKED.

Run the following once at integration, with the new commands implemented. Use changed-file ESLint with the project's pinned executable. A failure gets the smallest matching regression test and repair. Keep raw logs, including pre-existing failures.

```sh
node --test "test/close-foliage/*.test.js" "test/vegetation-response/*.test.js" tests/biomeContract.test.js
node scripts/run-vegetation-response-qa.mjs --validate-only
node scripts/run-close-foliage-qa.mjs --validate-only
npm run qa:environment:cpu
npm run build:close-foliage
npm run validate:close-foliage
npm test
npm run build
git diff --check
```

### Data publication and the existing V04 exception

1. Check the current successor of [long-run queue items 68–70](../../queue/long-run-queue-2026-12-22.md) before touching data. At review 40 checked-in atlas payloads validated, but the recorded source check had 14 missing tree models and eight changed inputs. Rerun on the implementation machine. Do not assume those counts still apply. Use the existing local asset preparation/cache and authorized sources to restore missing inputs. Record missing paths and hashes. Do not replace donor models with unverified downloads or publish partial proxy tables.
2. Keep the production bake configuration and published payloads unchanged during development. Never omit genuinely changed shader files from provenance. If a changed file invalidates existing production atlases, stage that change locally with CF09 and push the compatible set together. If blocked by missing assets, keep the last valid production bake path and isolate the new implementation in new modules until the switch can be published. For an existing missing/changed input, compare before and after manifests and explain each delta. Retain the prototype 16 mip 5 frozen-camera check with temporal AA off before changing any related cutout data. Keep the existing 95% coverage threshold. This issue is independent of growth and must not be hidden by a change in alpha cutoff.
3. When assets and the authorized GPU window are available, stage the V04 switch and V00 SHIPPED expectation together. Use the existing baker from item 70. Save old tracked bytes before publication. Run `npm run validate:tree-atlas-colors`, `npm run validate:bush-proxy-lobes`, `npm run bake:impostors -- --timeout 1800`, `npm run validate:impostors:required` and `npm run validate:assets:production`. Compare output masks and albedo to the old bake. The new hierarchy does not intentionally recolour the atlas. Reject unexplained colour or coverage changes, mismatched normals or changed prototype order. Keep the original albedo bake, normal encoding, visibility alpha and gutters. Publish the compatible manifest, generated data, sourceInputs, switch and tests in one CF09 commit. Do not change signature strings to make stale data load.
4. If the machine or files are unavailable, finish all independent implementation, keep V04 and its dependent hierarchy off in shipped settings, enable only ready independent candidates, and queue the exact remaining publication and acceptance steps. Never label that state integrated PASS. Follow the V04-specific release exception if its native look fails. Revert its dependent switch and data as a unit with a new commit. No history rewriting.
5. Freeze CAND at the complete implementation SHA before the evidence-only commit. Extend `scripts/serve-world-visual-snapshot.mjs` to pin the close pack manifest and bytes from each revision and refuse live-directory fallback for missing sidecars. Keep the same capture fixtures in both arms. Probe `/__worldVisualSource` before and after. Store revision, effective settings, hashes of base models, close data, atlas, shaders, harness, browser version, adapter and viewport. Match common inputs exactly and allow only the declared candidate differences. If a valid BASE atlas is missing, restore the compatible historical one using the server's atlas revision argument and validate it. Never compare a missing-atlas fallback against a working renderer.

## 8. CF10 · One final native campaign

**One campaign means one locked BASE and one locked complete CAND, with a single combined release comparison.** Keep repeated samples inside that comparison for noise control. Do not execute complete visual and timing suites for each group. Do not automatically repeat other queue items. Reuse an existing measurement only when SHA, inputs, arm, pose, clock, adapter and settings match. This campaign does not certify unresolved historical V00–V10 rows against their different BASE.

Use the current repository's quiet-PC and foreground rules. A planning request does not authorize a live run. When waiting, add the commands, full SHAs, machine, prerequisites and intended evidence to the current queue once. Use the first authorized available acceptance machine from `config/qa/vegetation-response.yaml`, preferring desktop-rtx4080 if both are free. The allowed laptop-rtx5050 verification is provisional for desktop. Recheck on the desktop in the existing queue, not as an automatic second round. Reject an iGPU, software adapter, lost focus, hidden tab, lost device, mixed builds or asset errors.

**New wrapper contract.** Run each server in a separate terminal. Substitute full SHAs and machine ID from the ledger. PowerShell variables must be defined in each terminal. Set `QA_ALLOW_LOCAL_ASSETS=1` only on the laptop as allowed by item 68, verify actual common hashes, and leave all signature, release and edge overrides unset.

```powershell
node scripts/serve-world-visual-snapshot.mjs $BASE 5270 $CAND
node scripts/serve-world-visual-snapshot.mjs $CAND 5271 $CAND
Invoke-RestMethod http://127.0.0.1:5270/__worldVisualSource
Invoke-RestMethod http://127.0.0.1:5271/__worldVisualSource
node scripts/run-close-foliage-qa.mjs --base http://127.0.0.1:5270 --url http://127.0.0.1:5271 --machine $MACHINE --suite integrated --out "tmp/close-foliage/$CAND/$MACHINE/integrated"
```

A is pre-CF01 main with its real shipped features. B is CF09 with its real shipped features. Do not use `vegetationResponse=off` for A. For the separate item 70 comparison, include one targeted historical control and V04 pair on the constant handoff fixture plus the core-rainforest timing route under its existing controls. Share the capture window. Do not rerun past V01–V09 matrices. Keep that evidence separate. If the older items require other checks, leave them open.

Use the same QA-only capture adapter for both snapshots. Add an explicit allowlist to the frozen server for fixture and instrumentation modules from CAND when BASE lacks them. The adapter may read public render data, create diagnostic draws and set a deterministic camera. It must not import candidate materials, geometry, defaults or streaming code into BASE. Hash the allowlist. Timing uses the original unmodified production graph with diagnostics off. If instrumenting BASE changes its output, reject the instrumented measurement.

### Single shot list

Use seed 4217, player height 1.7 m, 68° vertical FOV, 1600×900 DPR 1, 32 warmup frames after residency and 120 motion frames at 60 Hz. Use the existing simulation clock reset and weather lock. Use source-space targets shared by both builds. In each authored pose select the nearest visible eligible placement in front of the camera in BASE, ties by stable ID. Pin the ID and world transform, then target the centre of its leaf bounds using the original pose's horizontal viewing direction. If there is no eligible instance, mark the pose BLOCKED and include the actual inventory. No silent substitution.

| Case ID | Work |
|---|---|
| shrub | core-deciduous at noon, target woody shrub from 0.75, 2 and 5 m outside its bounds. Capture frontal and 60° orbit. |
| fern | core-rainforest at noon, nearest fern or tropical broadleaf in that order. Capture at 0.75 and 2 m, then wet at 2 m. Require both families in the asset gallery. |
| crown | forest and core-deciduous at 7, 12 and 18.6. Use canopy-sky upward pose and the nearest exposed broadleaf, aiming from below toward the crown edge. Include one opposite-sun view at noon. |
| needles | core-taiga at noon, clear and snow. Use the same conifer at 2 and 7 m from the bound. |
| neutral | Matched isolated crown and shrub against clear sky, neutral grey wall and opaque blocker, at noon and 21. Use the production material builder and fixed source transforms. Include two opposing cards on a shared constant patch. |
| walk | core-rainforest and edge-deciduous-grassland. Record frozen-wind lateral pan, deterministic gust, and approach/reverse through hero and current near/proxy thresholds. |
| handoff | canopy-sky through proxy/atlas and back, constant-patch fade in both directions and one origin rebase. Lock exposure and sun. |
| controls | grassland, town, stonehold and glacier at noon, plus one sealed-room view. Preserve non-foliage areas. |

Save the full diagnostic set only for shrub 2 m, fern 2 m, crown noon, neutral wall and handoff midpoint. Use final colour and masks elsewhere. Capture three identical A repeats per measured still for the noise floor. For the synthetic gallery include each profile with both variants, deterministic framing and fixed lighting. Use one generated sheet per family. No tuning sweeps. Save paired crops and a difference image at 1:1, plus clips and a readable HTML contact sheet outside Git.

### Scoring rules

Store raw per-case metrics, units, thresholds and pass/fail in JSON. No averaged score can hide a failed family. Require ≥256 labelled pixels per measured region and ≥64 qualifying adjacent pairs for seam statistics. Capture repeat noise as the greatest pairwise mean absolute output-channel error between A repeats. Claim visible change only above max(1 code value, 3×noise). Flat/noisy A cannot prove improvement. Use linear pre-tonemap buffers for ratios.

1. **Visible planes.** In the common eroded leaf mask exclude silhouettes by two pixels, wood, blossoms, nonmatching IDs, depth jumps >1% of the nearer positive view depth, shadow-factor changes >0.05 and albedo-luma differences >0.04. Evaluate horizontal and vertical neighbours once. Compute p95 of `abs(Y1−Y2)/max(0.05,(Y1+Y2)/2)` on the same pair coordinates in A and B. Use the neutral equal-albedo fixture and fixed real crops. Require ≥25% reduction on the faceted fixture, ≥15% on both shrub and broadleaf crops where A exceeds repeat noise, and no increase beyond noise on conifers. Report excluded counts and retained area. A clean baseline is a preservation check, not a gain. If the defect is absent from both real crops, mark the real-world improvement INCONCLUSIVE.
2. **Horizon.** Against the eight-sample linear subpixel reference use the two-pixel boundary band. Require ≥10% lower mean absolute luma error on the sky fixture above noise. Keep reference edge contrast loss ≤5%, no new coloured halo on the wall and unchanged non-leaf background outside two pixels within repeat noise. Check for holes, screen-door sparkle and detached silhouettes by reviewing crops. Never reward a globally blurred image.
3. **Motion and LOD.** Reuse the V04 p95 temporal linear-luminance residual with eight frozen subpixel references per scored tick, history off for the reference. Score distant canopy flicker reduction ≥10%, no worse newly uncovered background for four frames beyond noise, constant-patch normal seam ≤5°, no popping or repeated promotion while hovering between entry/exit thresholds. Record the count of tier changes and actual hero work. No missing or doubled stable IDs outside transitions.
4. **Consistency.** Keep the existing grounding thresholds on their original fixed poses, not on close-up reframed crops. Include fixed noon core-deciduous, core-rainforest, core-temperate-rainforest and core-taiga for this check. Ground contrast ≥45, shaded deciduous mean ≥35, foot/floor ratio drop ≤0.05, open grassland luma drift ≤1%. No glowing night leaves, snow tint, lighting through walls, detached stems, unexpected grass changes or root drift.
5. **Positive work.** At least one real tree, shrub and leafy ground plant must promote and demote, and one real crown must reach the paired atlas endpoint. Require correct counts on fixture masks, actual published bytes, successful pack validation and evidence for each selected group. No success on an untouched path.

### Performance within the same campaign

Use the existing `config/qa/vegetation-response.yaml` perf routes verbatim, including dense core-rainforest, core-deciduous, core-taiga, grassland and settlement-approach burg 18. Reuse existing perf children, 1920×1080 DPR 1, warmup 40, settle, 20 s, 16.667 ms hitch threshold, GPU timings enabled, same path and camera. Include one deterministic 20 s near walk in core-deciduous along the shrub's frontal capture axis from 9 m to 0.75 m outside its bounds over 10 s and back over 10 s, camera looking at its centre, positive shrub detail required. Require positive tree detail on the forest routes or mark tree timing BLOCKED. Run serially. Do not render diagnostics or capture screenshots during timing.

Run three ABBA blocks per route using only the integrated pair. Compute each block delta as `(B1+B2−A1−A2)/2` for each run-level metric. Score median block delta per route. If a limit is straddled add exactly two blocks for that route only in the approved window. Fewer than four passing blocks out of five means INCONCLUSIVE. Keep invalid attempts and reasons. Use five matched cold-start profiles per build, alternating the starting arm. Do not clear the user's browser profile.

| Gate | Maximum increase per route |
|---|---:|
| GPU p50 / p95 | +0.50 / +0.75 ms |
| CPU p95 | +0.30 ms |
| Frame p95 | +0.50 ms and preserve 16.667 ms where A meets it |
| Median hitch count / new visible synchronous pipeline misses | 0 / 0 |
| Median startup and longest compile | +2% each |
| New persistent GPU textures / new render passes | 0 / 0 |
| Detail allocations, uploads, submissions | All section 6 caps, no retained growth after ten world switches |

Report pre-existing frame deficits. GPU timers are mandatory for GPU claims. Provide raw run links and the slowest ten frames. The original lighting programme's no-new-draw check still applies to the lighting-only arm. The separate bounded detail draw allowance is a new geometry budget, not evidence that the earlier zero-draw target passed.

## 9. Failure handling and bisection

1. **Invalid input or run** → BLOCKED. Fix SHA, adapter, focus, pack, manifest or positive-work failure. Resume only missing cases of the same immutable pair. Never call an invalid run a regression. If a required code change changes the pair, create a fresh evidence directory and label carried-forward evidence explicitly.
2. **Visual failure** → reproduce only that crop/clip. Use the debug table in section 1. Run the prefix search below on its failing score. A blank background or a hidden leaf is never a solution.
3. **Performance failure** → keep the failing route and metric with largest excess relative to its limit. Tie order is frame p95, GPU p95, CPU p95, GPU p50, hitches, startup. Reconfirm one ABBA on that route. Hold browser, seed, camera, fixed hashes and cache policy constant. Use the same comparison thresholds. A single block is a locator only.
4. **Bisect groups first.** On CAND run `--suite isolate --case <caseId> --prefix 0` then 6 with the same base/url/machine/out flags, unique output directories and the case's exact camera. For timing cases use the config pose as caseId and `near-walk` for the extra route. For visual or motion cases use the case table ID and replay only its failing subview by stored capture key. The wrapper must map prefix to the QA selector and preserve unrelated effects. If 0 passes and 6 fails, test 3, then the midpoint rounded down of the remaining good/bad interval until adjacent. Confirm by omitting only the suspected group from 6 with `--omit <group>`. Verify an isolated switch actually changes the relevant work. If results are non-monotone, run all six single omissions on that case only. If no single omission rescues it, run two-group omissions in lexical order until the first rescue and report the interaction. Do not attribute a failure to the final commit simply because it enabled everything.
5. **If prefix 0 still fails**, verify source hashes, atlas and pack differences. Reproduce using each historical runtime with its own data. Enumerate `git rev-list --first-parent --reverse <BASE>..<CAND>`. Probe the midpoint with the existing frozen snapshot server on port 5272. Keep the known-good A server on 5270 and use the same test adapter. Move the good/bad boundary by measured result. Skip incompatible snapshots with explicit reasons, probe adjacent valid revisions and report a range if necessary. No checkout, reset or branch switching on shared main. Check intercepting unrelated commits before assigning blame. Use matched data variants or isolated switches for changes bundled in the bake commit.
6. **Repair order.** Wrong pigment → remove duplicate tint. Wrong normals → correct orientation, basis or weighting. Missing geometry → repair publication/asset readiness. GPU fragment regression → remove redundant fragment work and move smooth terms to vertices. Vertex or draw regression → halve only the implicated family's additional triangle cap and instance cap, rounding down. CPU regression → remove duplicate scans and allocation churn. Startup regression → remove eager pack loading or compilation. Memory regression → fix ownership and residency. Never loosen a metric or reduce reference density. If unresolved after one targeted repair, disable only the proven failing group and its hard dependencies, keep the others and record the open issue.
7. Recheck the failed case, its neighbouring LOD or family and one untouched control. For timing use the normal block scoring on the offending route. Do not launch another whole matrix automatically. A changed candidate with only targeted follow-up gets **PARTIAL VERIFICATION**, with the exact earlier full-run SHA and the untested delta. A complete PASS belongs only to a fully measured identical candidate.

## 10. Completion and handoff

The implementing AI must update the ledger, the existing vegetation evidence/status records for affected rows only, and the current queue. Preserve earlier failures and outstanding items. Reference the final report from this plan. Commit and push main after required checks, verify the remote SHA and list any concurrent commits. Include the following in the handoff.

- [ ] CF01–CF10 mapped to full SHAs, with exact tested BASE, CAND and final main.
- [ ] Per-family source, output and fallback counts, deterministic hashes, licensing and publication status.
- [ ] Effective switches, real observed work, representative before/after crops, clips and debug findings.
- [ ] CPU tests, production build, asset validation, adapter, per-route deltas, hitches, cost by tier and resource peaks.
- [ ] Failed thresholds, isolation evidence, fixes or disabled groups and the precise unverified remainder.
- [ ] One of IMPLEMENTED / NATIVE PENDING, BLOCKED, FAILED, PARTIAL VERIFICATION or PASS. Report a hardware-specific result and never infer desktop performance from the laptop.

### Design references

- [Foliage lighting and diagnostic views](../../guides/vegetation/foliage-lighting-2026-12-01.md), [vegetation cohesion](vegetation-cohesion-2026-12-06.md), [variant residency](../../guides/assets/asset-startup-and-variant-residency-2026-07-27.md), [biome contract](../../guides/world/adding-a-biome-2026-12-05.md).
- [Shared GPU plan](../rendering/shared-gpu-environment-optimization-2026-12-13.md), [native acceptance](../../queue/shared-gpu-environment-acceptance-todo-2026-12-19.md), [ordered queue](../../queue/shared-gpu-environment-run-queue-2026-12-18.md). Keep previously rejected compaction and visibility experiments outside this change.
- [Runions, Lane and Prusinkiewicz, Modeling Trees with a Space Colonization Algorithm](https://www.algorithmicbotany.org/papers/colonization.egwnp2007.large.pdf), [SpeedTree card normals](https://docs.unity.com/en-us/speedtree-modeler/10/card-generator-properties), [Castaño on alpha coverage](https://the-witness.net/news/2010/09/computing-alpha-mipmaps/). The exact budgets, coefficients, fixtures and schedules in this brief are project choices.
