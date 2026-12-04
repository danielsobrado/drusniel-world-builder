import { readFile, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { loadConfig } from './lib/ez-tree/config.mjs';
import { prepareSource } from './lib/ez-tree/source.mjs';
import { makeOptions, generatePrototype, disposePrototype } from './lib/ez-tree/geometry.mjs';
import { exportLod } from './lib/ez-tree/export.mjs';
import { resolveLockedTexture } from './lib/ez-tree/locked-textures.mjs';
import { createShrubAtlas } from './lib/ez-tree/shrub-atlas.mjs';

const config = await loadConfig();
const source = await prepareSource(config, process.argv.includes('--offline'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const root = resolve('tmp/ez-tree-candidates');
let stage;
try {
  await mkdir(root, { recursive: true });
  stage = await mkdtemp(join(root, 'stage-'));
  const records = [];
  for (const configured of config.recipes) {
    const recipe = configured.leafTexture ? {...configured, leaf: await resolveLockedTexture(config, configured.leafTexture, process.argv.includes('--offline'))} : configured;
    const textureHashes = {bark: sha(await readFile(recipe.bark)), leaf: sha(await readFile(recipe.leaf))};
    const preset = JSON.parse(await readFile(join(source.directory, 'src/lib/presets', recipe.preset + '.json'), 'utf8'));
    const shrub = recipe.species === 'shrub' ? {image: await createShrubAtlas(recipe, config.shrubAtlas), settings: config.shrubAtlas} : null;
    for (const seed of recipe.seeds) {
      const options = makeOptions(source.TreeOptions, preset, recipe, seed, config.limits);
      const lods = generatePrototype(source.Tree, options, recipe, config);
      try {
        const id = `${recipe.id}-${seed}`;
        await mkdir(join(stage, id));
        const outputs = [];
        for (const lod of lods) {
          const bytes = await exportLod(recipe, lod, shrub);
          const file = `${id}/${lod.id}.glb`;
          await writeFile(join(stage, file), bytes);
          outputs.push({ id: lod.id, file, triangles: lod.triangles, bytes: bytes.length, sha256: sha(bytes) });
        }
        records.push({ id, species: recipe.species, seed, height: recipe.height, textureHashes, outputs });
        console.log(`[ez-tree] Generated ${id}`);
      } finally { disposePrototype(lods); }
    }
  }
  const manifest = { version: 1, upstream: config.upstream, configHash: sha(JSON.stringify(config)), records };
  const json = JSON.stringify(manifest, null, 2) + '\n';
  await writeFile(join(stage, 'manifest.json'), json);
  const destination = join(root, sha(json));
  try { await rename(stage, destination); } catch (error) {
    if (!['EEXIST', 'ENOTEMPTY', 'EPERM'].includes(error.code)) throw error;
    if (await readFile(join(destination, 'manifest.json'), 'utf8') !== json) throw error;
    for (const r of records) for (const o of r.outputs) {
      if (sha(await readFile(join(destination, o.file))) !== o.sha256) throw new Error('Existing candidate is corrupt.');
    }
  }
  console.log(`[ez-tree] ${records.length} prototypes: ${destination}`);
  if (process.argv.includes('--result-json')) console.log('EZ_TREE_RESULT ' + JSON.stringify({directory: destination, manifestHash: sha(json), prototypes: records.length}));
} finally {
  if (stage) await rm(stage, { recursive: true, force: true });
  await source.dispose();
}
