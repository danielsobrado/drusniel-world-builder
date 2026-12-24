#!/usr/bin/env node
/**
 * Compiles the parts of config/region-peoples.yaml that plan towns to plain data a terrain
 * worker or `node --test` can import, where `?compiled` YAML does not load.
 *
 * npm run generate:region-peoples   (--check fails if stale)
 */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import yaml from 'js-yaml';
import { SETTLEMENT_BUILDINGS } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(rootDir, 'config/region-peoples.yaml');
const OUTPUT = path.join(rootDir, 'src/worldIdentity/RegionBuildings.generated.js');
const SETTINGS = ['surface', 'canopy', 'underground'];
const ZONES = ['core', 'mid', 'edge'];

function mix(parts, owner) {
  const rows = Object.entries(parts ?? {});
  if (!rows.length) throw new Error(`${owner} needs at least one building`);
  for (const [kind, share] of rows) {
    if (!Object.hasOwn(SETTLEMENT_BUILDINGS, kind)) throw new Error(`${owner} names unknown building "${kind}"`);
    if (!(Number.isFinite(share) && share > 0)) throw new Error(`${owner}.${kind} needs a share above zero`);
  }
  return rows;
}

const mixes = (table, owner) => Object.fromEntries(Object.entries(table).map(([key, parts]) => [key, mix(parts, `${owner}.${key}`)]));

/** Building kinds shown first in a few named towns, one of each. */
function trialOf(trial, owner) {
  const { towns, buildings } = trial;
  if (!towns?.length) throw new Error(`${owner}.towns needs at least one town`);
  for (const kind of buildings ?? []) if (!Object.hasOwn(SETTLEMENT_BUILDINGS, kind)) throw new Error(`${owner} names unknown building "${kind}"`);
  if (!buildings?.length) throw new Error(`${owner}.buildings needs at least one building`);
  return { towns, buildings };
}

/** What an underground region left above ground (SettlementOutposts). */
function outpostsOf(rules, owner) {
  const { perTown, kept, distance, apart, roads } = rules;
  for (const [name, value] of Object.entries({ perTown, kept })) if (!(value > 0 && value <= 1)) throw new Error(`${owner}.${name} needs a share up to 1`);
  for (const [name, value] of Object.entries({ apart, roads })) if (!(value >= 0)) throw new Error(`${owner}.${name} needs metres`);
  if (!(distance?.length === 2 && distance[0] > 0 && distance[1] > distance[0])) throw new Error(`${owner}.distance needs the least and the most metres`);
  return { perTown, kept, distance, apart, roads };
}

const LAIRS = ['den', 'camp'];

/** How many caves of beasts and camps of outlaws there are, and how far from everything (SettlementLairs). */
export function lairsOf(lairs = {}) {
  return Object.fromEntries(LAIRS.map((kind) => {
    const { perTown, distance, apart, roads } = lairs[kind] ?? {}, owner = `lairs.${kind}`;
    if (!(perTown >= 0 && perTown <= 1)) throw new Error(`${owner}.perTown needs a share up to 1`);
    for (const [name, value] of Object.entries({ apart, roads })) if (!(value >= 0)) throw new Error(`${owner}.${name} needs metres`);
    if (!(distance?.length === 2 && distance[0] >= 0 && distance[1] > distance[0])) throw new Error(`${owner}.distance needs the least and the most metres`);
    return [kind, { perTown, distance, apart, roads }];
  }));
}

/** Towns whose steep squares are laid out as terraces (SettlementTerraces). */
function terracesOf({ towns }, owner) {
  if (!(Array.isArray(towns) && towns.length)) throw new Error(`${owner}.towns needs the towns it is tried in`);
  return { towns };
}

/** @param {object} regions from config/region-peoples.yaml */
export function regionBuildings(regions) {
  return Object.fromEntries(Object.entries(regions).map(([region, { setting, gate, buildings, trial, terraces, outposts }]) => {
    if (!SETTINGS.includes(setting)) throw new Error(`${region}.setting must be one of ${SETTINGS.join(', ')}`);
    if (setting === 'underground') {
      if (buildings) throw new Error(`${region}.buildings: an underground region shows no buildings above ground`);
      if (!gate) throw new Error(`${region}.gate: an underground region needs the landmark its towns are entered by`);
      return [region, { setting, gate, ...(outposts ? { outposts: outpostsOf(outposts, `${region}.outposts`) } : {}) }];
    }
    if (outposts) throw new Error(`${region}.outposts: only an underground region leaves ruins and towers above`);
    const zones = buildings?.zones ?? {};
    if (ZONES.some(zone => !zones[zone]) || Object.keys(zones).length !== ZONES.length) throw new Error(`${region}.buildings.zones needs ${ZONES.join(', ')}`);
    return [region, { setting, zones: mixes(zones, `${region}.zones`), districts: buildings.districts ? mixes(buildings.districts, `${region}.districts`) : null,
      ...(trial ? { trial: trialOf(trial, `${region}.trial`) } : {}),
      ...(terraces ? { terraces: terracesOf(terraces, `${region}.terraces`) } : {}) }];
  }));
}

/** The races in a town of each people, in percent, for who is seen in its streets. */
export const regionRaces = (regions) => Object.fromEntries(Object.entries(regions).map(([region, { towns }]) => [region, towns]));

export function moduleText(source) {
  const { regions, lairs: rules } = yaml.load(source), data = regionBuildings(regions), lairs = lairsOf(rules);
  const key = createHash('sha256').update(JSON.stringify([data, lairs])).digest('hex').slice(0, 8);
  return `// Generated from config/region-peoples.yaml by scripts/generate-region-peoples.mjs. Do not edit.
/** Changes with the data, so stored town plans made from other shares are not reused. */
export const REGION_BUILDINGS_KEY = '${key}';
export const REGION_BUILDINGS = ${JSON.stringify(data, null, 2)};
/** Caves of beasts and camps of outlaws in the country of every region. */
export const LAIR_RULES = ${JSON.stringify(lairs, null, 2)};
/** Races in percent in a town of each people of a region. */
export const REGION_RACES = ${JSON.stringify(regionRaces(regions), null, 2)};
`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const text = moduleText(fs.readFileSync(SOURCE, 'utf8'));
  if (!process.argv.includes('--check')) fs.writeFileSync(OUTPUT, text);
  else if (fs.readFileSync(OUTPUT, 'utf8').replaceAll('\r\n', '\n') !== text) {
    console.error('RegionBuildings.generated.js is stale: run npm run generate:region-peoples');
    process.exit(1);
  }
}
