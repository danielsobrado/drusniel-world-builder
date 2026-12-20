import { readFile, mkdir, writeFile, rename, copyFile, readdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import path from 'node:path';
import { load } from 'js-yaml';
import { PACK_VERSION, parseCloseFoliage } from '../src/editor/stylized/forest/closeFoliageSettings.js';
import { readDetailIndex } from '../src/editor/stylized/forest/closePack.js';
import { convert } from './lib/close-foliage/convert.mjs';
import { coverage } from './lib/close-foliage/coverage.mjs';
import { digest, pack, verifyPack } from './lib/close-foliage/packing.mjs';

const { values } = parseArgs({ options: {
  check: { type: 'boolean' }, publish: { type: 'boolean' },
  sources: { type: 'string', default: 'tmp/close-foliage/sources' },
  stage: { type: 'string', default: 'tmp/close-foliage/stage' },
} });
const read = file => readFile(file, 'utf8');
const readJson = async file => JSON.parse(await read(file));
const cfg = load(await read('config/close-foliage.yaml'));
const settings = parseCloseFoliage(load(await read('editor.config.yaml')).stylizedSurface.closeFoliage);
const config = digest(JSON.stringify([cfg, settings.tiers]));
const generator = digest((await Promise.all(['growth','mesh','blade','convert','coverage','packing']
  .map(name => read('scripts/lib/close-foliage/' + name + '.mjs')))).join('\n'));
const stage = file => path.join(values.stage, file);
const json = data => JSON.stringify(data, null, 2) + '\n';
const installed = 'public/assets/close-foliage';
const inventory = await readJson(path.join(values.sources, 'inventory.json'));
if (cfg.schema !== PACK_VERSION || inventory.version !== PACK_VERSION || !inventory.parts.length) throw new Error('Empty or stale source inventory');
const inventoryHash = digest(JSON.stringify(inventory));
const sources = new Map(inventory.parts.map(item => [item.key, item]));
if (sources.size !== inventory.parts.length) throw new Error('Duplicate source keys');

async function build() {
  const records = [], blocked = [], preserved = [];
  await mkdir(values.stage, { recursive: true });
  for (const [key, item] of [...sources].sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)) {
    try {
      if (!/^[a-f0-9]{64}$/.test(item.hash)) throw new Error('Invalid source digest');
      const raw = await read(path.join(values.sources, item.hash + '.json'));
      if (digest(raw) !== item.hash) throw new Error('Source digest mismatch');
      const source = JSON.parse(raw);
      if (source.key !== key) throw new Error('Source key mismatch');
      source.hash = item.hash;
      if (source.attributes.position.values.length / 3 !== source.attributes.normal.values.length / 3) throw new Error('Normal count');
      const budget = settings.tiers[source.tier].extraTriangles;
      let texture;
      if (item.texture) {
        const data = await readFile(path.join(values.sources, item.hash + '.alpha'));
        if (digest(data) !== item.texture.hash || data.length !== item.texture.width*item.texture.height) throw new Error('Invalid coverage plane');
        texture = { ...item.texture, data };
      }
      const variants = [];
      for (const variant of [0,1]) {
        let limit = Infinity;
        for (;;) {
          const mesh = convert(source, cfg, variant, budget, limit);
          if (!mesh.replaced) {
            if (Number.isFinite(limit) || source.lobes.length) throw new Error('No supported replacement within budget/coverage');
            preserved.push({ key, family: source.family, triangles: source.index.length / 3,
              reason: source.role === 'auto' ? 'No confirmed leafy card pair in mixed material' : 'No disconnected planar cards or generated lobes' });
            break;
          }
          if (source.mapped && source.cut > 0 && !texture) throw new Error('Missing alpha coverage plane');
          const comparison = coverage(source, mesh, cfg.coverage, texture);
          if (comparison) {
            const { bytes, record } = pack(mesh, source, variant);
            if (record.triangles - record.baseTriangles > budget) throw new Error('Triangle cap exceeded');
            await writeFile(stage(record.hash + '.bin'), bytes);
            variants.push({ ...record, coverage: comparison, provenance: item.provenance });
            break;
          }
          limit = Math.floor(mesh.replaced / 2);
          if (!limit) throw new Error('No coverage-safe replacements');
        }
        if (!variants.length) break;
      }
      if (variants.length === 2) records.push(...variants);
    } catch (error) {
      blocked.push({ key, reason: error.message });
    }
  }
  const manifest = { version: PACK_VERSION, generator, config, inventoryHash, records, preserved, blocked };
  await writeFile(stage('manifest.json'), json(manifest));
  console.log(json({ records: records.length, preserved: preserved.length, blocked }));
}

async function validate() {
  const manifest = await readJson(stage('manifest.json'));
  if (manifest.config !== config || manifest.generator !== generator || manifest.inventoryHash !== inventoryHash) throw new Error('Stale pack inputs');
  const index = readDetailIndex(manifest);
  for (const record of index.values()) {
    const source = sources.get(record.key);
    if (source?.hash !== record.sourceHash || source.prototypeHash !== record.prototypeHash || !index.has(record.key + ':' + (1 - record.variant))
      || !record.provenance || !(record.coverage?.median <= cfg.coverage.medianTolerance)
      || !(record.coverage?.max <= cfg.coverage.viewTolerance)) throw new Error('Incomplete record ' + record.key);
    verifyPack(await readFile(stage(record.hash + '.bin')), record).dispose();
  }
  if (manifest.blocked.length || inventory.missing?.length || manifest.records.length / 2 + manifest.preserved.length !== sources.size) {
    throw new Error('Incomplete catalogue. See staged manifest and inventory.');
  }
  for (const tier of Object.keys(settings.tiers)) {
    if (!manifest.records.some(r => r.tier === tier)) throw new Error('No detail for required tier ' + tier);
  }
  if (!values.publish) return;
  await mkdir(installed, { recursive: true });
  const files = new Set(await readdir(installed));
  for (const { hash } of index.values()) {
    const file = hash + '.bin', destination = path.join(installed, file);
    if (!files.has(file) || digest(await readFile(destination)) !== hash) await copyFile(stage(file), destination);
  }
  const target = path.join(installed, 'manifest.json');
  await writeFile(target + '.new', json(manifest));
  await rename(target + '.new', target);
}
if (!values.check && !values.publish) await build();
await validate();
