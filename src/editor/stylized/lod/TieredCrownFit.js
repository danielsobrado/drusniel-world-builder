import * as THREE from 'three/webgpu';

const SIDES = 7;
/** Keeps a bare tier wrapped around its trunk instead of collapsing to a line. */
const MINIMUM_RADIUS = 0.035;
/** Silhouette cells across the crown. Triangles are sampled at least this finely. */
const CROWN_CELLS = 128;
const MAXIMUM_TRIANGLE_STEPS = 128;
/** A one-sided crown reaches up to its full width from the trunk, on either side. */
const GRID_COLUMNS = CROWN_CELLS * 2 + 3;
/** The thinnest plate a sparse tier becomes, as a share of its full height. */
const MINIMUM_SOLIDITY = 0.12;
const AXIS_SLICE = 0.05;
/** Above the root flare and usually below the branches. */
const STEM_SLICE = [0.05, 0.25];

/** Crown cells seen along one horizontal direction, so overlapping leaves count once. */
class SilhouetteGrid {
  constructor(minY, height, cell) {
    this.minY = minY;
    this.cell = cell;
    this.rows = Math.ceil(height / cell) + 1;
    this.cells = new Uint8Array(this.rows * GRID_COLUMNS);
  }

  /** Returns 1 for a newly covered cell. */
  add(across, y) {
    const row = Math.min(this.rows - 1, Math.max(0, Math.round((y - this.minY) / this.cell)));
    const column = Math.min(GRID_COLUMNS - 1, Math.max(0, Math.round(across / this.cell) + CROWN_CELLS + 1));
    const key = row * GRID_COLUMNS + column;
    if (this.cells[key]) return 0;
    this.cells[key] = 1;
    return 1;
  }
}

function partPositions(parts, kind) {
  return parts.filter(part => part.kind === kind).map(part => part.geometry.getAttribute('position'));
}

/** Straight line through the trunk's foot and tip. Branches would pull a bounds centre off it. */
export function resolveTrunkAxis(parts, trunkBounds) {
  const { min, max } = trunkBounds;
  const slice = (max.y - min.y) * AXIS_SLICE;
  const ends = [{ x: 0, z: 0, n: 0 }, { x: 0, z: 0, n: 0 }];
  for (const position of partPositions(parts, 'trunk')) {
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      const end = y <= min.y + slice ? ends[0] : y >= max.y - slice ? ends[1] : null;
      if (!end) continue;
      end.x += position.getX(i); end.z += position.getZ(i); end.n++;
    }
  }
  const center = trunkBounds.getCenter(new THREE.Vector3());
  const [foot, tip] = ends.map(end => end.n ? { x: end.x / end.n, z: end.z / end.n } : center);
  const height = Math.max(0.001, max.y - min.y);
  return y => {
    const t = THREE.MathUtils.clamp((y - min.y) / height, 0, 1);
    return { x: foot.x + (tip.x - foot.x) * t, z: foot.z + (tip.z - foot.z) * t };
  };
}

/** The trunk's own thickness: the median ignores the few branch vertices this low. */
export function measureTrunkDiameter(parts, trunkBounds, axis) {
  const { min, max } = trunkBounds;
  const [low, high] = STEM_SLICE.map(share => min.y + (max.y - min.y) * share);
  const distances = [];
  for (const position of partPositions(parts, 'trunk')) {
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      if (y < low || y > high) continue;
      const at = axis(y);
      distances.push(Math.hypot(position.getX(i) - at.x, position.getZ(i) - at.z));
    }
  }
  if (!distances.length) return Infinity;
  distances.sort((a, b) => a - b);
  return distances[distances.length >> 1] * 2;
}

/** Moves geometry built around x = z = 0 onto the trunk axis, lean included. */
export function followAxis(geometry, axis) {
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const at = axis(position.getY(i));
    position.setX(i, position.getX(i) + at.x);
    position.setZ(i, position.getZ(i) + at.z);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function forEachSurfacePoint(geometry, spacing, visit) {
  const position = geometry.getAttribute('position');
  const index = geometry.index;
  const count = index?.count ?? position.count;
  const corner = [0, 1, 2].map(() => new THREE.Vector3());
  for (let i = 0; i + 2 < count; i += 3) {
    for (let c = 0; c < 3; c++) corner[c].fromBufferAttribute(position, index ? index.getX(i + c) : i + c);
    const longest = Math.max(corner[0].distanceTo(corner[1]), corner[1].distanceTo(corner[2]),
      corner[2].distanceTo(corner[0]));
    const steps = THREE.MathUtils.clamp(Math.ceil(longest / spacing), 1, MAXIMUM_TRIANGLE_STEPS);
    for (let a = 0; a <= steps; a++) {
      for (let b = 0; b <= steps - a; b++) {
        const u = a / steps, v = b / steps, w = 1 - u - v;
        visit(corner[0].x * u + corner[1].x * v + corner[2].x * w,
          corner[0].y * u + corner[1].y * v + corner[2].y * w,
          corner[0].z * u + corner[1].z * v + corner[2].z * w);
      }
    }
  }
}

/** Width of a tier's base seen from the side, averaged over the x and z views. */
function silhouetteWidth(radii) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  radii.forEach((radius, side) => {
    const angle = side / SIDES * Math.PI * 2;
    const x = Math.sin(angle) * radius, z = Math.cos(angle) * radius;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  });
  return (maxX - minX + maxZ - minZ) / 2;
}

/**
 * One cone per profile tier, each side reaching as far as the source foliage
 * does in that direction at that height, so bare and one-sided crowns stay so.
 * A tier with too little foliage to fill its cone becomes a flatter plate
 * around that foliage, which keeps a sparse crown's width without its bulk.
 */
export function buildFittedTiers(parts, profile, { crownWidth, crownHeight, leafCenter, axis }) {
  const cell = crownWidth / CROWN_CELLS;
  const tiers = profile.tiers.map(([offsetY, , heightScale]) => {
    const height = crownHeight * heightScale;
    const centerY = leafCenter.y + offsetY * crownHeight;
    return { height, baseY: centerY - height / 2, weightedY: 0, weight: 0,
      reachSquared: (crownWidth * MINIMUM_RADIUS) ** 2,
      radii: new Float64Array(SIDES).fill(crownWidth * MINIMUM_RADIUS) };
  }).sort((a, b) => a.baseY - b.baseY);

  const grids = [0, 1].map(() => new SilhouetteGrid(leafCenter.y - crownHeight / 2, crownHeight, cell));
  for (const part of parts) {
    if (part.kind !== 'leaf') continue;
    forEachSurfacePoint(part.geometry, cell, (x, y, z) => {
      let tier = tiers[0];
      for (const candidate of tiers) if (y >= candidate.baseY) tier = candidate;
      const at = axis(y);
      const dx = x - at.x, dz = z - at.z;
      const added = grids[0].add(dx, y) + grids[1].add(dz, y);
      tier.weightedY += y * added;
      tier.weight += added;
      // Most points are inside every side's reach, so skip their angle.
      const distanceSquared = dx * dx + dz * dz;
      if (distanceSquared <= tier.reachSquared) return;
      // ConeGeometry places side k at (sin, cos) of its angle.
      const side = (Math.round(Math.atan2(dx, dz) / (Math.PI * 2) * SIDES) + SIDES) % SIDES;
      const distance = Math.sqrt(distanceSquared);
      if (distance <= tier.radii[side]) return;
      tier.radii[side] = distance;
      tier.reachSquared = Math.min(...tier.radii) ** 2;
    });
  }

  return tiers.map(({ height: fullHeight, baseY, radii, weightedY, weight }, index) => {
    const width = silhouetteWidth(radii);
    // The part of this cone not covered by the next one up.
    const band = Math.min(fullHeight, (tiers[index + 1]?.baseY ?? Infinity) - baseY);
    const visibleArea = width * band * (1 - band / fullHeight / 2);
    const foliageArea = weight / 2 * cell * cell;
    const coverage = foliageArea / visibleArea;
    // A sparse tier's plate matches the foliage area exactly. Nearly full tiers ease into a whole cone.
    const solidity = weight === 0 ? 1 : THREE.MathUtils.clamp(THREE.MathUtils.lerp(
      foliageArea / (width * fullHeight / 2), coverage, THREE.MathUtils.smoothstep(coverage, 0.6, 1),
    ), MINIMUM_SOLIDITY, 1);
    const height = fullHeight * solidity;
    const centerY = weight === 0 ? baseY + fullHeight / 2
      : THREE.MathUtils.clamp(weightedY / weight, baseY + height / 2, baseY + fullHeight - height / 2);
    const indexed = new THREE.ConeGeometry(1, height, SIDES, 1, false);
    const geometry = indexed.toNonIndexed();
    indexed.dispose();
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), z = position.getZ(i);
      const side = (Math.round(Math.atan2(x, z) / (Math.PI * 2) * SIDES) + SIDES) % SIDES;
      position.setXYZ(i, x * radii[side], position.getY(i) + centerY, z * radii[side]);
    }
    return followAxis(geometry, axis);
  });
}
