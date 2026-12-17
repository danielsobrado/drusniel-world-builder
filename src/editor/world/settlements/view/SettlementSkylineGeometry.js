import { DISTRICT_LOD, partitionDistricts } from './SettlementDistrictLod.js';
import { emitSkylineFortification } from './SettlementSkylineFortifications.js';
import { emitSkylineGrown } from './SettlementSkylineGrown.js';
import { emitSkylineLair } from './SettlementSkylineLairs.js';
import { emitSkylineHouse } from './SettlementSkylineHouse.js';
import { emitSkylineRuin } from './SettlementSkylineRuins.js';
import { buildingEntry } from '../SettlementBuildingCatalog.js';

/**
 * A whole settlement as inexpensive architecture-aware massing.
 *
 * Past a few hundred metres the instanced meshes are culled — a town of them is
 * millions of triangles — and until this existed a city simply was not there
 * from the next hill. Simple roof and landmark faces preserve the major silhouette
 * in one static mesh or a set of spatial districts.
 *
 * Pure geometry in settlement-local space, like the paving: x is plan x, z is
 * minus plan z, y is absolute. No three.
 */

/** Kinds that are masonry all the way up: flat-topped, in the town's stone. */
const MASONRY = Object.freeze({ wall: [12, 2.2], tower: [6.6, 6.6], keep: [10.3, 8.2], gatehouse: [14.5, 6.8] });
/** Massing is drawn a little inside the real building, so the two never fight while both are drawn. */
const INSET = 0.92;
/** Roof rise as a share of the shorter side: a 40° pitch. */
const ROOF_RISE = 0.42;

/**
 * Conservative world-metre deviation between a building's simplified skyline massing
 * (inset walls, omitted eaves, dormers, jetties, porches, merlons, and street props)
 * and its full-detail architectural meshes.
 */
export function buildingGeometricError(building) {
  const masonry = MASONRY[building.kind];
  const w = masonry ? masonry[0] : (building.width ?? 8);
  const d = masonry ? masonry[1] : (building.depth ?? 6);
  const span = Math.max(w, d);
  const landmarkBonus = masonry || building.kind === 'chapel' || building.kind === 'manor' ? 0.85 : 0.35;
  const insetDeviation = span * (1 - INSET) * 0.5;
  return Math.round(Math.max(1.8, Math.min(3.6, 1.45 + insetDeviation + landmarkBonus)) * 1000) / 1000;
}

/**
 * @param {object} plan a settlement plan
 * @param {{ stone: number[], roof: number[], walls: (building: object) => number[] }} colors
 *   linear RGB triples; `walls` picks a house's wall colour
 * @returns {{ positions: Float32Array, colors: Float32Array, indices: Uint32Array, districts: Array<object>, geometricError: number }}
 */
export function settlementSkylineArrays(plan, colors) {
  const initialVertCap = Math.max(64, plan.buildings.length * 28);
  const initialIdxCap = Math.max(128, plan.buildings.length * 48);
  let posBuf = new Float32Array(initialVertCap * 3);
  let colBuf = new Float32Array(initialVertCap * 3);
  let idxBuf = new Uint32Array(initialIdxCap);
  let vertLen = 0;
  let idxLen = 0;

  const growVerts = () => {
    const nextCap = (posBuf.length / 3) * 2;
    const nextPos = new Float32Array(nextCap * 3);
    const nextCol = new Float32Array(nextCap * 3);
    nextPos.set(posBuf);
    nextCol.set(colBuf);
    posBuf = nextPos;
    colBuf = nextCol;
  };

  const growIndices = (needed) => {
    let nextCap = idxBuf.length;
    while (nextCap < needed) nextCap *= 2;
    const nextIdx = new Uint32Array(nextCap);
    nextIdx.set(idxBuf);
    idxBuf = nextIdx;
  };

  const vertex = (x, y, z, color, shade) => {
    if (vertLen * 3 >= posBuf.length) growVerts();
    const o = vertLen * 3;
    posBuf[o] = x;
    posBuf[o + 1] = y;
    posBuf[o + 2] = -z;
    colBuf[o] = color[0] * shade;
    colBuf[o + 1] = color[1] * shade;
    colBuf[o + 2] = color[2] * shade;
    return vertLen++;
  };

  // Proxy `indices.push(...)` interface so existing `emitSkylineFortification` / `emitSkylineHouse`
  // helpers write directly into our typed `Uint32Array` with zero intermediate JS array allocation!
  const indicesSink = {
    push(...items) {
      const needed = idxLen + items.length;
      if (needed > idxBuf.length) growIndices(needed);
      for (let i = 0; i < items.length; i += 1) {
        idxBuf[idxLen++] = items[i];
      }
      return idxLen;
    },
    get length() {
      return idxLen;
    },
  };

  /** Plan-space face winding is reversed by the world-space Z reflection. */
  const quad = (a, b, c, d) => {
    const needed = idxLen + 6;
    if (needed > idxBuf.length) growIndices(needed);
    idxBuf[idxLen] = a;
    idxBuf[idxLen + 1] = c;
    idxBuf[idxLen + 2] = b;
    idxBuf[idxLen + 3] = a;
    idxBuf[idxLen + 4] = d;
    idxBuf[idxLen + 5] = c;
    idxLen = needed;
  };

  const districts = [];
  let townGeometricError = 1.8;
  const groups = plan.buildings.length >= DISTRICT_LOD.minBuildings
    ? partitionDistricts(plan.buildings) : [[null, plan.buildings]];
  for (const [key, buildings] of groups) {
    const vertexStart = vertLen;
    const indexStart = idxLen;
    let districtError = 1.8;
    for (const building of buildings) {
      const bErr = buildingGeometricError(building);
      if (bErr > districtError) districtError = bErr;
      if (bErr > townGeometricError) townGeometricError = bErr;

      if (emitSkylineGrown(building, vertex, indicesSink) || emitSkylineLair(building, vertex, indicesSink) || emitSkylineRuin(building, vertex, indicesSink)) continue;
      if (building.grammar && emitSkylineFortification(building, colors, vertex, indicesSink)) continue;
      if (building.grammar && plan.profile?.style && emitSkylineHouse(building, plan.profile.style, colors, vertex, indicesSink)) continue;
      const masonry = MASONRY[building.kind];
      const width = (masonry ? masonry[0] : building.width) * INSET;
      const depth = (masonry ? masonry[1] : building.depth) * INSET;
      const wallHeight = buildingEntry(building.kind, building.variant).height;
      const sin = Math.sin(building.yaw);
      const cos = Math.cos(building.yaw);
      // Local +x is (cos, −sin) and local +z is (sin, cos) in plan space.
      const at = (localX, localZ) => [building.x + cos * localX + sin * localZ, building.z - sin * localX + cos * localZ];
      const corners = [at(-width / 2, -depth / 2), at(width / 2, -depth / 2), at(width / 2, depth / 2), at(-width / 2, depth / 2)];
      const wall = masonry ? colors.stone : colors.walls(building);
      const base = building.pad - 0.5;
      const eaves = building.pad + wallHeight;
      for (let side = 0; side < 4; side += 1) {
        const [ax, az] = corners[side];
        const [bx, bz] = corners[(side + 1) % 4];
        // Each face gets its own shade: flat massing with one colour is a blob.
        const shade = 0.78 + 0.22 * ((side % 2) ? 1 : 0.55);
        quad(vertex(bx, base, bz, wall, shade * 0.8), vertex(ax, base, az, wall, shade * 0.8),
          vertex(ax, eaves, az, wall, shade), vertex(bx, eaves, bz, wall, shade));
      }
      if (masonry) {
        quad(...[3, 2, 1, 0].map((corner) => vertex(corners[corner][0], eaves, corners[corner][1], colors.stone, 1.05)));
        continue;
      }
      // A gable roof with its ridge along the longer side.
      const alongX = width >= depth;
      const ridgeHeight = eaves + Math.min(width, depth) * ROOF_RISE;
      const ridge = alongX ? [at(-width / 2, 0), at(width / 2, 0)] : [at(0, -depth / 2), at(0, depth / 2)];
      const order = alongX ? [0, 1, 2, 3] : [1, 2, 3, 0];
      const [p0, p1, p2, p3] = order.map((corner) => corners[corner]);
      const [r0, r1] = ridge;
      const eave = (point, shade) => vertex(point[0], eaves, point[1], colors.roof, shade);
      const top = (point, shade) => vertex(point[0], ridgeHeight, point[1], colors.roof, shade);
      quad(eave(p1, 0.8), eave(p0, 0.8), top(r0, 0.95), top(r1, 0.95));
      quad(eave(p3, 1), eave(p2, 1), top(r1, 1.15), top(r0, 1.15));
      // The two gable ends, in the wall colour.
      indicesSink.push(vertex(p0[0], eaves, p0[1], wall, 0.9), vertex(r0[0], ridgeHeight, r0[1], wall, 0.9), vertex(p3[0], eaves, p3[1], wall, 0.9));
      indicesSink.push(vertex(p2[0], eaves, p2[1], wall, 0.9), vertex(r1[0], ridgeHeight, r1[1], wall, 0.9), vertex(p1[0], eaves, p1[1], wall, 0.9));
    }
    if (key !== null) {
      districts.push({
        key,
        vertexStart,
        vertexCount: vertLen - vertexStart,
        indexStart,
        indexCount: idxLen - indexStart,
        geometricError: districtError,
      });
    }
  }
  return {
    positions: posBuf.slice(0, vertLen * 3),
    colors: colBuf.slice(0, vertLen * 3),
    indices: idxBuf.slice(0, idxLen),
    districts,
    geometricError: townGeometricError,
  };
}
