import { beveledBox, cylinder } from '../ProceduralWorkshopGeometry.js';
import { detailedEnvelope, shadeVertices } from '../../craft/Weathering.js';
import { craft } from '../../craft/settings.generated.js';
import { addForgeAnvil, detailedProp } from '../CraftGeometry.js';
import { buildWallCourses, stackCourses } from '../ProceduralWorkshopMasonry.js';
import { createRandom, mixSeed } from '../ProceduralRandom.js';
import { beamBetween, boxFacades, facadeBeam, facadePoint } from './HouseFacade.js';

/** Keep authored masonry stacks intact; vary the visible crown only. */
export function tradeChimneyPots(architecture, authoredPots) {
  if (!architecture?.entranceTreatment) return authoredPots;
  switch (architecture.chimneyStyle) {
    case 'forge-flue': return authoredPots === 0 ? 0 : 1;
    case 'double-hearth': return 2;
    case 'stone-stack': return 1;
    case 'none': return 0;
    default: return authoredPots;
  }
}

/**
 * A coursed stone chimney stack with chunky corner quoin boulders, a stepped
 * necking band, a coping slab and clay pots.
 *
 * Each face is laid with the same packed courses as the walls, around a mortar
 * core, so the stack reads as built stone rather than a textured box.
 */
export function buildChimney(kit, { x, z, width = 0.9, depth = 0.9, y0, y1, pots = 2 }) {
  const shell = 0.2;
  const box = { x0: x - width / 2, x1: x + width / 2, z0: z - depth / 2, z1: z + depth / 2, y0, y1 };
  kit.add('mortar', beveledBox({
    width: width - shell,
    height: y1 - y0,
    depth: depth - shell,
    position: [x, (y0 + y1) / 2, z],
    detail: 1,
  }));
  const facades = boxFacades({ ...box, thickness: shell });
  for (const facade of Object.values(facades)) {
    const inset = facade.side === 'left' || facade.side === 'right' ? shell : 0;
    const centre = facadePoint(facade, facade.length / 2, 0, -shell / 2);
    for (const stone of buildWallCourses(kit.recipe, {
      width: facade.length - inset * 2,
      depth: shell,
      height: y1 - y0,
      centerX: centre[0],
      centerZ: centre[2],
      yaw: facade.yaw,
      seedOffset: kit.seedOffset(),
    })) {
      kit.add('stone', stone.translate(0, y0, 0));
    }
  }
  // Sculpted irregular corner boulders along the front and back faces of the chimney stack.
  const quoinCourses = stackCourses(
    y1 - y0,
    0.42,
    createRandom(mixSeed(kit.recipe.seed, kit.seedOffset() + 0xc413)),
  );
  for (const side of ['front', 'back']) {
    const facade = facades[side];
    for (const end of [0, 1]) {
      for (let row = 0; row < quoinCourses.length; row += 1) {
        const course = quoinCourses[row];
        const long = (row + end) % 2 === 0;
        const length = Math.min(facade.length * 0.48, long ? 0.38 : 0.26);
        const u = end === 0 ? length / 2 - 0.02 : facade.length - length / 2 + 0.02;
        kit.stone({
          width: length,
          height: course.height * 0.94,
          depth: shell + 0.07,
          position: facadePoint(facade, u, y0 + course.y, -shell / 2 + 0.035),
          rotation: [0, facade.yaw, 0],
          batter: row === 0 ? 0.14 : 0.04,
        }, { category: 'boulder', heightRatio: row / Math.max(1, quoinCourses.length) });
      }
    }
  }
  // Stepped corbelled stone necking band under the coping slab.
  kit.stone({
    width: width + 0.1,
    height: 0.13,
    depth: depth + 0.1,
    position: [x, y1 - 0.06, z],
    batter: 0.08,
  }, { category: 'coping', heightRatio: 0.94 });
  kit.stone({
    width: width + 0.22,
    height: 0.15,
    depth: depth + 0.22,
    position: [x, y1 + 0.075, z],
    batter: 0.12,
  }, { category: 'coping', heightRatio: 1 });
  const authoredPots = pots;
  pots = tradeChimneyPots(kit.recipe.houseArchitecture, pots);
  const crownSeed = kit.nextSeed;
  if (pots !== authoredPots) kit.nextSeed += 100000;
  for (let index = 0; index < pots; index += 1) {
    const offset = pots === 1 ? 0 : (index / (pots - 1) - 0.5) * width * 0.5;
    const px = x + offset;
    const pot = geometry => {
      kit.shade(geometry,'stone',1);
      if (detailedEnvelope(kit.recipe)) {
        shadeVertices(geometry,(_,y) => craft.wear.soot*Math.max(0,(y-y1-0.18)/0.42)**2);
      }
      kit.add('stone',geometry);
    };
    pot(cylinder({
      radius: 0.1,
      radiusTop: 0.09,
      radiusBottom: 0.12,
      height: 0.44,
      position: [px, y1 + 0.36, z],
      sides: 18,
    }));
    // Flared clay/stone chimney pot collar rim.
    pot(cylinder({
      radius: 0.12,
      radiusTop: 0.125,
      radiusBottom: 0.105,
      height: 0.07,
      position: [px, y1 + 0.57, z],
      sides: 18,
    }));
    // Forged iron rain/spark hood on the primary flue pot.
    if (index === 0) {
      for (const [sx, sz] of [[-0.08, -0.08], [0.08, -0.08], [0.08, 0.08], [-0.08, 0.08]]) {
        kit.add('metal', beamBetween([px + sx, y1 + 0.58, z + sz], [px + sx * 1.1, y1 + 0.72, z + sz * 1.1], 0.016));
      }
      kit.add('metal', cylinder({
        radius: 0.001,
        radiusTop: 0.015,
        radiusBottom: 0.19,
        height: 0.11,
        position: [px, y1 + 0.77, z],
        sides: 4,
        rotation: [0, Math.PI / 4, 0],
      }));
    }
  }
  // Preserve subsequent masonry seed lanes when the crown changes.
  if (pots !== authoredPots) kit.nextSeed = crownSeed + authoredPots * 2;
}

/**
 * A straight flight from `from` to `to` (world points; `to` is the top
 * landing). Stone flights are solid blocks down to `from.y`; timber flights are
 * treads on a pair of strings.
 */
export function buildStairs(kit, from, to, { width = 1.1, steps = 8, material = 'stone' } = {}) {
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  const run = Math.hypot(dx, dz);
  const yaw = Math.atan2(dx, dz);
  const rise = (to[1] - from[1]) / steps;
  const tread = run / steps;
  for (let step = 0; step < steps; step += 1) {
    const t = (step + 0.5) / steps;
    const top = from[1] + rise * (step + 1);
    const centre = [from[0] + dx * t, 0, from[2] + dz * t];
    if (material === 'stone') {
      const height = top - from[1] + 0.2;
      kit.stone({
        width,
        height,
        depth: tread * 1.04,
        position: [centre[0], top - height / 2, centre[2]],
        rotation: [0, yaw, 0],
      }, { category: 'ashlar', heightRatio: step / steps });
    } else {
      kit.add('wood', beveledBox({
        width,
        height: 0.06,
        depth: tread * 1.1,
        position: [centre[0], top - 0.03, centre[2]],
        rotation: [0, yaw, 0],
        detail: 1,
      }));
    }
  }
  if (material !== 'stone') {
    const side = [Math.cos(yaw), 0, -Math.sin(yaw)];
    for (const edge of [-1, 1]) {
      const offset = (width / 2 + 0.04) * edge;
      kit.add('wood', beamBetween(
        [from[0] + side[0] * offset, from[1] - 0.1, from[2] + side[2] * offset],
        [to[0] + side[0] * offset, to[1] - 0.05, to[2] + side[2] * offset],
        0.07,
        { depth: 0.22 },
      ));
    }
  }
}

/**
 * What a trade hangs over its door, cut in pale stone and let through the board so it shows on both
 * faces: pieces as [up, along, height, length], in metres from the board's middle.
 */
const SIGN_DEVICES = Object.freeze({
  tankard: [[-0.03, -0.03, 0.24, 0.17], [0.115, -0.03, 0.055, 0.2], [0.05, 0.105, 0.032, 0.09], [-0.09, 0.105, 0.032, 0.09], [-0.02, 0.14, 0.15, 0.032]],
  scales: [[0, 0, 0.32, 0.03], [-0.165, 0, 0.032, 0.16], [0.13, 0, 0.03, 0.42], [0.05, -0.19, 0.14, 0.014], [0.05, 0.19, 0.14, 0.014], [-0.03, -0.19, 0.036, 0.15], [-0.03, 0.19, 0.036, 0.15]],
});

/** A Skyrim-style framed signboard hung from an ornate forged-iron scroll bracket, with its trade's device. */
export function buildHangingSign(kit, facade, u, y, { out = 1.0, device = null } = {}) {
  // Wall mounting plate & horizontal cantilever bar with finial tip.
  kit.add('metal', facadeBeam(facade, [u, y - 0.52, 0.01], [u, y + 0.12, 0.01], 0.085, { proud: 0.03 }));
  kit.add('metal', facadeBeam(facade, [u, y, 0], [u, y, out + 0.12], 0.048, { proud: 0.048 }));
  // Curved forged-iron diagonal scroll brace.
  kit.add('metal', facadeBeam(facade, [u, y - 0.48, 0.02], [u, y - 0.2, out * 0.28], 0.032, { proud: 0.032 }));
  kit.add('metal', facadeBeam(facade, [u, y - 0.2, out * 0.28], [u, y, out * 0.64], 0.032, { proud: 0.032 }));
  const cz = out * 0.58;
  const boardCentre = facadePoint(facade, u, y - 0.44, cz);
  for (const offset of [-0.24, 0.24]) {
    const hook = facadePoint(facade, u, y, cz + offset);
    kit.add('metal', beamBetween(hook, [hook[0], y - 0.16, hook[2]], 0.022));
  }
  // Recessed signboard panel + heavy timber perimeter frame + iron corner straps.
  kit.add('wood', beveledBox({
    width: 0.055,
    height: 0.56,
    depth: 0.72,
    position: boardCentre,
    rotation: [0, facade.yaw, 0],
    detail: 1,
    bevelRatio: 0.14,
  }));
  for (const [up, along, height, depth] of SIGN_DEVICES[device] ?? []) {
    kit.add('stone', beveledBox({
      width: 0.084, height, depth, position: facadePoint(facade, u, y - 0.44 + up, cz + along), rotation: [0, facade.yaw, 0], detail: 1, bevelRatio: 0.2,
    }));
  }
  for (const dy of [-0.26, 0.26]) {
    kit.add('wood', beveledBox({
      width: 0.088,
      height: 0.068,
      depth: 0.76,
      position: facadePoint(facade, u, y - 0.44 + dy, cz),
      rotation: [0, facade.yaw, 0],
      detail: 1,
      bevelRatio: 0.18,
    }));
  }
  for (const dz of [-0.34, 0.34]) {
    kit.add('wood', beveledBox({
      width: 0.088,
      height: 0.58,
      depth: 0.068,
      position: facadePoint(facade, u, y - 0.44, cz + dz),
      rotation: [0, facade.yaw, 0],
      detail: 1,
      bevelRatio: 0.18,
    }));
    for (const dy of [-0.26, 0.26]) {
      kit.add('metal', beveledBox({
        width: 0.102,
        height: 0.085,
        depth: 0.11,
        position: facadePoint(facade, u, y - 0.44 + dy, cz + dz * 0.92),
        rotation: [0, facade.yaw, 0],
        detail: 1,
        bevelRatio: 0.15,
      }));
    }
  }
}

/** An open lean-to on posts against a facade, roofed with boards. */
export function buildLeanTo(kit, facade, { u0, u1, reach, high, low, posts = 3 }) {
  const corners = [
    facadePoint(facade, u0, high, 0),
    facadePoint(facade, u1, high, 0),
    facadePoint(facade, u1, low, reach),
    facadePoint(facade, u0, low, reach),
  ];
  const boards = Math.max(4, Math.round((u1 - u0) / 0.28));
  for (let index = 0; index < boards; index += 1) {
    const u = u0 + (u1 - u0) * (index + 0.5) / boards;
    kit.add('wood', facadeBeam(facade, [u, high + 0.04, -0.05], [u, low + 0.04, reach + 0.25], (u1 - u0) / boards * 0.96, { proud: 0.05 }));
  }
  kit.add('wood', beamBetween(corners[3], corners[2], 0.16, { depth: 0.2 }));
  for (let index = 0; index < posts; index += 1) {
    const u = u0 + 0.12 + (u1 - u0 - 0.24) * index / Math.max(1, posts - 1);
    const foot = facadePoint(facade, u, -0.3, reach - 0.1);
    const head = facadePoint(facade, u, low - 0.1, reach - 0.1);
    kit.add('wood', beamBetween(foot, head, 0.18));
    kit.add('wood', facadeBeam(facade, [u, low - 0.1, 0], [u, low - 0.1, reach - 0.1], 0.14, { proud: 0.14 }));
    kit.add('wood', beamBetween(
      facadePoint(facade, u, low - 0.8, reach - 0.1),
      facadePoint(facade, u, low - 0.15, reach - 0.8),
      0.1,
    ));
  }
}

/** A stone forge hearth with glowing coals, and an anvil on a timber block. */
export function buildForge(kit, facade, u, reach) {
  const hearth = facadePoint(facade, u, 0.38, reach * 0.4);
  kit.stone({
    width: 1.5,
    height: 0.9,
    depth: 1.0,
    position: [hearth[0], 0.3, hearth[2]],
    rotation: [0, facade.yaw, 0],
  }, { category: 'ashlar', heightRatio: 0.2 });
  for (let index = 0; index < 7; index += 1) {
    const coal = facadePoint(facade, u + (kit.random() - 0.5) * 0.8, 0.78, reach * 0.4 + (kit.random() - 0.5) * 0.5);
    kit.add('glow', beveledBox({
      width: 0.16 + kit.random() * 0.1,
      height: 0.07,
      depth: 0.14 + kit.random() * 0.1,
      position: coal,
      rotation: [0, kit.random() * Math.PI, 0],
      detail: 1,
      bevelRatio: 0.3,
    }));
  }
  const anvil = facadePoint(facade, u + 1.6, 0, reach * 0.55);
  if (detailedProp(kit)) return addForgeAnvil(kit,anvil,facade.yaw);
  kit.add('wood', cylinder({ radius: 0.24, height: 0.5, position: [anvil[0], 0.25, anvil[2]], sides: 10 }));
  kit.add('metal', beveledBox({ width: 0.22, height: 0.2, depth: 0.5, position: [anvil[0], 0.6, anvil[2]], rotation: [0, facade.yaw, 0], detail: 1 }));
  kit.add('metal', beveledBox({ width: 0.3, height: 0.12, depth: 0.72, position: [anvil[0], 0.76, anvil[2]], rotation: [0, facade.yaw, 0], detail: 1 }));
}

/** A raised plank deck on posts. Boards run across x with ragged ends. */
export function buildDeck(kit, { x0, x1, z0, z1, y }) {
  const board = 0.3;
  for (let x = x0; x < x1 - 0.05; x += board + 0.03) {
    const start = z0 - kit.random() * 0.35;
    const end = z1 + kit.random() * 0.35;
    kit.add('wood', beveledBox({
      width: board,
      height: 0.07,
      depth: end - start,
      position: [x + board / 2, y - 0.035, (start + end) / 2],
      detail: 1,
      bevelRatio: 0.15,
    }));
  }
  for (const z of [z0 + 0.2, z1 - 0.2]) {
    kit.add('wood', beamBetween([x0, y - 0.16, z], [x1, y - 0.16, z], 0.2));
    for (let x = x0 + 0.2; x <= x1 - 0.1; x += 1.6) {
      kit.add('wood', beamBetween([x, -0.4, z], [x, y - 0.25, z], 0.2));
    }
  }
}
