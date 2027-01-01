import { stagedDrawPublication } from '../../../../../render/preparation/StagedDrawPublication.js';
import { prepareSurfaceJob } from '../SettlementPreparationJobs.js';
import { frameGroupBytes } from './InteriorTransfer.js';
import { createInteriorMeshes } from './InteriorMeshes.js';
import { excludeRoom, frameRole } from './InteriorRoomIndex.js';

function geometryBytes({ index, attributes }) {
  return Object.values(attributes).reduce((sum, { array }) => sum + array.byteLength, index.array.byteLength);
}

/** The exchange draws its own pair of meshes. Outside it only the ordinary ones are visible. */
export function showExchange(state, exchanging) {
  for (const mesh of state.meshes) mesh.visible = !exchanging;
  for (const mesh of state.exchange) mesh.visible = exchanging;
}

export function* stageFrame(state, groups, maxBytes, handoff) {
  const { room, meshes, exchange, preparation } = state;
  const { site } = room;
  const materials = new Map();
  for (const { slot } of room.ranges) {
    const mesh = room.meshes[slot];
    materials.set(mesh.userData.interiorKey, mesh.material);
  }
  const supplied = new Set();
  for (const group of groups) {
    const key = group.materialKey;
    if (!frameRole(key) || !materials.has(key)) throw new Error('Unmatched interior frame material');
    supplied.add(key);
    state.bytes += frameGroupBytes(group);
  }
  // Drop optional detail before rejecting the room under upload pressure.
  const tree = groups[0]?.shadowTree;
  const useTree = tree && state.bytes <= maxBytes;
  if (tree && !useTree) state.bytes -= tree.byteLength;
  const age = groups[0]?.ageing;
  const useAge = age && state.bytes <= maxBytes;
  if (age && !useAge) state.bytes -= age.byteLength;
  if (supplied.size !== materials.size || !supplied.size || state.bytes > maxBytes) {
    throw new Error('Incomplete or oversized interior frame');
  }
  for (const group of groups) {
    yield* prepareSurfaceJob(group);
    meshes.push(...createInteriorMeshes([group], null, materials));
    const { fire, firePhase } = meshes.at(-1).geometry.attributes;
    state.light?.attach(fire, group.hearth, firePhase);
    yield;
  }
  for (const [i, mesh] of meshes.entries()) {
    const arriving = handoff.arriving(mesh, site.interiorMaterials);
    exchange.push(arriving);
    if (groups[i].skyTint) state.atlas?.colour(mesh, arriving, groups[i].skyTint);
  }
  for (const range of room.ranges) {
    const mesh = handoff.departing(room.meshes[range.slot], range, site.interiorMaterials);
    exchange.push(mesh);
    state.standardBytes += geometryBytes(mesh.geometry);
    yield;
  }
  const drawn = [...meshes, ...exchange];
  yield* stagedDrawPublication(site.paving, drawn, preparation);
  if (drawn.some(mesh => !preparation.isMaterialPrepared(mesh, mesh.material))) {
    throw new Error('Interior draw preparation bypassed');
  }
  const { probes, probeFloor, probeHeight } = groups[0];
  if (groups[0].transport) state.atlas?.transport?.install(room, groups[0].transport, probeFloor, probeHeight, groups[0].visibility, useTree ? tree : null);
  state.atlas?.transport?.shellMap?.install(room, groups[0].shellMap, probeHeight, groups[0].hearthAt);
  state.atlas?.transport?.wear?.install(useAge ? age : null);
  if (probes) state.atlas?.probes.install(room, probes, probeFloor, probeHeight);
  state.patch = excludeRoom(room.meshes, room.ranges);
  showExchange(state, true);
  site.paving.add(...drawn);
}

export function releaseFrame(state) {
  state.job?.return();
  state.light?.restore();
  state.patch?.restore();
  const drawn = [...state.meshes, ...state.exchange];
  for (const mesh of drawn) mesh.removeFromParent();
  // Arriving meshes draw the detailed geometry itself.
  for (const geometry of new Set(drawn.map(mesh => mesh.geometry))) geometry.dispose();
}
