import { stagedDrawPublication } from '../../../../../render/preparation/StagedDrawPublication.js';
import { prepareSurfaceJob } from '../SettlementPreparationJobs.js';
import { createInteriorMeshes } from './InteriorMeshes.js';
import { excludeRoom, frameRole } from './InteriorRoomIndex.js';

export function* stageFrame(state, groups, maxBytes) {
  const { room, meshes, preparation } = state;
  const { site } = room;
  const materials = new Map();
  for (const { slot } of room.ranges) {
    const mesh = site.roomMeshes[slot];
    materials.set(mesh.userData.interiorKey, mesh.material);
  }
  const supplied = new Set();
  for (const group of groups) {
    const key = group.materialKey;
    if (!frameRole(key) || !materials.has(key)) throw new Error('Unmatched interior frame material');
    supplied.add(key);
    for (const field of Object.values(group)) if (ArrayBuffer.isView(field)) state.bytes += field.byteLength;
  }
  if (supplied.size !== materials.size || !supplied.size || state.bytes > maxBytes) {
    throw new Error('Incomplete or oversized interior frame');
  }
  for (const group of groups) {
    yield* prepareSurfaceJob(group);
    meshes.push(...createInteriorMeshes([group], null, materials));
    yield;
  }
  yield* stagedDrawPublication(site.paving, meshes, preparation);
  if (meshes.some(mesh => !preparation.isMaterialPrepared(mesh, mesh.material))) {
    throw new Error('Interior draw preparation bypassed');
  }
  state.patch = excludeRoom(site.roomMeshes, room.ranges);
  site.paving.add(...meshes);
}

export function releaseFrame(state) {
  state.job?.return();
  state.patch?.restore();
  for (const mesh of state.meshes) {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  }
}
