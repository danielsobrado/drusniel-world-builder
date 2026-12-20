import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';

const ROOT = path.resolve(import.meta.dirname, '..');

test('runtime natural assets never reference whole-scene extraction sources', async () => {
  const config = yaml.load(await readFile(path.join(ROOT, 'editor.config.yaml'), 'utf8'));
  const assets = config.stylizedSurface.assets;
  const runtimeScenes = [
    ...assets.rockVariants,
    ...assets.bushVariants,
    ...assets.treeVariants,
    ...assets.groundDetailVariants,
    ...assets.aquaticVariants,
  ].map((variant) => variant.scene);
  const forbiddenSources = [
    'low_poly_tree_scene_free.glb',
    'low_poly_forest_tree_pack.glb',
    'stylized_tree.glb',
    'ruined_rock_fence.glb',
    'stylized_grass.glb',
    'weeds_and_grass.glb',
    'clover_grass.glb',
    'lotus.glb',
    'simple_grass_chunks.glb',
  ];

  for (const source of forbiddenSources) {
    assert.ok(
      runtimeScenes.every((scene) => !scene.endsWith(`/${source}`)),
      `${source} must remain an offline extraction source`,
    );
  }
});

test('extraction manifest covers the complete offline library and runtime subset', async () => {
  const manifest = JSON.parse(await readFile(
    path.join(ROOT, 'assets/extracted/manifest.json'),
    'utf8',
  ));
  const outputs = manifest.sources.flatMap((source) => source.outputs);
  const published = outputs.filter((output) => output.published);
  const wholeScene = manifest.sources.find((source) => source.key === 'low-poly-tree-scene');

  // Ten sources: the tenth is grass-test's path pebbles, one file of four
  // (donor-rock-pebbles). Then 33 Sketchfab downloads (2026-12-20): 35 room
  // furnishings baked into one pack (unpublished), five town, farm and harbour
  // props, two stones and a dead tree (published). Then three Sketchfab grass
  // packs, six grouped ground-cover files (published). Then four MegaKit floor
  // pieces for the same pack: cask, anvil, stool and bucket (unpublished).
  assert.equal(manifest.sources.length, 59);
  assert.equal(outputs.length, 149);
  assert.equal(published.length, 52);
  assert.equal(wholeScene.outputs.filter((output) => output.name.startsWith('tree-')).length, 23);
  assert.ok(outputs.every((output) => Math.abs(output.bounds.min[1]) < 0.0001));
});

test('every published ambient ground detail stays cheap enough to stream', async () => {
  // The measured rejection list: clover at 10 912 triangles and the 2 681-52 188
  // triangle ground patches cost roughly 87 FPS in chunk-cross when streamed as
  // ambient cover. This guards the boundary rather than the individual names.
  const manifest = JSON.parse(await readFile(
    path.join(ROOT, 'assets/extracted/manifest.json'),
    'utf8',
  ));
  const config = yaml.load(await readFile(path.join(ROOT, 'editor.config.yaml'), 'utf8'));
  const trianglesByScene = new Map(manifest.sources
    .flatMap((source) => source.outputs)
    .filter((output) => output.published)
    .map((output) => [
      `/${output.published.replace(/^public\//, '')}`,
      output.triangles,
    ]));
  // Assets authored for the runtime directly (the Blender swamp understory) are
  // measured by the optimizer's own source stats instead.
  const runtime = JSON.parse(await readFile(path.join(ROOT, 'assets/runtime-asset-manifest.json'), 'utf8'));
  for (const asset of runtime.assets) {
    if (!trianglesByScene.has(asset.scene)) trianglesByScene.set(asset.scene, asset.sourceStats?.triangles);
  }

  const BLENDER_HIGH_DETAIL_GROUND = /^\/assets\/ground\/(boreal|coastal|alpine|savanna|structures|swamp)\//;
  for (const variant of config.stylizedSurface.assets.groundDetailVariants) {
    const triangles = trianglesByScene.get(variant.scene);
    assert.ok(triangles !== undefined, `${variant.scene} is neither a published extraction nor a runtime asset`);
    if (BLENDER_HIGH_DETAIL_GROUND.test(variant.scene)) {
      assert.ok(
        triangles >= 15000 && triangles <= 35000,
        `${variant.scene} Blender understory kit expected 15000..35000 tris, got ${triangles}`,
      );
    } else {
      // Poly Haven scans and the rare standing deadwood keep their own budget;
      // small grass/weed cards stay under 350.
      const budget = /^\/assets\/ground\/(scans|deadwood)\//.test(variant.scene) ? 4000 : 350;
      assert.ok(
        triangles <= budget,
        `${variant.scene} streams ${triangles} triangles as ambient ground cover`,
      );
    }
  }
});

test('the heavy rooted aquatic plants are confined to wetland', async () => {
  const config = yaml.load(await readFile(path.join(ROOT, 'editor.config.yaml'), 'utf8'));
  for (const variant of config.stylizedSurface.assets.aquaticVariants) {
    if (!variant.scene.includes('grass-plant-')) continue;
    // 4 975 and 6 145 triangles: heavier than every runtime tree but the oak.
    assert.deepEqual(variant.tileIds, [12], `${variant.scene} must stay wetland-only`);
  }
});

test('biome understory kits differentiate all land biomes and regional character districts', async () => {
  const config = yaml.load(await readFile(path.join(ROOT, 'editor.config.yaml'), 'utf8'));
  const variants = config.stylizedSurface.assets.groundDetailVariants;
  const groundTileIds = new Set(config.stylizedSurface.groundDetails.tileIds);

  for (const requiredBiome of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 32]) {
    assert.ok(groundTileIds.has(requiredBiome), `groundDetails.tileIds must include biome ${requiredBiome}`);
    const matching = variants.filter((v) => Array.isArray(v.tileIds) && v.tileIds.includes(requiredBiome));
    assert.ok(matching.length >= 2, `biome ${requiredBiome} must have at least 2 dedicated understory variants`);
  }

  // Scans replaced the painted arid, meadow, forest, tropical, swamp and savanna plants.
  for (const kitDir of ['scans', 'boreal', 'coastal', 'alpine', 'structures']) {
    const kitVariants = variants.filter((v) => v.scene.startsWith(`/assets/ground/${kitDir}/`));
    assert.ok(kitVariants.length >= 3, `understory kit ${kitDir} must publish at least 3 runtime variants`);
  }

  const bushVariants = config.stylizedSurface.assets.bushVariants;
  const authoredBiomeBushes = bushVariants.filter((b) => b.scene.startsWith('/assets/bushes/bush-'));
  assert.ok(authoredBiomeBushes.length >= 6, 'bushVariants must include at least 6 authored biome shrubs');

  const characters = new Set(variants.map((v) => v.character).filter(Boolean));
  for (const district of ['meadow', 'forest', 'scrub', 'rocky']) {
    assert.ok(characters.has(district), `regional district character '${district}' must be represented in groundDetailVariants`);
  }
});
