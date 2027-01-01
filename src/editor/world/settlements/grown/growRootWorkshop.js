import { GrownMesh, lerp, polar, scaled } from './GrownMesh.js';
import { ROOT_WORKSHOP, WORKSHOP_FURNITURE, workshopRibs } from './rootWorkshopForm.js';
import { growBay } from './growWalls.js';
import { growLeafRoof } from './growLeaves.js';
import { growFurniture, growLantern } from './growFurniture.js';
import { GROWN_PALETTE as P } from './grownPalette.js';

const { half, floor, ridge, eave, wall, hearth } = ROOT_WORKSHOP;
/** The roof runs this far past the end ribs. */
const GABLE = 0.95;
/** Share of the way over the roof, front to back, at which its ridge runs. */
const RIDGE_AT = 0.46;

/** The understory workshop (rootWorkshopForm) as a mesh. */
export function growRootWorkshop({ seed, fine }) {
  const mesh = new GrownMesh({ seed, fine });
  growFloor(mesh);
  growFrame(mesh);
  growEnclosure(mesh);
  growRoof(mesh);
  growHearth(mesh);
  for (const piece of WORKSHOP_FURNITURE) growFurniture(mesh, piece, floor);
  growLantern(mesh, [-0.4, 2.35, 1.2], roofAt(0.5, 0.3)[1]);
  return mesh.parts();
}

/** Root-stone flags, their rim bedded in the ground. */
function growFloor(mesh) {
  const [columns, rows] = mesh.fine ? [9, 6] : [3, 2], [width, depth] = [half.width * 2 / columns, half.depth * 2 / rows];
  mesh.use('stone');
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const thick = 0.5, shift = (row % 2 - 0.5) * width * 0.3 * (column > 0 && column < columns - 1 ? 1 : 0);
      mesh.box([-half.width + width * (column + 0.5) + shift, floor - thick / 2 + (mesh.random() - 0.5) * 0.015, -half.depth + depth * (row + 0.5)], [width - 0.035, thick, depth - 0.035], 0, mesh.shade(P.stone, 0.16));
    }
  }
}

/** The ridge sags toward its ends, as a leaf does toward its tip. */
const ridgeY = (share) => ridge.y - ridge.droop * Math.abs(share) ** 2.4;

/** A grown arch a bay apart: out of the ground at the back, over the ridge, and down to a forked post at the front. */
function growFrame(mesh) {
  for (const share of workshopRibs()) {
    const x = share * half.width, top = ridgeY(share) - 0.34;
    mesh.use('bark').limb([[x, -0.5, -half.depth - 0.12], [x, 1.2, -half.depth - 0.1], [x, eave.back + 0.35, -half.depth + 0.1], [x, top - 0.35, ridge.z - 1.2], [x, top, ridge.z], [x, top - 0.42, ridge.z + 1.5], [x, eave.front - 0.02, half.depth + 0.35]],
      [0.24, 0.18, 0.16, 0.14, 0.14, 0.12, 0.1], { sides: 8, steps: 4, color: P.bark, flutes: 3, depth: 0.07 });
    mesh.limb([[x, -0.5, half.depth + 0.05], [x + 0.04, 1.1, half.depth - 0.02], [x, eave.front + 0.05, half.depth]], [0.23, 0.15, 0.14], { sides: 8, steps: 4, color: P.bark, flutes: 3, depth: 0.08 });
    for (const side of [-1, 1]) {
      if (Math.abs(share + side * 0.1) > 1) continue;
      mesh.limb([[x, 1.55, half.depth], [x + side * 0.3, 2.15, half.depth + 0.02], [x + side * 0.85, eave.front + 0.02, half.depth]], [0.1, 0.085, 0.06], { sides: 6, steps: 3, color: P.bark });
    }
    // Roots spread from each foot.
    for (const z of [-half.depth - 0.12, half.depth + 0.05]) {
      for (const turn of [-1.5, -0.55, 0.5, 1.45]) {
        const angle = (z > 0 ? 0 : Math.PI) + turn + (mesh.random() - 0.5) * 0.4, reach = mesh.vary(0.62, 0.25), [dx, , dz] = polar(angle, reach, 0);
        mesh.limb([[x + dx * 0.05, 0.75, z + dz * 0.05], [x + dx * 0.22, 0.3, z + dz * 0.22], [x + dx * 0.6, 0.03, z + dz * 0.6], [x + dx * 1.2, -0.14, z + dz * 1.2]], [0.1, 0.13, 0.1, 0.05], { sides: 7, steps: 3, color: P.bark });
      }
    }
  }
  const along = (y, z, girth) => {
    const points = Array.from({ length: 7 }, (_, index) => { const share = lerp(-1.17, 1.17, index / 6); return [share * half.width, y(share), z]; });
    mesh.use('bark').limb(points, points.map(() => mesh.vary(girth, 0.1)), { sides: 7, steps: 3, color: P.limb });
  };
  along((share) => ridgeY(share) - 0.2, ridge.z, 0.13);
  along((share) => eave.front + 0.12 - 0.12 * Math.abs(share), half.depth, 0.12);
  along((share) => eave.back + 0.28 - 0.1 * Math.abs(share), -half.depth - 0.02, 0.1);
}

function growEnclosure(mesh) {
  const bays = ROOT_WORKSHOP.ribs - 1, width = half.width * 2 / bays;
  for (let bay = 0; bay < bays; bay += 1) {
    // The back wall faces −z, so along it runs toward −x.
    const middle = -half.width + width * (bay + 0.5);
    growBay(mesh, { at: (along, y, out) => [middle - along, floor + y, -half.depth - wall.thickness / 2 - out], width, height: wall.height, thickness: wall.thickness, opening: bay === 1 ? 'window' : null });
  }
  for (const end of [-1, 1]) {
    for (const [index, z] of [-half.depth / 2, half.depth / 2].entries()) {
      growBay(mesh, { at: (along, y, out) => [end * (half.width + wall.thickness / 2 + out), floor + y, z - end * along], width: half.depth, height: wall.height + (index ? 0.45 : 0.2), thickness: wall.thickness, opening: index && end < 0 ? 'window' : null });
    }
    // Over the wall plate the gable is an open lattice, for smoke and light.
    const laths = mesh.fine ? 13 : 5;
    for (let index = 0; index < laths; index += 1) {
      const z = lerp(half.depth - 0.25, -half.depth + 0.25, index / (laths - 1)), over = z > ridge.z ? (half.depth + eave.over - z) / (half.depth + eave.over - ridge.z) * RIDGE_AT : RIDGE_AT + (ridge.z - z) / (ridge.z + half.depth + eave.over * 0.8) * (1 - RIDGE_AT);
      const top = roofAt(end > 0 ? 0.92 : 0.08, over)[1] - 0.14;
      mesh.use('wood').limb([[end * half.width, wall.height - 0.1, z], [end * (half.width + 0.05), (wall.height + top) / 2, mesh.vary(z, 0.03)], [end * half.width, top, z]], [0.05, 0.04, 0.045], { sides: 5, steps: 2, color: mesh.shade(P.limb) });
    }
    mesh.use('bark').limb([[end * half.width, -0.4, 0], [end * (half.width + 0.06), 1.2, 0], [end * half.width, ridgeY(1) - 0.3, ridge.z]], [0.17, 0.13, 0.1], { sides: 7, steps: 3, color: P.bark });
  }
}

/** A point of the roof: `u` along it from −x to +x, `v` from the front eave (0) over the ridge to the back one (1). */
function roofAt(u, v) {
  const share = u * 2 - 1, x = share * (half.width + GABLE), top = ridgeY(share * 1.05) + 0.12, wave = 0.05 * Math.sin(u * 23);
  if (v < RIDGE_AT) {
    const t = v / RIDGE_AT;
    return [x, lerp(eave.front - 0.16 - 0.2 * Math.abs(share) ** 3 + wave, top, t ** 0.82), lerp(half.depth + eave.over, ridge.z, t)];
  }
  const t = (v - RIDGE_AT) / (1 - RIDGE_AT);
  return [x, lerp(top, eave.back - 0.02 + wave, t ** 1.2), lerp(ridge.z, -half.depth - eave.over * 0.8, t)];
}

/** Two slopes of living leaves, each climbing from its own eave to the ridge. */
function growRoof(mesh) {
  const slope = (at, rise) => growLeafRoof(mesh, { at, width: () => (half.width + GABLE) * 2, rise, courses: mesh.fine ? 16 : 6, columns: mesh.fine ? 18 : 8 });
  slope((u, v) => roofAt(u, v * RIDGE_AT), 4.6);
  slope((u, v) => roofAt(1 - u, 1 - v * (1 - RIDGE_AT)), 4.3);
  // Moss cushions along the ridge hide where the slopes meet.
  mesh.use('foliage');
  for (let index = 0; index < 70 * (mesh.fine ? 1 : 0.4); index += 1) {
    const [x, y, z] = roofAt(mesh.random(), RIDGE_AT), side = mesh.random() < 0.5 ? -1 : 1;
    mesh.leaf([x, y + 0.06, z], [(mesh.random() - 0.5) * 0.8, -0.35, side], [0, 1, side * 0.4], mesh.vary(0.5, 0.3), 0.36, mesh.shade(P.shingles[1], 0.15));
  }
}

/** A domed clay oven on its own flags, open toward the bench, its flue out through the leaves in a clay collar. */
function growHearth(mesh) {
  const { x, z, radius, height, flue } = hearth, around = mesh.fine ? 20 : 10;
  mesh.use('stone');
  for (let index = 0; index < 11; index += 1) {
    const [dx, , dz] = polar(Math.PI * 2 * index / 11, radius + 0.06, 0);
    mesh.stone([x + dx, floor + 0.14, z + dz], [0.52, 0.34, 0.34], Math.PI * 2 * index / 11, mesh.shade(P.stone, 0.18));
  }
  const dome = (u, v) => { const rise = v * Math.PI / 2; return [x + Math.sin(u * Math.PI * 2) * Math.cos(rise * 0.93) * radius, floor + 0.25 + Math.sin(rise) * (height - 0.25), z + Math.cos(u * Math.PI * 2) * Math.cos(rise * 0.93) * radius]; };
  mesh.use('mortar').sheet(dome, around, mesh.fine ? 8 : 4, { color: (_, v) => scaled(P.clay, lerp(0.8, 1.05, v)), size: [radius * 6, height] });
  mesh.limb([[x, floor + height - 0.1, z], [x + 0.02, 2.6, z], [x, 4.1, z], [x, flue, z]], [0.3, 0.2, 0.19, 0.17], { sides: 10, steps: 2, color: P.clay });
  mesh.limb([[x, flue - 0.16, z], [x, flue + 0.05, z]], [0.24, 0.22], { sides: 10, steps: 1, color: scaled(P.clay, 0.8) });
  // The fire's mouth, facing the bench and the light.
  const mouth = -Math.PI * 0.28, [mx, , mz] = polar(mouth, radius * 0.93, 0), across = [Math.cos(mouth), 0, -Math.sin(mouth)], out = polar(mouth, 1, 0);
  const arch = (u, v, depth) => { const s = u * 2 - 1, y = v * (0.62 - 0.26 * s * s); return [x + mx + across[0] * s * 0.32 + out[0] * depth, floor + 0.32 + y, z + mz + across[2] * s * 0.32 + out[2] * depth]; };
  mesh.use('recess').sheet((u, v) => arch(u, v, 0.1), 6, 2, { color: [1, 1, 1], size: [0.6, 0.6] });
  mesh.use('glow').sheet((u, v) => arch(lerp(0.2, 0.8, u), v * 0.3, 0.115), 4, 1, { color: P.glow, size: [0.4, 0.2] });
  const rim = Array.from({ length: 7 }, (_, index) => arch(index / 6, index === 0 || index === 6 ? 0 : 1, 0.1));
  mesh.use('mortar').limb([arch(0, 0, 0.1), ...rim.slice(1, 6), arch(1, 0, 0.1)], Array(7).fill(0.085), { sides: 6, steps: 2, color: scaled(P.clay, 0.9) });
}
