import { polylineDistance, rect } from './SettlementGeometry.js';
import { findPedestrianRoute, pedestrianSegmentValid, PEDESTRIAN_POLICY, reservePedestrianRoute } from './SettlementPedestrianRoutes.js';

const MAX_LINK_DISTANCE = 24;
const MAX_COURTYARDS = 4;
const COURTYARD_RADIUS = 3.5;
const PAVING_APRON = 2.2;
const COURTYARD_MAX_FALL = 0.8;

function projectOnSegment(point, segment) {
  const { ax, az, bx, bz } = segment;
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((point[0] - ax) * dx + (point[1] - az) * dz) / (dx * dx + dz * dz || 1)));
  return [ax + dx * t, az + dz * t];
}

function courtyardAt(alley, occupancy, heightAt) {
  const end = alley.points.at(-1), previous = alley.points.at(-2);
  const dx = end[0] - previous[0], dz = end[1] - previous[1];
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return null;
  const reach = COURTYARD_RADIUS + PAVING_APRON;
  const x = end[0] + dx / length * reach, z = end[1] + dz / length * reach;
  const box = rect(x, z, reach * 2, reach * 2, 0);
  if (!occupancy.fits(box, { clearance: 0.3, ignoreStreets: true })) return null;
  if (occupancy.streets.some(street => street !== alley && polylineDistance(street.points, x, z) < reach + street.width / 2)) return null;
  if (occupancy.squares.some(square => Math.hypot(square.x - x, square.z - z) < square.radius + PAVING_APRON + reach)) return null;
  const heights = [];
  for (let dx = -reach; dx <= reach + 1e-6; dx += reach / 4) {
    for (let dz = -reach; dz <= reach + 1e-6; dz += reach / 4) {
      if (Math.hypot(dx, dz) > reach + 1e-6) continue;
      if (!occupancy.isBuildable(x + dx, z + dz)) return null;
      const height = heightAt(x + dx, z + dz);
      if (!Number.isFinite(height)) return null;
      heights.push(height);
    }
  }
  if (Math.max(...heights) - Math.min(...heights) > COURTYARD_MAX_FALL) return null;
  const points = findPedestrianRoute(end, [x, z], { occupancy, heightAt });
  return points ? { square: { x, z, radius: COURTYARD_RADIUS, kind: 'courtyard', name: '' }, box, points } : null;
}

/** Extend existing alley ends after plots are fixed; never relocate a building or road. */
export function planPedestrianSpaces({ streets, occupancy, heightAt, profile }) {
  const links = [], courtyards = [];
  if (profile.rank < 2) return { links, courtyards };
  for (const alley of streets) {
    if (alley.kind !== 'alley' || alley.points.length < 2) continue;
    if (!alley.points.slice(1).every((point, i) => pedestrianSegmentValid(alley.points[i], point, { occupancy, heightAt, width: alley.width }))) continue;
    const end = alley.points.at(-1), start = alley.points[0];
    const candidates = [];
    for (const segment of occupancy.segmentsNear(...end, MAX_LINK_DISTANCE)) {
      if (segment.street === alley || segment.street.kind === 'alley') continue;
      const point = projectOnSegment(end, segment);
      const distance = Math.hypot(point[0] - end[0], point[1] - end[1]);
      if (Math.hypot(point[0] - start[0], point[1] - start[1]) < 8 || distance > MAX_LINK_DISTANCE) continue;
      candidates.push({ point, distance });
    }
    candidates.sort((a, b) => a.distance - b.distance || a.point[0] - b.point[0] || a.point[1] - b.point[1]);
    // Already connected to another street; no overlapping ribbon is necessary.
    if (candidates[0]?.distance < 0.5) continue;
    let points = null;
    for (const candidate of candidates.slice(0, 8)) {
      points = findPedestrianRoute(end, candidate.point, { occupancy, heightAt });
      if (points) break;
    }
    if (!points && courtyards.length < MAX_COURTYARDS) {
      const courtyard = courtyardAt(alley, occupancy, heightAt);
      if (courtyard && Math.hypot(courtyard.square.x, courtyard.square.z) + COURTYARD_RADIUS + PAVING_APRON <= profile.radius) {
        occupancy.reserveAccess(courtyard.box);
        courtyards.push(courtyard.square);
        points = courtyard.points;
      }
    }
    if (!points) continue;
    reservePedestrianRoute(occupancy, points, PEDESTRIAN_POLICY.width);
    links.push({ kind: 'walk', width: PEDESTRIAN_POLICY.width, points });
  }
  return { links, courtyards };
}
