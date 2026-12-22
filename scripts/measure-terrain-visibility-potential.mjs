// How much could a baked terrain PVS hide? Imports a real Azgaar map in Node,
// picks land sites by local relief, and reports the share of target cells that
// terrain provably hides from a camera cell, by distance ring. Rerun it when
// world scale, relief or draw distances change (docs/guides/rendering/
// precomputed-visibility-2026-12-02.md).
//
//   node scripts/measure-terrain-visibility-potential.mjs [map.json] [--cell=32] [--radius=1536]
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { importAzgaarFullJson } from '../src/editor/import/AzgaarJsonImporter.js';
import { createWorldGenerator } from '../src/editor/world/WorldGeneratorFactory.js';
import { MinHeightPyramid, isTargetTerrainOccluded } from '../src/render/visibility/TerrainHorizonOcclusion.js';

const args = process.argv.slice(2);
const flag = (name, fallback) => Number(args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback);
const mapPath = args.find((a) => !a.startsWith('--')) ?? 'maps/Ilondar Full 2026-07-23-20-37.json';
const CELL = flag('cell', 32);
const RADIUS = flag('radius', 1536);
const CAMERA_LIFT = [1.6, 4]; // eye height above lowest / highest ground in the cell
const TARGET_TOP = 20; // tallest scatter above ground (trees)
const RINGS = [256, 512, 1024, RADIUS];

const config = yaml.load(readFileSync('editor.config.yaml', 'utf8'));
config.import.azgaarGuidance = yaml.load(readFileSync('config/azgaar-guidance.yaml', 'utf8'));
const converted = importAzgaarFullJson(JSON.parse(readFileSync(mapPath, 'utf8')), config);
const generator = createWorldGenerator(converted.world.generator, converted.world.baseTerrain);
const tile = converted.world.tileSize;
const bounds = converted.world.baseTerrain.bounds;
const height = (x, z) => generator.sampleHeight(x / tile, z / tile);

const sites = [];
for (let i = 1; i < 400; i += 1) {
  for (let j = 1; j < 160; j += 1) {
    const x = (bounds.minCellX + (bounds.widthCells * i) / 400) * tile;
    const z = (bounds.minCellZ + (bounds.heightCells * j) / 160) * tile;
    const centre = height(x, z);
    if (centre < 2) continue;
    const around = [height(x + 600, z), height(x - 600, z), height(x, z + 600), height(x, z - 600), centre];
    sites.push({ x, z, relief: Math.max(...around) - Math.min(...around) });
  }
}
sites.sort((a, b) => b.relief - a.relief);
const at = (share) => sites[Math.min(sites.length - 1, Math.floor(sites.length * share))];
console.log(`${sites.length} land sites; 600 m relief p50 ${at(0.5).relief.toFixed(1)} m, p90 ${at(0.1).relief.toFixed(1)} m, max ${sites[0].relief.toFixed(1)} m`);

function measure(site, label) {
  const spacing = tile;
  const n = Math.round((2 * (RADIUS + CELL)) / spacing) + 1;
  const ox = site.x - RADIUS - CELL;
  const oz = site.z - RADIUS - CELL;
  const heights = new Float32Array(n * n);
  for (let z = 0; z < n; z += 1) for (let x = 0; x < n; x += 1) heights[z * n + x] = height(ox + x * spacing, oz + z * spacing);
  const pyramid = new MinHeightPyramid(heights, n, n, ox, oz, spacing);
  const cellBox = (minX, minZ, lift, top) => {
    let lo = Infinity;
    let hi = -Infinity;
    const x0 = Math.round((minX - ox) / spacing);
    const z0 = Math.round((minZ - oz) / spacing);
    for (let z = z0; z <= z0 + CELL / spacing; z += 1) {
      for (let x = x0; x <= x0 + CELL / spacing; x += 1) {
        const v = heights[z * n + x];
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
    return { minX, maxX: minX + CELL, minZ, maxZ: minZ + CELL, minY: lo + lift, maxY: hi + top };
  };
  const rings = RINGS.map(() => ({ cells: 0, hidden: 0 }));
  const started = performance.now();
  let tests = 0;
  for (const [dx, dz] of [[0, 0], [3 * CELL, 0], [0, 3 * CELL], [-3 * CELL, -3 * CELL]]) {
    const source = cellBox(site.x + dx, site.z + dz, CAMERA_LIFT[0], CAMERA_LIFT[1]);
    for (let gx = -RADIUS; gx < RADIUS; gx += CELL) {
      for (let gz = -RADIUS; gz < RADIUS; gz += CELL) {
        const distance = Math.hypot(gx + CELL / 2 - dx, gz + CELL / 2 - dz);
        if (distance > RADIUS) continue;
        const ring = rings[RINGS.findIndex((r) => distance <= r)];
        ring.cells += 1;
        tests += 1;
        if (isTargetTerrainOccluded(source, cellBox(site.x + gx, site.z + gz, 0, TARGET_TOP), pyramid)) ring.hidden += 1;
      }
    }
  }
  const perTest = (performance.now() - started) / tests;
  const shares = rings.map((r, i) => `≤${RINGS[i]} m ${((100 * r.hidden) / r.cells).toFixed(1)}%`).join('  ');
  console.log(`${label.padEnd(16)} relief ${site.relief.toFixed(0).padStart(4)} m  ${(perTest * 1000).toFixed(0)} µs/test  hidden: ${shares}`);
}

for (const [label, site] of [
  ['most rugged', sites[0]], ['rugged #4', sites[3]], ['rugged #11', sites[10]], ['rugged #41', sites[40]],
  ['p75 relief', at(0.25)], ['median relief', at(0.5)],
]) measure(site, label);
