import { Sphere, Vector3 } from 'three/webgpu';
import { stagedDrawPublication } from '../../../../../render/preparation/StagedDrawPublication.js';
import { attributeBytes, releaseUploadedArrays } from '../../../../../render/preparation/releaseUploadedArrays.js';
import { PerfCounters } from '../../../../performance/qa/PerfCounters.js';
import { houseShell } from '../SettlementInteriorGeometry.js';
import { createInteriorMeshes } from './InteriorMeshes.js';
import { frameRole, indexedRoom } from './InteriorRoomIndex.js';

/**
 * Frees what nobody reads again of rooms the graphics card holds: a refined room takes its walls and timber from their
 * arrays, and its light is mixed into `fire`, `sky` and a flame's colour.
 */
export function releaseSettledRooms(renderer, meshes) {
  const settled = meshes.flatMap(({ geometry, userData: { interiorKey: key } }) => {
    if (!key || frameRole(key)) return [];
    const { position, normal, uv, windowFrame, color } = geometry.attributes;
    return [geometry.index, position, normal, uv, windowFrame, key === 'flame' ? null : color].filter(Boolean);
  });
  PerfCounters.inc('settlementInteriorReleasedBytes', releaseUploadedArrays(renderer, settled));
}

/** Prepare a cell's batches out of sight, then attach them all in one step. Abandoning the job frees them. */
export function* stageCell(site, cell, { groups, bounds, ranges, lights }, preparation) {
  const meshes = [];
  let published = false;
  try {
    for (const [slot, group] of groups.entries()) {
      const { center, radius } = bounds[slot];
      group.boundingSphere = new Sphere(new Vector3(...center), radius);
      meshes.push(...createInteriorMeshes([group], site.interiorSurfaces, site.interiorMaterials, { live: Boolean(lights), glow: site.interiorGlow, response: site.interiorResponse }));
      yield;
    }
    yield* stagedDrawPublication(site.paving, meshes, preparation);
    published = true;
    releaseSettledRooms(preparation?.renderer, meshes);
  } finally {
    if (!published) for (const mesh of meshes) mesh.geometry.dispose();
  }
  cell.meshes = meshes;
  cell.rooms = cell.buildings.map((building, i) => Object.assign(indexedRoom(building, houseShell(building), ranges[i]), { site, meshes, lightRanges: lights?.[i] }));
  site.paving.add(...meshes);
  site.interiorMeshes.push(...meshes);
  site.surfaceResidencyMeshes.push(...meshes);
  site.roomIndex?.rooms.push(...cell.rooms);
}

/** Geometry goes with the cell; materials and textures stay with the site. */
export function evictCell(site, cell) {
  const meshes = new Set(cell.meshes), rooms = new Set(cell.rooms);
  site.residency?.releaseRooms(rooms);
  if (site.roomIndex) site.roomIndex.rooms = site.roomIndex.rooms.filter(room => !rooms.has(room));
  site.interiorMeshes = site.interiorMeshes.filter(mesh => !meshes.has(mesh));
  site.surfaceResidencyMeshes = site.surfaceResidencyMeshes.filter(mesh => !meshes.has(mesh));
  for (const mesh of meshes) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  }
  cell.meshes = cell.rooms = null;
}

export function cellBytes(cell) {
  let bytes = 0;
  for (const { geometry } of cell.meshes ?? []) {
    bytes += attributeBytes(geometry.index);
    for (const attribute of Object.values(geometry.attributes)) bytes += attributeBytes(attribute);
  }
  return bytes;
}
