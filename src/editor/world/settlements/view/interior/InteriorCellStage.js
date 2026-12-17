import { Sphere, Vector3 } from 'three/webgpu';
import { stagedDrawPublication } from '../../../../../render/preparation/StagedDrawPublication.js';
import { houseShell } from '../SettlementInteriorGeometry.js';
import { createInteriorMeshes } from './InteriorMeshes.js';
import { indexedRoom } from './InteriorRoomIndex.js';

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
    bytes += geometry.index.array.byteLength;
    for (const attribute of Object.values(geometry.attributes)) bytes += attribute.array.byteLength;
  }
  return bytes;
}
