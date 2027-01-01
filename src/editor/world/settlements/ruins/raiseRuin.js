import { GrownMesh, lerp, polar, scaled } from '../grown/GrownMesh.js';
import { fallenBlock, hewn, layWall } from './layWall.js';
import { RUIN_PALETTE as P } from './ruinPalette.js';
import { ruinForm } from './ruinForms.js';
import { COURSE } from './ruinWall.js';
import { chipOf } from './weathering.js';

/**
 * One ruined or kept piece (ruinForms) as packed mesh parts (SettlementMeshData).
 * @param {{ variant: string, form: number, seed: number }} recipe from buildingRecipe
 * @param {boolean} fine the near tier, or the reduced far one
 */
export function raiseRuin({ variant, form: index, seed }, fine) {
  const mesh = new GrownMesh({ seed, fine }), form = ruinForm(variant, index);
  for (const wall of form.walls) {
    layWall(mesh, wall);
    for (const opening of wall.openings) if (opening.shut) wallUp(mesh, wall, opening);
  }
  for (const column of form.columns) raiseColumn(mesh, column);
  for (const block of form.blocks) if (fine || block.size > 0.5) fallenBlock(mesh, block);
  for (const deck of form.decks) layDeck(mesh, deck);
  if (form.merlons) crown(mesh, form.merlons);
  if (form.roof) layRoof(mesh, form.roof);
  if (form.fire) lightFire(mesh, form.fire);
  return mesh.parts();
}

/** A doorway closed with rough stone, barred in iron. */
function wallUp(mesh, { host, thickness }, { u, v, width, height }) {
  const rows = mesh.fine ? 8 : 4, high = height / rows;
  mesh.use('stone');
  for (let row = 0; row < rows; row += 1) {
    const split = width * (0.35 + 0.3 * (row % 2));
    for (const [from, to] of [[0, split], [split, width]]) {
      const set = 0.16 + mesh.random() * 0.07;
      hewn(mesh, (i, j, k) => host.at(u - width / 2 + from + (to - from) * i, v + high * (row + j), set + (thickness - set) * k), [to - from, high, thickness], mesh.shade(scaled(P.basalt, 0.85), 0.2), { top: false, ends: false });
    }
  }
  mesh.use('wood');
  for (const at of [0.3, 0.62]) mesh.limb([host.at(u - width / 2 - 0.12, v + height * at, 0.04), host.at(u + width / 2 + 0.12, v + height * at, 0.04)], [0.045, 0.045], { sides: 5, steps: 1, color: P.iron });
}

/** Battlements: upright stones round the head of a wall, each narrowing to its top. */
function crown(mesh, { wall: { host, length, thickness }, y, count, height }) {
  const pitch = length / count, { random } = mesh;
  mesh.use('stone');
  for (let index = 0; index < count; index += 1) {
    const u = -length / 2 + pitch * (index + 0.5), half = pitch * 0.27;
    // Each has lost some of its point, one way or the other, and here and there one is a stump.
    const left = 1 - random() * 0.22, right = 1 - random() * 0.22, stands = height * (random() < 0.16 ? 0.45 : 1), size = [half * 2, stands, thickness / 2];
    hewn(mesh, (i, j, k) => host.at(u + (i * 2 - 1) * half * (1 - j * 0.42), y + stands * j * lerp(left, right, i), thickness * (0.08 + 0.5 * k)), size, mesh.shade(P.trim, 0.2), { chip: chipOf(random, size) });
  }
}

/** Drums of a column, the top one broken. */
function raiseColumn(mesh, { x, z, radius, height }) {
  mesh.use('stone');
  mesh.stone([x, 0.02, z], [radius * 2.7, 0.4, radius * 2.7], 0, mesh.shade(P.trim, 0.1));
  const drums = Math.max(1, Math.round(height / (COURSE * 2)));
  for (let index = 0; index < drums; index += 1) {
    const low = 0.2 + (height - 0.2) * index / drums, high = 0.2 + (height - 0.2) * (index + 1) / drums - 0.02;
    // Drums have shifted on one another, and the last is broken off askew.
    const [dx, dz] = [0, 1].map(() => (mesh.random() - 0.5) * radius * 0.22), lean = index === drums - 1 ? radius * 0.3 : 0.02;
    mesh.limb([[x + dx, low, z + dz], [x + dx + lean, high, z + dz - lean * 0.5]], [radius, radius * (index === drums - 1 ? 0.8 : 0.97)], { sides: 10, steps: 1, color: mesh.shade(P.trim, 0.2) });
  }
}

function layDeck(mesh, { y, radius }) {
  const boards = mesh.fine ? 13 : 5, width = radius * 2 / boards;
  mesh.use('wood');
  for (let index = 0; index < boards; index += 1) {
    const z = -radius + width * (index + 0.5);
    const [drop, skew, short] = [0.03, 0.03, 0.3].map((most) => mesh.random() * most);
    mesh.box([0, y - 0.08 - drop, z], [width - 0.02 - skew, 0.16, Math.sqrt(radius ** 2 - z * z) * 2 - short], Math.PI / 2 + (skew - 0.015), mesh.shade(P.deck, 0.26));
  }
}

/** Slabs over a stair, each lower than the last. */
function layRoof(mesh, { halfX, from, to, slope }) {
  const slabs = mesh.fine ? 6 : 3, deep = (to - from) / slabs;
  mesh.use('stone');
  for (let index = 0; index < slabs; index += 1) {
    const z = from + deep * (index + 0.5);
    mesh.box([0, slope(z) - 0.1 - mesh.random() * 0.05, z], [halfX * 2 + 0.3 - mesh.random() * 0.14, 0.3, deep + 0.12], (mesh.random() - 0.5) * 0.04, mesh.shade(P.trim, 0.2));
  }
}

/** The watch fire: an iron basket on three legs, its coals glowing. */
function lightFire(mesh, { x, y, z }) {
  const rim = (radius, height) => Array.from({ length: 9 }, (_, index) => { const [dx, , dz] = polar(Math.PI * 2 * index / 8, radius, 0); return [x + dx, y + height, z + dz]; });
  mesh.use('wood');
  for (let index = 0; index < 3; index += 1) { const [dx, , dz] = polar(Math.PI * 2 * index / 3, 0.42, 0); mesh.limb([[x + dx, y, z + dz], [x + dx * 0.5, y + 1.15, z + dz * 0.5], [x + dx, y + 1.6, z + dz]], [0.035, 0.03, 0.03], { sides: 5, steps: 2, color: P.iron }); }
  for (const [radius, height] of [[0.3, 1.2], [0.42, 1.55]]) mesh.limb(rim(radius, height), rim(radius, height).map(() => 0.03), { sides: 4, steps: 1, color: P.iron, capped: false });
  mesh.use('glow').box([x, y + 1.36, z], [0.46, 0.2, 0.46], 0.4, P.ember);
}
