/**
 * Generates repo-local fallback GLBs into `assets/extracted/` for the 24 runtime assets
 * whose original Sketchfab source packs are not checked into git (22 low-poly grass, weed,
 * wildflower and aquatic plants + 2 rigged flying birds).
 *
 * By default, skips any output that already exists (so a desktop checkout with the original
 * extracted Sketchfab GLBs keeps them untouched). Pass `--force` to regenerate all 24.
 *
 * Matches the exact bounds, node names, `editor.config.yaml` material roles
 * (`GrassGrass_MAT`, `Stem`, `Material.001`, `Material.002`, `Material`, `Green_Grass`,
 * `Brown_Grass`), and wildlife clip names (`SKM_Crow|SKM_Crow|Crow_Fly`, `fly`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PrimitiveBuilder,
  addGrassBlade,
  addLeaf,
  buildBirdGlb,
  buildStaticGlb,
  createRng,
} from './lib/fallback-mesh-builder.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const force = process.argv.includes('--force');

const GREEN_GRASS = Object.freeze({ name: 'Green_Grass', baseColor: [0.36, 0.52, 0.24, 1], roughness: 0.86 });
const BROWN_GRASS = Object.freeze({ name: 'Brown_Grass', baseColor: [0.56, 0.45, 0.27, 1], roughness: 0.90 });
const STYLIZED_GRASS = Object.freeze({ name: 'GrassGrass_MAT', baseColor: [0.44, 0.60, 0.28, 1], roughness: 0.84 });
const TREE_GRASS = Object.freeze({ name: 'Meadow_Grass', baseColor: [0.40, 0.56, 0.26, 1], roughness: 0.86 });
const CHUNK_LEAF = Object.freeze({ name: 'Sprout_Leaf', baseColor: [0.42, 0.54, 0.26, 1], roughness: 0.88 });
const LOTUS_MAT = Object.freeze({ name: 'Lotus_Pad', baseColor: [0.28, 0.48, 0.24, 1], roughness: 0.52 });
const AQUATIC_OUTER = Object.freeze({ name: 'Aquatic_Weed_Outer', baseColor: [0.28, 0.46, 0.22, 1], roughness: 0.72 });
const AQUATIC_INNER = Object.freeze({ name: 'Aquatic_Weed_Inner', baseColor: [0.38, 0.52, 0.26, 1], roughness: 0.76 });

function buildGrassClump({ nodeName, seed, bladeCount, radius, height, width, segments = 4, mat = STYLIZED_GRASS, secondaryMat = null, secondaryShare = 0 }) {
  const rng = createRng(seed);
  const primary = new PrimitiveBuilder(mat);
  const secondary = secondaryMat ? new PrimitiveBuilder(secondaryMat) : null;
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < bladeCount; i++) {
    const t = bladeCount === 1 ? 0 : i / bladeCount;
    const r = radius * Math.sqrt(t) * (0.65 + 0.35 * rng());
    const angle = i * golden + (rng() - 0.5) * 0.45;
    const useSecond = secondary && rng() < secondaryShare;
    const target = useSecond ? secondary : primary;
    const h = height * (0.72 + 0.32 * rng());
    addGrassBlade(target, {
      baseX: Math.cos(angle) * r,
      baseZ: Math.sin(angle) * r,
      yaw: angle + (rng() - 0.5) * 0.5,
      lean: 0.18 + 0.35 * Math.sqrt(t) + 0.14 * rng(),
      height: h,
      width: width * (0.8 + 0.4 * rng()),
      segments,
      arch: 0.22 + 0.28 * rng(),
      rootColor: useSecond ? [0.40, 0.34, 0.20] : [0.34, 0.44, 0.22],
      tipColor: useSecond ? [0.82, 0.72, 0.48] : [0.80, 0.90, 0.58],
    });
  }
  const primitives = secondary && secondary.indices.length ? [primary, secondary] : [primary];
  return buildStaticGlb({ nodeName, primitives, extras: { fallbackSource: 'scripts/build-fallback-assets.mjs' } });
}

function buildWildflower({ nodeName, seed, petalMatName, petalColor, centerColor, height }) {
  const rng = createRng(seed);
  const stem = new PrimitiveBuilder({ name: 'Stem', baseColor: [0.32, 0.50, 0.22, 1], roughness: 0.85 });
  const petals = new PrimitiveBuilder({ name: petalMatName, baseColor: petalColor, roughness: 0.68 });
  const center = new PrimitiveBuilder({ name: 'Material', baseColor: centerColor, roughness: 0.75 });

  // Tapered triangular-prism stem rising to flower head.
  const sides = 3;
  const rBase = 0.0045, rTop = 0.0028, headY = height * 0.92;
  const bRing = [], tRing = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    bRing.push(stem.vertex(Math.cos(a) * rBase, 0, Math.sin(a) * rBase, Math.cos(a), 0, Math.sin(a), i / sides, 0, 0.45, 0.58, 0.34));
    tRing.push(stem.vertex(Math.cos(a) * rTop, headY, Math.sin(a) * rTop, Math.cos(a), 0, Math.sin(a), i / sides, 1, 0.75, 0.88, 0.56));
  }
  for (let i = 0; i < sides; i++) {
    const n = (i + 1) % sides;
    stem.quad(bRing[i], bRing[n], tRing[n], tRing[i]);
  }
  // Two small stem leaves.
  for (let i = 0; i < 2; i++) {
    addLeaf(stem, {
      bx: 0, by: height * (0.28 + i * 0.16), bz: 0,
      yaw: i * Math.PI + 0.4 + rng() * 0.4, pitch: 0.45, length: 0.045, width: 0.018,
    });
  }
  // Six radially splayed petals around headY.
  const petalCount = 6;
  for (let i = 0; i < petalCount; i++) {
    const a = (i / petalCount) * Math.PI * 2 + rng() * 0.12;
    addLeaf(petals, {
      bx: Math.cos(a) * 0.005, by: headY, bz: Math.sin(a) * 0.005,
      yaw: a, pitch: 0.22, length: 0.036, width: 0.019,
      baseColor: [0.85, 0.85, 0.85], tipColor: [1, 1, 1],
    });
  }
  // Low domed pollen center.
  const cTop = center.vertex(0, height, 0, 0, 1, 0, 0.5, 0.5, 1, 1, 1);
  const cRing = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    cRing.push(center.vertex(Math.cos(a) * 0.011, headY, Math.sin(a) * 0.011, Math.cos(a), 0.5, Math.sin(a), 0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a), 0.82, 0.78, 0.6));
  }
  for (let i = 0; i < 6; i++) center.tri(cRing[i], cRing[(i + 1) % 6], cTop);

  return buildStaticGlb({ nodeName, primitives: [stem, petals, center], extras: { fallbackSource: 'scripts/build-fallback-assets.mjs' } });
}

function buildSproutChunk({ nodeName, seed, radius, height }) {
  const rng = createRng(seed);
  const builder = new PrimitiveBuilder(CHUNK_LEAF);
  // 6 leaves × 2 triangles = 12 triangles (exact match for chunk-05 / chunk-06 budget).
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + (rng() - 0.5) * 0.35;
    addLeaf(builder, {
      bx: Math.cos(a) * radius * 0.15, by: 0.002, bz: Math.sin(a) * radius * 0.15,
      yaw: a, pitch: 0.42 + 0.25 * rng(), length: Math.hypot(radius, height) * 0.85, width: radius * 0.65,
      baseColor: [0.38, 0.48, 0.26], tipColor: [0.76, 0.84, 0.52],
    });
  }
  return buildStaticGlb({ nodeName, primitives: [builder], extras: { fallbackSource: 'scripts/build-fallback-assets.mjs' } });
}

function buildLotusPad({ nodeName, seed, radius, segments }) {
  const rng = createRng(seed);
  const builder = new PrimitiveBuilder(LOTUS_MAT);
  const notchHalf = 0.24;
  const center = builder.vertex(0, 0.002, 0, 0, 1, 0, 0.5, 0.5, 0.65, 0.78, 0.48);
  const midRing = [], outerRing = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const angle = notchHalf + t * (Math.PI * 2 - notchHalf * 2);
    const wobble = 0.94 + 0.08 * Math.sin(angle * 3 + seed) + 0.03 * rng();
    const rOut = radius * wobble;
    const rMid = rOut * 0.55;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    midRing.push(builder.vertex(cos * rMid, 0.0, sin * rMid, 0, 1, 0, 0.5 + cos * 0.27, 0.5 + sin * 0.27, 0.78, 0.88, 0.62));
    outerRing.push(builder.vertex(cos * rOut, 0.006, sin * rOut, 0, 1, 0, 0.5 + cos * 0.5, 0.5 + sin * 0.5, 0.68, 0.82, 0.50));
  }
  for (let i = 0; i < segments; i++) {
    builder.tri(center, midRing[i + 1], midRing[i]);
    builder.quad(midRing[i], midRing[i + 1], outerRing[i + 1], outerRing[i]);
  }
  return buildStaticGlb({ nodeName, primitives: [builder], extras: { fallbackSource: 'scripts/build-fallback-assets.mjs' } });
}

function buildAquaticWeed({ nodeName, seed, radius, height }) {
  const rng = createRng(seed);
  const outer = new PrimitiveBuilder(AQUATIC_OUTER);
  const inner = new PrimitiveBuilder(AQUATIC_INNER);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + (rng() - 0.5) * 0.2;
    addLeaf(outer, {
      bx: Math.cos(a) * 0.03, by: 0.005, bz: Math.sin(a) * 0.03,
      yaw: a, pitch: 0.14 + 0.15 * rng(), length: radius * (0.82 + 0.18 * rng()), width: radius * 0.22,
      baseColor: [0.42, 0.52, 0.28], tipColor: [0.78, 0.86, 0.54],
    });
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.3 + (rng() - 0.5) * 0.25;
    addLeaf(inner, {
      bx: Math.cos(a) * 0.02, by: 0.01, bz: Math.sin(a) * 0.02,
      yaw: a, pitch: 0.38 + 0.22 * rng(), length: Math.hypot(radius * 0.5, height) * (0.8 + 0.2 * rng()), width: radius * 0.18,
      baseColor: [0.50, 0.62, 0.32], tipColor: [0.85, 0.92, 0.60],
    });
  }
  return buildStaticGlb({ nodeName, primitives: [outer, inner], extras: { fallbackSource: 'scripts/build-fallback-assets.mjs' } });
}

const TARGETS = [
  // Stylized grass tufts & blades (exact GrassGrass_MAT material role)
  ['assets/extracted/ground/stylized-grass/source-01.glb', () => buildGrassClump({ nodeName: 'source-01', seed: 101, bladeCount: 5, radius: 0.025, height: 0.54, width: 0.032, segments: 3 })],
  ['assets/extracted/ground/stylized-grass/source-02.glb', () => buildGrassClump({ nodeName: 'source-02', seed: 102, bladeCount: 11, radius: 0.095, height: 0.54, width: 0.034, segments: 4 })],
  ['assets/extracted/ground/stylized-grass/clump-01.glb', () => buildGrassClump({ nodeName: 'clump-01', seed: 103, bladeCount: 24, radius: 0.23, height: 0.54, width: 0.036, segments: 4 })],
  ['assets/extracted/ground/stylized-grass/clump-02.glb', () => buildGrassClump({ nodeName: 'clump-02', seed: 104, bladeCount: 30, radius: 0.28, height: 0.55, width: 0.038, segments: 4 })],
  ['assets/extracted/ground/stylized-grass/clump-03.glb', () => buildGrassClump({ nodeName: 'clump-03', seed: 105, bladeCount: 30, radius: 0.26, height: 0.54, width: 0.036, segments: 4 })],
  // Tree-scene meadow patches
  ['assets/extracted/trees/low-poly-tree-scene/grass-small.glb', () => buildGrassClump({ nodeName: 'grass-small', seed: 201, bladeCount: 10, radius: 0.50, height: 1.14, width: 0.14, segments: 3, mat: TREE_GRASS })],
  ['assets/extracted/trees/low-poly-tree-scene/grass-dense.glb', () => buildGrassClump({ nodeName: 'grass-dense', seed: 202, bladeCount: 16, radius: 1.25, height: 1.28, width: 0.16, segments: 3, mat: TREE_GRASS })],
  // Weeds & reeds (Green_Grass / Brown_Grass)
  ['assets/extracted/ground/weeds-and-grass/grass-blade-01.glb', () => buildGrassClump({ nodeName: 'grass-blade-01', seed: 301, bladeCount: 6, radius: 0.03, height: 1.52, width: 0.045, segments: 4, mat: GREEN_GRASS })],
  ['assets/extracted/ground/weeds-and-grass/grass-blade-02.glb', () => buildGrassClump({ nodeName: 'grass-blade-02', seed: 302, bladeCount: 14, radius: 0.11, height: 1.40, width: 0.042, segments: 4, mat: GREEN_GRASS, secondaryMat: BROWN_GRASS, secondaryShare: 0.45 })],
  ['assets/extracted/ground/weeds-and-grass/grass-blade-03.glb', () => buildGrassClump({ nodeName: 'grass-blade-03', seed: 303, bladeCount: 10, radius: 0.075, height: 1.52, width: 0.046, segments: 4, mat: GREEN_GRASS })],
  ['assets/extracted/ground/weeds-and-grass/grass-blade-04.glb', () => buildGrassClump({ nodeName: 'grass-blade-04', seed: 304, bladeCount: 6, radius: 0.02, height: 1.52, width: 0.042, segments: 4, mat: BROWN_GRASS })],
  ['assets/extracted/ground/weeds-and-grass/grass-blade-05.glb', () => buildGrassClump({ nodeName: 'grass-blade-05', seed: 305, bladeCount: 11, radius: 0.045, height: 1.52, width: 0.044, segments: 4, mat: BROWN_GRASS })],
  ['assets/extracted/ground/weeds-and-grass/flower-01.glb', () => buildWildflower({ nodeName: 'flower-01', seed: 306, petalMatName: 'Material.001', petalColor: [0.95, 0.92, 0.80, 1], centerColor: [0.88, 0.68, 0.14, 1], height: 0.246 })],
  ['assets/extracted/ground/weeds-and-grass/flower-02.glb', () => buildWildflower({ nodeName: 'flower-02', seed: 307, petalMatName: 'Material.002', petalColor: [0.76, 0.66, 0.92, 1], centerColor: [0.90, 0.74, 0.20, 1], height: 0.246 })],
  // Leafy sprout chunks (12 triangles each)
  ['assets/extracted/ground/simple-grass-chunks/chunk-05.glb', () => buildSproutChunk({ nodeName: 'chunk-05', seed: 401, radius: 0.042, height: 0.077 })],
  ['assets/extracted/ground/simple-grass-chunks/chunk-06.glb', () => buildSproutChunk({ nodeName: 'chunk-06', seed: 402, radius: 0.045, height: 0.081 })],
  // Aquatic plants & floating lotus pads
  ['assets/extracted/ground/weeds-and-grass/grass-plant-brown.glb', () => buildGrassClump({ nodeName: 'grass-plant-brown', seed: 501, bladeCount: 44, radius: 0.23, height: 0.57, width: 0.028, segments: 4, mat: BROWN_GRASS, secondaryMat: GREEN_GRASS, secondaryShare: 0.25 })],
  ['assets/extracted/ground/weeds-and-grass/grass-plant-green.glb', () => buildGrassClump({ nodeName: 'grass-plant-green', seed: 502, bladeCount: 56, radius: 0.44, height: 0.67, width: 0.032, segments: 4, mat: GREEN_GRASS, secondaryMat: BROWN_GRASS, secondaryShare: 0.15 })],
  ['assets/extracted/ground/weeds-and-grass/weed-01.glb', () => buildAquaticWeed({ nodeName: 'weed-01', seed: 503, radius: 0.39, height: 0.135 })],
  ['assets/extracted/ground/weeds-and-grass/weed-02.glb', () => buildAquaticWeed({ nodeName: 'weed-02', seed: 504, radius: 0.39, height: 0.135 })],
  ['assets/extracted/ground/lotus/lotus-04.glb', () => buildLotusPad({ nodeName: 'lotus-04', seed: 505, radius: 0.39, segments: 18 })],
  ['assets/extracted/ground/lotus/lotus-11.glb', () => buildLotusPad({ nodeName: 'lotus-11', seed: 506, radius: 0.49, segments: 24 })],
  // Rigged flying wildlife birds
  ['assets/extracted/animals/crow-flight.glb', () => buildBirdGlb({
    species: 'crow', clipName: 'SKM_Crow|SKM_Crow|Crow_Fly', duration: 2.5,
    wingSpan: 3.2, bodyLength: 1.55,
    bodyColor: [0.06, 0.07, 0.09, 1], wingColor: [0.05, 0.06, 0.08, 1], beakColor: [0.12, 0.12, 0.13, 1],
    flapAmplitude: 0.52,
  })],
  ['assets/extracted/animals/seagull-flight.glb', () => buildBirdGlb({
    species: 'seagull', clipName: 'fly', duration: 0.833333,
    wingSpan: 3.0, bodyLength: 1.35,
    bodyColor: [0.92, 0.93, 0.95, 1], wingColor: [0.58, 0.62, 0.68, 1], beakColor: [0.92, 0.72, 0.16, 1],
    flapAmplitude: 0.48,
  })],
];

let written = 0, skipped = 0;
for (const [relativePath, build] of TARGETS) {
  const fullPath = path.join(rootDir, relativePath);
  if (!force && fs.existsSync(fullPath)) {
    skipped += 1;
    continue;
  }
  const bytes = await build();
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, bytes);
  written += 1;
  console.log(`built ${relativePath} (${(bytes.length / 1024).toFixed(1)} KiB)`);
}
console.log(`fallback assets: ${written} built, ${skipped} already present`);
