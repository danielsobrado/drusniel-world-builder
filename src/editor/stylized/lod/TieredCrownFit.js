import * as THREE from 'three/webgpu';

const SIDES = 7;
/** Keeps a bare tier wrapped around its trunk instead of collapsing to a line. */
const MINIMUM_RADIUS = 0.035;
/** Large source triangles can cross a tier without a vertex in it. */
const TRIANGLE_STEPS = 4;
const TRIANGLE_POINTS = (TRIANGLE_STEPS + 1) * (TRIANGLE_STEPS + 2) / 2;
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

function forEachSurfacePoint(geometry, visit) {
  const position = geometry.getAttribute('position');
  const index = geometry.index;
  const count = index?.count ?? position.count;
  const corner = [0, 1, 2].map(() => new THREE.Vector3());
  const edge = new THREE.Vector3(), normal = new THREE.Vector3();
  for (let i = 0; i + 2 < count; i += 3) {
    for (let c = 0; c < 3; c++) corner[c].fromBufferAttribute(position, index ? index.getX(i + c) : i + c);
    edge.subVectors(corner[2], corner[0]);
    normal.subVectors(corner[1], corner[0]).cross(edge);
    // Area seen from the side, averaged over the x and z views.
    const sideArea = (Math.abs(normal.x) + Math.abs(normal.z)) / 4 / TRIANGLE_POINTS;
    for (let a = 0; a <= TRIANGLE_STEPS; a++) {
      for (let b = 0; b <= TRIANGLE_STEPS - a; b++) {
        const u = a / TRIANGLE_STEPS, v = b / TRIANGLE_STEPS, w = 1 - u - v;
        visit(corner[0].x * u + corner[1].x * v + corner[2].x * w,
          corner[0].y * u + corner[1].y * v + corner[2].y * w,
          corner[0].z * u + corner[1].z * v + corner[2].z * w, sideArea);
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
  const tiers = profile.tiers.map(([offsetY, , heightScale]) => {
    const height = crownHeight * heightScale;
    const centerY = leafCenter.y + offsetY * crownHeight;
    return { height, baseY: centerY - height / 2, sideArea: 0, weightedY: 0, weight: 0,
      radii: new Float64Array(SIDES).fill(crownWidth * MINIMUM_RADIUS) };
  }).sort((a, b) => a.baseY - b.baseY);

  for (const part of parts) {
    if (part.kind !== 'leaf') continue;
    forEachSurfacePoint(part.geometry, (x, y, z, sideArea) => {
      let tier = tiers[0];
      for (const candidate of tiers) if (y >= candidate.baseY) tier = candidate;
      tier.sideArea += sideArea;
      tier.weightedY += y;
      tier.weight++;
      const at = axis(y);
      const dx = x - at.x, dz = z - at.z;
      // ConeGeometry places side k at (sin, cos) of its angle.
      const side = (Math.round(Math.atan2(dx, dz) / (Math.PI * 2) * SIDES) + SIDES) % SIDES;
      tier.radii[side] = Math.max(tier.radii[side], Math.hypot(dx, dz));
    });
  }

  return tiers.map(({ height: fullHeight, baseY, radii, sideArea, weightedY, weight }) => {
    const meanRadius = radii.reduce((sum, radius) => sum + radius, 0) / SIDES;
    const solidity = weight === 0 ? 1
      : THREE.MathUtils.clamp(sideArea / (meanRadius * fullHeight), MINIMUM_SOLIDITY, 1);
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
