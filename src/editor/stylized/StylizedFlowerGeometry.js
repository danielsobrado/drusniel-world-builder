import * as THREE from 'three/webgpu';

// One instance is a clump of three flowers of one species. Each flower is two
// crossed side cards (stem, leaves, head profile) and its head seen from above,
// laid flat at the top of the stem so the meadow reads as heads facing the sky.
// UVs are species-column-local: cards u 0..0.5, heads u 0.5..1 / v 0.75..1
// (scripts/generate-meadow-flower-atlas.py paints that layout).
const CLUMP = [
  { x: 0, z: 0, height: 1, yaw: 0.3, tilt: [0.12, -0.08] },
  { x: 0.2, z: -0.09, height: 0.82, yaw: 1.4, tilt: [-0.18, 0.1] },
  { x: -0.13, z: 0.18, height: 0.68, yaw: 2.3, tilt: [0.06, 0.2] },
];
const HEAD_HEIGHT = 0.945;

function buildClump() {
  const positions = [];
  const uvs = [];
  const indices = [];
  const quad = (corners, uvCorners) => {
    const start = positions.length / 3;
    for (const corner of corners) positions.push(corner.x, corner.y, corner.z);
    for (const uvCorner of uvCorners) uvs.push(...uvCorner);
    indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
  };
  for (const flower of CLUMP) {
    const half = flower.height / 8;
    for (const yaw of [flower.yaw, flower.yaw + Math.PI / 2]) {
      const dx = Math.cos(yaw) * half;
      const dz = Math.sin(yaw) * half;
      quad([
        new THREE.Vector3(flower.x - dx, 0, flower.z - dz),
        new THREE.Vector3(flower.x + dx, 0, flower.z + dz),
        new THREE.Vector3(flower.x - dx, flower.height, flower.z - dz),
        new THREE.Vector3(flower.x + dx, flower.height, flower.z + dz),
      ], [[0, 0], [0.5, 0], [0, 1], [0.5, 1]]);
    }
    const rotation = new THREE.Euler(flower.tilt[0], flower.yaw, flower.tilt[1]);
    const centre = new THREE.Vector3(flower.x, flower.height * HEAD_HEIGHT, flower.z);
    // Counter-clockwise from above, so the head's normal points up.
    quad([[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([x, z]) => new THREE.Vector3(x * half, 0, z * half)
      .applyEuler(rotation).add(centre)), [[0.5, 0.75], [1, 0.75], [0.5, 1], [1, 1]]);
  }
  return { positions, uvs, indices };
}

const CLUMP_GEOMETRY = buildClump();

export function createFlowerClumpGeometry(maxInstances) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CLUMP_GEOMETRY.positions), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(CLUMP_GEOMETRY.uvs), 2));
  geometry.setIndex(CLUMP_GEOMETRY.indices);
  geometry.computeVertexNormals();
  geometry.setAttribute(
    'instanceBase',
    new THREE.InstancedBufferAttribute(new Float32Array(maxInstances * 3), 3),
  );
  geometry.setAttribute(
    'instanceParams',
    new THREE.InstancedBufferAttribute(new Float32Array(maxInstances * 4), 4),
  );
  geometry.instanceCount = 0;
  return geometry;
}

// The vertex shader places every instance, so the cross's own positions say
// nothing about where flowers are drawn. Bounds always come from the scatter;
// an empty scatter (a chunk of open sea) gets empty bounds rather than stale
// ones from the chunk this slot held before.
export function setFlowerGeometryBounds(geometry, {
  chunkWorldSize,
  minimumHeight,
  maximumHeight,
  maximumSize,
  windPadding = 1,
}) {
  if (!Number.isFinite(minimumHeight) || !Number.isFinite(maximumHeight)) {
    geometry.boundingBox = new THREE.Box3();
    geometry.boundingSphere = new THREE.Sphere();
    return false;
  }
  const half = chunkWorldSize / 2 + maximumSize + Math.max(1, windPadding);
  geometry.boundingBox = new THREE.Box3(
    new THREE.Vector3(-half, minimumHeight - 1, -half),
    new THREE.Vector3(half, maximumHeight + maximumSize + 2, half),
  );
  geometry.boundingSphere = new THREE.Sphere();
  geometry.boundingBox.getBoundingSphere(geometry.boundingSphere);
  return true;
}
