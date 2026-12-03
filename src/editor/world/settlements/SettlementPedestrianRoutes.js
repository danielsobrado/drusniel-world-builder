import { rect, rectContains } from './SettlementGeometry.js';

export const PEDESTRIAN_POLICY = Object.freeze({
  width: 1.6, sampleSpacing: 0.75, maxGrade: 0.40, maxLength: 36,
  detourOffsets: Object.freeze([2, -2, 4, -4, 6, -6]),
});

export function pathCorridor(a, b, width) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const length = Math.hypot(dx, dz);
  return length > 1e-6 ? rect((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, width, length, Math.atan2(dx, dz)) : null;
}

function samePoint(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;
}

export function pedestrianSegmentValid(a, b, { occupancy, heightAt, width = PEDESTRIAN_POLICY.width, ignoreFootprints = [] }) {
  const corridor = pathCorridor(a, b, width);
  if (!corridor) return true;
  if (!occupancy.fits(corridor, { clearance: 0.05, ignoreStreets: true, ignoreSquares: true,
    ignoreAccess: true, ground: false, ignoreFootprints })) return false;
  const length = corridor.halfDepth * 2;
  const samples = Math.ceil(length / PEDESTRIAN_POLICY.sampleSpacing);
  const step = length / samples;
  const previous = [null, null, null];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    for (let side = -1; side <= 1; side++) {
      const x = a[0] + (b[0] - a[0]) * t + corridor.ax[0] * width / 2 * side;
      const z = a[1] + (b[1] - a[1]) * t + corridor.ax[1] * width / 2 * side;
      if (!occupancy.isBuildable(x, z)) return false;
      const h = heightAt(x, z);
      const index = side + 1;
      if (!Number.isFinite(h) || (previous[index] !== null && Math.abs(h - previous[index]) > PEDESTRIAN_POLICY.maxGrade * step + 1e-6)) return false;
      previous[index] = h;
    }
    if (Math.abs(previous[0] - previous[2]) > PEDESTRIAN_POLICY.maxGrade * width) return false;
  }
  return true;
}

/** A deterministic bounded local search, not a global navigation mesh. */
export function findPedestrianRoute(from, to, { occupancy, heightAt, width = PEDESTRIAN_POLICY.width, firstIgnore = [], firstDirection = null }) {
  const dx = to[0] - from[0], dz = to[1] - from[1];
  const distance = Math.hypot(dx, dz);
  if (!Number.isFinite(distance) || distance > PEDESTRIAN_POLICY.maxLength) return null;
  if (samePoint(from, to)) return [from, to];
  const choices = [[from, to]];
  for (const offset of PEDESTRIAN_POLICY.detourOffsets) {
    const nx = -dz / distance * offset, nz = dx / distance * offset;
    choices.push([from, [from[0] + dx * 0.5 + nx, from[1] + dz * 0.5 + nz], to]);
    choices.push([from, [from[0] + nx, from[1] + nz], [to[0] + nx, to[1] + nz], to]);
  }
  const length = points => points.slice(1).reduce((sum, point, i) => sum + Math.hypot(point[0] - points[i][0], point[1] - points[i][1]), 0);
  choices.sort((a, b) => length(a) - length(b));
  for (const points of choices) {
    if (length(points) > PEDESTRIAN_POLICY.maxLength) continue;
    if (firstDirection && (points[1][0] - from[0]) * firstDirection[0] + (points[1][1] - from[1]) * firstDirection[1] <= 0) continue;
    if (points.slice(1).every((point, i) => pedestrianSegmentValid(points[i], point, {
      occupancy, heightAt, width, ignoreFootprints: i === 0 ? firstIgnore : [],
    }))) return points;
  }
  return null;
}

export function reservePedestrianRoute(occupancy, points, width) {
  for (let i = 1; i < points.length; i++) {
    const box = pathCorridor(points[i - 1], points[i], width);
    if (box) occupancy.reserveAccess(box);
  }
}

function doorPosition(building) {
  const sin = Math.sin(building.yaw), cos = Math.cos(building.yaw);
  const x = building.door.x ?? 0, z = building.door.z ?? building.depth / 2;
  return [building.x + cos * x + sin * z, building.z - sin * x + cos * z];
}

export function planEntranceAccess({ buildings, foundationPlan, occupancy, heightAt }) {
  const terminal = new Map();
  for (const step of foundationPlan.steps ?? []) if (step.exit) terminal.set(step.buildingIndex, step);
  const blocked = new Set(foundationPlan.unresolvedEntrances ?? []);
  const routes = new Map(), unresolved = [];
  for (const [index, building] of buildings.entries()) {
    if (!building.front || !building.door || blocked.has(index)) continue;
    const own = rect(building.x, building.z, building.width, building.depth, building.yaw);
    const stair = terminal.get(index);
    const from = stair?.exit ?? doorPosition(building);
    const firstIgnore = stair ? [rect(stair.planX, stair.planZ, stair.width, stair.depth, stair.yaw)] : [];
    let start = from, prefix = [];
    if (!stair && rectContains(own, ...from, 0.05)) {
      const front = own.az;
      const localZ = (from[0] - own.x) * front[0] + (from[1] - own.z) * front[1];
      const distance = Math.max(0, own.halfDepth - localZ + PEDESTRIAN_POLICY.width / 2 + 0.10);
      start = [from[0] + front[0] * distance, from[1] + front[1] * distance];
      if (!pedestrianSegmentValid(from, start, { occupancy, heightAt, width: PEDESTRIAN_POLICY.width, ignoreFootprints: [own] })) {
        unresolved.push(index); continue;
      }
      prefix = [from];
    }
    const firstDirection = stair ? [from[0] - stair.planX, from[1] - stair.planZ] : null;
    const route = findPedestrianRoute(start, building.front, { occupancy, heightAt, firstIgnore, firstDirection });
    if (!route) { unresolved.push(index); continue; }
    routes.set(index, [...prefix, ...route]);
  }
  return { routes, unresolved };
}
