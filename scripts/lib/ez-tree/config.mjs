import { readFile } from 'node:fs/promises';
import yaml from 'js-yaml';
import { validateTextureLock } from './locked-textures.mjs';

const validId = /^[a-z][a-z0-9-]*$/;
const int = n => Number.isSafeInteger(n) && n > 0;
export function validateConfig(c) {
  if (c?.version !== 1 || !/^[a-f0-9]{40}$/.test(c.upstream) || !c.sourceFiles ||
      !Array.isArray(c.recipes) || !c.recipes.length || !Array.isArray(c.lods) || c.lods.length !== 3 ||
      !['variants', 'branches', 'leafCards', 'vertices'].every(k => int(c.limits?.[k]))) throw new Error('Invalid EZ-Tree configuration.');
  const atlas = c.shrubAtlas;
  if (!int(atlas?.tileSize) || atlas.tileSize < 128 || atlas.tileSize > 1024 || (atlas.tileSize & (atlas.tileSize - 1)) !== 0 ||
      !int(atlas.gutter) || atlas.gutter < 4 || atlas.gutter > atlas.tileSize / 8) throw new Error('Invalid shrub atlas configuration.');
  for (const [id, lock] of Object.entries(c.upstreamTextures ?? {})) {
    if (!validId.test(id)) throw new Error('Invalid texture ID.');
    validateTextureLock(lock);
  }
  const localTexture = p => typeof p === 'string' && /^public\/assets\/[\w./-]+\.(png|jpg|jpeg)$/.test(p) && !p.split('/').includes('..');
  const ids = new Set();
  let variants = 0;
  for (const r of c.recipes) {
    if (!validId.test(r.id) || ids.has(r.id) || !/^[a-z0-9_]+$/.test(r.preset) ||
        !Object.hasOwn(c.sourceFiles, `src/lib/presets/${r.preset}.json`) ||
        !Number.isFinite(r.height) || r.height <= 0 || !Number.isFinite(r.normalBlend) || r.normalBlend < 0 || r.normalBlend > 1 ||
        !Array.isArray(r.seeds) || !r.seeds.length || new Set(r.seeds).size !== r.seeds.length ||
        !r.seeds.every(n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff) ||
        !localTexture(r.bark) || (r.leafTexture === undefined ? !localTexture(r.leaf) : r.leaf !== undefined || !Object.hasOwn(c.upstreamTextures ?? {}, r.leafTexture)) ||
        (r.alphaCutoff !== undefined && (!Number.isFinite(r.alphaCutoff) || r.alphaCutoff <= 0 || r.alphaCutoff >= 1))) throw new Error(`Invalid recipe: ${r.id}`);
    ids.add(r.id);
    variants += r.seeds.length;
  }
  if (variants > c.limits.variants) throw new Error('Variant budget exceeded.');
  for (const [i, l] of c.lods.entries()) {
    if (l.id !== `lod${i}` || !int(l.maxTriangles) || (i > 0 && l.maxTriangles >= c.lods[i-1].maxTriangles) || !l.detail ||
        ['sectionStride','leafStride'].some(k => l.detail[k] !== undefined && !int(l.detail[k])) ||
        ['segmentFactor','leafScale'].some(k => l.detail[k] !== undefined && (!Number.isFinite(l.detail[k]) || l.detail[k] <= 0 || l.detail[k] > 2)) ||
        (l.detail.billboard !== undefined && !['single','double'].includes(l.detail.billboard))) throw new Error('Invalid LOD configuration.');
  }
  return c;
}

export async function loadConfig() {
  return validateConfig(yaml.load(await readFile('config/ez-tree-candidates.yaml', 'utf8')));
}
