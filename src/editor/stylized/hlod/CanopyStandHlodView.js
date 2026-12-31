import { canopyRanges, reduceCanopy, standMean } from './CanopyDetail.js';
import { canopyBody } from '../forest/canopyFillPalette.js';
import { clusterOverrides, watchClusterEdits } from './ClusterEdits.js';
import { bakeProxyVertices, proxyMaterial } from './BakedProxyMaterial.js';
import { clusterPublished } from './ProxyCoverage.js';
import { buildOnPreparedHeights } from './ClusterHeights.js';
import * as THREE from 'three/webgpu';
import { mx_noise_float, normalWorld, normalize, positionWorld, smoothstep, vertexColor } from 'three/tsl';
import { disposeRenderableObject } from '../../../render/disposeRenderableObject.js';
import { stagedDrawPublication, WAIT_FOR_DRAW_PREPARATION } from '../../../render/preparation/StagedDrawPublication.js';
import { DRAW_PRIORITY } from '../../../render/preparation/DrawPreparationPriority.js';
import {
  projectedScreenErrorPixelsAt,
  wantsHlodProxyByScreenError,
} from '../lod/projectedLod.js';
import { aggregateCanopyClusters } from '../lod/canopyCluster.js';
import { buildingShadeEmission } from '../forest/foliageLight.js';
import { PerfCounters } from '../../performance/qa/PerfCounters.js';
import { HlodClusterCodec } from '../../../cache/HlodClusterCodec.js';
import { createHlodClusterCacheKey } from '../../../cache/HlodClusterRecipe.js';
import { drainSteps, SlicedHlodBuilds } from './SlicedHlodBuilds.js';

/**
 * Beyond-Impostor Forest Canopy Stand HLOD (`Phase 5`, `640 m – 3,000 m`).
 *
 * Aggregates `4x4` WorldCells (`512 m`) of connected forest canopy lobes via
 * `aggregateCanopyClusters` (`canopyCluster.js`), caches compact lobe tables in
 * `drusniel.hlod-cluster`, and renders ONE merged opaque sculpted canopy-dome mesh
 * per `512 m` stand:
 *  - ZERO `alphaTest` cutout -> strictly `1` opaque screen layer (zero alpha overdraw!).
 *  - Exact canonical Azgaar biome look colors (`0–12` and `32–254`) + `groveSeed`
 *    tonal variation + canopy snow caps.
 *  - Clean handoff at `impostorRadius` (`640 m`) via `HlodProxyCoordinator` and
 *    ridge occlusion via `HlodHorizonCuller`.
 */

export const CANOPY_LOBE_STRIDE = 12; // [lx, y, lz, width, height, depth, seed, groveSeed, r, g, b, snow]

// Canonical Azgaar forest biome IDs (5..9, 12) default linear foliage fallback when unlisted in `biomeLooks.canopy`
const CANOPY_SIDES = 7;
const DEFAULT_FOREST_BIOMES = new Set([5, 6, 7, 8, 9, 12]);
const SNOW_CAP_LINEAR = Object.freeze([0.84, 0.88, 0.92]);
const WORLD_SPHERE_SCRATCH = { x: 0, y: 0, z: 0 };
const WORLD_AABB_SCRATCH = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };

/** Stand colours and snow are baked into the cached vertices. */
export function canopyStandAppearance(biomeLooks, snowBand) {
  return {
    canopy: biomeLooks?.canopy ?? null,
    ramps: biomeLooks?.vegetationRamp ?? null,
    arid: biomeLooks?.arid ?? null,
    snow: biomeLooks?.snow?.canopy ?? null,
    snowLine: Number.isFinite(snowBand?.snowLine) ? snowBand.snowLine : null,
    snowFade: snowBand?.snowFade ?? null,
  };
}

/** Freeze the placement arrays before asynchronous cache reads and sliced generation. */
export function snapshotStandPlacements(store, rx, rz, cells) {
  if (!store?.peek) return null;
  const x = rx * cells, z = rz * cells;
  let rows = null;
  for (let dz = 0; dz < cells; dz++) for (let dx = 0; dx < cells; dx++) {
    const placements = store.peek(x + dx, z + dz);
    if (placements == null) continue;
    rows ??= new Array(cells * cells);
    rows[dz * cells + dx] = placements;
  }
  return rows ? (cx, cz) => rows[(cz - z) * cells + cx - x] ?? null : null;
}

function hash2d(x, z, salt = 0) {
  let h = (Math.imul(x | 0, 73856093) ^ Math.imul(z | 0, 19349663) ^ Math.imul(salt | 0, 83492791)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

function biomeForestDensity(tileId, biomeLooks) {
  // Respect canonical Azgaar biome IDs 0-12 and custom regional biome IDs 32-254.
  if (tileId === 7 || tileId === 5) return 0.92; // Tropical / Temperate rainforest
  if (tileId === 6 || tileId === 8) return 0.78; // Seasonal / Deciduous forest
  if (tileId === 9) return 0.68; // Taiga / Boreal forest
  if (tileId === 12) return 0.55; // Wetland / Swamp forest
  if (tileId === 3 || tileId === 4) return 0.14; // Savanna / Grassland scattered groves
  if (tileId >= 32 && tileId <= 254 && (biomeLooks?.canopy?.[tileId] || biomeLooks?.vegetationRamp?.[tileId])) {
    const isArid = biomeLooks?.arid?.sand?.includes(tileId) || biomeLooks?.arid?.mineral?.includes(tileId);
    return isArid ? 0 : 0.58;
  }
  return DEFAULT_FOREST_BIOMES.has(tileId) ? 0.7 : 0;
}

function resolveCanopyColorAndSnow(tileId, groundY, groveSeed, biomeLooks, snowBand, colors) {
  const base = colors[tileId] ??= new THREE.Color(canopyBody(biomeLooks, tileId) ?? '#3b5d33').toArray();
  const variation = 0.86 + groveSeed * 0.28;
  const rgb = [base[0] * variation, base[1] * variation, base[2] * (0.9 + groveSeed * 0.2)];

  let snow = biomeLooks?.snow?.canopy?.[tileId] ?? 0;
  if (snowBand && Number.isFinite(snowBand.snowLine)) {
    const fade = Math.max(1, snowBand.snowFade ?? 250);
    const elevSnow = Math.max(0, Math.min(1, (groundY - snowBand.snowLine) / fade));
    snow = Math.max(snow, elevSnow * 0.85);
  }
  return { rgb, snow };
}

/**
 * Worker-safe builder for a `4x4` cell (`512 m`) canopy stand lobe table (`kind: 'canopy'`).
 */
export function buildCanopyStandCluster(options) {
  return drainSteps(canopyStandClusterSteps(options));
}

/** The build as steps: yields after each terrain sample. */
export function* canopyStandClusterSteps({
  rx,
  rz,
  clusterCells = 4,
  cellSizeMeters = 128,
  seaLevel = -1.5,
  sampleStepMeters = 28,
  sampleHeight,
  sampleTileId,
  biomeLooks = null,
  snowBand = null,
  getCachedChunkPlacements = null,
  distant = null,
  regions = null,
}) {
  if (typeof sampleHeight !== 'function') return null;
  const clusterMeters = clusterCells * cellSizeMeters;
  const minX = rx * clusterMeters;
  const maxX = (rx + 1) * clusterMeters;
  const maxZ = -rz * clusterMeters;
  const minZ = -(rz + 1) * clusterMeters;
  const origin = { x: (minX + maxX) * 0.5, z: (minZ + maxZ) * 0.5 };
  const clusterId = `hlod:canopy:L2:${rx}:${rz}`;

  const colors = [];
  const allLobes = [];
  const scratch = regions ? new Float32Array(4) : null;
  const summarize = distant ? members => standMean(members, tree => resolveCanopyColorAndSnow(
    tree.tileId ?? sampleTileId?.(tree.x, tree.z) ?? 6, tree.height, tree.groveSeed ?? 0,
    biomeLooks, snowBand, colors,
  )) : null;
  const startCx = rx * clusterCells;
  const startCz = rz * clusterCells;

  for (let dz = 0; dz < clusterCells; dz += 1) {
    for (let dx = 0; dx < clusterCells; dx += 1) {
      const cx = startCx + dx;
      const cz = startCz + dz;
      let placements = getCachedChunkPlacements?.(cx, cz) ?? null;

      if (!placements) {
        // Synthesize deterministic macro stand samples across this 128 m cell
        const cMinX = cx * cellSizeMeters;
        const cMaxZ = -cz * cellSizeMeters;
        const cMinZ = -(cz + 1) * cellSizeMeters;
        const synth = [];
        let idx = 0;
        for (let wz = cMinZ + sampleStepMeters * 0.5; wz < cMaxZ; wz += sampleStepMeters) {
          for (let wx = cMinX + sampleStepMeters * 0.5; wx < cMinX + cellSizeMeters; wx += sampleStepMeters) {
            const tileId = typeof sampleTileId === 'function' ? sampleTileId(wx, wz) : 0;
            const density = biomeForestDensity(tileId, biomeLooks);
            if (!(density > 0)) continue;
            const hRand = hash2d(Math.round(wx), Math.round(wz), 1);
            // Clumped macro patch field so groves and clearings match natural forest patches
            const patchNoise = hash2d(Math.floor(wx / 96), Math.floor(wz / 96), 7);
            if (hRand > density * (0.55 + 0.65 * patchNoise)) continue;
            const jx = wx + (hash2d(Math.round(wx), Math.round(wz), 2) - 0.5) * sampleStepMeters * 0.7;
            const jz = wz + (hash2d(Math.round(wx), Math.round(wz), 3) - 0.5) * sampleStepMeters * 0.7;
            const groundY = sampleHeight(jx, jz);
            yield;
            if (!Number.isFinite(groundY) || groundY < seaLevel + 0.8) continue;
            const patchKey = `p:${Math.floor(jx / 96)}:${Math.floor(jz / 96)}:${tileId}`;
            const groveSeed = hash2d(Math.floor(jx / 96), Math.floor(jz / 96), 19);
            synth.push({
              stableId: `s:${cx}:${cz}:${idx++}`,
              patchId: patchKey,
              x: jx,
              z: jz,
              height: groundY,
              scale: 0.85 + 0.45 * hash2d(Math.round(wx), Math.round(wz), 5),
              crownScale: 1.05,
              spacingRadius: sampleStepMeters * 0.68,
              tileId,
              groveSeed,
            });
          }
        }
        placements = synth;
      }

      if (!placements || placements.length < 3) continue;
      const lobes = aggregateCanopyClusters({
        chunkX: cx,
        chunkZ: cz,
        placements,
        minimumWidth: 20,
        minimumHeight: 11,
        connectionGap: sampleStepMeters * 0.55,
        maximumLobesPerComponent: 3,
        summarize,
      });
      for (const lobe of lobes) {
        const { rgb, snow } = lobe.mean ?? resolveCanopyColorAndSnow(
          sampleTileId?.(lobe.x, lobe.z) ?? 6, lobe.y, lobe.groveSeed ?? lobe.seed, biomeLooks, snowBand, colors);
        if (lobe.mean) {
          const shade = 1 - distant.densityShade * (1 - lobe.mean.density);
          const warmth = regions?.sample(lobe.x, lobe.z, scratch)[3] ?? 0;
          rgb[0] *= shade * (1 + warmth);
          rgb[1] *= shade;
          rgb[2] *= shade * (1 - warmth);
        }
        allLobes.push({ lobe, rgb, snow });
      }
    }
  }

  if (allLobes.length === 0) return null;

  const lobeData = new Float32Array(allLobes.length * CANOPY_LOBE_STRIDE);
  let minBoxX = Infinity, maxBoxX = -Infinity;
  let minBoxY = Infinity, maxBoxY = -Infinity;
  let minBoxZ = Infinity, maxBoxZ = -Infinity;

  for (let i = 0; i < allLobes.length; i += 1) {
    const { lobe, rgb, snow } = allLobes[i];
    const lx = lobe.x - origin.x;
    const lz = lobe.z - origin.z;
    const o = i * CANOPY_LOBE_STRIDE;
    lobeData[o] = lx;
    lobeData[o + 1] = lobe.y;
    lobeData[o + 2] = lz;
    lobeData[o + 3] = lobe.width;
    lobeData[o + 4] = lobe.height;
    lobeData[o + 5] = lobe.depth;
    lobeData[o + 6] = lobe.seed;
    lobeData[o + 7] = lobe.groveSeed ?? 0;
    lobeData[o + 8] = rgb[0];
    lobeData[o + 9] = rgb[1];
    lobeData[o + 10] = rgb[2];
    lobeData[o + 11] = snow;

    const hw = lobe.width * 0.5, hd = lobe.depth * 0.5;
    if (lx - hw < minBoxX) minBoxX = lx - hw;
    if (lx + hw > maxBoxX) maxBoxX = lx + hw;
    if (lobe.y - 1.2 < minBoxY) minBoxY = lobe.y - 1.2;
    if (lobe.y + lobe.height > maxBoxY) maxBoxY = lobe.y + lobe.height;
    if (lz - hd < minBoxZ) minBoxZ = lz - hd;
    if (lz + hd > maxBoxZ) maxBoxZ = lz + hd;
  }

  const cx = (minBoxX + maxBoxX) * 0.5;
  const cy = (minBoxY + maxBoxY) * 0.5;
  const cz = (minBoxZ + maxBoxZ) * 0.5;
  const radius = Math.hypot(maxBoxX - cx, maxBoxY - cy, maxBoxZ - cz);

  return {
    kind: 'canopy',
    clusterId,
    origin,
    lobeStride: CANOPY_LOBE_STRIDE,
    lobeCount: allLobes.length,
    lobeData,
    sphere: { center: [cx, cy, cz], radius },
    aabb: {
      minX: minBoxX, maxX: maxBoxX,
      minY: minBoxY, maxY: maxBoxY,
      minZ: minBoxZ, maxZ: maxBoxZ,
    },
    geometricError: 2.8,
  };
}

/**
 * Expand a compact `lobeData` table into ONE single opaque sculpted canopy-dome mesh
 * (`1` draw call per `512 m` forest region, `0` alpha-test cutout!).
 */
export function buildOpaqueCanopyStandGeometry(payload) {
  const { lobeData, lobeStride = CANOPY_LOBE_STRIDE } = payload;
  const lobeCount = lobeData.length / lobeStride;
  const sides = CANOPY_SIDES;
  // 15 vertices (skirt ring + belly ring + crown apex) & 21 triangles per canopy lobe
  const vertsPerLobe = sides * 2 + 1;
  const trisPerLobe = sides * 3;

  const positions = new Float32Array(lobeCount * vertsPerLobe * 3);
  const normals = new Float32Array(lobeCount * vertsPerLobe * 3);
  const colors = new Float32Array(lobeCount * vertsPerLobe * 3);
  const IndexCtor = lobeCount * vertsPerLobe <= 65535 ? Uint16Array : Uint32Array;
  const indices = new IndexCtor(lobeCount * trisPerLobe * 3);

  let vCursor = 0;
  let iCursor = 0;

  for (let i = 0; i < lobeCount; i += 1) {
    const o = i * lobeStride;
    const lx = lobeData[o];
    const y = lobeData[o + 1];
    const lz = lobeData[o + 2];
    const rx = lobeData[o + 3] * 0.5;
    const h = lobeData[o + 4];
    const rz = lobeData[o + 5] * 0.5;
    const seed = lobeData[o + 6];
    const cr = lobeData[o + 8];
    const cg = lobeData[o + 9];
    const cb = lobeData[o + 10];
    const snow = lobeData[o + 11];
    const yaw = seed * Math.PI * 2;
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const baseVert = vCursor;

    const writeVert = (px, py, pz, nx, ny, nz, shade, snowWeight) => {
      const p3 = vCursor * 3;
      positions[p3] = px; positions[p3 + 1] = py; positions[p3 + 2] = pz;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      normals[p3] = nx / nLen; normals[p3 + 1] = ny / nLen; normals[p3 + 2] = nz / nLen;
      colors[p3] = cr * shade * (1 - snowWeight) + SNOW_CAP_LINEAR[0] * snowWeight;
      colors[p3 + 1] = cg * shade * (1 - snowWeight) + SNOW_CAP_LINEAR[1] * snowWeight;
      colors[p3 + 2] = cb * shade * (1 - snowWeight) + SNOW_CAP_LINEAR[2] * snowWeight;
      vCursor += 1;
    };

    // Skirt ring (sunk -1.2 m into ground so hillsides never leak sky beneath canopy stands)
    for (let s = 0; s < sides; s += 1) {
      const a = (s / sides) * Math.PI * 2;
      const wobble = 0.88 + 0.24 * Math.sin(a * 3 + seed * 17);
      const ex = Math.cos(a) * rx * 0.92 * wobble;
      const ez = Math.sin(a) * rz * 0.92 * wobble;
      const wx = lx + cosY * ex - sinY * ez;
      const wz = lz + sinY * ex + cosY * ez;
      writeVert(wx, y - 1.2, wz, wx - lx, -0.15 * h, wz - lz, 0.58, 0);
    }

    // Belly crown ring
    for (let s = 0; s < sides; s += 1) {
      const a = (s / sides) * Math.PI * 2;
      const wobble = 0.86 + 0.28 * Math.cos(a * 2 + seed * 23);
      const ex = Math.cos(a) * rx * wobble;
      const ez = Math.sin(a) * rz * wobble;
      const wx = lx + cosY * ex - sinY * ez;
      const wz = lz + sinY * ex + cosY * ez;
      writeVert(wx, y + h * 0.58, wz, wx - lx, 0.55 * Math.max(rx, rz), wz - lz, 0.96, snow * 0.45);
    }

    // Crown apex
    const apexVert = vCursor;
    writeVert(lx, y + h, lz, 0, 1, 0, 1.12, snow * 0.88);

    const r0 = baseVert;
    const r1 = baseVert + sides;
    for (let s = 0; s < sides; s += 1) {
      const sn = (s + 1) % sides;
      indices[iCursor++] = r0 + s; indices[iCursor++] = r1 + s; indices[iCursor++] = r0 + sn;
      indices[iCursor++] = r0 + sn; indices[iCursor++] = r1 + s; indices[iCursor++] = r1 + sn;
      indices[iCursor++] = r1 + s; indices[iCursor++] = apexVert; indices[iCursor++] = r1 + sn;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.boundingSphere = new THREE.Sphere(
    new THREE.Vector3().fromArray(payload.sphere.center),
    payload.sphere.radius,
  );
  return geometry;
}

function createOpaqueCanopyMaterial() {
  // Strictly opaque (`transparent: false`, NO `alphaTest`!) -> 1 overdraw layer!
  const mat = new THREE.MeshStandardNodeMaterial({
    vertexColors: true,
    roughness: 0.89,
    metalness: 0.0,
    flatShading: false,
  });
  const p = positionWorld;
  const n = normalize(normalWorld);
  const crownClump = mx_noise_float(p.mul(0.055)).mul(0.18)
    .add(mx_noise_float(p.mul(0.22)).mul(0.09))
    .add(0.90);
  const sunLift = smoothstep(-0.2, 0.9, n.y).mul(0.22).add(0.84);
  const base = vertexColor().rgb.mul(crownClump).mul(sunLift);
  mat.colorNode = base;
  mat.emissiveNode = buildingShadeEmission(base, { fill: 0.85, bounce: 0.95, ambient: false });
  mat.name = 'canopy-stand-hlod-opaque';
  return mat;
}

export class CanopyStandHlodView {
  constructor({
    terrainView,
    stylizedConfig,
    stylizedSurface = null,
    derivedCache = null,
    hlodConfig = null,
    hlodCoordinator = null,
    horizonCuller = null,
  }) {
    this.terrainView = terrainView;
    this.floatingOrigin = terrainView.floatingOrigin;
    this.stylizedConfig = stylizedConfig;
    const living = stylizedConfig?.trees?.forestFloor?.living;
    this.distant = living?.enabled && living.distant?.enabled ? living.distant : null;
    this.regions = this.distant ? stylizedSurface?.forestRegions : null;
    this.stylizedSurface = stylizedSurface;
    this.derivedCache = derivedCache ?? terrainView.worldStore?.derivedCache ?? null;
    this.hlodCoordinator = hlodCoordinator;
    this.options = hlodConfig?.options;
    this.horizonCuller = horizonCuller;

    const cfg = hlodConfig?.canopy ?? {};
    this.enabled = hlodConfig?.enabled !== false
      && cfg.enabled !== false
      && stylizedConfig?.trees?.enabled !== false;
    this.cellSizeMeters = terrainView.chunkWorldSize ?? 128;
    this.clusterCells = Math.max(1, cfg.clusterCells ?? 4);
    this.clusterMeters = this.clusterCells * this.cellSizeMeters;
    this.maxScreenErrorPixels = cfg.maxScreenErrorPixels ?? 8.0;
    this.minRadiusMeters = cfg.minRadiusMeters ?? 640;
    this.maxRadiusMeters = cfg.maxRadiusMeters ?? 3000;
    this.hysteresisRatio = hlodConfig?.hysteresisRatio ?? 0.15;
    this.evalIntervalMs = 1000 / Math.max(1, hlodConfig?.evaluationHz ?? 20);

    const impostorRings = stylizedConfig?.lod?.tree?.impostorRadius ?? stylizedConfig?.trees?.lod?.impostorRadius ?? 5;
    this.impostorRadiusChunks = impostorRings;

    this.root = new THREE.Group();
    this.root.name = 'canopy-stand-hlods';
    terrainView.scene.add(this.root);
    this.material = this.options?.bakedMaterials ? proxyMaterial() : createOpaqueCanopyMaterial();

    this.clusters = new Map(); // "rx:rz" -> ClusterRecord
    this.buildQueue = [];
    this.buildingCount = 0;
    this.builds = new SlicedHlodBuilds();
    this.nextEvalAt = 0;
    this.epoch = 0;
    this.lastBaseRevision = terrainView.worldStore?.baseTerrainRevision ?? 0;
    this.lastForestEditsRef = terrainView.worldStore?.forestEdits ?? null;
    this.disposed = false;
    this.editMargin = 0;
    if (this.enabled) {
      this.unsubscribeEdits = watchClusterEdits(terrainView.worldStore, this.clusterMeters, this.editMargin, (x, z) => {
        const key = `${x}:${z}`;
        const cluster = this.clusters.get(key);
        if (!cluster) return;
        this.#disposeCluster(cluster);
        this.clusters.delete(key);
        this.nextEvalAt = 0;
      }, () => this.reset());
    }
  }

  reset() {
    this.epoch += 1;
    this.buildQueue.length = 0;
    for (const cluster of this.clusters.values()) this.#disposeCluster(cluster);
    this.clusters.clear();
    this.nextEvalAt = 0;
  }

  #disposeCluster(cluster) {
    this.builds.cancel(cluster.key);
    cluster.stageJob?.return?.();
    cluster.stageJob = null;
    if (cluster.mesh) {
      disposeRenderableObject(cluster.mesh, { drawPreparation: this.terrainView?.drawPreparation ?? null });
      cluster.mesh = null;
    }
    this.hlodCoordinator?.unregisterProxyNode(cluster.clusterId);
  }

  #isCoveredByTreeImpostorRing(rx, rz, focusChunk) {
    if (!focusChunk) return false;
    const startCx = rx * this.clusterCells;
    const startCz = rz * this.clusterCells;
    for (let dz = 0; dz < this.clusterCells; dz += 1) {
      for (let dx = 0; dx < this.clusterCells; dx += 1) {
        const cx = startCx + dx;
        const cz = startCz + dz;
        const dist = Math.max(Math.abs(cx - focusChunk.chunkX), Math.abs(cz - focusChunk.chunkZ));
        if (dist > this.impostorRadiusChunks) return false;
      }
    }
    return !this.options?.publishedHandoff
      || clusterPublished(this.stylizedSurface, true, rx, rz, this.clusterCells);
  }

  async #runBuild(cluster, epoch) {
    this.buildingCount += 1;
    try {
      const store = this.terrainView.worldStore;
      const tileSize = store?.tileSize ?? 2;
      const biomeLooks = this.stylizedConfig?.biomeLooks ?? null;
      const snowBand = this.terrainView.macroFarTerrain?.farConfig ?? null;
      const seaLevel = store?.generator?.seaLevel ?? -1.5;

      let cacheKey = null;
      this.regions?.sync(store);
      const edits = store?.forestEdits;
      const edited = edits?.felled?.length || edits?.planted?.length || edits?.patches?.length;
      const placements = snapshotStandPlacements(this.stylizedSurface?.treeView?.manifestStore,
        cluster.rx, cluster.rz, this.clusterCells);
      // A stand containing resident trees must never overwrite or consume a synthetic-only entry.
      if (!placements && !edited && this.derivedCache?.enabled && store?.generator) {
        try {
          cacheKey = await createHlodClusterCacheKey({
            kind: 'canopy',
            clusterId: cluster.clusterId,
            generatorMetadata: store.generator.toMetadata?.() ?? null,
            baseTerrain: store.baseTerrain ?? null,
            terrainOverrides: clusterOverrides(store, cluster.rx, cluster.rz, this.clusterMeters, this.editMargin),
            configInput: {
              clusterCells: this.clusterCells,
              cellSizeMeters: this.cellSizeMeters,
              seaLevel,
              appearance: canopyStandAppearance(biomeLooks, snowBand),
              ...(this.distant ? {
                standMeanVersion: 1, shade: this.distant.densityShade,
                regional: this.regions?.standKey(cluster.rx, cluster.rz, this.clusterMeters) ?? null,
              } : {}),
            },
          });
          if (this.disposed || this.epoch !== epoch || this.clusters.get(cluster.key) !== cluster) return;
          const cached = await this.derivedCache.get(cacheKey, HlodClusterCodec);
          if (this.disposed || this.epoch !== epoch || this.clusters.get(cluster.key) !== cluster) return;
          if (cached) {
            PerfCounters.inc('canopyStandHlodDdcHits');
            this.#beginStaging(cluster, cached, epoch);
            return;
          }
        } catch {
          cacheKey = null;
        }
      }

      const { value: payload, cpuMs: generateMs } = await buildOnPreparedHeights({
        builds: this.builds,
        key: cluster.key,
        steps: canopyStandClusterSteps,
        store,
        isCurrent: () => !this.disposed && this.epoch === epoch && this.clusters.get(cluster.key) === cluster,
        options: {
          rx: cluster.rx,
          rz: cluster.rz,
          clusterCells: this.clusterCells,
          cellSizeMeters: this.cellSizeMeters,
          seaLevel,
          sampleHeight: (x, z) => this.terrainView.getCanonicalHeight(x, z),
          sampleTileId: (x, z) => this.terrainView.tileMap?.get(Math.floor(x / tileSize), Math.floor(-z / tileSize)) ?? 0,
          biomeLooks,
          snowBand,
          getCachedChunkPlacements: placements,
          distant: this.distant,
          regions: this.regions,
        },
      });
      if (this.disposed || this.epoch !== epoch || this.clusters.get(cluster.key) !== cluster) return;

      if (!payload) {
        cluster.state = 'empty';
        return;
      }
      if (cacheKey && this.derivedCache?.enabled) {
        this.derivedCache.metrics?.recordGenerate(cacheKey.domain, generateMs);
        this.derivedCache.putAsync(cacheKey, payload, HlodClusterCodec, { generateMs });
      }
      this.#beginStaging(cluster, payload, epoch);
    } catch {
      if (this.epoch === epoch) cluster.state = 'empty';
    } finally {
      this.buildingCount = Math.max(0, this.buildingCount - 1);
    }
  }

  #beginStaging(cluster, payload, epoch) {
    cluster.payload = payload;
    cluster.state = 'staging';
    cluster.stageJob = this.#stageJob(cluster, payload, epoch);
  }

  *#stageJob(cluster, payload, epoch) {
    let geometry = null;
    let mesh = null;
    let published = false;
    try {
      geometry = buildOpaqueCanopyStandGeometry(payload);
      yield;
      if (this.options?.bakedMaterials) yield* bakeProxyVertices(geometry);
      if (this.distant) {
        const ranges = canopyRanges(geometry.index.array, geometry.attributes.position.array, CANOPY_SIDES);
        geometry.setIndex(new THREE.BufferAttribute(ranges.combined, 1));
        geometry.setDrawRange(0, ranges.full);
        cluster.detail = { full: ranges.full, coarse: ranges.coarse, error: ranges.error, reduced: false };
        yield;
      }
      mesh = new THREE.Mesh(geometry, this.material);
      mesh.name = cluster.clusterId;
      // Never cast per-tree shadows from 640 m - 3,000 m canopy stands; receive CSM & fog cleanly.
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      const origin = this.floatingOrigin.getState();
      mesh.position.set(payload.origin.x - origin.x, 0, payload.origin.z - origin.z);
      yield* stagedDrawPublication(this.root, [mesh], this.terrainView?.drawPreparation ?? null, { priority: DRAW_PRIORITY.SPECULATIVE });
      if (this.disposed || this.epoch !== epoch || this.clusters.get(cluster.key) !== cluster) return;
      cluster.mesh = mesh;
      cluster.state = 'ready';
      this.nextEvalAt = 0;
      this.root.add(mesh);
      published = true;
      this.hlodCoordinator?.registerProxyNode(cluster.clusterId, {
        children: [`canopy-impostors:${cluster.rx}:${cluster.rz}`],
        domain: 'canopy',
        proxyReady: true,
        wantedByLod: true,
      });
      PerfCounters.inc('canopyStandHlodsInstalled');
    } finally {
      if (!published) {
        if (mesh) disposeRenderableObject(mesh, { drawPreparation: this.terrainView?.drawPreparation ?? null });
        else geometry?.dispose();
      }
    }
  }

  advance(shouldYield = () => false) {
    if (!this.enabled || this.disposed) return;
    while (this.buildingCount < 2 && this.buildQueue.length > 0 && !shouldYield()) {
      const next = this.buildQueue.shift();
      if (next && next.state === 'queued' && this.clusters.get(next.key) === next) {
        next.state = 'building';
        this.#runBuild(next, this.epoch);
      }
    }
    if (!this.builds.advance(shouldYield)) return;
    for (const cluster of this.clusters.values()) {
      if (cluster.state !== 'staging' || !cluster.stageJob) continue;
      while (!shouldYield()) {
        const step = cluster.stageJob.next();
        if (step.done) {
          cluster.stageJob = null;
          break;
        }
        if (step.value === WAIT_FOR_DRAW_PREPARATION) return;
      }
      if (shouldYield()) return;
    }
  }

  update(canonicalFocus, timestamp, camera, viewportHeight, shouldYield = () => false, scale = 1) {
    if (!this.enabled || this.disposed || !camera || !(viewportHeight > 0)) {
      this.root.visible = false;
      return;
    }
    const store = this.terrainView.worldStore;
    const baseRev = store?.baseTerrainRevision ?? 0;
    const forestEdits = store?.forestEdits ?? null;
    const sites = this.regions ? store?.generator?.source?.settlements : undefined;
    if (baseRev !== this.lastBaseRevision || forestEdits !== this.lastForestEditsRef || sites !== this.lastSites) {
      this.lastSites = sites;
      this.lastBaseRevision = baseRev;
      this.lastForestEditsRef = forestEdits;
      this.reset();
    }
    this.root.visible = true;
    this.advance(shouldYield);
    if (this.terrainView.interiorCells?.budget?.deferProxySelection(timestamp)) return;

    const origin = this.floatingOrigin.getState();
    for (const cluster of this.clusters.values()) {
      if (cluster.mesh && cluster.payload) {
        cluster.mesh.position.set(cluster.payload.origin.x - origin.x, 0, cluster.payload.origin.z - origin.z);
      }
    }

    if (timestamp < this.nextEvalAt) return;
    this.nextEvalAt = timestamp + this.evalIntervalMs;

    const centerRx = Math.floor(canonicalFocus.x / this.clusterMeters);
    const centerRz = Math.floor(-canonicalFocus.z / this.clusterMeters);
    const ringRadius = Math.ceil(this.maxRadiusMeters / this.clusterMeters);

    for (const [key, cluster] of this.clusters) {
      const dist = Math.hypot(
        (cluster.rx + 0.5) * this.clusterMeters - canonicalFocus.x,
        -(cluster.rz + 0.5) * this.clusterMeters - canonicalFocus.z,
      );
      if (dist > this.maxRadiusMeters + this.clusterMeters) {
        this.#disposeCluster(cluster);
        this.clusters.delete(key);
      }
    }

    const focusChunk = this.terrainView.focusChunk;
    const newCandidates = [];
    for (let dz = -ringRadius; dz <= ringRadius; dz += 1) {
      for (let dx = -ringRadius; dx <= ringRadius; dx += 1) {
        const rx = centerRx + dx;
        const rz = centerRz + dz;
        const cx = (rx + 0.5) * this.clusterMeters;
        const cz = -(rz + 0.5) * this.clusterMeters;
        const dist = Math.hypot(cx - canonicalFocus.x, cz - canonicalFocus.z);
        if (dist > this.maxRadiusMeters || dist + this.clusterMeters * 0.75 < this.minRadiusMeters) continue;
        const key = `${rx}:${rz}`;
        if (this.clusters.has(key)) continue;
        if (this.#isCoveredByTreeImpostorRing(rx, rz, focusChunk)) continue;
        newCandidates.push({ rx, rz, key, dist });
      }
    }
    if (newCandidates.length > 0) {
      newCandidates.sort((a, b) => a.dist - b.dist);
      for (const cand of newCandidates) {
        const record = {
          key: cand.key,
          rx: cand.rx,
          rz: cand.rz,
          clusterId: `hlod:canopy:L2:${cand.rx}:${cand.rz}`,
          state: 'queued',
          payload: null,
          mesh: null,
          stageJob: null,
          wantsProxy: true,
        };
        this.clusters.set(cand.key, record);
        this.buildQueue.push(record);
      }
    }

    const cameraCanonical = {
      x: camera.position.x + origin.x,
      y: camera.position.y,
      z: camera.position.z + origin.z,
    };
    let coarseCount = 0;
    let visibleCount = 0;

    for (const cluster of this.clusters.values()) {
      if (cluster.state !== 'ready' || !cluster.mesh || !cluster.payload) continue;
      const impostorCovered = this.#isCoveredByTreeImpostorRing(cluster.rx, cluster.rz, focusChunk);
      const { sphere, aabb, geometricError, origin: cOrigin } = cluster.payload;
      const edgeDist = Math.max(0, Math.hypot(
        cOrigin.x + sphere.center[0] - canonicalFocus.x,
        cOrigin.z + sphere.center[2] - canonicalFocus.z,
      ) - sphere.radius);

      WORLD_SPHERE_SCRATCH.x = cOrigin.x + sphere.center[0] - origin.x;
      WORLD_SPHERE_SCRATCH.y = sphere.center[1];
      WORLD_SPHERE_SCRATCH.z = cOrigin.z + sphere.center[2] - origin.z;

      const pixelError = projectedScreenErrorPixelsAt(
        camera,
        WORLD_SPHERE_SCRATCH,
        sphere.radius,
        geometricError,
        viewportHeight,
      );
      if (cluster.detail) {
        const detail = cluster.detail;
        const reduced = reduceCanopy(pixelError * detail.error / geometricError, detail.reduced, this.distant);
        if (reduced !== detail.reduced) {
          cluster.mesh.geometry.setDrawRange(reduced ? detail.full : 0, reduced ? detail.coarse : detail.full);
          detail.reduced = reduced;
        }
      }
      const sseWants = wantsHlodProxyByScreenError({
        pixelError,
        maxScreenErrorPixels: this.maxScreenErrorPixels * scale,
        previousProxy: cluster.wantsProxy,
        hysteresisRatio: this.hysteresisRatio,
      });

      const wantsProxy = !impostorCovered && (this.options?.publishedHandoff || edgeDist >= this.minRadiusMeters * 0.85 || sseWants);
      cluster.wantsProxy = wantsProxy;

      let occluded = false;
      if (wantsProxy && this.horizonCuller) {
        WORLD_AABB_SCRATCH.minX = cOrigin.x + aabb.minX;
        WORLD_AABB_SCRATCH.maxX = cOrigin.x + aabb.maxX;
        WORLD_AABB_SCRATCH.minY = aabb.minY;
        WORLD_AABB_SCRATCH.maxY = aabb.maxY;
        WORLD_AABB_SCRATCH.minZ = cOrigin.z + aabb.minZ;
        WORLD_AABB_SCRATCH.maxZ = cOrigin.z + aabb.maxZ;
        occluded = this.horizonCuller.isBoxOccluded(cluster.clusterId, WORLD_AABB_SCRATCH, cameraCanonical);
      }

      if (this.hlodCoordinator) {
        const childId = `canopy-impostors:${cluster.rx}:${cluster.rz}`;
        if (impostorCovered) this.hlodCoordinator.onChildGpuReady(childId);
        else this.hlodCoordinator.onChildEvicting(childId);
        this.hlodCoordinator.setProxyWanted(cluster.clusterId, wantsProxy);
        this.hlodCoordinator.setProxyOccluded(cluster.clusterId, occluded);
      }

      cluster.mesh.visible = wantsProxy && !occluded;
      if (cluster.mesh.visible) {
        visibleCount += 1;
        if (cluster.detail?.reduced) coarseCount++;
      }
    }

    PerfCounters.set('canopyStandHlodsVisible', visibleCount);
    if (this.distant) PerfCounters.set('canopyStandHlodsCoarse', coarseCount);
  }

  dispose() {
    this.disposed = true;
    this.unsubscribeEdits?.();
    this.reset();
    this.material.dispose();
    this.root.removeFromParent();
  }
}
