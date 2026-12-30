#!/usr/bin/env node
/**
 * Which meshes do the towns of the real map ask the settlement worker for, and how many do they share? Plans every
 * place of the map without a browser. The places and their designs go to `--out` for measure-settlement-meshes.mjs.
 *
 *   node scripts/count-settlement-meshes.mjs [--out tmp/settlement-meshes/places.json] [--jobs 3]
 *
 * Each job builds the map for itself, which takes most of a minute and about 1 GB.
 */
import { fork } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { isHouse, meshIdentity, placeMeshes, spread } from './lib/settlement-mesh-census.mjs';

const file = fileURLToPath(import.meta.url);
const { values: { out, jobs, part } } = parseArgs({ options: {
  out: { type: 'string', default: path.resolve(path.dirname(file), '../tmp/settlement-meshes/places.json') },
  jobs: { type: 'string', default: '3' }, part: { type: 'string' },
} });

async function plan(index, parts) {
  const { auditWorld } = await import('./lib/placement-audit/world.mjs');
  const { field } = auditWorld(), places = [];
  for (const [at, entry] of field.entries.entries()) {
    if (at % parts !== index) continue;
    const place = placeMeshes(entry, field.ensurePlan(entry).plan);
    // Styles are shared constants: their key is enough to find them again.
    places.push({ at, ...place, designs: place.designs.map(({ style: _style, ...design }) => design) });
  }
  return places;
}

const inChildren = (count) => Promise.all(Array.from({ length: count }, (_, index) => new Promise((resolve, reject) => {
  const child = fork(file, ['--part', `${index}/${count}`]);
  let places = null;
  child.on('message', (message) => { places = message; });
  child.on('exit', (code) => (places ? resolve(places) : reject(new Error(`Part ${index} ended with ${code}.`))));
})));

function report(places) {
  const identities = new Map();
  const identity = (style, design) => {
    const key = design.key;
    if (!identities.has(key)) identities.set(key, meshIdentity({ ...design, style: SETTLEMENT_STYLES.find((entry) => entry.key === style) }));
    return identities.get(key);
  };
  const towns = places.filter(({ type }) => type === 'town');
  const count = (type) => places.filter((place) => place.type === type).length;
  console.log(`places: ${places.length} (${towns.length} towns, ${count('gate')} gates, ${count('outpost')} outposts)`);
  const show = (label, { least, median, most }) => console.log(`${label}: ${least} to ${most}, median ${median}`);
  show('meshes a town needs', spread(towns.map(({ designs }) => designs.length)));
  show('  of these, houses', spread(towns.map(({ designs }) => designs.filter(isHouse).length)));
  for (const [where, list] of [['in the towns', towns], ['in all places', places]]) {
    const distinct = new Map(), pooled = new Set();
    for (const { style, wears, designs } of list) for (const design of designs) {
      distinct.set(identity(style, design), design);
      pooled.add(`${wears}|${design.key}`);
    }
    console.log(`different meshes ${where}: ${distinct.size}, of them ${[...distinct.values()].filter(isHouse).length} houses; the pool keeps ${pooled.size} apart by their surfaces`);
  }

  console.log('\nstyle, towns, different meshes');
  for (const { key } of SETTLEMENT_STYLES) {
    const own = towns.filter(({ style }) => style === key);
    if (own.length) console.log(`  ${key}: ${own.length}, ${new Set(own.flatMap(({ designs }) => designs.map((design) => identity(key, design)))).size}`);
  }
  console.log('\nrealm, new meshes for its first ten towns in turn (map order)');
  for (const realm of [...new Set(towns.map((town) => town.realm))].sort()) {
    const seen = new Set();
    const fresh = towns.filter((town) => town.realm === realm).slice(0, 10).map(({ style, designs }) => {
      const before = seen.size;
      for (const design of designs) seen.add(identity(style, design));
      return seen.size - before;
    });
    console.log(`  ${realm}: ${fresh.join(' ')}`);
  }
  console.log('\nbaked surface sets a town wears');
  for (const amount of [0, 1, 2, 3, 4]) {
    const wearing = towns.filter(({ bakedSets }) => bakedSets.length === amount).length;
    if (wearing) console.log(`  ${amount}: ${wearing} towns`);
  }
}

if (part) {
  const [index, parts] = part.split('/').map(Number);
  process.send(await plan(index, parts), () => process.disconnect());
} else {
  const places = (await inChildren(Math.max(1, Number(jobs)))).flat().sort((left, right) => left.at - right.at);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(places));
  report(places);
  console.log(`\nwritten: ${out}`);
}
