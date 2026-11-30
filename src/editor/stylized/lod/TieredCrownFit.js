import * as THREE from 'three/webgpu';

const SIDES = 7;
/** Keeps a bare tier wrapped around its trunk instead of collapsing to a line. */
const MINIMUM_RADIUS = 0.035;
/** Silhouette cells across the crown. Triangles are sampled at least this finely. */
const CROWN_CELLS = 64;
const MAXIMUM_TRIANGLE_STEPS = 96;
/** Keeps a cell key unique: no crown is this many cells tall or wide. */
const CELL_STRIDE = 1 << 16;
/** The thinnest plate a sparse tier becomes, as a share of its full height. */
const MINIMUM_SOLIDITY = 0.12;
const AXIS_SLICE = 0.05;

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
      // Occupied cells seen along z and along x, so overlapping leaves count once.
      silhouettes: [new Set(), new Set()],
      radii: new Float64Array(SIDES).fill(crownWidth * MINIMUM_RADIUS) };
  }).sort((a, b) => a.baseY - b.baseY);

  for (const part of parts) {
    if (part.kind !== 'leaf') continue;
    forEachSurfacePoint(part.geometry, cell, (x, y, z) => {
      let tier = tiers[0];
      for (const candidate of tiers) if (y >= candidate.baseY) tier = candidate;
      const at = axis(y);
      const dx = x - at.x, dz = z - at.z;
      const row = Math.round(y / cell) * CELL_STRIDE;
      const before = tier.silhouettes[0].size + tier.silhouettes[1].size;
      tier.silhouettes[0].add(row + Math.round(dx / cell));
      tier.silhouettes[1].add(row + Math.round(dz / cell));
      const added = tier.silhouettes[0].size + tier.silhouettes[1].size - before;
      tier.weightedY += y * added;
      tier.weight += added;
      // ConeGeometry places side k at (sin, cos) of its angle.
      const side = (Math.round(Math.atan2(dx, dz) / (Math.PI * 2) * SIDES) + SIDES) % SIDES;
      tier.radii[side] = Math.max(tier.radii[side], Math.hypot(dx, dz));
    });
  }

  return tiers.map(({ height: fullHeight, baseY, radii, weightedY, weight }, index) => {
    const meanRadius = radii.reduce((sum, radius) => sum + radius, 0) / SIDES;
    // The part of this cone not covered by the next one up.
    const band = Math.min(fullHeight, (tiers[index + 1]?.baseY ?? Infinity) - baseY);
    const coneArea = meanRadius * band * (2 - band / fullHeight);
    const foliageArea = weight / 2 * cell * cell;
    const solidity = weight === 0 ? 1 : THREE.MathUtils.clamp(foliageArea / coneArea, MINIMUM_SOLIDITY, 1);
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
