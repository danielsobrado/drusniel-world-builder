# EZ-Tree candidate integration

Pinned upstream revision: dcf309bd86bd521083d9c70f01f2de45fdc7c457 (MIT). The local fetcher verifies Git blob hashes, retains LICENSE, adds explicit ESM extensions and patches the index width. Upstream is not imported by the production renderer. Project-owned textures are provisional.

## Local workflow

- npm ci
- node --test test/ez-tree-config.test.js
- node scripts/generate-ez-tree-candidates.mjs
- node scripts/generate-ez-tree-candidates.mjs --offline
- node scripts/validate-ez-tree-candidates.mjs tmp/ez-tree-candidates/<manifest hash>

The GLB validator verifies content hashes, root hierarchy, material contracts, triangle counts, height and Khronos validation errors. It is an asset gate, not a visual acceptance gate.

The generator writes a content-addressed candidate manifest and GLBs under tmp/ez-tree-candidates. Rerunning validates existing bytes if the output matches. A failed run does not publish a partial candidate library. This is an isolated first-stage implementation, not production asset replacement.

## Isolated preview

Run npm run qa:ez-tree:preview, open http://127.0.0.1:5182/tools/ez-tree-preview/ and select the generated candidate directory. Inspect each prototype and LOD with orbit controls, sun direction and ambient fill. GLB checksums are verified before loading. This uses WebGL for isolated diagnostics, not the production WebGPU/TSL renderer.

## In-world exploratory comparison

Set EZ_TREE_CANDIDATES to the validated content-addressed directory. Run npm run qa:ez-tree:world (port 5183) and npm run qa:ez-tree:control (port 5184). Both disable impostors to avoid reusing stale baked representations. Candidate server replaces selected authored assets one-for-one using config/ez-tree-world-preview.yaml; all production files stay untouched. EZ_TREE_DETAIL may select lod0, lod1 or lod2 for the entire candidate run, not per-instance runtime LOD. Inspect /__ezTreeCandidate for effective mode and content hashes. Do not treat these captures as release evidence: the overlay is not represented in the existing frozen-source identity and prototype counts/placements may differ. Use the same saved world and exact camera poses, and verify actual target identities and positions.

## Four-way experiment

With both servers running, execute npm run qa:ez-tree:ab -- --site <fixed site ID> --out tmp/ez-tree-ab-noon --hour 12. The runner uses the current vegetation visual lab twice and compares A (original geometry/current lighting), B (generated/current), C (original/experimental lighting), and D (generated/experimental). The experimental values in config/qa/ez-tree-ab.yaml are hypotheses, not an approved look. It hashes screenshots and records overlay provenance, rejects changed source/pose/adapter, and flags mismatched camera, lighting or placement identities as inconclusive. It does not claim release acceptance, validate per-instance transforms or automatically score art quality.

## Remaining gates

1. Execute the generator, confirm repeatability across processes, validate GLBs, inspect texture/UV coverage and tune budgets. Add pine/needle and other species with appropriate atlases.
2. Import approved candidates through authored tree and bush contracts, preserving placement identities, root fitting, collision, TSL materials, palette, wind and streaming.
3. Integrate same-skeleton LODs with TreeLodAssembler; bake matching impostors and verify signatures.
4. Add deterministic biome selection and the editor recipe preview with existing lab infrastructure.
5. Run frozen A/B geometry and shading captures at identical poses and hours, vegetation LOD/lab/matrix QA, local startup and GPU traversal measurements. Do not promote candidates without visual and performance acceptance.

No GitHub Actions. No hardware or visual acceptance claimed.

## Adaptive tree LOD experiment

Set EZ_TREE_DETAIL=adaptive for both control and candidate servers. The intended candidate path imports LOD0, LOD1 and LOD2 through the existing authored material and root pipeline. The near pool uses LOD0, proxy pool LOD1 and missing-impostor fallback pool LOD2 for substituted trees. All use the same placement index, near morphology and existing dither/handoff machinery. The control keeps its generic proxies. Both servers widen the proxy radius equally; bushes still use the existing bush proxy pipeline. Production configuration and the existing impostor bake source files remain unchanged. This is an experiment; inspect GPU triangle counts, root/pivot alignment, crown shading, silhouette stability, and shader warmup before any promotion. Reduced geometries may increase cost compared with generic proxies.

## Shrub asset contract

Shrub exports merge the bark and leaves into one indexed mesh and one alpha-tested atlas with padded regions. The existing bush scatter loader treats each mesh as a separate prototype, so this is required to avoid disembodied crowns and stems. Bark uses a single UV tile; glTF export flips the upstream Three.js V coordinate. The shrub atlas is shared across seeds within a recipe. Verify card texture orientation, stem tint, atlas mip bleeding, and the tree/bush material response in local QA.

## Expanded candidate library

Ten recipes, 23 seeds: oak, aspen, ash, pine, spruce-like, savanna spreading, tropical emergent, woodland shrub, upright shrub and alpine evergreen shrub. The latter climate-specific forms are morphology experiments, not botanically validated species. The pine needle atlas is the upstream MIT-licensed EZ-Tree demo texture, fetched from Git LFS by immutable revision and checked against its locked content SHA-256 and byte count. The upstream texture attribution is retained. Local cached textures are revalidated in offline mode. Additional species are gallery candidates only until approved mappings are created. The source patch also corrects the unrotated second crossed-card normal and the preflight recursion estimate counts deciduous terminal branches.

## Adaptive bush LOD experiment

Adaptive mode now bundles the validated shrub LOD0 and LOD1 meshes into a single locally served GLB with a shared atlas. The bush importer recognizes the explicit authoredBushLods flag, extracts one prototype, and aligns both meshes to the near mesh's ground pivot. The existing two-band bush renderer selects the matching proxy with its established dither and instancing path. LOD2 remains an offline candidate because the current bush renderer has no third resident mesh band. The original asset ID is retained in substitutions to preserve palette lookup. Inspect the relative transforms, vertex and fragment costs, and ground seating before production activation.

## Reproducible asset QA

Run npm run qa:ez-tree:assets (or add -- --offline after the first successful download). It runs the generator in two independent processes, compares their complete content-addressed results, validates all GLBs and verifies the manifest's texture hashes against current local source bytes and locked upstream needle texture. It is a CPU asset gate only. The isolated environment used to author this code cannot execute geometry generation, Khronos GLB validation or hardware rendering.
