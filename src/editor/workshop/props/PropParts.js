import { addCooperage, detailedProp, addFasteners } from '../CraftGeometry.js';
import * as THREE from 'three/webgpu';
import {
  applyWorkshopProjectedUv,
  beveledBox,
  cylinder,
  normalizeGeometry,
  transformGeometry,
} from '../ProceduralWorkshopGeometry.js';
import { FOLIAGE_BASE_COLOR } from '../ProceduralWorkshopMaterials.js';
import { beamBetween } from '../village/HouseFacade.js';

/**
 * Parts shared by the village props. Every builder takes the shared build kit
 * (`HouseKit`) so props get the same material families, deterministic seeding
 * and structure tagging as the houses.
 */

/** A lathe-turned solid, the profile given as [radius, y] pairs from bottom to top. */
export function lathe(profile, { sides = 16, position = [0, 0, 0], rotation = [0, 0, 0] } = {}) {
  const points = profile.map(([radius, y]) => new THREE.Vector2(Math.max(0.001, radius), y));
  return applyWorkshopProjectedUv(transformGeometry(
    normalizeGeometry(new THREE.LatheGeometry(points, sides)),
    { position, rotation },
  ));
}

/** A flat ring (washer) lying in the XZ plane: hoops, well copings, wheel rims. */
export function ring({ inner, outer, height, position = [0, 0, 0], rotation = [0, 0, 0], sides = 24 }) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outer, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, inner, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: sides });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, -height / 2, 0);
  return applyWorkshopProjectedUv(transformGeometry(normalizeGeometry(geometry), { position, rotation }));
}

/**
 * A coopered barrel: bulged staves, iron hoops and a sunken head. `lying`
 * turns it on its side along X.
 */
export function barrel(kit, { x = 0, y = 0, z = 0, radius = 0.3, height = 0.8, lying = false, yaw = 0 }) {
  if (detailedProp(kit)) return addCooperage(kit, x, y, z, radius, height, lying, yaw);
  const bulge = radius;
  const end = radius * 0.84;
  const profile = [];
  const steps = 8;
  for (let index = 0; index <= steps; index += 1) {
    const t = index / steps;
    profile.push([end + (bulge - end) * Math.sin(Math.PI * t), height * t]);
  }
  const rotation = lying ? [0, yaw, Math.PI / 2] : [0, yaw, 0];
  const origin = new THREE.Vector3(x, y + (lying ? radius : 0), z);
  // Lathe profiles grow from y = 0; centre them so a lying barrel pivots about its middle.
  const centred = (geometry) => geometry.translate(0, -height / 2, 0);
  const place = (geometry) => transformGeometry(geometry, {
    position: [origin.x, origin.y + (lying ? 0 : height / 2), origin.z],
    rotation,
  });
  kit.add('wood', place(centred(lathe([[0.001, 0], ...profile, [0.001, height]], { sides: 18 }))));
  for (const t of [0.1, 0.34, 0.66, 0.9]) {
    const hoopRadius = end + (bulge - end) * Math.sin(Math.PI * t) + 0.008;
    kit.add('metal', place(ring({ inner: hoopRadius - 0.012, outer: hoopRadius + 0.006, height: 0.04, position: [0, height * t - height / 2, 0] })));
  }
}

/** A plank crate: a box with proud corner posts and rims. */
export function crate(kit, { x = 0, y = 0, z = 0, size = 0.6, height = size, yaw = 0 }) {
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
    new THREE.Vector3(1, 1, 1),
  );
  const add = (geometry) => kit.add('wood', geometry?.applyMatrix4(matrix));
  add(beveledBox({ width: size - 0.04, height: height - 0.04, depth: size - 0.04, position: [0, height / 2, 0], detail: 1, bevelRatio: 0.03 }));
  const h = size / 2 - 0.02;
  const post = 0.06;
  for (const [cx, cz] of [[-h, -h], [h, -h], [h, h], [-h, h]]) {
    add(beamBetween([cx, 0, cz], [cx, height, cz], post));
  }
  for (const level of [post / 2, height - post / 2]) {
    add(beamBetween([-h, level, h], [h, level, h], post * 0.8));
    add(beamBetween([-h, level, -h], [h, level, -h], post * 0.8));
    add(beamBetween([h, level, -h], [h, level, h], post * 0.8));
    add(beamBetween([-h, level, -h], [-h, level, h], post * 0.8));
  }
}

/**
 * A tapered four-sided Nordic wrought-iron hanging lantern whose suspension
 * ring sits at `top`: vented pagoda hood with spire finial, flared corner
 * ribs, leaded X-mullion glazing bars over recessed amber glass, and a turned
 * acorn drip-finial underneath.
 */
export function lantern(kit, { x = 0, top = 1, z = 0, size = 0.28, height = 0.44 }) {
  const topHalf = size * 0.56;
  const botHalf = size * 0.38;
  const bodyTop = top - 0.14;
  const bodyBottom = bodyTop - height;

  // Forged suspension ring + smooth turned chimney vent cap & stepped pagoda hood.
  kit.add('metal', ring({ inner: 0.022, outer: 0.042, height: 0.018, position: [x, top - 0.025, z], rotation: [Math.PI / 2, 0, 0], sides: 20 }));
  kit.add('metal', lathe([
    [0.001, 0.145],
    [0.014, 0.125],
    [0.04, 0.1],
    [0.028, 0.082],
    [0.068, 0.056],
    [0.055, 0.042],
  ], { sides: 18, position: [x, bodyTop, z] }));
  kit.add('metal', lathe([
    [0.064, 0.055],
    [topHalf * 1.18, 0.015],
    [topHalf * 1.38, 0],
    [topHalf * 1.05, -0.012],
  ], { sides: 4, position: [x, bodyTop, z], rotation: [0, Math.PI / 4, 0] }));
  // Molded upper and lower iron cage collars.
  kit.add('metal', beveledBox({ width: topHalf * 2.16, height: 0.028, depth: topHalf * 2.16, position: [x, bodyTop - 0.01, z], detail: 1, bevelRatio: 0.15 }));
  kit.add('metal', beveledBox({ width: botHalf * 2.22, height: 0.03, depth: botHalf * 2.22, position: [x, bodyBottom + 0.005, z], detail: 1, bevelRatio: 0.15 }));

  // Recessed tapered amber-glow glazing core (slightly inset behind the iron mullions).
  kit.add('glow', cylinder({
    radius: topHalf,
    radiusTop: topHalf * 1.12,
    radiusBottom: botHalf * 1.1,
    height: height * 0.88,
    position: [x, (bodyTop + bodyBottom) / 2, z],
    sides: 4,
    rotation: [0, Math.PI / 4, 0],
  }));

  // 4 tapered forged iron corner ribs + delicate X-mullion glazing bars on every face.
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < 4; i += 1) {
    const [sx, sz] = corners[i];
    const [nx, nz] = corners[(i + 1) % 4];
    const b0 = [x + sx * botHalf, bodyBottom, z + sz * botHalf];
    const t0 = [x + sx * topHalf, bodyTop, z + sz * topHalf];
    const b1 = [x + nx * botHalf, bodyBottom, z + nz * botHalf];
    const t1 = [x + nx * topHalf, bodyTop, z + nz * topHalf];
    kit.add('metal', beamBetween(b0, t0, 0.022));
    // Subtle corner hood spur curl at the eave.
    kit.add('metal', beamBetween(t0, [x + sx * (topHalf + 0.045), bodyTop + 0.032, z + sz * (topHalf + 0.045)], 0.016));
    // Delicate leaded cross-mullions across each glazed face.
    kit.add('metal', beamBetween(b0, t1, 0.012));
    kit.add('metal', beamBetween(b1, t0, 0.012));
  }

  // Smooth turned drip-base and acorn drop finial underneath.
  kit.add('metal', lathe([
    [botHalf * 1.1, 0],
    [botHalf * 0.72, -0.04],
    [0.032, -0.065],
    [0.042, -0.095],
    [0.018, -0.13],
    [0.001, -0.145],
  ], { sides: 18, position: [x, bodyBottom, z] }));
}

/** A spoked cart wheel standing in the YZ plane, centred at (x, radius, z). */
export function wheel(kit, { x, z, radius = 0.55, width = 0.09, spokes = 8 }) {
  const centre = [x, radius, z];
  if (detailedProp(kit)) {
    const face = x + Math.sign(x || 1)*width;
    addFasteners(kit, [[face,radius,z]], 0, 0.03);
    for (const side of [-1,1]) {
      kit.add('metal', ring({ inner:0.086, outer:0.099, height:0.021,
        position:[x+side*width*0.77,radius,z], rotation:[0,0,Math.PI/2], sides:16 }));
    }
  }
  kit.add('wood', ring({ inner: radius - 0.07, outer: radius, height: width, position: centre, rotation: [0, 0, Math.PI / 2], sides: 28 }));
  kit.add('metal', ring({ inner: radius - 0.005, outer: radius + 0.015, height: width * 0.8, position: centre, rotation: [0, 0, Math.PI / 2], sides: 28 }));
  kit.add('wood', cylinder({ radius: 0.09, height: width * 2, position: centre, rotation: [0, 0, Math.PI / 2], sides: 12 }));
  for (let index = 0; index < spokes; index += 1) {
    const angle = Math.PI * 2 * index / spokes;
    kit.add('wood', beamBetween(
      [x, radius + Math.sin(angle) * 0.08, z + Math.cos(angle) * 0.08],
      [x, radius + Math.sin(angle) * (radius - 0.06), z + Math.cos(angle) * (radius - 0.06)],
      0.045,
    ));
  }
}

const FOLIAGE_BASE = new THREE.Color(FOLIAGE_BASE_COLOR);

/**
 * Vertex colour that renders as `rgb` (linear) under the foliage material.
 * That material's green base multiplies every leaf's vertex colour, which is
 * right for ivy but turns every blossom green; dividing it out lets a flower
 * keep its own hue while sharing the family's single draw part.
 */
export function bloomColor([r, g, b]) {
  return [r / FOLIAGE_BASE.r, g / FOLIAGE_BASE.g, b / FOLIAGE_BASE.b];
}
