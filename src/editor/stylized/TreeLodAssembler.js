import { distanceNormalsEnabled } from './forest/distanceNormals.js';
import * as THREE from 'three/webgpu';
import { completeIterator } from './ResumableIterator.js';
import { PerfCounters } from '../performance/qa/PerfCounters.js';
import {
  packImpostorWidth,
  treeColorVariation,
  treeLeanAngles,
  treeMorphology,
  treeProxyMorphology,
  treeRenderSeed,
} from './forest/TreeAppearance.js';
import { aggregateCanopyClusters } from './lod/canopyCluster.js';
import { InstancePoolGrowth } from './lod/InstancePoolGrowth.js';
import { iterateInstanceWrites, prepareLazyInstancedRenderers, writeInstances } from './lod/StylizedLodRuntime.js';
import { InstancePublicationPlan } from './lod/InstancePublicationPlan.js';

const UNTINTED = Object.freeze([1, 1, 1]);

function createInstances(count) {
  return Array.from({ length: count }, () => []);
}

const scratchPosition = new THREE.Vector3();
const scratchQuaternion = new THREE.Quaternion();
const scratchScale = new THREE.Vector3();
const scratchEuler = new THREE.Euler();
const treeMatrixCache = new WeakMap();
const understoryMatrixCache = new WeakMap();
const clusterMatrixCache = new WeakMap();

function createMatrix({
  x,
  y,
  z,
  rotationX = 0,
  rotationY = 0,
  rotationZ = 0,
  rotationOrder = 'XYZ',
  scaleX = 1,
  scaleY = scaleX,
  scaleZ = scaleX,
}) {
  return new THREE.Matrix4().compose(
    scratchPosition.set(x, y, z),
    scratchQuaternion.setFromEuler(scratchEuler.set(rotationX, rotationY, rotationZ, rotationOrder)),
    scratchScale.set(scaleX, scaleY, scaleZ),
  );
}

function treeMatrix(placement) {
  const cached = treeMatrixCache.get(placement);
  if (cached) return cached;
  const heightScale = placement.heightScale ?? placement.scale;
  const lean = treeLeanAngles(placement);
  const matrix = createMatrix({
    x: placement.x,
    y: placement.height + (placement.rootFit?.sink ?? 0),
    z: placement.z,
    rotationX: lean.rotationX,
    rotationY: placement.crownYaw ?? placement.rotationY,
    rotationZ: lean.rotationZ,
    // Apply yaw first so a world-space gap still draws the leader toward it.
    rotationOrder: placement.competitionLean ? 'ZXY' : 'XYZ',
    scaleX: heightScale,
    scaleY: heightScale,
    scaleZ: heightScale,
  });
  treeMatrixCache.set(placement, matrix);
  return matrix;
}

function understoryMatrix(placement) {
  const cached = understoryMatrixCache.get(placement);
  if (cached) return cached;
  const matrix = createMatrix({
    x: placement.x,
    y: placement.height,
    z: placement.z,
    rotationY: placement.rotationY,
    scaleX: 0.8 + placement.scale * 0.2,
  });
  understoryMatrixCache.set(placement, matrix);
  return matrix;
}

function clusterMatrix(cluster) {
  const cached = clusterMatrixCache.get(cluster);
  if (cached) return cached;
  const matrix = createMatrix({
    x: cluster.x,
    y: cluster.y,
    z: cluster.z,
    rotationY: cluster.seed * Math.PI * 2,
    scaleX: cluster.width,
    scaleY: cluster.height,
    scaleZ: cluster.depth,
  });
  clusterMatrixCache.set(cluster, matrix);
  return matrix;
}

function recordBatchStats(statsByMode, stats) {
  const target = statsByMode[stats.mode];
  target.requested += stats.requested;
  target.accepted += stats.accepted;
  target.dropped += stats.dropped;
}

/** `leaf` = { tint, snow, character }: the per-instance canopy hue, snow and trunk character resolvers. */
function leafAppearance(placement, leaf, proxyReadable = false) {
  const tint = leaf?.tint?.(placement) ?? UNTINTED;
  const snow = leaf?.snow?.(placement) ?? 0;
  const morphology = proxyReadable
    ? treeProxyMorphology(placement)
    : treeMorphology(placement);
  return {
    morphology,
    colorVariation: treeColorVariation(placement),
    leafTint: tint,
    leafSnow: snow,
    impostorAppearance: [
      packImpostorWidth(morphology[0], snow),
      tint[0],
      tint[1],
      tint[2],
    ],
  };
}

function geometryInstance(
  placement,
  fade,
  ditherDirection,
  leaf,
  proxyReadable = false,
) {
  const appearance = leafAppearance(placement, leaf, proxyReadable);
  return {
    matrix: treeMatrix(placement),
    rootFit: placement.rootFit,
    fade,
    ditherDirection,
    seed: treeRenderSeed(placement),
    colorVariation: appearance.colorVariation,
    leafTint: appearance.leafTint,
    leafSnow: appearance.leafSnow,
    trunkCharacter: leaf?.character?.(placement) ?? 1,
    morphology: appearance.morphology,
  };
}

function impostorRecord(placement, atlas, fade, ditherDirection, leaf) {
  const heightScale = placement.heightScale ?? placement.scale;
  const appearance = leafAppearance(placement, leaf);
  const seed = treeRenderSeed(placement);
  return {
    x: placement.x,
    y: placement.height + (placement.rootFit?.sink ?? 0) + (atlas.centerY ?? atlas.height * 0.5) * heightScale,
    z: placement.z,
    scale: heightScale,
    radius: atlas.radius * heightScale * Math.max(1, appearance.morphology[0]),
    yaw: placement.crownYaw ?? placement.rotationY,
    fade: fade * ditherDirection,
    seed,
    appearance: appearance.impostorAppearance,
    speciesId: placement.speciesId,
    ageClass: placement.ageClass,
    crownAspect: placement.crownAspect,
    colorSeed: placement.colorSeed,
    windPhase: seed,
  };
}

const IMPOSTOR_VERTICAL_MORPH_MAX = 1.45;

export function isTreeImpostorMorphologyCompatible(placement) {
  // Height lives in the billboard scale and crown width in its appearance
  // channel, so a narrow crown is drawn exactly; only the crown's vertical
  // stretch, which the atlas cannot carry, is bounded. (A width floor here sent
  // every slender sapling to the proxy, which is clamped wider than its mesh.)
  // Dead trees and thin crowns retain the connected fallback.
  if (placement.ageClass === 'dead') return false;
  if ((placement.foliageDensity ?? 1) < .35) return false;
  return treeMorphology(placement)[1] <= IMPOSTOR_VERTICAL_MORPH_MAX;
}

function isImpostorBatchReady(batch, preparation) {
  if (!batch) return false;
  const mesh = batch.batch?.mesh;
  return !(mesh && preparation?.pending?.has(mesh));
}

export function selectTreePhysicalRepresentation({
  band,
  hasImpostor,
  morphologyCompatible = true,
}) {
  if (band === 'impostor') {
    return hasImpostor && morphologyCompatible ? 'impostor' : 'fallback';
  }
  return band;
}

export function* iterateTreeLod(options) {
  const fallbackGrowth = new InstancePoolGrowth(options.fallbackImpostorRenderers, options.fallbackGrowthOptions);
  try {
    return yield* assembleTreeLod({ ...options, fallbackGrowth });
  } finally {
    // A cancelled or failed rebuild must not leave its larger meshes behind.
    fallbackGrowth.cancel();
  }
}

function* assembleTreeLod({
  plan,
  rockSource,
  manifestStore,
  prototypeCount,
  prototypeWidth,
  prototypeHeight,
  impostorAtlases,
  impostorBatches,
  renderers,
  proxyRenderers,
  fallbackImpostorRenderers,
  fallbackGrowth,
  clusterRenderers,
  understoryRenderers = [],
  resolveLeafTint = null,
  resolveLeafSnow = null,
  resolveTrunkCharacter = null,
  resolvePrototypeIndex = null,
  // Canonical point the instance matrices are written relative to (InstanceAnchor).
  anchor = null,
  beforePublish = null,
  getPublicationBudget = null,
  getPublicationAnchor = null,
  getDrawPreparation = () => null,
  onImpostorDemand = null,
  onCellPublication = null,
  retainManifests = active => manifestStore.setActive(active),
}) {
  PerfCounters.inc('treeRebuilds');
  const blendAtlas = distanceNormalsEnabled();
  const leaf = { tint: resolveLeafTint, snow: resolveLeafSnow, character: resolveTrunkCharacter };
  const near = createInstances(prototypeCount);
  const proxy = createInstances(prototypeCount);
  const fallback = createInstances(prototypeCount);
  const clusters = [[]];
  const impostors = createInstances(prototypeCount);
  const understory = createInstances(1);
  const active = new Set();
  const publishedCells = onCellPublication ? new Map() : null;
  const impostorDemand = new Set();
  const preparation = getDrawPreparation();
  const ordered = [...plan.entries].sort((left, right) => (
    left.chunkDistance - right.chunkDistance
    || left.chunkZ - right.chunkZ
    || left.chunkX - right.chunkX
  ));

  for (const entry of ordered) {
    yield;
    const visible = entry.representations.some((value) => (
      value.band !== 'culled' && value.fade > 0
    ));
    if (!visible) continue;
    const key = `${entry.chunkX}:${entry.chunkZ}`;
    active.add(key);
    // A stale manifest (rocks, variants or palette changed under it) keeps drawing
    // its last placements until the rebuilt one lands, instead of dropping the chunk.
    const current = manifestStore.getOrSchedule(entry.chunkX, entry.chunkZ, rockSource);
    const placements = current ?? manifestStore.peek?.(entry.chunkX, entry.chunkZ);
    if (!placements) continue;
    const drawGroups = publishedCells ? {
      near: new Set(), proxy: new Set(), fallback: new Set(),
      cluster: new Set(), impostor: new Set(), understory: new Set(),
    } : null;
    publishedCells?.set(key, {
      manifest: placements,
      current: Boolean(current),
      representations: entry.representations.filter(value => value.band !== 'culled' && value.fade > 0),
      drawGroups,
    });

    const atlasOverlap = blendAtlas && entry.representations.some(row => row.band === 'impostor' && row.fade > 0);
    for (const representation of entry.representations) {
      if (representation.band === 'culled' || representation.fade <= 0) continue;
      const ditherDirection = representation.ditherDirection ?? 1;
      if (representation.band === 'cluster') {
        const minimumWidth = prototypeWidth * 1.6;
        const minimumHeight = prototypeHeight * 0.55;
        const aggregate = manifestStore.canopyAggregate?.(
          entry.chunkX,
          entry.chunkZ,
          minimumWidth,
          minimumHeight,
        ) ?? null;
        const patchClusters = aggregate?.clusters ?? aggregateCanopyClusters({
          chunkX: entry.chunkX,
          chunkZ: entry.chunkZ,
          placements,
          minimumWidth,
          minimumHeight,
        });
        for (const cluster of patchClusters) {
          yield;
          drawGroups?.cluster.add(0);
          clusters[0].push({
            matrix: clusterMatrix(cluster),
            fade: representation.fade,
            ditherDirection,
            seed: cluster.seed,
            colorVariation: 0.9 + cluster.seed * 0.2,
            leafTint: resolveLeafTint?.(cluster),
            leafSnow: resolveLeafSnow?.(cluster) ?? 0,
          });
        }
        const emergent = aggregate?.emergent ?? (() => {
          const emergentCount = Math.max(0, Math.round(placements.length * 0.04));
          return [...placements]
            .sort((left, right) => (
              (right.heightScale ?? right.scale) - (left.heightScale ?? left.scale)
              || left.stableId.localeCompare(right.stableId)
            ))
            .slice(0, emergentCount);
        })();
        for (const placement of emergent) {
          yield;
          const prototypeIndex = resolvePrototypeIndex?.(placement)
            ?? placement.prototypeIndex;
          if (isTreeImpostorMorphologyCompatible(placement)) impostorDemand.add(prototypeIndex);
          const atlas = impostorAtlases[prototypeIndex];
          const batch = impostorBatches[prototypeIndex];
          if (atlas && isImpostorBatchReady(batch, preparation) && isTreeImpostorMorphologyCompatible(placement)) {
            drawGroups?.impostor.add(prototypeIndex);
            impostors[prototypeIndex].push(impostorRecord(
              placement,
              atlas,
              representation.fade,
              ditherDirection,
              leaf,
            ));
          } else {
            drawGroups?.fallback.add(prototypeIndex);
            fallback[prototypeIndex].push(geometryInstance(
              placement,
              representation.fade,
              ditherDirection,
              leaf,
              true,
            ));
          }
        }
        continue;
      }

      for (const placement of placements) {
        yield;
        const prototypeIndex = resolvePrototypeIndex?.(placement)
          ?? placement.prototypeIndex;
        const seed = treeRenderSeed(placement);
        if (representation.band === 'near' && placement.ageClass === 'dead') {
          drawGroups?.understory.add(0);
          understory[0].push({
            matrix: understoryMatrix(placement),
            fade: representation.fade,
            ditherDirection,
            seed,
            colorVariation: 0.82 + (placement.colorSeed ?? seed) * 0.16,
          });
        }

        if (representation.band === 'impostor') {
          if (isTreeImpostorMorphologyCompatible(placement)) impostorDemand.add(prototypeIndex);
          const atlas = impostorAtlases[prototypeIndex];
          const batch = impostorBatches[prototypeIndex];
          const physical = selectTreePhysicalRepresentation({
            band: representation.band,
            hasImpostor: Boolean(atlas && isImpostorBatchReady(batch, preparation)),
            morphologyCompatible: isTreeImpostorMorphologyCompatible(placement),
          });
          if (physical === 'impostor') {
            drawGroups?.impostor.add(prototypeIndex);
            impostors[prototypeIndex].push(impostorRecord(
              placement,
              atlas,
              representation.fade,
              ditherDirection,
              leaf,
            ));
          } else {
            drawGroups?.fallback.add(prototypeIndex);
            fallback[prototypeIndex].push(geometryInstance(
              placement,
              representation.fade,
              ditherDirection,
              leaf,
              true,
            ));
          }
          continue;
        }

        const instance = geometryInstance(
          placement,
          representation.fade,
          ditherDirection,
          leaf,
          representation.band !== 'near',
        );
        if (atlasOverlap && impostorAtlases[prototypeIndex]
          && isImpostorBatchReady(impostorBatches[prototypeIndex], preparation)
          && isTreeImpostorMorphologyCompatible(placement)) instance.impostorOverlap = true;
        const target = representation.band === 'near' ? near : proxy;
        drawGroups?.[representation.band === 'near' ? 'near' : 'proxy'].add(prototypeIndex);
        target[prototypeIndex].push(instance);
      }
    }
  }

  yield* prepareLazyInstancedRenderers(renderers, near);
  yield* prepareLazyInstancedRenderers(proxyRenderers, proxy);
  yield* prepareLazyInstancedRenderers(fallbackImpostorRenderers, fallback);
  yield* fallbackGrowth.prepare(fallback.map(records => records.length));
  yield;
  const staged = getPublicationBudget && getPublicationAnchor;
  const preparedImpostors = new Map();
  let nearCount, proxyCount, fallbackCount, clusterCount, understoryCount;
  if (staged) {
    const proposed = getPublicationAnchor();
    const publication = new InstancePublicationPlan();
    try {
      nearCount = yield* iterateInstanceWrites(renderers, near, proposed, null, publication);
      proxyCount = yield* iterateInstanceWrites(proxyRenderers, proxy, proposed, null, publication);
      fallbackCount = yield* iterateInstanceWrites(fallbackGrowth.renderers, fallback, proposed, null, publication);
      clusterCount = yield* iterateInstanceWrites(clusterRenderers, clusters, proposed, null, publication);
      understoryCount = yield* iterateInstanceWrites(understoryRenderers, understory, proposed, null, publication);
      for (let index = 0; index < impostorBatches.length; index++) {
        const batch = impostorBatches[index];
        if (batch) preparedImpostors.set(index, yield* batch.prepareRecords(impostors[index] ?? [], publication));
        yield;
      }
      yield* publication.publish(getPublicationBudget, () => {
        beforePublish?.(proposed);
        retainManifests(active);
        fallbackGrowth.commit();
      });
    } finally {
      publication.discard();
    }
  } else {
    beforePublish?.();
    retainManifests(active);
    nearCount = writeInstances(renderers, near, anchor);
    proxyCount = writeInstances(proxyRenderers, proxy, anchor);
    fallbackCount = writeInstances(fallbackGrowth.renderers, fallback, anchor);
    fallbackGrowth.commit();
    clusterCount = writeInstances(clusterRenderers, clusters, anchor);
    understoryCount = writeInstances(understoryRenderers, understory, anchor);
  }
  const activePreparation = getDrawPreparation();
  if (activePreparation) for (const pool of [renderers, proxyRenderers, fallbackImpostorRenderers]) {
    for (const parts of pool) for (const mesh of parts) {
      if (mesh.count > 0 && mesh.userData.lazyPrototype) {
        activePreparation.register(mesh);
        delete mesh.userData.lazyPrototype;
      }
    }
  }
  const requestedGeometryInstances = [near, proxy, fallback, clusters, understory]
    .flat()
    .reduce((total, records) => total + records.length, 0);
  const writtenGeometryInstances = nearCount + proxyCount + fallbackCount
    + clusterCount + understoryCount;
  PerfCounters.set(
    'forestInstancesDroppedByCapacity',
    Math.max(0, requestedGeometryInstances - writtenGeometryInstances),
  );
  let impostorCount = 0;
  const statsByMode = {
    cpu: { requested: 0, accepted: 0, dropped: 0 },
    gpu: { requested: 0, accepted: 0, dropped: 0 },
  };
  for (let index = 0; index < impostorBatches.length; index += 1) {
    if (!impostorBatches[index]) continue;
    const records = impostors[index] ?? [];
    const stats = staged ? preparedImpostors.get(index) : impostorBatches[index].setRecords(records);
    if (!stats) continue;
    recordBatchStats(statsByMode, stats);
    impostorCount += stats.accepted;
  }
  for (const mode of ['cpu', 'gpu']) {
    PerfCounters.set(`treeImpostorRecordsRequested.${mode}`, statsByMode[mode].requested);
    PerfCounters.set(`treeImpostorRecordsAccepted.${mode}`, statsByMode[mode].accepted);
    PerfCounters.set(`treeImpostorRecordsDropped.${mode}`, statsByMode[mode].dropped);
  }
  onCellPublication?.(publishedCells, {
    geometryDropped: Math.max(0, requestedGeometryInstances - writtenGeometryInstances),
    impostorDropped: statsByMode.cpu.dropped + statsByMode.gpu.dropped,
  });
  onImpostorDemand?.(impostorDemand);
  PerfCounters.set('treeNearInstances', nearCount);
  PerfCounters.set('treeProxyInstances', proxyCount);
  PerfCounters.set('treeImpostorInstances', impostorCount);
  PerfCounters.set('treeFallbackImpostorInstances', fallbackCount);
  PerfCounters.set('treeCanopyClusters', clusterCount);
  PerfCounters.set('forestUnderstoryInstances', understoryCount);
  return true;
}

export function rebuildTreeLod(options) {
  return completeIterator(iterateTreeLod(options));
}
