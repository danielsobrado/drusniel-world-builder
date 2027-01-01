import * as THREE from 'three/webgpu';
import { longestEdge, PRISM, softNormals, wornPoints } from '../../craft/CutStone.js';
import { splitLong, wander } from './wear.js';

/** The stone rule of `craft/CutStone.js` for the prisms of `propKit.js`: reshaped where they stand, at no more triangles unless long. */

/** Materials that are cut stone, and how roughly: fine carving is worn about half as much as masonry. */
const CUT = Object.freeze({ masonry: 1, carved: 0.55 });
/** A masonry edge longer than `edge` also wanders, by up to `amount` metres in all, in no more than `parts`. */
const LONG = Object.freeze({ edge: 0.85, parts: 3, amount: 0.024, scale: 2.1 });
const FIRST = Array.from({ length: 24 }, (_, point) => PRISM.indexOf(point));

/** Cuts a prism of `propKit.js` as a stone of `material`; anything else is given back as it is. */
export function cutStone(geometry, material) {
  const rough = CUT[material], { prism } = geometry.userData, { position } = geometry.attributes;
  if (!rough || !prism || geometry.index || geometry.attributes.tint || position.count !== PRISM.length) return geometry;
  const points = wornPoints(FIRST.map((index) => [position.getX(index), position.getY(index), position.getZ(index)]), prism.seed, rough);
  const normals = softNormals(points), seed = prism.seed & 0xffff, positions = [], turned = [];
  // A corner is its place and its normal; splitting an edge halves them all.
  const corner = (index) => [...points[PRISM[index]], ...normals[PRISM[index]]];
  const put = (split) => (...corners) => {
    for (const [x, y, z, ...normal] of corners) {
      // Inwards: against the normal, by what the noise of its place says.
      const inwards = split ? (wander([x, y, z], LONG.scale, seed)[0] + 0.5) * LONG.amount * rough : 0, length = Math.hypot(...normal) || 1;
      positions.push(...[x, y, z].map((value, axis) => value - normal[axis] / length * inwards));
      turned.push(...normal.map((value) => value / length));
    }
  };
  const longest = longestEdge(points);
  const long = rough === 1 && longest > LONG.edge, most = Math.max(LONG.edge, longest / LONG.parts);
  for (let index = 0; index < PRISM.length; index += 3) {
    const corners = [corner(index), corner(index + 1), corner(index + 2)];
    if (long) splitLong(...corners, most, put(true)); else put(false)(...corners);
  }
  const cut = new THREE.BufferGeometry();
  cut.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  cut.setAttribute('normal', new THREE.Float32BufferAttribute(turned, 3));
  return cut;
}
