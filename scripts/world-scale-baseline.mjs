#!/usr/bin/env node
// Phase 0 world-scale baseline: what an Azgaar Full JSON becomes under the
// current import mapping (AzgaarMacroWorldSource + AzgaarMacroWorldGenerator
// convertHeight). Reads the map only; changes nothing.
// Usage: node scripts/world-scale-baseline.mjs "maps/Astalor Full 2026-07-23-20-37.json" [--width-km N]
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { convertAzgaarHeight } from '../src/editor/world/AzgaarElevation.js';

const UNIT_KM = { km: 1, m: 0.001, mi: 1.609344 };
const LAND = 20;

export function convertHeight(raw, terrain) {
  return convertAzgaarHeight(raw, {
    maxHeight: terrain.maxHeight,
    minHeight: terrain.minHeight,
    verticalExaggeration: terrain.exaggeration ?? terrain.verticalExaggeration,
    reliefExponent: terrain.exponent ?? terrain.reliefExponent,
    elevationScale: terrain.elevationScale,
    heightExponent: terrain.heightExponent,
  });
}

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];

export function baseline(doc, config, widthKmOverride) {
  const { width, height } = doc.info;
  const unit = UNIT_KM[doc.settings?.distanceUnit ?? 'km'] ?? 1;
  const sourceWidthKm = width * Number(doc.settings?.distanceScale ?? 1) * unit;
  const cells = doc.pack.cells;
  const h = cells.h ?? cells.map((c) => c.h);
  const biome = cells.biome ?? cells.map((c) => c.biome);
  const area = cells.area ?? cells.map((c) => c.area);
  const p = cells.p ?? cells.map((c) => c.p);
  const neighbours = cells.c ?? cells.map((c) => c.c);
  const land = [];
  for (let i = 0; i < h.length; i += 1) if (h[i] >= LAND) land.push(i);
  const sourceKmPerPx = sourceWidthKm / width;
  const sourceLandKm2 = land.reduce((s, i) => s + area[i], 0) * sourceKmPerPx * sourceKmPerPx;
  const sourceCellKm = Math.sqrt(sourceLandKm2 / land.length);
  const targetCellKm = Number(config.worldScale?.geography?.targetCellKm);
  const defaultCompression = Number.isFinite(targetCellKm) && targetCellKm > 0 && sourceCellKm > targetCellKm
    ? targetCellKm / sourceCellKm
    : 1;
  const widthKm = widthKmOverride ?? (sourceWidthKm * defaultCompression);
  const kmPerPx = widthKm / width;
  const exponentAzgaar = Number(doc.settings?.heightExponent ?? 2);
  const elevationScale = Number(config.worldScale?.elevation?.scale);
  const terrain = Number.isFinite(elevationScale) && elevationScale > 0
    ? {
      maxHeight: config.terrain.maxHeight,
      minHeight: config.terrain.minHeight,
      elevationScale,
      heightExponent: exponentAzgaar,
    }
    : {
      maxHeight: config.terrain.maxHeight,
      minHeight: config.terrain.minHeight,
      exaggeration: config.import.azgaarVerticalExaggeration ?? 1,
      exponent: config.import.azgaarReliefExponent ?? 1,
    };
  const landKm2 = land.reduce((s, i) => s + area[i], 0) * kmPerPx * kmPerPx;
  const cellKm = Math.sqrt(landKm2 / land.length);
  const metres = land.map((i) => convertHeight(h[i], terrain)).sort((a, b) => a - b);
  // Azgaar's own model (src/model/units.ts heightToMeters): (h - 18) ** exponent metres.
  const azgaarMetres = land.map((i) => (h[i] - 18) ** exponentAzgaar).sort((a, b) => a - b);
  // Steepest slope to a neighbour, as rise over cell-centre distance.
  const slopes = land.map((i) => Math.max(0, ...neighbours[i].map((j) => {
    const run = Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]) * kmPerPx * 1000;
    return run > 0 ? Math.abs(convertHeight(h[i], terrain) - convertHeight(h[j], terrain)) / run : 0;
  }))).sort((a, b) => a - b);
  // Contiguous same-biome patches (flood fill over land).
  const seen = new Uint8Array(h.length);
  const patches = [];
  for (const start of land) {
    if (seen[start]) continue;
    let km2 = 0; const stack = [start]; seen[start] = 1;
    while (stack.length) {
      const i = stack.pop(); km2 += area[i] * kmPerPx * kmPerPx;
      for (const j of neighbours[i]) if (!seen[j] && h[j] >= LAND && biome[j] === biome[start]) { seen[j] = 1; stack.push(j); }
    }
    patches.push(Math.sqrt(km2));
  }
  patches.sort((a, b) => a - b);
  const burgs = (doc.pack.burgs ?? []).filter((b) => b && b.i && !b.removed);
  const nearest = burgs.map((a) => Math.min(...burgs.filter((b) => b !== a)
    .map((b) => Math.hypot(a.x - b.x, a.y - b.y)))).map((d) => d * kmPerPx).sort((a, b) => a - b);
  const r = (v, d = 1) => Number(v.toFixed(d));
  return {
    worldKm: [r(widthKm, 0), r(widthKm * height / width, 0)],
    sourceWidthKm: r(sourceWidthKm, 0),
    landKm2: r(landKm2, 0),
    azgaarCellKm: r(cellKm),
    atlasTexelKm: r(widthKm / config.import.azgaarAtlasLongEdge, 2),
    landHeightM: { p50: r(pct(metres, 0.5), 0), p90: r(pct(metres, 0.9), 0), p99: r(pct(metres, 0.99), 0), max: r(metres.at(-1), 0) },
    azgaarOwnHeightM: { p50: r(pct(azgaarMetres, 0.5), 0), p90: r(pct(azgaarMetres, 0.9), 0), p99: r(pct(azgaarMetres, 0.99), 0), max: r(azgaarMetres.at(-1), 0) },
    macroSlope: { p50: r(pct(slopes, 0.5), 4), p90: r(pct(slopes, 0.9), 4), max: r(slopes.at(-1), 4) },
    biomePatchSideKm: { count: patches.length, p50: r(pct(patches, 0.5)), p90: r(pct(patches, 0.9)) },
    burgNearestKm: { count: burgs.length, p10: r(pct(nearest, 0.1)), p50: r(pct(nearest, 0.5)), p90: r(pct(nearest, 0.9)) },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, flag, value] = process.argv.slice(2);
  if (!file) { console.error('usage: world-scale-baseline.mjs <azgaar.json> [--width-km N]'); process.exit(2); }
  const config = parse(readFileSync('editor.config.yaml', 'utf8'));
  config.worldScale = parse(readFileSync('config/world-scale.yaml', 'utf8'));
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  console.log(JSON.stringify(baseline(doc, config, flag === '--width-km' ? Number(value) : undefined), null, 2));
}
