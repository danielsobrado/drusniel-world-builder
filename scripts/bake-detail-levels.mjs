/**
 * Bakes simpler versions of the code-made ground plants and forest debris:
 * `npm run bake:detail-levels` (`-- --check` fails when they are stale).
 *
 * Each level is the largest cut that keeps the surface within its error and the leaf area
 * within DETAIL_LEVEL_MIN_AREA. The game picks a level by its error in pixels
 * (src/editor/stylized/lod/detail/DetailLevelSelector.js) and checks a fingerprint of the plant first.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import yaml from 'js-yaml';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { uvSeamLocks } from '../src/editor/actors/meshSimplify.js';
import { createBiomeUnderstoryPrototypes } from '../src/editor/stylized/flora/biomeUnderstoryPrototypes.js';
import { createForestDebrisPrototypes } from '../src/editor/stylized/forest/forestDebrisPrototypes.js';
import {
  DETAIL_LEVEL_DATA, DETAIL_LEVEL_ERRORS, DETAIL_LEVEL_MANIFEST, DETAIL_LEVEL_MIN_AREA, DETAIL_LEVEL_MIN_SAVING,
  DETAIL_LEVEL_WEIGHTS, detailFingerprint, detailLevelSettings, matchesFingerprint, triangleArea,
} from '../src/editor/stylized/lod/detail/detailLevelBake.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = path.join(ROOT, 'public', DETAIL_LEVEL_MANIFEST), DATA = path.join(ROOT, 'public', DETAIL_LEVEL_DATA);
const AREA_STEPS = 5;

function plants(config) {
  const environment = { config, baseUrl: '/' };
  return [...createBiomeUnderstoryPrototypes(config, environment), ...createForestDebrisPrototypes(config.forestDebris, environment)];
}

/** Normals, colours and texture coordinates side by side, with their weights. */
function weightedAttributes(geometry) {
  const used = Object.entries(DETAIL_LEVEL_WEIGHTS).filter(([name]) => geometry.attributes[name])
    .map(([name, weight]) => ({ attribute: geometry.attributes[name], weight, size: Math.min(3, geometry.attributes[name].itemSize) }));
  const stride = used.reduce((sum, { size }) => sum + size, 0), { count } = geometry.attributes.position;
  const values = new Float32Array(count * stride);
  let column = 0;
  for (const { attribute, size } of used) {
    for (let vertex = 0; vertex < count; vertex++) {
      for (let item = 0; item < size; item++) values[vertex * stride + column + item] = attribute.getComponent(vertex, item);
    }
    column += size;
  }
  return { values, stride, weights: used.flatMap(({ weight, size }) => Array(size).fill(weight)) };
}

export function detailLevels(geometry) {
  const positions = Float32Array.from(geometry.attributes.position.array), full = Uint32Array.from(geometry.index.array);
  const { values, stride, weights } = weightedAttributes(geometry), locks = uvSeamLocks(geometry.attributes.position, geometry.attributes.uv);
  const scale = MeshoptSimplifier.getScale(positions, 3), area = triangleArea(positions, full);
  const cut = metres => {
    const [indices, error] = MeshoptSimplifier.simplifyWithAttributes(full, positions, 3, values, stride, weights, locks, 0, metres / scale, ['Permissive', 'Prune']);
    return { indices, error: error * scale, keeps: triangleArea(positions, indices) >= area * DETAIL_LEVEL_MIN_AREA };
  };
  const levels = [];
  let before = full.length;
  for (const metres of DETAIL_LEVEL_ERRORS) {
    let best = cut(metres);
    if (!best.keeps) {
      best = null;
      for (let step = 0, low = 0, high = 1; step < AREA_STEPS; step++) {
        const middle = (low + high) / 2, tried = cut(metres * middle);
        if (tried.keeps) { best = tried; low = middle; } else high = middle;
      }
    }
    if (!best || best.indices.length === 0 || best.indices.length > before * (1 - DETAIL_LEVEL_MIN_SAVING)) continue;
    // The allowance, not what the simplifier reports: that leaves out what `Prune` removed.
    levels.push({ indices: best.indices, error: metres });
    before = best.indices.length;
  }
  return levels;
}

async function bake(definitions) {
  const chunks = [], manifest = { settings: detailLevelSettings(), plants: {} }, totals = [0, 0, 0, 0];
  let offset = 0;
  for (const { id, parts } of definitions) {
    manifest.plants[id] = parts.map(({ geometry }) => {
      const levels = detailLevels(geometry);
      totals.forEach((_, level) => { totals[level] += (level ? levels[Math.min(level, levels.length) - 1]?.indices.length ?? geometry.index.count : geometry.index.count) / 3; });
      return { ...detailFingerprint(geometry), levels: levels.map(({ indices, error }) => {
        const encoded = Buffer.from(MeshoptEncoder.encodeIndexSequence(new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength), indices.length, 4));
        chunks.push(encoded);
        offset += encoded.length;
        return { offset: offset - encoded.length, bytes: encoded.length, count: indices.length, error };
      }) };
    });
  }
  const raw = Buffer.concat(chunks), data = gzipSync(raw, { level: 9 });
  Object.assign(manifest, { dataBytes: raw.length, dataSha256: createHash('sha256').update(data).digest('hex') });
  await mkdir(path.dirname(MANIFEST), { recursive: true });
  await writeFile(DATA, data);
  await writeFile(MANIFEST, `${JSON.stringify(manifest)}\n`);
  console.log(`Detail levels of ${definitions.length} plants: ${totals.map(Math.round).join(' → ')} triangles, ${(data.length / 1024).toFixed(0)} KiB.`);
}

async function check(definitions) {
  const manifest = JSON.parse(await readFile(MANIFEST, 'utf8')), data = await readFile(DATA);
  const stale = definitions.flatMap(({ id, parts }) => parts.map(({ geometry }, part) => {
    const baked = manifest.plants[id]?.[part];
    return baked && matchesFingerprint(geometry, baked) ? null : id;
  })).filter(Boolean);
  if (manifest.settings !== detailLevelSettings() || Object.keys(manifest.plants).length !== definitions.length) stale.push('settings');
  if (manifest.dataSha256 !== createHash('sha256').update(data).digest('hex') || gunzipSync(data).length !== manifest.dataBytes) stale.push('data');
  if (stale.length) throw new Error(`Detail levels are stale (${stale.slice(0, 5).join(', ')}). Run npm run bake:detail-levels.`);
  console.log(`Detail levels of ${definitions.length} plants are current.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = yaml.load(await readFile(path.join(ROOT, 'editor.config.yaml'), 'utf8')).stylizedSurface;
  await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  await (process.argv.includes('--check') ? check : bake)(plants(config));
}
