import { cellSampleRandom01, overlaps } from '../scatterMath.js';
import { worldToCell } from '../../world/WorldCoordinates.js';

const TURN = Math.PI * 2;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function triangles(parts) {
  let total = 0;
  for (const { geometry } of parts) {
    total += (geometry.index?.count ?? geometry.attributes?.position?.count ?? Infinity) / 3;
  }
  return Math.ceil(total);
}

/** A plant's thinning distance is stable across view changes and origin shifts. */
export function colonyRange(settings, roll) {
  return settings.fullMeters + (settings.fadeMeters - settings.fullMeters) * roll;
}

// Canonical cells live inside their owner chunk. Leave a clearance at chunk edges
// so a neighbour's manifest never changes an established colony.
export function* growForestColonies(placements, options, rules, prototypes, settings, seed) {
  const { chunkX, chunkZ, chunkSize, tileSize, perChunk, heightAt, tileAt, radiusForScale } = options;
  const span = tileSize * chunkSize;
  const divisions = Math.max(1, Math.round(span / settings.cellMeters));
  const size = span / divisions;
  const maxCells = (Math.ceil(2 * settings.fadeMeters / size) + 2) ** 2;
  const budget = Math.floor(settings.triangles / maxCells);
  const cells = new Map(), costs = new Map();
  const original = placements.length;
  const clearance = radiusForScale(options.maxScale);
  const maxCount = perChunk + settings.maxExtraPerChunk;
  const margin = 2 * clearance;
  const at = (x, z) => Math.floor(x / size) + Math.floor(z / size) * divisions;
  const bucket = key => {
    if (!cells.has(key)) cells.set(key, { plants: [], count: 0, triangles: 0 });
    return cells.get(key);
  };
  for (const plant of placements) {
    const u = plant.x - chunkX * span, v = -plant.z - chunkZ * span;
    bucket(at(u, v)).plants.push(plant);
  }
  for (let i = 0; i < original && placements.length < maxCount; i++) {
    const parent = placements[i], index = parent.prototypeIndex, rule = rules[index];
    if (!parent.stableId || rule?.character !== 'forest' || !settings.motions.includes(rule.motion)) continue;
    if (!costs.has(index)) costs.set(index, triangles(prototypes[index]));
    const cost = costs.get(index);
    if (!(cost > 0 && cost <= budget)) continue;
    const random = (j, channel) => cellSampleRandom01(chunkX, chunkZ, parent.index, j, seed ^ channel);
    const phase = random(0, 0) * TURN;
    for (let j = 0; j < settings.attempts && placements.length < maxCount; j++) {
      yield;
      const angle = phase + GOLDEN_ANGLE * j;
      const offset = settings.minOffset + (settings.maxOffset - settings.minOffset) * Math.sqrt(random(j, 1));
      const x = parent.x + Math.cos(angle) * offset, z = parent.z + Math.sin(angle) * offset;
      const u = x - chunkX * span, v = -z - chunkZ * span;
      if (Math.min(u, v, span - u, span - v) < margin) continue;
      const key = at(u, v), cell = bucket(key);
      if (cell.count >= settings.maxPerCell || cell.triangles + cost > budget) continue;
      const grid = worldToCell(x, z, tileSize);
      if (tileAt(grid.x, grid.z) !== parent.tileId) continue;
      const scale = options.minScale + (options.maxScale - options.minScale) * random(j, 2);
      const height = heightAt(x, z);
      if (!Number.isFinite(height)) continue;
      const child = {
        stableId: parent.stableId + '/shoot/' + j, ownerChunkX: chunkX, ownerChunkZ: chunkZ,
        tileId: parent.tileId, x, z, height, scale, rotationY: random(j, 3) * TURN,
        priority: random(j, 4), index: perChunk + parent.index * settings.attempts + j,
        prototypeIndex: index, radius: radiusForScale(scale), detailRange: colonyRange(settings, random(j, 5)),
      };
      const metadata = options.candidateEvaluator(child);
      if (!metadata || typeof metadata !== 'object' || metadata.waterPlacementHeight !== undefined) continue;
      const radius = radiusForScale(metadata.scale ?? scale);
      if (Math.min(u, v, span - u, span - v) < radius + clearance) continue;
      let occupied = false;
      for (let dz = -1; dz <= 1 && !occupied; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nearby = cells.get(key + dx + dz * divisions);
          if (nearby && overlaps(x, z, nearby.plants, radius)) { occupied = true; break; }
        }
      }
      if (occupied) continue;
      const accepted = Object.freeze({ ...child, ...metadata, radius });
      cell.count++;
      cell.triangles += cost;
      cell.plants.push(accepted);
      placements.push(accepted);
    }
  }
  return placements;
}
