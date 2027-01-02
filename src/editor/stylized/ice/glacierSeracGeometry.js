import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createFracturedRockGeometry } from '../alpine/alpineRockGeometry.js';

/**
 * What a glacier breaks into, as rows: blocks split off along crevasses, each with its half `size`, where its middle
 * stands (`at`; the ground cuts in near y = 0.25), and its `turn` (lean in x, yaw, lean in z). The first is the main one.
 */
const SHAPES = Object.freeze([
  // Crevasse wall: slabs still standing side by side, parted and broken off at different heights.
  [
    { size: [0.92, 0.95, 0.42], at: [0, 0.45, 0], turn: [0.1, 0, -0.05] },
    { size: [0.66, 0.66, 0.34], at: [0.22, 0.3, 0.66], turn: [0.24, 0.16, 0.06] },
    { size: [0.36, 0.3, 0.3], at: [-0.72, 0.24, 0.68], turn: [0.3, 0.8, 0.35] },
  ],
  // Icefall: blocks that toppled against each other.
  [
    { size: [0.7, 0.85, 0.62], at: [-0.18, 0.42, 0], turn: [-0.12, 0.4, 0.2] },
    { size: [0.58, 0.5, 0.46], at: [0.66, 0.28, 0.16], turn: [0.3, 1.1, -0.42] },
    { size: [0.36, 0.32, 0.4], at: [0.06, 0.24, 0.84], turn: [0.5, 0.3, 0.2] },
  ],
  // Tower: one tall block with what fell from it.
  [
    { size: [0.74, 1.16, 0.66], at: [0, 0.5, 0], turn: [0.06, 0.2, -0.09] },
    { size: [0.4, 0.3, 0.34], at: [0.84, 0.24, 0.34], turn: [0.25, 0.9, -0.3] },
    { size: [0.28, 0.24, 0.3], at: [-0.3, 0.23, 0.86], turn: [-0.3, 0.2, 0.4] },
  ],
  // Fallen slab, half buried, with a broken corner.
  [
    { size: [1.05, 0.42, 0.74], at: [0, 0.3, 0], turn: [0.14, 0.1, 0.3] },
    { size: [0.42, 0.34, 0.36], at: [-0.8, 0.26, 0.6], turn: [0.4, 0.7, -0.2] },
  ],
]);

export const GLACIER_SERAC_KINDS = SHAPES.length;

/** Subdivision of the main block and of the lesser ones, near and far. */
const DETAIL = Object.freeze({ near: [8, 4], far: [3, 1] });

function roll(seed, salt) {
  const n = Math.sin(seed * 127.1 + salt * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

/** The faces a block broke along: steep walls at uneven angles and a slanting top with its crest levelled, never a point. */
function breakPlanes(seed) {
  const walls = Array.from({ length: 5 }, (_, i) => {
    const angle = (i + (roll(seed, i) - 0.5) * 0.55) / 5 * Math.PI * 2;
    const rise = (roll(seed, 10 + i) - 0.35) * 0.3;
    return [Math.cos(angle), rise, Math.sin(angle), 0.62 + roll(seed, 20 + i) * 0.16];
  });
  const fall = roll(seed, 30) * Math.PI * 2;
  const top = (turn, lean, dist) => [Math.cos(fall + turn) * lean, 1, Math.sin(fall + turn) * lean, dist];
  return [...walls, top(0, 0.3, 0.74), top(2.4, 0.55, 0.86), top(0, 0, 0.8)].map(([x, y, z, dist]) => {
    const length = Math.hypot(x, y, z);
    return [x / length, y / length, z / length, dist];
  });
}

function buildBlock({ size, at, turn }, seed, detail) {
  const split = roll(seed, 40) * Math.PI;
  const geometry = createFracturedRockGeometry({
    size,
    seed,
    planes: breakPlanes(seed),
    shatter: 0.1,
    // Yearly layers, and a split or two that never opened.
    strataFreq: 3.4,
    strataDepth: 0.035,
    strataTilt: [0.12, -0.08],
    baseFlare: 0.08,
    cleaveSmooth: 0.05,
    chipDepth: 0.06,
    cracks: [
      [Math.cos(split), 0.15, Math.sin(split), 0.2, 0.05, 0.1],
      [Math.cos(split + 1.3), -0.2, Math.sin(split + 1.3), -0.28, 0.04, 0.07],
    ],
  }, detail);
  return geometry.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(1, 1, 1),
  ));
}

/** A broken group of glacier ice, with `seracHeight01` from its foot (0) to its highest edge (1). */
export function createGlacierSeracGeometry(kind, lowDetail = false) {
  const shape = kind % SHAPES.length;
  const [main, lesser] = lowDetail ? DETAIL.far : DETAIL.near;
  const blocks = SHAPES[shape].map((block, i) => buildBlock(block, 31 + shape * 42 + i * 11, i ? lesser : main));
  const geometry = mergeGeometries(blocks);
  for (const block of blocks) block.dispose();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const { position } = geometry.attributes;
  const top = geometry.boundingBox.max.y;
  const height01 = Float32Array.from({ length: position.count }, (_, i) => Math.min(1, Math.max(0, position.getY(i) / top)));
  geometry.setAttribute('seracHeight01', new THREE.BufferAttribute(height01, 1));
  return geometry;
}
