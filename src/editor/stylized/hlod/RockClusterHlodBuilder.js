import { MeshoptSimplifier } from 'meshoptimizer';
import { DEFAULT_ROCK_FORMATIONS, formationStones } from '../rockFormations.js';
import { LOOK_SNOW_STEPS, NEUTRAL_BIOME_LOOK } from '../../biomes/BiomeLooks.js';
import { drainSteps } from './SlicedHlodBuilds.js';

/**
 * Worker-safe `2x2` WorldCell (`256 m`) landmark rock outcrop HLOD builder (`Phase 4`).
 *
 * Discovers tors and outcrops deterministically via `formationStones` (no streamed
 * `PreparedPlacementChunk` required at `400 m – 2,000 m`), stamps fractured boulder
 * hulls with deep ground-contact talus skirts in cluster-local coordinates, tints
 * vertices from canonical Azgaar `BiomeLooks` (`0–12` and `32–254`), and runs
 * `meshoptimizer` simplification down to `<= 600` triangles/cluster with exact
 * world-space `geometricError`.
 */

const BASE_ROCK_LINEAR = Object.freeze([0.31, 0.33, 0.36]);
const SNOW_LINEAR = Object.freeze([0.82, 0.86, 0.90]);
const RING_SIDES = 6;
const SKIRT_DEPTH_METERS = 1.8;

function hashUnit(seed, salt) {
  let h = (Math.imul(seed | 0, 0x27d4eb2d) ^ Math.imul(salt | 0, 0x165667b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

function identitySeed(identity) {
  let h = 2166136261;
  for (let i = 0; i < identity.length; i += 1) {
    h ^= identity.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

function resolveRockColorAndSnow(tileId, groundY, biomeLooks, snowBand) {
  let r = BASE_ROCK_LINEAR[0];
  let g = BASE_ROCK_LINEAR[1];
  let b = BASE_ROCK_LINEAR[2];
  let biomeSnow = 0;

  if (biomeLooks?.rock && tileId >= 0 && tileId < 256) {
    const o = tileId * 4;
    const lr = biomeLooks.rock[o] || NEUTRAL_BIOME_LOOK[0];
    const lg = biomeLooks.rock[o + 1] || NEUTRAL_BIOME_LOOK[1];
    const lb = biomeLooks.rock[o + 2] || NEUTRAL_BIOME_LOOK[2];
    const lw = biomeLooks.rock[o + 3] || 0;
    r *= lr;
    g *= lg;
    b *= lb;
    biomeSnow = Math.min(1, Math.floor(lw / 4) / LOOK_SNOW_STEPS);
  }
  if (biomeLooks?.snow?.ground && tileId >= 0 && tileId < 256) {
    biomeSnow = Math.max(biomeSnow, biomeLooks.snow.ground[tileId] ?? 0);
  }

  let elevSnow = 0;
  if (snowBand && Number.isFinite(snowBand.snowLine)) {
    const fade = Math.max(1, snowBand.snowFade ?? 250);
    elevSnow = Math.max(0, Math.min(1, (groundY - snowBand.snowLine) / fade));
  }
  const snow = Math.max(biomeSnow, elevSnow);
  return { rgb: [r, g, b], snow };
}

function computeSmoothNormals(positions, indices) {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i] * 3;
    const ib = indices[i + 1] * 3;
    const ic = indices[i + 2] * 3;
    const ux = positions[ib] - positions[ia];
    const uy = positions[ib + 1] - positions[ia + 1];
    const uz = positions[ib + 2] - positions[ia + 2];
    const vx = positions[ic] - positions[ia];
    const vy = positions[ic + 1] - positions[ia + 1];
    const vz = positions[ic + 2] - positions[ia + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    normals[ia] += nx; normals[ia + 1] += ny; normals[ia + 2] += nz;
    normals[ib] += nx; normals[ib + 1] += ny; normals[ib + 2] += nz;
    normals[ic] += nx; normals[ic + 1] += ny; normals[ic + 2] += nz;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= len;
    normals[i + 1] /= len;
    normals[i + 2] /= len;
  }
  return normals;
}

function computeBounds(positions) {
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let maxRadiusSq = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const dx = positions[i] - cx, dy = positions[i + 1] - cy, dz = positions[i + 2] - cz;
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq > maxRadiusSq) maxRadiusSq = dSq;
  }
  return {
    sphere: { center: [cx, cy, cz], radius: Math.sqrt(maxRadiusSq) },
    aabb: { minX, maxX, minY, maxY, minZ, maxZ },
    extent: Math.hypot(maxX - minX, maxY - minY, maxZ - minZ),
  };
}

/** Resolves once the simplifier that `rockClusterHlodSteps` runs synchronously is loaded. */
export const rockClusterHlodReady = MeshoptSimplifier.ready;

/**
 * Build and simplify a `2x2` cell (`256 m`) rock outcrop HLOD cluster.
 * Returns `null` when the cell contains no qualifying landmark rock formations.
 */
export async function buildRockClusterHlod(options) {
  await rockClusterHlodReady;
  return drainSteps(rockClusterHlodSteps(options));
}

/** The build as steps: yields after each terrain sample. Await `rockClusterHlodReady` first. */
export function* rockClusterHlodSteps({
  bx,
  bz,
  clusterMeters = 256,
  formationConfig = DEFAULT_ROCK_FORMATIONS,
  minStoneScale = 3.6,
  maxTriangles = 600,
  seaLevel = -1.5,
  sampleHeight,
  sampleTileId,
  biomeLooks = null,
  snowBand = null,
}) {
  if (!formationConfig?.enabled || typeof sampleHeight !== 'function') return null;

  const minX = bx * clusterMeters;
  const maxX = (bx + 1) * clusterMeters;
  // Canonical world Z is inverted relative to partition cz (`worldZ = -cz * cellSize`)
  const maxZ = -bz * clusterMeters;
  const minZ = -(bz + 1) * clusterMeters;
  const origin = { x: (minX + maxX) * 0.5, z: (minZ + maxZ) * 0.5 };
  const clusterId = `hlod:geology:L1:${bx}:${bz}`;

  const shareAt = (x, z) => {
    const tileId = typeof sampleTileId === 'function' ? sampleTileId(x, z) : 0;
    if (biomeLooks?.formations && tileId >= 0 && tileId < 256) {
      return biomeLooks.formations[tileId] ?? 0;
    }
    return 0;
  };

  const reach = formationConfig.maxRadius + formationConfig.cellMeters;
  const gx0 = Math.floor((minX - reach) / formationConfig.cellMeters);
  const gx1 = Math.ceil((maxX + reach) / formationConfig.cellMeters);
  const gz0 = Math.floor((minZ - reach) / formationConfig.cellMeters);
  const gz1 = Math.ceil((maxZ + reach) / formationConfig.cellMeters);

  const selectedStones = [];
  for (let gz = gz0; gz <= gz1; gz += 1) {
    for (let gx = gx0; gx <= gx1; gx += 1) {
      const formation = formationStones(gx, gz, formationConfig, shareAt);
      if (!formation) continue;
      for (const stone of formation.stones) {
        if (stone.scale < minStoneScale) continue;
        if (stone.x < minX || stone.x >= maxX || stone.z < minZ || stone.z >= maxZ) continue;
        const groundY = sampleHeight(stone.x, stone.z);
        yield;
        if (!Number.isFinite(groundY) || groundY < seaLevel + formationConfig.minimumAboveSea) continue;
        const tileId = typeof sampleTileId === 'function' ? sampleTileId(stone.x, stone.z) : 0;
        selectedStones.push({ ...stone, groundY, tileId });
      }
    }
  }

  if (selectedStones.length === 0) return null;

  // Keep highest-scale landmark stones first if a cell is extraordinarily dense
  if (selectedStones.length > 64) {
    selectedStones.sort((a, b) => b.scale - a.scale || a.identity.localeCompare(b.identity));
    selectedStones.length = 64;
  }

  // 19 vertices & 24 triangles per stone before meshoptimizer simplification:
  // ring0 (skirt at -SKIRT_DEPTH), ring1 (waist), ring2 (shoulder), + apex (19 verts -> 30 tris)
  const vertsPerStone = RING_SIDES * 3 + 1;
  const trisPerStone = RING_SIDES * 5;
  const rawPositions = new Float32Array(selectedStones.length * vertsPerStone * 3);
  const rawColors = new Float32Array(selectedStones.length * vertsPerStone * 3);
  const rawIndices = new Uint32Array(selectedStones.length * trisPerStone * 3);

  let vOffset = 0;
  let iOffset = 0;

  for (const stone of selectedStones) {
    const seed = identitySeed(stone.identity);
    const { rgb, snow } = resolveRockColorAndSnow(stone.tileId, stone.groundY, biomeLooks, snowBand);
    const yaw = stone.rotation * Math.PI * 2;
    const heightScale = stone.scale * (0.72 + 0.42 * stone.roll);
    const radiusScale = stone.scale * (0.85 + 0.30 * hashUnit(seed, 1));
    const lxCenter = stone.x - origin.x;
    const lzCenter = stone.z - origin.z;
    const baseVert = vOffset;

    const ringDefs = [
      { y: stone.groundY - SKIRT_DEPTH_METERS, rFactor: 1.16, shade: 0.72, snowMix: 0 },
      { y: stone.groundY + heightScale * 0.42, rFactor: 1.0, shade: 0.94, snowMix: snow * 0.25 },
      { y: stone.groundY + heightScale * 0.84, rFactor: 0.62, shade: 1.04, snowMix: snow * 0.78 },
    ];

    for (let ri = 0; ri < ringDefs.length; ri += 1) {
      const rd = ringDefs[ri];
      for (let s = 0; s < RING_SIDES; s += 1) {
        const ang = yaw + (s / RING_SIDES) * Math.PI * 2 + (hashUnit(seed, 10 + ri * 8 + s) - 0.5) * 0.28;
        const jitter = 0.78 + 0.44 * hashUnit(seed, 40 + ri * 8 + s);
        const r = radiusScale * rd.rFactor * jitter;
        const pIdx = vOffset * 3;
        rawPositions[pIdx] = lxCenter + Math.cos(ang) * r;
        rawPositions[pIdx + 1] = rd.y + (ri > 0 ? (hashUnit(seed, 70 + ri * 8 + s) - 0.5) * heightScale * 0.12 : 0);
        rawPositions[pIdx + 2] = lzCenter + Math.sin(ang) * r;

        const cr = rgb[0] * rd.shade * (1 - rd.snowMix) + SNOW_LINEAR[0] * rd.snowMix;
        const cg = rgb[1] * rd.shade * (1 - rd.snowMix) + SNOW_LINEAR[1] * rd.snowMix;
        const cb = rgb[2] * rd.shade * (1 - rd.snowMix) + SNOW_LINEAR[2] * rd.snowMix;
        rawColors[pIdx] = cr;
        rawColors[pIdx + 1] = cg;
        rawColors[pIdx + 2] = cb;
        vOffset += 1;
      }
    }

    // Apex vertex
    const apexIdx = vOffset * 3;
    rawPositions[apexIdx] = lxCenter + (hashUnit(seed, 97) - 0.5) * radiusScale * 0.25;
    rawPositions[apexIdx + 1] = stone.groundY + heightScale;
    rawPositions[apexIdx + 2] = lzCenter + (hashUnit(seed, 98) - 0.5) * radiusScale * 0.25;
    const apexSnow = snow * 0.92;
    rawColors[apexIdx] = rgb[0] * 1.1 * (1 - apexSnow) + SNOW_LINEAR[0] * apexSnow;
    rawColors[apexIdx + 1] = rgb[1] * 1.1 * (1 - apexSnow) + SNOW_LINEAR[1] * apexSnow;
    rawColors[apexIdx + 2] = rgb[2] * 1.1 * (1 - apexSnow) + SNOW_LINEAR[2] * apexSnow;
    const apexVert = vOffset++;

    // Stitch ring0 -> ring1 -> ring2 and ring2 -> apex (CCW outward winding)
    for (let ri = 0; ri < 2; ri += 1) {
      const rA = baseVert + ri * RING_SIDES;
      const rB = baseVert + (ri + 1) * RING_SIDES;
      for (let s = 0; s < RING_SIDES; s += 1) {
        const sNext = (s + 1) % RING_SIDES;
        const a0 = rA + s, a1 = rA + sNext;
        const b0 = rB + s, b1 = rB + sNext;
        rawIndices[iOffset++] = a0; rawIndices[iOffset++] = b0; rawIndices[iOffset++] = a1;
        rawIndices[iOffset++] = a1; rawIndices[iOffset++] = b0; rawIndices[iOffset++] = b1;
      }
    }
    const rTop = baseVert + 2 * RING_SIDES;
    for (let s = 0; s < RING_SIDES; s += 1) {
      const sNext = (s + 1) % RING_SIDES;
      rawIndices[iOffset++] = rTop + s;
      rawIndices[iOffset++] = apexVert;
      rawIndices[iOffset++] = rTop + sNext;
    }
  }

  const targetIndexCount = Math.min(rawIndices.length, Math.max(36, Math.floor(maxTriangles) * 3));
  let finalIndices = rawIndices;
  let relativeError = 0;

  if (rawIndices.length > targetIndexCount) {
    const [simplified, err] = MeshoptSimplifier.simplify(
      rawIndices,
      rawPositions,
      3,
      targetIndexCount,
      0.08,
      ['Permissive'],
    );
    if (simplified.length >= 3 && simplified.length < rawIndices.length) {
      finalIndices = simplified;
      relativeError = Number.isFinite(err) ? err : 0.02;
    }
  }

  // Compact unreferenced vertices after simplification so zero dead vertices upload to GPU or DDC!
  const remap = new Int32Array(vOffset).fill(-1);
  let compactVerts = 0;
  for (let i = 0; i < finalIndices.length; i += 1) {
    const oldV = finalIndices[i];
    if (remap[oldV] === -1) remap[oldV] = compactVerts++;
  }

  const positions = new Float32Array(compactVerts * 3);
  const colors = new Float32Array(compactVerts * 3);
  for (let oldV = 0; oldV < vOffset; oldV += 1) {
    const newV = remap[oldV];
    if (newV === -1) continue;
    positions[newV * 3] = rawPositions[oldV * 3];
    positions[newV * 3 + 1] = rawPositions[oldV * 3 + 1];
    positions[newV * 3 + 2] = rawPositions[oldV * 3 + 2];
    colors[newV * 3] = rawColors[oldV * 3];
    colors[newV * 3 + 1] = rawColors[oldV * 3 + 1];
    colors[newV * 3 + 2] = rawColors[oldV * 3 + 2];
  }

  const IndexCtor = compactVerts <= 65535 ? Uint16Array : Uint32Array;
  const indices = new IndexCtor(finalIndices.length);
  for (let i = 0; i < finalIndices.length; i += 1) {
    indices[i] = remap[finalIndices[i]];
  }

  const normals = computeSmoothNormals(positions, indices);
  const bounds = computeBounds(positions);
  const geometricError = Math.round(
    Math.max(1.25, relativeError * bounds.extent + 0.95) * 1000,
  ) / 1000;

  return {
    kind: 'geology',
    clusterId,
    origin,
    positions,
    normals,
    colors,
    indices,
    sphere: bounds.sphere,
    aabb: bounds.aabb,
    geometricError,
  };
}
