import * as THREE from 'three/webgpu';
import { boulder } from '../gen/iceKit.js';
import { bellCluster, lanternCap, loamMound } from './umbraFungus.js';

/**
 * What grows between Umbra'kor's fungi: curled fronds, spore threads under the great caps, and the patches of
 * loam and stones on which wild growth stands beside a street. Colours are the reference ones (GlowTone).
 */

const TAU = Math.PI * 2;
const P = (x, y, z) => ({ x, y, z });
const linear = (hex) => new THREE.Color(hex).toArray();
const FROND = linear('#6fd0ff'), BEAD = linear('#79e3c4'), PALE = linear('#e6fff6');
const mixed = (a, b, t, k) => a.map((channel, axis) => (channel + (b[axis] - channel) * t) * k);

/**
 * A tapering tube along `path`, which stays in the upright plane of `heading`.
 * @param {{ along: number, up: number, r: number, color: number[] }[]} path metres out and up from `at`
 */
function planeTube(at, heading, path, sides) {
  const positions = [], tint = [], index = [], dx = Math.cos(heading), dz = Math.sin(heading);
  path.forEach(({ along, up, r, color }, s) => {
    const before = path[Math.max(0, s - 1)], after = path[Math.min(path.length - 1, s + 1)];
    const ta = after.along - before.along, tu = after.up - before.up, length = Math.hypot(ta, tu) || 1;
    for (let k = 0; k < sides; k += 1) {
      const angle = k / sides * TAU, inPlane = Math.cos(angle) * r, across = Math.sin(angle) * r;
      const a = along - tu / length * inPlane, u = up + ta / length * inPlane;
      positions.push(at.x + dx * a - dz * across, at.y + u, at.z + dz * a + dx * across);
      tint.push(...color);
      if (s === path.length - 1) continue;
      const own = s * sides + k, next = s * sides + (k + 1) % sides;
      index.push(own, next, own + sides, next, next + sides, own + sides);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** A tuft of `count` fronds still rolled at the tip, dark at the foot and lit in the curl. */
export function curlFronds(at, count, range, size = 1) {
  const turn = range(0, TAU);
  return Array.from({ length: count }, (_, index) => {
    const heading = turn + (index + range(-0.3, 0.3)) / count * TAU, tall = range(0.26, 0.62) * size;
    const lean = range(0.12, 0.34) * tall, curl = tall * range(0.15, 0.22), girth = range(0.009, 0.014) * size;
    const path = [];
    for (let s = 0; s <= 5; s += 1) {
      const t = s / 5;
      path.push({ along: lean * t * t, up: tall * t, r: girth * (1.5 - t * 0.5), color: mixed(FROND, PALE, 0.1, 0.06 + 0.26 * t * t) });
    }
    // The roll: a spiral that starts where the stalk points and closes on itself.
    for (let s = 1; s <= 13; s += 1) {
      const t = s / 13, angle = Math.PI - t * TAU * 1.45, reach = curl * (1 - t * 0.82);
      path.push({ along: lean + curl + Math.cos(angle) * reach, up: tall + Math.sin(angle) * reach, r: girth * (1 - t * 0.35), color: mixed(FROND, PALE, 0.15 + t * 0.4, 0.34 + 0.85 * t) });
    }
    path.push({ ...path.at(-1), r: 0 });
    return planeTube(at, heading, path, 5);
  });
}

/** Threads hung in a ring of `radius` under a great cap, each with beads of light down to the drop at its end. */
export function sporeThreads(at, radius, count, range, size = 1) {
  return Array.from({ length: count }, (_, index) => {
    const angle = index / count * TAU + range(-0.12, 0.12), out = radius * range(0.72, 1), length = range(0.35, 1.25) * size;
    const sway = range(-0.1, 0.1) * size, path = [], steps = 12;
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps, bead = s === steps - 1 ? 0.026 : s % 4 === 3 ? 0.013 : 0.0045;
      path.push({ along: sway * Math.sin(t * Math.PI), up: -length * (s >= steps - 1 ? 0.95 + (s - steps + 1) * 0.05 : t * 0.98), r: s === steps ? 0 : bead * size,
        color: mixed(BEAD, PALE, bead > 0.01 ? 0.35 : 0.1, bead > 0.01 ? 1.1 : 0.3) });
    }
    return planeTube(P(at.x + Math.cos(angle) * out, at.y + 0.02 * size, at.z + Math.sin(angle) * out), angle + Math.PI / 2, path, 5);
  });
}

/** Wild growth at the side of a way: a cushion of loam and stones with a troop of caps, tufts of bells and fronds on it. */
export function fungusPatch(b, at, range) {
  const seed = Math.abs(Math.round(at.x * 17 + at.z * 31)) + 3;
  const { geometry, groundAt } = loamMound(P(at.x, at.y - 0.025, at.z), range(0.55, 0.72), range(0.5, 0.62), range(0.07, 0.1), seed);
  b.prop('loam', geometry, 0xffffff, 1.9);
  const turn = range(0, TAU);
  const spot = (angle, out) => { const x = at.x + Math.cos(turn + angle) * out, z = at.z + Math.sin(turn + angle) * out; return P(x, groundAt(x, z) - 0.03, z); };
  for (let index = 0; index < 5; index += 1) {
    const tall = index === 0 ? range(0.7, 1.15) : index === 1 ? range(0.4, 0.65) : range(0.12, 0.34);
    b.prop('fungus', lanternCap(spot(index * 2.4, index ? range(0.16, 0.36) : 0.04), tall, tall * range(0.26, 0.42), range), 0xffffff, 0.85);
  }
  for (const angle of [1.1, 3.5]) b.prop('fungus', bellCluster(spot(angle, range(0.24, 0.4)), 5 + Math.floor(range(0, 4)), range), 0xffffff, 0.8);
  for (const angle of [2.2, 5]) b.prop('fungus', curlFronds(spot(angle, range(0.22, 0.36)), 5, range), 0xffffff, 0.75);
  for (let stone = 0; stone < 9; stone += 1) {
    const angle = stone / 9 * TAU + range(-0.25, 0.25), wide = range(0.06, 0.19), out = range(0.48, 0.64);
    b.prop('masonry', boulder(P(at.x + Math.cos(angle) * out, at.y, at.z + Math.sin(angle) * out), wide, wide * 0.6, wide * 0.8, { seed: seed + stone, blocky: 0.5, yaw: angle, maxDetail: 1 }), 0xffffff, 1.5);
  }
}
