import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { valueNoise3 } from '../locations/gen/noise.js';
import { ROLE } from '../people/PeopleParts.js';

/**
 * Animals from a few measures: a body drawn along its spine, legs under it, and what tells one kind from another. They
 * look down +z with their feet at 0, in metres, and carry the attributes of a person (figureGeometry), so that `Crowd`
 * and the people's materials draw them too. Back, belly and mane are dyed as cloth, trimming and hair; `limb` is how far a
 * vertex goes with the near fore and off hind leg, the off fore and near hind, and the head, and `hinge` where it turns.
 *
 * A plan: `back` the height of the back, `long` from rump to chest, `girth` half the body's height; `neck` its length and
 * rise in degrees; `head` its length and half its width; `legs` half their thickness above and below; `ears`, `tail`
 * (length, half thickness, rise in degrees), and, for those that have them, `hump`, `mane`, `antlers`, `palmate`, `horns`,
 * `tusks`, `fangs`, `beard`. `body` is 'bird' or 'spider' for those on another plan.
 */

const UP = new THREE.Vector3(0, 1, 0), DARK = 0x1a1614, BONE = 0xb8ac90, HORN = 0x6a5c48;
const STILL = [0, 0, 0], HEAD = [0, 0, 1];
/** Shares of its radius a hide is uneven by, and how much darker its stains are. */
const UNEVEN = 0.1, STAIN = 0.32;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const rise = (degrees, length) => { const a = THREE.MathUtils.degToRad(degrees); return V(0, Math.sin(a) * length, Math.cos(a) * length); };

class Beast {
  constructor() { this.parts = []; }

  /** @param {THREE.BufferGeometry} geometry @param {{ role?: (point: number[], normal: number[]) => number, colour?: number, limb?: number[], hinge?: number[], worn?: number }} look */
  add(geometry, { role = () => ROLE.own, colour = 0xffffff, limb = STILL, hinge = [0, 0], worn = 0 }) {
    const { position, normal } = geometry.attributes, { count } = position, own = new THREE.Color(colour), tint = new Float32Array(count * 4), limbs = new Float32Array(count * 4), hinges = new Float32Array(count);
    for (let index = 0; index < count; index += 1) {
      const at = [position.getX(index), position.getY(index), position.getZ(index)], out = [normal.getX(index), normal.getY(index), normal.getZ(index)];
      const stain = 1 - STAIN * valueNoise3(at[0] * 9, at[1] * 9, at[2] * 9, 41), kind = role(at, out);
      tint.set([own.r * stain, own.g * stain, own.b * stain, kind], index * 4);
      limbs.set([...limb, hinge[0]], index * 4);
      hinges[index] = hinge[1];
      if (worn) position.setXYZ(index, ...at.map((value, axis) => value + out[axis] * (valueNoise3(at[0] * 7, at[1] * 7, at[2] * 7, 17) - 0.5) * 2 * worn));
    }
    geometry.deleteAttribute('uv');
    geometry.setAttribute('tint', new THREE.BufferAttribute(tint, 4));
    geometry.setAttribute('limb', new THREE.BufferAttribute(limbs, 4));
    geometry.setAttribute('hinge', new THREE.BufferAttribute(hinges, 1));
    this.parts.push(geometry);
  }

  /** A skin drawn over rings: `[centre, half width, half height]` each, closed at both ends. */
  hide(rings, look, sides = 10) {
    const positions = [], indices = [], last = rings.length - 1;
    rings.forEach(([centre, wide, high], index) => {
      const along = rings[Math.min(last, index + 1)][0].clone().sub(rings[Math.max(0, index - 1)][0]).normalize();
      const up = UP.clone().sub(along.clone().multiplyScalar(UP.dot(along))).normalize(), side = new THREE.Vector3().crossVectors(up, along);
      for (let step = 0; step < sides; step += 1) {
        const angle = Math.PI * 2 * step / sides;
        positions.push(...centre.clone().addScaledVector(side, Math.cos(angle) * wide).addScaledVector(up, Math.sin(angle) * high));
      }
    });
    for (let index = 0; index < last; index += 1) for (let step = 0; step < sides; step += 1) {
      const a = index * sides + step, b = index * sides + (step + 1) % sides;
      indices.push(a, b, b + sides, a, b + sides, a + sides);
    }
    for (const [ring, back] of [[0, true], [last, false]]) {
      const middle = positions.length / 3;
      positions.push(...rings[ring][0]);
      for (let step = 0; step < sides; step += 1) { const a = ring * sides + step, b = ring * sides + (step + 1) % sides; indices.push(middle, ...(back ? [b, a] : [a, b])); }
    }
    const made = new THREE.BufferGeometry();
    made.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    made.setIndex(indices);
    made.computeVertexNormals();
    this.add(made, look);
  }

  /** A straight piece from one point to another. */
  rod(from, to, [thick, thin], look, sides = 6) {
    const along = to.clone().sub(from), made = new THREE.CylinderGeometry(thin, thick, along.length(), sides, 1);
    made.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, along.clone().normalize())).translate(...from.clone().add(to).multiplyScalar(0.5));
    this.add(made, look);
  }

  ball(at, radii, look, detail = [8, 6]) {
    this.add(new THREE.SphereGeometry(1, ...detail).scale(...radii).translate(...at), look);
  }

  build() {
    const whole = mergeGeometries(this.parts);
    if (!whole) throw new Error('An animal could not be put together.');
    return whole;
  }
}

const both = (make) => { for (const side of [-1, 1]) make(side); };
/** Belly below, back above. */
const hideOf = (middle) => ([, y], [, up]) => (up < -0.35 && y < middle ? ROLE.trim : ROLE.cloth);

function fourLegged(plan) {
  const { back, long, girth, neck: [neckLong, neckRise], head: [headLong, headWide], legs: [thigh, shank], ears, tail, hump = 0, mane = 0 } = plan;
  const beast = new Beast(), middle = back - girth, belly = hideOf(middle), wide = girth * 0.82;
  const coat = { role: belly, worn: girth * UNEVEN }, hip = -long / 2, chest = long / 2;
  // Slender animals are drawn in behind the ribs, heavy ones are not.
  const tuck = THREE.MathUtils.clamp(0.36 - girth / long * 0.9, 0.02, 0.2);
  beast.hide([
    [V(0, middle + girth * 0.34, hip - girth * 0.46), wide * 0.16, girth * 0.2], [V(0, middle + girth * 0.24, hip - girth * 0.36), wide * 0.55, girth * 0.56], [V(0, middle + girth * 0.1, hip - girth * 0.06), wide * 0.9, girth * 0.88],
    [V(0, middle + girth * 0.03, hip + long * 0.16), wide * 0.97, girth * 0.95], [V(0, middle + girth * tuck, -long * 0.04), wide * (1 - tuck), girth * (0.96 - tuck)],
    [V(0, middle - girth * 0.04 + hump * 0.5, chest - long * 0.24), wide, girth * 1.02 + hump * 0.5], [V(0, middle + hump * 0.35 + girth * 0.04, chest - girth * 0.02), wide * 0.84, girth * 0.94 + hump * 0.35],
    [V(0, middle + girth * 0.14, chest + girth * 0.32), wide * 0.5, girth * 0.6], [V(0, middle + girth * 0.18, chest + girth * 0.46), wide * 0.2, girth * 0.28],
  ], coat);

  // Head and neck turn together, to graze and to look up.
  const root = V(0, middle + girth * 0.35 + hump * 0.4, chest - girth * 0.1), nape = root.clone().add(rise(neckRise, neckLong + girth * 0.3)), hinge = [root.y, root.z], goes = { limb: HEAD, hinge };
  const droop = Math.min(24, neckRise * 0.45), muzzle = nape.clone().add(rise(-droop, headLong)), between = (t, lift = 0) => nape.clone().lerp(muzzle, t).add(V(0, lift, 0));
  const throat = Math.max(headWide * 0.95, girth * 0.42);
  beast.hide([[root.clone().add(V(0, -girth * 0.14, -girth * 0.1)), wide * 0.62, girth * 0.74], [root.clone().lerp(nape, 0.5), (wide * 0.5 + throat) / 2, girth * 0.28 + throat * 0.6], [nape.clone().add(V(0, 0, headLong * 0.04)), throat * 0.86, throat]], { ...coat, ...goes });
  beast.hide([
    [between(-0.2), headWide * 0.6, headWide * 0.7], [between(0.06, headWide * 0.1), headWide * 1.06, headWide * 1.14], [between(0.36, headWide * 0.04), headWide * 0.92, headWide * 0.95],
    [between(0.6, -headWide * 0.1), headWide * 0.56, headWide * 0.6], [between(0.94, -headWide * 0.16), headWide * 0.4, headWide * 0.42], [between(1, -headWide * 0.16), headWide * 0.2, headWide * 0.24],
  ], { role: ([, y], [, up]) => (up < -0.2 && y < between(0.5).y ? ROLE.trim : ROLE.cloth), ...goes }, 8);
  beast.ball(between(1.01, -headWide * 0.04), [headWide * 0.2, headWide * 0.17, headWide * 0.16], { colour: DARK, ...goes }, [6, 4]);
  both((side) => {
    beast.ball(between(0.34, headWide * 0.42).add(V(side * headWide * 0.8, 0, 0)), [headWide * 0.13, headWide * 0.17, headWide * 0.17], { colour: DARK, ...goes }, [6, 4]);
    const foot = between(0.02, headWide * 0.82).add(V(side * headWide * 0.62, 0, 0)), tip = foot.clone().add(V(side * ears[0] * 0.42, ears[0] * 0.85, -ears[0] * 0.2));
    beast.hide([[foot.clone().add(V(0, -ears[1] * 0.5, 0)), ears[1], ears[1] * 0.5], [foot.clone().lerp(tip, 0.5), ears[1] * 0.85, ears[1] * 0.35], [tip, ears[1] * 0.12, ears[1] * 0.1]], { role: () => ROLE.cloth, ...goes }, 6);
  });

  const root2 = V(0, middle + girth * 0.42, hip - girth * 0.26), end = root2.clone().add(V(0, Math.sin(THREE.MathUtils.degToRad(tail[2])) * tail[0], -Math.cos(THREE.MathUtils.degToRad(tail[2])) * tail[0]));
  beast.hide([[root2, tail[1] * 0.5, tail[1] * 0.5], [root2.clone().lerp(end, 0.3), tail[1] * 0.9, tail[1] * 0.9], [root2.clone().lerp(end, 0.7).add(V(0, -tail[0] * 0.06, 0)), tail[1], tail[1]], [end, tail[1] * 0.16, tail[1] * 0.16]],
    { role: plan.tailOf ?? (() => ROLE.cloth) }, 7);

  for (const [fore, z] of [[true, chest - girth * 0.22], [false, hip + girth * 0.22]]) both((side) => {
    const x = side * wide * 0.62, top = middle - girth * 0.06, knee = top * 0.47, bend = fore ? thigh * 0.25 : -thigh * 1.3;
    // Legs across from one another go together.
    const limb = fore === (side > 0) ? [1, 0, 0] : [0, 1, 0], look = { limb, hinge: [top, z] };
    beast.hide([[V(x * 0.86, top + girth * 0.2, z), thigh * 1.15, thigh * (fore ? 1.5 : 2)], [V(x, (top + knee) / 2 + thigh * 0.2, z + (fore ? 0 : thigh * 0.5)), thigh, thigh * (fore ? 1.15 : 1.5)], [V(x, knee, z + bend), shank * 1.2, shank * 1.3], [V(x, knee * 0.42, z + bend * 0.5), shank, shank], [V(x, shank * 0.7, z + shank * 0.2), shank * 1.05, shank * 1.1]],
      { role: () => ROLE.cloth, ...look }, 7);
    beast.ball(V(x * 0.94, top + girth * 0.1, z + (fore ? 0 : girth * 0.08)), [wide * 0.42, girth * (fore ? 0.66 : 0.74), girth * (fore ? 0.42 : 0.56)], { role: () => ROLE.cloth }, [8, 6]);
    beast.ball(V(x, shank * 0.62, z + shank * 0.7), [shank * 1.25, shank * 0.66, shank * 1.75], { colour: DARK, ...look }, [7, 4]);
  });

  // A mane stands along the neck and the shoulders.
  if (mane) {
    beast.hide([[between(-0.02, headWide * 0.5), headWide * 0.3, mane * 0.5], [root.clone().lerp(nape, 0.55).add(V(0, girth * 0.22, -girth * 0.1)), throat * 0.7, mane], [root.clone().add(V(0, girth * 0.36, -girth * 0.35)), wide * 0.5, mane * 1.1]].reverse(), { role: () => ROLE.hair, ...goes, worn: mane * 0.3 }, 7);
    beast.hide([[V(0, middle + girth * 0.92, hip + long * 0.35), wide * 0.14, mane * 0.28], [V(0, middle + girth * 0.9 + hump, chest - long * 0.22), wide * 0.36, mane * 0.8], [V(0, middle + girth * 0.8 + hump * 0.7, chest), wide * 0.42, mane * 0.9]], { role: () => ROLE.hair, worn: mane * 0.3 }, 7);
  }
  const brow = between(0.06, headWide * 1.02);
  if (plan.antlers) both((side) => antler(beast, brow.clone().add(V(side * headWide * 0.4, 0, 0)), side, plan.antlers, plan.palmate, goes));
  if (plan.horns) both((side) => {
    let from = brow.clone().add(V(side * headWide * 0.36, 0, 0));
    for (let part = 0; part < 4; part += 1) {
      const bow = 70 + part * 42, to = from.clone().add(rise(bow, plan.horns / 4)).add(V(side * plan.horns * 0.05 * part, 0, 0)), thick = headWide * 0.3;
      beast.rod(from, to, [thick * (1 - part * 0.22), thick * (0.78 - part * 0.22)], { colour: HORN, ...goes });
      from = to;
    }
  });
  if (plan.beard) beast.rod(between(0.72, -headWide * 0.5), between(0.66, -headWide * 0.5 - plan.beard), [headWide * 0.24, headWide * 0.03], { role: () => ROLE.trim, ...goes }, 5);
  const teeth = (size, at, way) => both((side) => beast.rod(between(at, -headWide * 0.38).add(V(side * headWide * 0.36, 0, 0)), between(at, -headWide * 0.38 + way * size).add(V(side * headWide * 0.5, 0, size * 0.25)), [size * 0.15, size * 0.02], { colour: BONE, ...goes }, 5));
  if (plan.tusks) teeth(plan.tusks, 0.82, 1);
  if (plan.fangs) teeth(plan.fangs, 0.8, -1);
  return beast.build();
}

function antler(beast, foot, side, span, palmate, goes) {
  const look = { colour: BONE, ...goes }, thick = span * 0.034;
  let from = foot;
  for (const [out, up, back, tine] of [[0.12, 0.26, -0.12, 0.2], [0.15, 0.28, -0.06, 0.2], [0.08, 0.26, 0.04, 0.17]]) {
    const to = from.clone().add(V(side * out * span * (palmate ? 1.7 : 1), up * span * (palmate ? 0.5 : 1), back * span));
    beast.rod(from, to, [thick, thick * 0.82], look, 5);
    beast.rod(to, to.clone().add(V(side * 0.02 * span, tine * 0.6 * span, tine * span)), [thick * 0.7, thick * 0.1], look, 5);
    from = to;
  }
  if (!palmate) { beast.rod(from, from.clone().add(V(side * 0.05 * span, 0.2 * span, -0.08 * span)), [thick * 0.7, thick * 0.1], look, 5); return; }
  beast.ball(foot.clone().lerp(from, 0.72), [span * 0.2, span * 0.045, span * 0.17], look);
  for (const along of [0.5, 0.72, 0.95]) beast.rod(foot.clone().lerp(from, along), foot.clone().lerp(from, along).add(V(side * 0.12 * span, 0.2 * span, 0)), [thick * 0.8, thick * 0.1], look, 5);
}

function bird({ back, long, girth, neck: [neckLong, neckRise], head: [headLong, headWide], legs: [leg], tail }) {
  const beast = new Beast(), middle = back - girth, belly = hideOf(middle), chest = long * 0.4;
  beast.hide([[V(0, middle + girth * 0.5, -long * 0.5), girth * 0.2, girth * 0.2], [V(0, middle + girth * 0.2, -long * 0.24), girth * 0.75, girth * 0.76], [V(0, middle, long * 0.08), girth * 0.92, girth], [V(0, middle + girth * 0.16, chest), girth * 0.5, girth * 0.62]], { role: belly, worn: girth * 0.06 });
  const root = V(0, middle + girth * 0.32, chest * 0.72), crown = root.clone().add(rise(neckRise, neckLong + girth * 0.5)), goes = { limb: HEAD, hinge: [root.y, root.z] };
  beast.hide([[root, girth * 0.48, girth * 0.5], [root.clone().lerp(crown, 0.6), headWide * 1.05, headWide * 1.1], [crown, headWide, headWide * 1.05], [crown.clone().add(V(0, 0, headLong * 0.6)), headWide * 0.5, headWide * 0.55]], { role: () => ROLE.cloth, ...goes }, 8);
  beast.rod(crown.clone().add(V(0, -headWide * 0.1, headLong * 0.5)), crown.clone().add(V(0, -headWide * 0.35, headLong * 1.25)), [headWide * 0.34, headWide * 0.04], { colour: 0xb88a3c, ...goes }, 5);
  beast.ball(crown.clone().add(V(0, headWide * 1.05, headLong * 0.1)), [headWide * 0.2, headWide * 0.55, headWide * 0.85], { role: () => ROLE.hair, ...goes }, [6, 4]);
  beast.ball(crown.clone().add(V(0, -headWide * 0.95, headLong * 0.55)), [headWide * 0.2, headWide * 0.42, headWide * 0.22], { role: () => ROLE.hair, ...goes }, [5, 4]);
  both((side) => {
    beast.ball(crown.clone().add(V(side * headWide * 0.86, headWide * 0.2, headLong * 0.28)), [headWide * 0.14, headWide * 0.18, headWide * 0.18], { colour: DARK, ...goes }, [5, 4]);
    beast.ball(V(side * girth * 0.8, middle + girth * 0.18, -long * 0.06), [girth * 0.22, girth * 0.56, long * 0.32], { role: () => ROLE.cloth }, [8, 5]);
    const top = V(side * girth * 0.4, middle - girth * 0.5, 0), foot = V(side * girth * 0.4, leg, 0), look = { colour: 0xa8843c, limb: side > 0 ? [1, 0, 0] : [0, 1, 0], hinge: [top.y, 0] };
    beast.rod(top, foot, [leg * 1.2, leg], look, 5);
    for (const [x, z] of [[0, 2.8], [1.6, 2.2], [-1.6, 2.2], [0, -1.8]]) beast.rod(foot, foot.clone().add(V(x * leg, -leg * 0.6, z * leg * 1.3)), [leg * 0.7, leg * 0.4], look, 4);
  });
  const fan = V(0, middle + girth * 0.5, -long * 0.42);
  beast.hide([[fan, tail[1] * 0.5, tail[1] * 0.4], [fan.clone().add(V(0, Math.sin(THREE.MathUtils.degToRad(tail[2])) * tail[0], -Math.cos(THREE.MathUtils.degToRad(tail[2])) * tail[0])), tail[1] * 0.35, tail[1] * 1.3]], { role: () => ROLE.cloth }, 7);
  return beast.build();
}

function spider({ back, long, girth }) {
  const beast = new Beast(), middle = back * 0.62, hairy = { role: () => ROLE.cloth, worn: girth * 0.08 };
  beast.hide([[V(0, middle + girth * 0.3, -long * 0.98), girth * 0.14, girth * 0.14], [V(0, middle + girth * 0.36, -long * 0.78), girth * 0.82, girth * 0.76], [V(0, middle + girth * 0.34, -long * 0.45), girth, girth * 0.92], [V(0, middle + girth * 0.1, -long * 0.12), girth * 0.5, girth * 0.46], [V(0, middle, 0), girth * 0.24, girth * 0.22]], { ...hairy, role: ([x, , z], [, up]) => (up > 0.4 && Math.abs(x) < girth * 0.3 && Math.abs(Math.sin(z * 9)) > 0.4 ? ROLE.hair : ROLE.cloth) }, 12);
  beast.ball(V(0, middle, long * 0.24), [girth * 0.62, girth * 0.42, girth * 0.72], { role: () => ROLE.trim });
  both((side) => {
    for (const [x, y, size] of [[0.14, 0.34, 0.09], [0.34, 0.28, 0.065], [0.22, 0.46, 0.05]]) beast.ball(V(side * girth * x, middle + girth * y * 0.8, long * 0.24 + girth * 0.6), [girth * size, girth * size, girth * size], { colour: 0x2a0808 }, [6, 4]);
    beast.rod(V(side * girth * 0.16, middle - girth * 0.12, long * 0.24 + girth * 0.6), V(side * girth * 0.1, middle - girth * 0.6, long * 0.24 + girth * 0.82), [girth * 0.12, girth * 0.02], { colour: DARK }, 5);
    for (let row = 0; row < 4; row += 1) {
      const way = [0.95, 0.35, -0.3, -0.95][row], hip = V(side * girth * 0.4, middle, long * (0.36 - row * 0.1)), reach = girth * (row === 1 || row === 2 ? 2.5 : 2.7);
      const knee = V(side * reach * 0.52, back * 1.12, hip.z + way * reach * 0.42), shin = V(side * reach * 0.86, back * 0.52, hip.z + way * reach * 0.78), foot = V(side * reach, 0.02, hip.z + way * reach);
      const look = { role: () => ROLE.cloth, limb: (row + (side > 0 ? 0 : 1)) % 2 ? [0.6, 0, 0] : [0, 0.6, 0], hinge: [hip.y, hip.z] };
      beast.rod(hip, knee, [girth * 0.16, girth * 0.11], look);
      beast.rod(knee, shin, [girth * 0.115, girth * 0.08], { ...look, role: () => ROLE.trim });
      beast.rod(shin, foot, [girth * 0.08, girth * 0.02], look);
    }
  });
  return beast.build();
}

const BODIES = { bird, spider };

/** @param {object} plan from `species.*.plan` in config/wildlife.yaml */
export const beastGeometry = (plan) => (BODIES[plan.body] ?? fourLegged)(plan);
