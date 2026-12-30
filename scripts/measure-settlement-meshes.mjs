#!/usr/bin/env node
/**
 * How much do the towns' pooled meshes weigh, and how long do they take to build? Builds each one as the settlement
 * worker does, in Node and one at a time, and weighs it as it is, welded, packed and compressed.
 *
 *   node scripts/measure-settlement-meshes.mjs [--places tmp/settlement-meshes/places.json] [--out <file>] [--part 1/4] [--times]
 *
 * Without `--places` it takes every design of the catalogue. With the file of count-settlement-meshes.mjs it takes the
 * meshes that the map asks for, and adds them up for each town. Build times are of this machine: compare them only with
 * others from it, and measure with nothing else running. `--times` only builds, which takes about half as long. `--part` builds
 * a part of the list, for sizes in a hurry; `--from a.json,b.json` puts written parts together.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { packedTriangleCount } from '../src/editor/world/settlements/view/SettlementHouseLod.js';
import { buildSettlementMeshData } from '../src/editor/world/settlements/view/SettlementMeshData.js';
import { catalogueDesigns, isHouse, meshIdentity, spread } from './lib/settlement-mesh-census.mjs';
import { tierSizes } from './lib/settlement-mesh-sizes.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values } = parseArgs({ options: { places: { type: 'string' }, out: { type: 'string' }, part: { type: 'string', default: '1/1' }, from: { type: 'string' }, times: { type: 'boolean', default: false } } });
const out = path.resolve(values.out ?? path.join(root, 'tmp/settlement-meshes/sizes.json'));
const styleOf = (key) => SETTLEMENT_STYLES.find((style) => style.key === key);
const MIB = 1024 ** 2, mib = (bytes) => (bytes / MIB).toFixed(1);

const places = values.places ? JSON.parse(fs.readFileSync(values.places, 'utf8')) : null;
/** Designs by what decides their mesh, so that a design two styles share is built once. */
const wanted = new Map();
const identities = new Map();
for (const design of places ? places.flatMap(({ style, designs }) => designs.map((entry) => ({ ...entry, style: styleOf(style) }))) : catalogueDesigns()) {
  if (identities.has(design.key)) continue;
  const identity = meshIdentity(design);
  identities.set(design.key, identity);
  if (!wanted.has(identity)) wanted.set(identity, design);
}

const gzip = (columns) => gzipSync(Buffer.concat(columns)).length;
function measure(design) {
  const started = performance.now();
  const { data } = buildSettlementMeshData(design.style, design.kind, design.variant, design.architecture);
  const buildMs = performance.now() - started;
  const tiers = {};
  for (const tier of ['near', 'far']) {
    if (!data[tier]) continue;
    if (values.times) { tiers[tier] = { triangles: packedTriangleCount(data[tier]) }; continue; }
    const { raw, packed, ...sizes } = tierSizes(data[tier]);
    tiers[tier] = { ...sizes, gzipBytes: gzip(raw), packedGzipBytes: gzip(packed) };
  }
  return { key: design.key, style: design.style.key, house: isHouse(design), buildMs, ...tiers };
}

let measured;
if (values.from) measured = values.from.split(',').flatMap((file) => JSON.parse(fs.readFileSync(file, 'utf8')));
else {
  const [part, parts] = values.part.split('/').map(Number), list = [...wanted.values()];
  // The first build warms the code and would be counted against one design.
  measure(list[0]);
  measured = list.filter((_, index) => index % parts === part - 1).map(measure);
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(measured));

const FORMS = measured[0]?.near.bytes === undefined ? [] : ['bytes', 'weldedBytes', 'gzipBytes', 'packedBytes', 'packedGzipBytes'];
const weigh = (entry, form, tiers = ['near', 'far']) => tiers.reduce((sum, tier) => sum + (entry[tier]?.[form] ?? 0), 0);
const range = (list, value, digits = 0) => { const { least, median, most } = spread(list.map(value)); return `${least.toFixed(digits)} to ${most.toFixed(digits)}, median ${median.toFixed(digits)}`; };
const summary = (label, list) => {
  if (!list.length) return;
  console.log(`\n${label}: ${list.length}`);
  console.log(`  near triangles: ${range(list, ({ near }) => near.triangles)}`);
  const far = list.filter((entry) => entry.far);
  console.log(`  with a far tier: ${far.length}${far.length ? `, triangles ${range(far, (entry) => entry.far.triangles)}` : ''}`);
  console.log(`  build ms: ${range(list, ({ buildMs }) => buildMs)}, together ${(list.reduce((sum, { buildMs }) => sum + buildMs, 0) / 1000).toFixed(1)} s`);
  for (const form of FORMS) {
    const all = list.reduce((sum, entry) => sum + weigh(entry, form), 0), triangles = list.reduce((sum, entry) => sum + weigh(entry, 'triangles'), 0);
    console.log(`  ${form}: ${mib(all)} MiB together, ${(all / triangles).toFixed(1)} bytes a triangle, MiB each ${range(list, (entry) => weigh(entry, form) / MIB, 2)}`);
  }
};
summary('all designs', measured);
summary('houses', measured.filter(({ house }) => house));
summary('others', measured.filter(({ house }) => !house));

const sizes = new Map(measured.map((entry) => [identities.get(entry.key), entry]));
if (places && [...wanted.keys()].every((identity) => sizes.has(identity))) {
  const towns = places.filter(({ type }) => type === 'town').map((town) => ({ ...town, meshes: [...new Set(town.designs.map(({ key }) => identities.get(key)))].map((identity) => sizes.get(identity)) }));
  const total = (list, form, tiers) => list.reduce((sum, entry) => sum + weigh(entry, form, tiers), 0);
  console.log(`\na town, near and far (${towns.length} towns)`);
  for (const form of FORMS) console.log(`  ${form}, MiB: ${range(towns, ({ meshes }) => total(meshes, form) / MIB, 1)}; near tiers alone ${range(towns, ({ meshes }) => total(meshes, form, ['near']) / MIB, 1)}`);
  console.log(`  build, s of one worker: ${range(towns, ({ meshes }) => meshes.reduce((sum, { buildMs }) => sum + buildMs, 0) / 1000, 1)}`);
  if (FORMS.length) console.log('\na style: meshes its places use, MiB in memory, gzip, packed, packed gzip');
  if (FORMS.length) for (const { key } of SETTLEMENT_STYLES) {
    const own = [...new Set(places.filter(({ style }) => style === key).flatMap(({ designs }) => designs.map((design) => identities.get(design.key))))].map((identity) => sizes.get(identity));
    if (own.length) console.log(`  ${key}: ${own.length}, ${['bytes', 'gzipBytes', 'packedBytes', 'packedGzipBytes'].map((form) => mib(total(own, form))).join(', ')}`);
  }
  const hatleham = towns.find(({ id }) => id === 21);
  if (hatleham) console.log(`\n${hatleham.name}, burg 21: ${hatleham.meshes.length} meshes, ${FORMS.map((form) => `${form} ${mib(total(hatleham.meshes, form))} MiB, `).join('')}build ${(hatleham.meshes.reduce((sum, { buildMs }) => sum + buildMs, 0) / 1000).toFixed(1)} s`);
  const limit = 16 * MIB;
  if (FORMS.length) console.log(`designs over 16 MiB in memory: ${measured.filter((entry) => weigh(entry, 'bytes') > limit).length}, packed: ${measured.filter((entry) => weigh(entry, 'packedBytes') > limit).length}`);
}
console.log(`\nwritten: ${out}`);
