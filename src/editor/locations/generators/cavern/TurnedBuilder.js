import * as THREE from 'three/webgpu';

/**
 * A builder that turns what is drawn through it by `yaw` about `at`, so a district
 * written facing one way can stand at any angle. Props, lights and walkable ground
 * turn together. With no turn it is the builder itself.
 */
export function turned(b, at, yaw = 0) {
  if (!yaw) return b;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const matrix = new THREE.Matrix4().makeTranslation(at.x, 0, at.z)
    .multiply(new THREE.Matrix4().makeRotationY(yaw))
    .multiply(new THREE.Matrix4().makeTranslation(-at.x, 0, -at.z));
  const point = ({ x, y, z }) => ({ x: at.x + (x - at.x) * c + (z - at.z) * s, y, z: at.z - (x - at.x) * s + (z - at.z) * c });
  return {
    seed: b.seed,
    random: () => b.random(),
    range: (lo, hi) => b.range(lo, hi),
    terrainAt(x, y, z, reach) {
      const p = point({ x, y, z });
      return b.terrainAt(p.x, y, p.z, reach);
    },
    prop(material, geometry, ...rest) {
      const parts = Array.isArray(geometry) ? geometry : [geometry];
      for (const part of parts) part.applyMatrix4(matrix);
      b.prop(material, parts, ...rest);
    },
    station: (kind, p, own = 0) => b.station(kind, point(p), own + yaw),
    light: (p, ...rest) => b.light(point(p), ...rest),
    flame: (p, ...rest) => b.flame(point(p), ...rest),
    nav: {
      block: (p, ...rest) => b.nav.block(point(p), ...rest),
      addDisc: (p, ...rest) => b.nav.addDisc(point(p), ...rest),
      addRect: (p, halfLength, halfWidth, own = 0) => b.nav.addRect(point(p), halfLength, halfWidth, own - yaw),
      addSegment: (from, to, width) => b.nav.addSegment(point(from), point(to), width),
    },
  };
}

/** Where `turned` puts a point given as an offset from `at`. */
export function turnedPoint(at, yaw, [dx, dy, dz]) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: at.x + dx * c + dz * s, y: at.y + dy, z: at.z - dx * s + dz * c };
}
