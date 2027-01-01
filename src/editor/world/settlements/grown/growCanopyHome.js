import { GrownMesh, add, lerp, polar, scaled } from './GrownMesh.js';
import { CANOPY_HOME, HOME_BAYS, HOME_BAY_ANGLE, HOME_FURNITURE, homeStep } from './canopyHomeForm.js';
import { growBay, growRail } from './growWalls.js';
import { growCrown, growLeafRoof } from './growLeaves.js';
import { growFurniture, growLantern } from './growFurniture.js';
import { GROWN_PALETTE as P } from './grownPalette.js';

const { trunk, deck, room, roof, crown, stair, landing, rail } = CANOPY_HOME;
const ROOTS = 9, BRACES = 9;

/** The canopy home (canopyHomeForm) as a mesh. */
export function growCanopyHome({ seed, fine }) {
  const mesh = new GrownMesh({ seed, fine });
  growTree(mesh);
  growDeck(mesh);
  growRoom(mesh);
  growStair(mesh);
  for (const piece of HOME_FURNITURE) growFurniture(mesh, piece, deck.y);
  growLantern(mesh, polar(0.95, 2, deck.y + 2.35), deck.y + 2.6);
  return mesh.parts();
}

function growTree(mesh) {
  mesh.use('bark').limb(trunk.map(([y]) => [Math.sin(y * 0.5) * 0.06, y, Math.cos(y * 0.45) * 0.06 - 0.06]), trunk.map(([, radius]) => radius), { sides: 22, steps: 4, color: P.bark, flutes: 9, depth: 0.07 });
  for (let index = 0; index < ROOTS; index += 1) {
    const angle = Math.PI * 2 * (index + (mesh.random() - 0.5) * 0.5) / ROOTS, bend = (mesh.random() - 0.5) * 0.5, reach = mesh.vary(3.7, 0.15);
    mesh.limb([polar(angle, 0.9, 1.25), polar(angle, 1.75, 0.62), polar(angle + bend * 0.4, reach * 0.72, 0.16), polar(angle + bend, reach, -0.35)], [0.55, 0.44, 0.27, 0.13], { sides: 8, steps: 4, color: P.bark, flutes: 4, depth: 0.08 });
  }
  growCrown(mesh, { ...crown, fork: [0, trunk.at(-1)[0] - 0.6, 0], boughs: 14, perMass: 320 });
  rootStones(mesh);
}

/** Footing stones bedded between the roots. */
function rootStones(mesh) {
  mesh.use('stone');
  for (let index = 0; index < 18; index += 1) {
    const size = mesh.vary(0.5, 0.35);
    mesh.stone(polar(Math.PI * 2 * (index + mesh.random() * 0.5) / 18, mesh.vary(2.35, 0.14), size * 0.16), [size, size * 0.62, size * 0.8], mesh.random() * 3, mesh.shade(P.stone, 0.18));
  }
}

function growDeck(mesh) {
  const boards = mesh.fine ? 30 : 12, width = deck.radius * 2 / boards;
  mesh.use('wood');
  for (let index = 0; index < boards; index += 1) {
    const z = -deck.radius + width * (index + 0.5), reach = Math.sqrt(deck.radius ** 2 - z * z);
    // Laid across the deck, so the board's length is along x.
    mesh.box([(mesh.random() - 0.5) * 0.12, deck.y - deck.thickness / 2, z], [width - (mesh.fine ? 0.025 : 0), deck.thickness, reach * 2], Math.PI / 2, mesh.shade(P.board, 0.14));
  }
  const ring = (radius, y, girth) => {
    const points = Array.from({ length: 19 }, (_, index) => polar(Math.PI * 2 * index / 18, radius, y));
    mesh.use('bark').limb(points, points.map(() => mesh.vary(girth, 0.1)), { sides: 7, steps: 2, color: P.limb, capped: false });
  };
  ring(deck.radius - 0.12, deck.y - 0.26, 0.15);
  ring(deck.radius * 0.6, deck.y - 0.24, 0.12);
  for (let index = 0; index < BRACES; index += 1) {
    const angle = Math.PI * 2 * (index + 0.5) / BRACES, twist = 0.16;
    mesh.limb([polar(angle, 0.95, 1.75), polar(angle + twist * 0.4, 1.9, 2.75), polar(angle + twist, 3.35, 3.75), polar(angle + twist, deck.radius - 0.15, deck.y - 0.24)], [0.32, 0.25, 0.19, 0.15], { sides: 8, steps: 4, color: P.bark, flutes: 3, depth: 0.08 });
  }
  const gap = landing.to + Math.PI * 2, posts = 26;
  growRail(mesh, Array.from({ length: posts + 1 }, (_, index) => polar(lerp(stair.top, gap, index / posts), deck.radius - 0.08, deck.y)), rail);
}

function growRoom(mesh) {
  const width = HOME_BAY_ANGLE * room.radius;
  for (const { angle, opening } of HOME_BAYS) {
    const at = (along, y, out) => polar(angle + along / room.radius, room.radius + room.thickness / 2 + out, deck.y + y);
    growBay(mesh, { at, width, height: room.wall, thickness: room.thickness, opening, weave: 0.42 });
    const edge = angle + HOME_BAY_ANGLE / 2;
    // A rib between two bays, rooted in the deck and bending in under the roof to the trunk.
    mesh.use('wood').limb([polar(edge, room.radius + 0.18, deck.y - 0.1), polar(edge, room.radius + 0.1, deck.y + 1.3), polar(edge, room.radius + 0.02, deck.y + room.wall), polar(edge, room.radius * 0.62, deck.y + 3.35), polar(edge, 0.9, roof.topY - 0.35)],
      [0.15, room.rib, 0.11, 0.09, 0.07], { sides: 6, steps: 3, color: mesh.shade(P.limb) });
  }
  const round = (angle) => 1 + 0.025 * Math.sin(angle * 5 + 0.7) + 0.02 * Math.sin(angle * 3);
  // A bell: it stands out over the gallery at the eave and climbs steeply to the trunk.
  const radiusAt = (v) => lerp(roof.eaveRadius, roof.topRadius, 1 - (1 - v) ** 1.35);
  growLeafRoof(mesh, {
    at: (u, v) => polar(u * Math.PI * 2, radiusAt(v) * round(u * Math.PI * 2), lerp(roof.eaveY, roof.topY, v ** 1.12) - (1 - v) * 0.12 * Math.cos(u * Math.PI * 14)),
    width: (v) => radiusAt(v) * Math.PI * 2, rise: 4.5, courses: mesh.fine ? 18 : 7, columns: mesh.fine ? 28 : 14, closed: true,
  });
}

function growStair(mesh) {
  const { radius, width, foot, top, steps } = stair, half = width / 2, run = Math.abs(top - foot) / steps;
  mesh.use('wood');
  for (let index = 0; index < steps; index += 1) {
    const { angle, y } = homeStep(index);
    mesh.box(polar(angle, radius, y - 0.045), [run * radius * 1.35, 0.09, mesh.vary(width, 0.04)], angle, mesh.shade(P.board, 0.14));
  }
  const line = (out, lift, from = 0, count = 8) => Array.from({ length: count + 1 }, (_, index) => {
    const share = lerp(from, 1, index / count);
    return polar(lerp(foot, top, share), radius + out, deck.y * share + lift);
  });
  for (const side of [-1, 1]) {
    const edge = side * (half - 0.08);
    mesh.use('bark').limb([polar(foot + 0.1, radius + edge, -0.4), ...line(edge, -0.2)], [0.2, ...Array(9).fill(0.13)], { sides: 7, steps: 2, color: P.bark });
    growRail(mesh, line(side * half, 0.05, 0, 8), rail);
  }
  // Grown props from the ground under the outer edge, leaning in.
  mesh.use('bark');
  for (const share of [0.36, 0.62, 0.88]) {
    const angle = lerp(foot, top, share), y = deck.y * share - 0.3;
    mesh.limb([polar(angle, radius + 0.15, -0.5), polar(angle + 0.03, radius + 0.1, y * 0.5), polar(angle, radius + half - 0.12, y)], [0.2, 0.14, 0.12], { sides: 7, steps: 3, color: P.bark });
    mesh.limb([polar(angle + 0.01, radius + 0.1, y * 0.5), polar(angle, radius - half * 0.5, y * 0.85), polar(angle, radius - half + 0.12, y)], [0.1, 0.09, 0.08], { sides: 6, steps: 3, color: P.bark });
  }
  const ledge = radius + half - deck.radius + 0.4, pieces = mesh.fine ? 6 : 2, span = (top - landing.to) / pieces;
  mesh.use('wood');
  for (let index = 0; index < pieces; index += 1) {
    const angle = landing.to + span * (index + 0.5);
    mesh.box(polar(angle, radius + half - ledge / 2, deck.y - deck.thickness / 2 + 0.004), [span * (radius + half), deck.thickness, ledge], angle, mesh.shade(P.board, 0.14));
  }
  const outer = radius + half - 0.05;
  growRail(mesh, [polar(top, outer, deck.y), polar((top + landing.to) / 2, outer, deck.y), polar(landing.to, outer, deck.y), polar(landing.to, (outer + deck.radius) / 2, deck.y), polar(landing.to, deck.radius - 0.08, deck.y)], rail);
  mesh.use('bark').limb([polar(landing.to + 0.12, deck.radius - 0.3, deck.y - 0.75), polar(landing.to + 0.1, radius, deck.y - 0.4), polar(landing.to + 0.06, outer, deck.y - 0.18)], [0.15, 0.13, 0.1], { sides: 7, steps: 3, color: P.bark });
  // A light either side of where the stair leaves the street.
  const post = polar(foot + 0.06, radius + half + 0.12, 0);
  mesh.use('bark').limb([add(post, [0, -0.4, 0]), add(post, [0.05, 1.1, 0]), add(post, [-0.04, 2, 0.02]), add(post, [-0.3, 2.35, -0.1])], [0.13, 0.085, 0.07, 0.035], { sides: 6, steps: 3, color: scaled(P.bark, 1.1) });
  growLantern(mesh, add(post, [-0.3, 2.02, -0.1]), 2.35);
}
