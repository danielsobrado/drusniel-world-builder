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

Run npm run dev, open /tools/ez-tree-preview/ and select the generated candidate directory. Inspect each prototype and LOD with orbit controls, sun direction and ambient fill. GLB checksums are verified before loading. This uses WebGL for isolated diagnostics, not the production WebGPU/TSL renderer.

## Remaining gates

1. Execute the generator, confirm repeatability across processes, validate GLBs, inspect texture/UV coverage and tune budgets. Add pine/needle and other species with appropriate atlases.
2. Import approved candidates through authored tree and bush contracts, preserving placement identities, root fitting, collision, TSL materials, palette, wind and streaming.
3. Integrate same-skeleton LODs with TreeLodAssembler; bake matching impostors and verify signatures.
4. Add deterministic biome selection and the editor recipe preview with existing lab infrastructure.
5. Run frozen A/B geometry and shading captures at identical poses and hours, vegetation LOD/lab/matrix QA, local startup and GPU traversal measurements. Do not promote candidates without visual and performance acceptance.

No GitHub Actions. No hardware or visual acceptance claimed.
