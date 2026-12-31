#!/usr/bin/env node
/**
 * Compiles config/town-planting.yaml to plain data a terrain worker or `node --test` can import,
 * where `?compiled` YAML does not load.
 *
 * npm run generate:town-planting   (--check fails if stale)
 */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import yaml from 'js-yaml';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(rootDir, 'config/town-planting.yaml');
const OUTPUT = path.join(rootDir, 'src/editor/world/settlements/TownPlanting.generated.js');

const FORMS = ['bush', 'vine'], LANDS = ['plains', 'forest', 'swamp', 'desert', 'snow'];

/** @param {object} planting `planting` of config/town-planting.yaml */
export function checkPlanting(planting) {
  if (!Object.keys(planting.plants ?? {}).length) throw new Error('planting.plants needs at least one plant');
  for (const [name, { form, buildings, biomes, lands, share, most, sizes }] of Object.entries(planting.plants)) {
    const wrong = message => { throw new Error(`planting.plants.${name}.${message}`); };
    if (!FORMS.includes(form)) wrong(`form must be one of ${FORMS.join(', ')}`);
    if (!buildings?.length) wrong('buildings needs at least one kind');
    if (!biomes?.length || !biomes.every(tile => Number.isInteger(tile) && tile >= 0)) wrong('biomes must be terrain ids');
    if (!lands?.every(land => LANDS.includes(land))) wrong(`lands must be of ${LANDS.join(', ')}`);
    if (!(share >= 0 && share <= 1)) wrong('share must be in [0, 1]');
    if (!Number.isInteger(most) || most < 1) wrong('most must be a whole number above zero');
    if (!sizes?.length || !sizes.every(size => size.length === 2 && size.every(metres => metres > 0))) wrong('sizes needs widths and heights above zero');
  }
  for (const name of ['belowTop', 'depth']) if (!(planting.vine?.[name] >= 0)) throw new Error(`planting.vine.${name} needs metres`);
  for (const name of ['clearance', 'streetClearance']) if (!(planting[name] >= 0)) throw new Error(`planting.${name} needs metres`);
  for (const name of ['width', 'relief', 'height', 'lowest', 'apart', 'most', 'cell']) if (!(planting.spots?.[name] > 0)) throw new Error(`planting.spots.${name} must be above zero`);
  return planting;
}

export function moduleText(source) {
  const planting = checkPlanting(yaml.load(source).planting);
  const key = createHash('sha256').update(JSON.stringify(planting)).digest('hex').slice(0, 8);
  return `// Generated from config/town-planting.yaml by scripts/generate-town-planting.mjs. Do not edit.
/** Changes with the numbers, so stored town plans made with others are not reused. */
export const TOWN_PLANTING_KEY = '${key}';
export const TOWN_PLANTING = Object.freeze(${JSON.stringify(planting, null, 2)});
`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const text = moduleText(fs.readFileSync(SOURCE, 'utf8'));
  if (!process.argv.includes('--check')) fs.writeFileSync(OUTPUT, text);
  else if (fs.readFileSync(OUTPUT, 'utf8').replaceAll('\r\n', '\n') !== text) {
    console.error('TownPlanting.generated.js is stale: run npm run generate:town-planting');
    process.exit(1);
  }
}
