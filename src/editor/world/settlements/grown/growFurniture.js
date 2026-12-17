import { add, lerp, scaled } from './GrownMesh.js';
import { GROWN_PALETTE as P } from './grownPalette.js';

/** A piece's own frame: x along its width, z along its depth, turned by its yaw. */
function frameOf({ x, z, yaw }, floor) {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  return (along, y, out) => [x + cos * along + sin * out, floor + y, z - sin * along + cos * out];
}

const leg = (mesh, at, x, z, height, splay = 0.06) => mesh.limb([at(x * (1 + splay), 0, z * (1 + splay)), at(x, height / 2, z), at(x * 0.94, height, z * 0.94)], [0.05, 0.04, 0.05], { sides: 5, steps: 2, color: mesh.shade(P.limb) });

/** A woven tub: a sheet of withies, its rim and its dark inside. */
function basket(mesh, centre, radius, height) {
  const ring = (u, v, out = 0) => add(centre, [Math.sin(u * Math.PI * 2) * (radius * lerp(0.78, 1, v) + out), v * height, Math.cos(u * Math.PI * 2) * (radius * lerp(0.78, 1, v) + out)]);
  const around = mesh.fine ? 14 : 7;
  mesh.use('wood').sheet((u, v) => ring(u, v, Math.sin(u * Math.PI * 2 * 7 + Math.round(v * 5) * Math.PI) * 0.012), around, mesh.fine ? 5 : 1, { color: (_, v) => scaled(P.withy, Math.round(v * 5) % 2 ? 0.82 : 1.05), uv: (u, v) => [v * height, u * radius * 6] });
  mesh.sheet((u, v) => ring(u, 1 - v * 0.7, -0.02), around, 1, { color: P.boardDark, size: [radius * 6, height] });
  const rim = Array.from({ length: 9 }, (_, index) => ring(index / 8, 1));
  mesh.limb(rim, rim.map(() => 0.028), { sides: 5, steps: 2, color: P.withy, capped: false });
}

const PIECES = {
  bed(mesh, at, yaw, [width, height, depth]) {
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) leg(mesh, at, x * (width / 2 - 0.08), z * (depth / 2 - 0.08), height * (x < 0 ? 1.5 : 1));
    mesh.box(at(0, height * 0.55, 0), [width, 0.1, depth], yaw, mesh.shade(P.board));
    mesh.use('mortar').box(at(0.02, height * 0.8, 0), [width - 0.12, height * 0.38, depth - 0.1], yaw, P.linen);
    mesh.box(at(0.26, height * 0.86, 0), [width * 0.66, height * 0.36, depth - 0.04], yaw, P.blanket);
    mesh.box(at(-width / 2 + 0.28, height * 1.04, 0), [0.32, 0.14, depth * 0.66], yaw, P.linen);
  },
  chest(mesh, at, yaw, [width, height, depth]) {
    mesh.box(at(0, height * 0.42, 0), [width, height * 0.84, depth], yaw, mesh.shade(P.board));
    mesh.box(at(0, height * 0.92, 0), [width + 0.06, height * 0.16, depth + 0.06], yaw, mesh.shade(P.boardDark));
  },
  table(mesh, at, yaw, [width, height, depth]) {
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) leg(mesh, at, x * (width / 2 - 0.1), z * (depth / 2 - 0.08), height - 0.05);
    mesh.box(at(0, height - 0.03, 0), [width, 0.06, depth], yaw, mesh.shade(P.board));
    mesh.use('mortar');
    for (const [x, size] of [[-0.25, 0.15], [0.18, 0.1]]) mesh.box(at(x, height + size * 0.35, 0.04), [size, size * 0.7, size], yaw + x, P.clay);
  },
  bench(mesh, at, yaw, [width, height, depth]) {
    for (const x of [-1, 0, 1]) for (const z of [-1, 1]) leg(mesh, at, x * (width / 2 - 0.2), z * (depth / 2 - 0.1), height - 0.1, 0.03);
    mesh.box(at(0, height - 0.06, 0), [width, 0.12, depth], yaw, mesh.shade(P.board));
    mesh.box(at(-width / 2 + 0.22, height - 0.12, depth / 2 + 0.07), [0.3, 0.26, 0.1], yaw, P.boardDark);
    // Work in hand: a plank, a bowl blank and shavings.
    mesh.box(at(0.2, height + 0.03, -0.06), [1.5, 0.05, 0.2], yaw + 0.05, scaled(P.board, 1.15));
    mesh.box(at(-0.85, height + 0.08, 0.08), [0.3, 0.16, 0.28], yaw + 0.4, scaled(P.board, 1.1));
    mesh.use('metal').box(at(0.95, height + 0.05, 0.16), [0.34, 0.05, 0.07], yaw + 0.3, [1, 1, 1]);
  },
  horse(mesh, at, yaw, [width, height, depth]) {
    for (const x of [-1, 1]) for (const z of [-1, 1]) leg(mesh, at, x * width * 0.4, z * (depth / 2 - 0.2), height - 0.06, 0.2);
    mesh.box(at(0, height - 0.03, 0), [width * 0.5, 0.08, depth], yaw, mesh.shade(P.board));
    mesh.limb([at(0, height, -depth * 0.1), at(0, height + 0.26, -depth * 0.24), at(0, height + 0.36, -depth * 0.36)], [0.05, 0.05, 0.08], { sides: 6, steps: 2, color: P.limb });
  },
  baskets(mesh, at, yaw, [, , depth]) {
    basket(mesh, at(0, 0, -depth * 0.28), 0.4, 0.52);
    basket(mesh, at(0.03, 0.4, -depth * 0.27), 0.35, 0.46);
    basket(mesh, at(-0.05, 0, depth * 0.24), 0.33, 0.62);
    if (mesh.fine) basket(mesh, at(0.44, 0, 0.02), 0.22, 0.3);
  },
  withies(mesh, at, yaw, [width, height, depth]) {
    mesh.use('wood');
    const bundle = mesh.fine ? 26 : 8;
    for (let index = 0; index < bundle; index += 1) {
      const x = (mesh.random() - 0.5) * width * 0.8, y = 0.06 + mesh.random() * height * 0.55;
      mesh.limb([at(x, y, -depth / 2), at(x * 0.6, y * 0.9 + 0.05, 0), at(x * 1.1, y, depth * mesh.vary(0.52, 0.16))], [0.026, 0.024, 0.014], { sides: 4, steps: 2, color: mesh.shade(P.withy, 0.25) });
    }
  },
};

export function growFurniture(mesh, piece, floor) {
  mesh.use('wood');
  PIECES[piece.kind](mesh, frameOf(piece, floor), piece.yaw, piece.size);
}

/** Sap glass in a withy cage, hung at `at` from `hook` metres up. */
export function growLantern(mesh, at, hook) {
  const [x, y, z] = at;
  mesh.use('glow').limb([[x, y - 0.14, z], [x, y, z], [x, y + 0.13, z]], [0.07, 0.11, 0.06], { sides: 8, steps: 2, color: P.glow });
  mesh.use('wood');
  for (let index = 0; index < (mesh.fine ? 4 : 0); index += 1) {
    const angle = Math.PI / 2 * index, out = (radius, height) => [x + Math.sin(angle) * radius, y + height, z + Math.cos(angle) * radius];
    mesh.limb([out(0.03, -0.2), out(0.125, 0), out(0.03, 0.2)], [0.014, 0.014, 0.014], { sides: 4, steps: 2, color: P.boardDark });
  }
  mesh.limb([[x, y + 0.16, z], [x, hook, z]], [0.012, 0.012], { sides: 4, steps: 1, color: P.boardDark });
}
