#!/usr/bin/env node
// Phase 0 world-scale harness: walk fixed straight routes on an imported Azgaar
// map and count how often the ground actually changes — biome borders (road
// tiles excluded) versus micro-climate shifts (EnvironmentalField temperature,
// moisture or fertility moving by the configured swing). Converts the rate to
// seconds at several speeds. Read-only; deterministic for a given map/config.
// Usage: node scripts/world-scale-route-sampling.mjs <azgaar.json> [--width-km N] [--variation macro,meso]
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { createAzgaarMacroWorldSource } from '../src/editor/import/AzgaarMacroWorldSource.js';
import { AzgaarMacroWorldGenerator } from '../src/editor/world/AzgaarMacroWorldGenerator.js';
import { sampleEnvironmentalPoint } from '../src/editor/world/EnvironmentalField.js';
import { resolveEnvironmentalFieldConfig } from '../src/editor/world/EnvironmentalFieldConfig.js';
import { TILE_BY_KEY } from '../src/editor/tileCatalog.js';

const ROAD = TILE_BY_KEY.get('road').id;
const WATER = 0;
const TILE = 2;
const STEP = 4;
const ROUTE_M = 6000;
const SPEEDS = [1.6, 5, 9, 16.2];

const [file, ...rest] = process.argv.slice(2);
if (!file) { console.error('usage: world-scale-route-sampling.mjs <azgaar.json> [--width-km N] [--variation macro,meso]'); process.exit(2); }
const option = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : undefined; };

const config = parse(readFileSync('editor.config.yaml', 'utf8'));
config.import.azgaarGuidance = parse(readFileSync('config/azgaar-guidance.yaml', 'utf8'));
const envSource = parse(readFileSync('config/environmental-fields.yaml', 'utf8'));
if (option('--variation')) {
  const [macroMeters, mesoMeters] = option('--variation').split(',').map(Number);
  Object.assign(envSource.climate.variation, { macroMeters, mesoMeters });
}
const env = resolveEnvironmentalFieldConfig(envSource);
const swing = Math.min(env.climate.variation.temperatureSwing, env.climate.variation.moistureSwing, env.climate.variation.fertilitySwing);
const widthKm = Number(option('--width-km') ?? 0);
const source = createAzgaarMacroWorldSource(JSON.parse(readFileSync(file, 'utf8')), config,
  widthKm ? { physicalWidthMeters: widthKm * 1000 } : {});
const gen = new AzgaarMacroWorldGenerator(source, { seaLevel: config.world.seaLevel, seed: config.world.seed });

const tileAt = (cx, cz) => gen.sampleTile(cx, cz);
const heightAt = (x, z) => gen.sampleTerrainHeight(Math.floor(x / TILE), Math.floor(-z / TILE));
const climateAt = (cx, cz) => gen.sampleEnvironmentClimate(cx, cz);

// Every 25th settlement, at most 16, each with its own fixed heading.
const starts = (source.settlements ?? []).filter((_, i) => i % 25 === 0).slice(0, 16);
let landSamples = 0;
let biomeChanges = 0;
let climateChanges = 0;
for (const [i, s] of starts.entries()) {
  const heading = (i * 2.399) % (2 * Math.PI);
  let biome = null;
  let ref = null;
  for (let d = 0; d <= ROUTE_M; d += STEP) {
    const x = (s.cellX + 0.5) * TILE + Math.cos(heading) * d;
    const z = -(s.cellZ + 0.5) * TILE + Math.sin(heading) * d;
    const tile = tileAt(Math.floor(x / TILE), Math.floor(-z / TILE));
    if (tile === WATER) { biome = null; ref = null; continue; }
    landSamples += 1;
    if (tile !== ROAD) {
      if (biome !== null && tile !== biome) biomeChanges += 1;
      biome = tile;
    }
    const p = sampleEnvironmentalPoint({ x, z, tileSize: TILE, worldSeed: config.world.seed, tileAt, heightAt, climateAt, environmentConfig: env });
    const v = [p.temperature, p.moisture, p.fertility];
    if (ref && v.some((value, k) => Math.abs(value - ref[k]) >= swing)) { climateChanges += 1; ref = v; }
    ref ??= v;
  }
}
const landKm = landSamples * STEP / 1000;
if (!(landKm > 0)) throw new Error('No land sampled: check the map and settlement data.');
const perKm = climateChanges / landKm;
console.log(JSON.stringify({
  widthKm: Math.round(source.physical.widthMeters / 1000),
  variation: env.climate.variation,
  routes: starts.length,
  landKm: +landKm.toFixed(1),
  biomeChangesPerKm: +(biomeChanges / landKm).toFixed(3),
  climateChangesPerKm: +perKm.toFixed(2),
  secondsBetweenClimateChanges: Object.fromEntries(SPEEDS.map((v) => [`${v} m/s`, +(1000 / perKm / v).toFixed(1)])),
}, null, 2));
