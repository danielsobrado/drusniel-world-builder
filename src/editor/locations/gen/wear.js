import * as THREE from 'three/webgpu';
import { valueNoise3 } from './noise.js';

/**
 * Wear for what is drawn as a few large faces: the faces are split, then every point is moved and toned by a noise
 * of its own place. Faces that share an edge split it alike and move it alike, so nothing comes apart.
 */

const span = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** A corner is `[x, y, z, tone]`. */
const between = (a, b) => a.map((value, index) => (value + b[index]) / 2);

/** Splits a triangle at the middle of its longest edge until no edge is longer than `edge`, and gives each part to `put`. */
export function splitLong(a, b, c, edge, put) {
  const [ab, bc, ca] = [span(a, b), span(b, c), span(c, a)], longest = Math.max(ab, bc, ca);
  if (longest <= edge) { put(a, b, c); return; }
  const [from, to, other] = longest === ab ? [a, b, c] : longest === bc ? [b, c, a] : [c, a, b], middle = between(from, to);
  splitLong(from, middle, other, edge, put);
  splitLong(middle, to, other, edge, put);
}

/** How far a point is moved, between -0.5 and 0.5 each way; `scale` is how often it turns in a metre. */
export function wander([x, y, z], scale, seed) {
  return [0, 1, 2].map((axis) => valueNoise3(x * scale, y * scale, z * scale, seed + axis * 101) - 0.5);
}

/**
 * A worn copy of a prop's geometry: no edge quite straight, no face quite flat, and its colour uneven.
 * @param {THREE.BufferGeometry} geometry
 * @param {{ seed: number, edge?: number, amount?: number, scale?: number, stain?: number }} options `edge`: the longest edge left;
 *   `amount`: metres a point may move in all; `stain`: how much darker its darkest parts are
 */
export function worn(geometry, { seed, edge = 0.35, amount = 0.05, scale = 2.6, stain = 0.35 }) {
  const { position, tint } = (geometry.index ? geometry.toNonIndexed() : geometry).attributes, positions = [], tints = [];
  const corner = (index) => [position.getX(index), position.getY(index), position.getZ(index), tint ? tint.getX(index) : 1];
  const put = (...corners) => {
    for (const point of corners) {
      const moved = wander(point, scale, seed), tone = point[3] * (1 - stain * valueNoise3(point[0] * 1.9, point[1] * 1.9, point[2] * 1.9, seed + 7));
      positions.push(...moved.map((by, axis) => point[axis] + by * amount));
      tints.push(tone, tone, tone);
    }
  };
  for (let index = 0; index < position.count; index += 3) splitLong(corner(index), corner(index + 1), corner(index + 2), edge, put);
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  result.setAttribute('tint', new THREE.Float32BufferAttribute(tints, 3));
  result.computeVertexNormals();
  return result;
}
