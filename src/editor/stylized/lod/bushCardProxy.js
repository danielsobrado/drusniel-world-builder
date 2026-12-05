import * as THREE from 'three/webgpu';

/**
 * Shrubs whose fronds, canes or sprays five lobes cannot draw (vegetation LOD gallery,
 * 2026-12-05: fitted-lobe silhouette IoU 0.15–0.37 against a 0.4 floor). Their proxy keeps
 * the largest of their own leaf cards instead and wears the near material, so tone and
 * motion match across the swap. A row per mesh file, never a family-wide switch: the rest
 * of each family fits its lobes.
 */
export const CARD_PROXY_MESHES = Object.freeze(new Set([
  'bush.glb',
  'bush-tropical-palm-shrub-01.glb',
  'bush-arid-ocotillo-01.glb',
  'bush-meadow-scan-01.glb',
]));

export function usesCardProxy(scenePath) {
  return CARD_PROXY_MESHES.has(String(scenePath ?? '').split(/[\\/]/).pop());
}

// Plain or interleaved attributes both read through these, denormalized.
const COMPONENT = ['getX', 'getY', 'getZ', 'getW'];

/** Share of a mesh's card area its proxy keeps: below this, sparse sprays lose their outline. */
export const CARD_PROXY_AREA_SHARE = 0.75;

/**
 * A mesh's largest triangles, at least `minTriangles` and on until they hold `areaShare` of
 * its area, every vertex attribute kept, in source order.
 */
export function createBushCardProxyGeometry(source, minTriangles, areaShare = CARD_PROXY_AREA_SHARE) {
  const flat = source.index ? source.toNonIndexed() : source;
  const position = flat.getAttribute('position');
  const triangles = position.count / 3;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const area = new Float32Array(triangles);
  for (let t = 0; t < triangles; t += 1) {
    a.fromBufferAttribute(position, t * 3);
    b.fromBufferAttribute(position, t * 3 + 1).sub(a);
    c.fromBufferAttribute(position, t * 3 + 2).sub(a);
    area[t] = b.cross(c).length();
  }
  const order = [...area.keys()].sort((left, right) => area[right] - area[left]);
  const target = area.reduce((sum, value) => sum + value, 0) * areaShare;
  let count = 0;
  for (let held = 0; count < triangles && (count < minTriangles || held < target); count += 1) held += area[order[count]];
  const keep = order.slice(0, count).sort((left, right) => left - right);
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(flat.attributes)) {
    const size = attribute.itemSize;
    const array = new Float32Array(keep.length * 3 * size);
    keep.forEach((t, k) => {
      for (let v = 0; v < 3; v += 1) {
        for (let i = 0; i < size; i += 1) array[(k * 3 + v) * size + i] = attribute[COMPONENT[i]](t * 3 + v);
      }
    });
    geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  if (flat !== source) flat.dispose();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData.proxyKind = 'leaf-cards';
  return geometry;
}
