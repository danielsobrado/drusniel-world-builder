// P3 conditions companion (resolveSurfaceConditions in the P0 integration map): a
// WSC-aligned 128² RGBA8 plane [rain access, runoff, traffic, long-term moisture] at
// the WSC's canonical origin, texel centres, revision and epoch. One outdoor receiver
// per XZ. Each generation gets a fresh immutable array. Zero confidence keeps the
// previous texel exactly; an unknown shelter neighbourhood keeps it too.
import { encodeUnorm8 } from '../recipes/surfaceMips.js';
import { dripFromArea, landRunoff, routeRoofRunoff } from './roofRunoff.js';
import { moisture } from './surfaceConditions.js';

export const CONDITIONS_SIDE = 128;
export const CONDITIONS_BYTES = CONDITIONS_SIDE * CONDITIONS_SIDE * 4;

/**
 * The canonical rectangle an edit invalidates: the union of the old and new footprints,
 * expanded by .35*maxBlockerHeightAboveGround + 1 m and the P4 radius.
 * @param {{ minX: number, minZ: number, maxX: number, maxZ: number }|null} before
 * @param {{ minX: number, minZ: number, maxX: number, maxZ: number }|null} after
 */
export function conditionsInvalidation(before, after, maxBlockerHeightM, p4RadiusM = 0) {
  const boxes = [before, after].filter(Boolean);
  if (!boxes.length) return null;
  const pad = 0.35 * Math.max(0, maxBlockerHeightM) + 1 + Math.max(0, p4RadiusM);
  return {
    minX: Math.min(...boxes.map(b => b.minX)) - pad,
    minZ: Math.min(...boxes.map(b => b.minZ)) - pad,
    maxX: Math.max(...boxes.map(b => b.maxX)) + pad,
    maxZ: Math.max(...boxes.map(b => b.maxZ)) + pad,
  };
}

function rectToTexels(rect, originX, originZ, side, texelM) {
  if (!rect) return { i0: 0, j0: 0, i1: side - 1, j1: side - 1 };
  const clamp = v => Math.min(side - 1, Math.max(0, v));
  return {
    i0: clamp(Math.floor((rect.minX - originX) / texelM)),
    j0: clamp(Math.floor((rect.minZ - originZ) / texelM)),
    i1: clamp(Math.ceil((rect.maxX - originX) / texelM)),
    j1: clamp(Math.ceil((rect.maxZ - originZ) / texelM)),
  };
}

/**
 * @param {{ originX: number, originZ: number, texelM?: number, revision: number, epoch: number,
 *   confidence: (i: number, j: number) => number, groundHeight: (x: number, z: number) => number,
 *   canopy?: (i: number, j: number) => number, hollowM?: (i: number, j: number) => number }} snapshot
 * @param {{ shelter: import('./shelterIndex.js').ShelterIndex, roofs: object[] }} faces
 * @param {{ humidity?: number, wind?: number }} climate
 * @param {{ traffic?: (x: number, z: number) => number, previous?: object|null, invalidated?: object|null }} [options]
 */
export function resolveSurfaceConditions(snapshot, faces, climate = {}, { traffic = () => 0, previous = null, invalidated = null } = {}) {
  const side = CONDITIONS_SIDE;
  const texelM = snapshot.texelM ?? 1;
  const sameFrame = previous && previous.originX === snapshot.originX && previous.originZ === snapshot.originZ;
  // A recentre (new origin) rebuilds everything; an edit only its invalidated rectangle.
  const dirty = sameFrame ? rectToTexels(invalidated, snapshot.originX, snapshot.originZ, side, texelM)
    : { i0: 0, j0: 0, i1: side - 1, j1: side - 1 };
  const data = new Uint8Array(CONDITIONS_BYTES);
  if (sameFrame) data.set(previous.data);
  const valid = (i, j) => snapshot.confidence(i, j) > 0;
  const runoff = routeRoofRunoff(faces.roofs ?? []);
  const { areas: landed, offPage } = landRunoff(runoff.points, { originX: snapshot.originX, originZ: snapshot.originZ, side, texelM, valid });
  let kept = 0;
  for (let j = dirty.j0; j <= dirty.j1; j += 1) {
    for (let i = dirty.i0; i <= dirty.i1; i += 1) {
      const o = (j * side + i) * 4;
      if (!valid(i, j)) {
        kept += 1;
        continue;
      }
      const x = snapshot.originX + (i + 0.5) * texelM;
      const z = snapshot.originZ + (j + 0.5) * texelM;
      const access = faces.shelter.access([x, snapshot.groundHeight(x, z), z]);
      if (access === null) {
        kept += 1;
        continue;
      }
      const drip = dripFromArea(landed[j * side + i]);
      const M = moisture({ humidity: climate.humidity ?? 0.5, canopy: snapshot.canopy?.(i, j) ?? 0,
        hollowM: snapshot.hollowM?.(i, j) ?? 0, drip, wind: climate.wind ?? 0.5 });
      data[o] = encodeUnorm8(access);
      data[o + 1] = encodeUnorm8(drip);
      data[o + 2] = encodeUnorm8(traffic(x, z));
      data[o + 3] = encodeUnorm8(M);
    }
  }
  return Object.freeze({
    data,
    originX: snapshot.originX,
    originZ: snapshot.originZ,
    revision: snapshot.revision,
    epoch: snapshot.epoch,
    dirty: Object.freeze(dirty),
    keptTexels: kept,
    runoff: Object.freeze({ total: runoff.total, rejected: runoff.rejected, offPage, landed: landed.reduce((s, a) => s + a, 0) }),
  });
}
