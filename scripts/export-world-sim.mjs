#!/usr/bin/env node
/**
 * Writes the people of public/world-sim/, whom the towns show until one has slept, and what each city below has to hold:
 * the game's own scenario (config/sleep.yaml) on its first day, from the Population Simulator.
 *
 * Usage: npm run export:world-sim [-- --check]
 * `--check` writes nothing and fails where a file is out of date. Run it after a new version of the simulator, or after
 * a change to the map or its peoples.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DEFAULT_CONFIG, Simulation, buildWorld, exportGame, readAzgaarMap, undergroundTowns } from '@drusniel/population-simulator';
import yaml from 'js-yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'public/world-sim'), PEOPLE = 'settlements', NEEDS = 'underground-towns.json';
const { values: { check } } = parseArgs({ options: { check: { type: 'boolean', default: false } } });
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const text = (document) => `${JSON.stringify(document, null, 1)}\n`;

/** One town to a line, so that a change shows which. */
function needsText({ towns, ...head }) {
  const rows = Object.entries(towns).map(([id, town]) => `  ${JSON.stringify(id)}: ${JSON.stringify(town)}`);
  return `${JSON.stringify(head, null, 1).slice(0, -2)},\n "towns": {\n${rows.join(',\n')}\n }\n}\n`;
}

function documents() {
  const { simulator: { scenario: { id, name, seed, scope }, map } } = yaml.load(read('config/sleep.yaml'));
  const entry = JSON.parse(read('maps/manifest.json')).maps.find((known) => known.id === map);
  const world = buildWorld(readAzgaarMap(read(`maps/${entry.url}`), { mapId: map, name: entry.name }), DEFAULT_CONFIG);
  const simulation = Simulation.create(world, { id, name, seed, scope });
  simulation.outlaws();
  const { index, files } = exportGame(simulation);
  const people = Object.entries(files).map(([file, document]) => [file, text(document)]);
  return new Map([['index.json', text(index)], ...people, [NEEDS, needsText(undergroundTowns(world, { seed }))]]);
}

const wanted = documents(), present = new Set(fs.readdirSync(path.join(target, PEOPLE)).map((file) => `${PEOPLE}/${file}`));
const changed = [...wanted].filter(([file, content]) => !fs.existsSync(path.join(target, file)) || fs.readFileSync(path.join(target, file), 'utf8') !== content);
const left = [...present].filter((file) => !wanted.has(file));
if (check) {
  const stale = [...changed.map(([file]) => file), ...left];
  if (stale.length > 0) throw new Error(`Out of date: ${stale.join(', ')}. Run npm run export:world-sim.`);
} else {
  for (const [file, content] of changed) fs.writeFileSync(path.join(target, file), content);
  for (const file of left) fs.rmSync(path.join(target, file));
}
console.log(`${wanted.size} files, ${check ? 'all as the simulator says' : `${changed.length} written, ${left.length} removed`}`);
