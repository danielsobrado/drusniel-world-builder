import { GrownMesh, lerp, polar, scaled } from '../grown/GrownMesh.js';
import { FENCE, FIRE, LOOKOUT, TENT } from './campForms.js';
import { LAIR_PALETTE as P } from './lairPalette.js';

const pole = (mesh, from, to, [thick, thin], color = P.pole, sides = 6) => mesh.limb([from, [0, 1, 2].map((axis) => lerp(from[axis], to[axis], 0.5) + (mesh.random() - 0.5) * thick * 0.8), to], [thick, (thick + thin) / 2, thin], { sides, steps: 2, color: mesh.shade(color, 0.18) });

/** Hides over a ridge pole, sewn from several, sagging between the poles and torn along the foot. */
function pitchTent(mesh, { half, deep, ridge, hide }) {
  const { random } = mesh, colour = P.hides[hide], tears = Array.from({ length: 9 }, () => random() ** 3 * 0.28), patches = Array.from({ length: 12 }, () => 0.72 + random() * 0.5);
  mesh.use('mortar');
  const sag = (u, v) => Math.sin(Math.PI * v) * (0.1 + 0.07 * Math.sin(u * 17 + hide)) + Math.sin(Math.PI * u) * 0.12 * v;
  const tone = (u, v) => scaled(colour, patches[Math.min(3, Math.floor(u * 4)) + 4 * Math.min(2, Math.floor(v * 3))] * (0.62 + 0.38 * Math.min(1, v * 3)));
  for (const side of [-1, 1]) for (const under of [false, true]) {
    const at = (u, v) => {
      const foot = tears[Math.round(u * 8)], high = Math.max(v, foot * (1 - v)), inward = under ? 0.03 : 0;
      return [side * (half * (1 - high) - sag(u, high) * 0.7 - inward), ridge * high - sag(u, high) * 0.5 - inward, lerp(deep, -deep, u)];
    };
    mesh.sheet(at, mesh.fine ? 12 : 4, mesh.fine ? 7 : 2, { color: (u, v) => scaled(tone(u, v), under ? 0.5 : 1), size: [deep * 2, ridge], flip: (side > 0) === under });
  }
  // The back is closed; one flap of the front hangs open.
  const end = (z, from, to, facing) => mesh.sheet((u, v) => { const x = lerp(from, to, u) * half * (1 - v * 0.98); return [x, ridge * v * 0.985, z + Math.sin(u * 9) * 0.05 * (1 - v)]; }, 5, 4, { color: (u, v) => scaled(colour, 0.7 + 0.25 * v), size: [half * 2, ridge], flip: !facing });
  for (const facing of [true, false]) { end(-deep + 0.06, -1, 1, facing); end(deep - 0.08, hide % 2 ? 0.45 : -1, hide % 2 ? 1 : -0.5, facing); }
  mesh.use('wood');
  for (const z of [deep - 0.02, -deep + 0.02]) for (const side of [-1, 1]) pole(mesh, [side * half * 1.02, -0.2, z], [-side * half * 0.16, ridge * 1.14, z + side * 0.05], [0.055, 0.04]);
  pole(mesh, [0, ridge, deep + 0.22], [0, ridge - 0.03, -deep - 0.2], [0.05, 0.045]);
  if (!mesh.fine) return;
  for (const side of [-1, 1]) for (const z of [-0.55, 0.05, 0.6]) pole(mesh, [side * (half + 0.28), -0.1, deep * z], [side * (half + 0.14), 0.26, deep * z], [0.03, 0.022], P.stake, 5);
  // Where somebody sleeps.
  mesh.use('mortar').box([-half * 0.3, 0.07, -deep * 0.2], [0.8, 0.14, 1.85], 0.05, mesh.shade(P.fur, 0.1));
  mesh.box([-half * 0.28, 0.17, -deep * 0.08], [0.74, 0.09, 1.2], 0.1, mesh.shade(P.blanket, 0.15));
  mesh.box([-half * 0.3, 0.19, -deep * 0.2 - 0.72], [0.5, 0.13, 0.3], -0.1, mesh.shade(P.hides[2], 0.1));
}

/** Stones round a fire, its wood fallen together, and a pot hung over it. */
function layFire(mesh, form) {
  const { random } = mesh, stones = mesh.fine ? 11 : 6;
  mesh.use('stone');
  for (let index = 0; index < stones; index += 1) {
    const [x, , z] = polar(Math.PI * 2 * (index + random() * 0.5) / stones, FIRE.ring + random() * 0.1, 0), size = 0.17 + random() * 0.1;
    mesh.limb([[x, -0.08, z], [x * 0.98, size * 0.7, z], [x * 0.96, size * 1.3, z]], [size, size * 1.05, size * 0.5], { sides: 6, steps: 1, color: mesh.shade(scaled(P.rock, 0.55), 0.35) });
  }
  mesh.use('wood');
  for (let index = 0; index < 6; index += 1) {
    const [x, , z] = polar(index * 1.06 + random() * 0.4, 0.5, 0);
    pole(mesh, [x, 0.04, z], [-x * 0.15, 0.34 + random() * 0.1, -z * 0.15], [0.065, 0.05], P.soot);
  }
  mesh.use('glow').box([0, 0.1, 0], [0.44, 0.12, 0.44], 0.5, P.ember);
  for (let index = 0; index < 3; index += 1) { const [x, , z] = polar(index * 2.1 + 0.4, 0.17, 0); mesh.box([x, 0.2, z], [0.12, 0.16, 0.1], index, P.ember); }
  mesh.use('wood');
  for (let index = 0; index < 3; index += 1) { const [x, , z] = polar(Math.PI * 2 * index / 3 + 0.5, 0.98, 0); pole(mesh, [x, -0.1, z], [-x * 0.08, 1.64, -z * 0.08], [0.035, 0.028]); }
  if (form) { pole(mesh, [0.62, 1.02, 0.36], [-0.62, 1.02, -0.36], [0.03, 0.03], P.iron, 5); mesh.limb([[0.3, 0.98, 0.17], [0, 1, 0], [-0.3, 0.98, -0.17]], [0.07, 0.15, 0.08], { sides: 7, steps: 3, color: P.hides[0] }); return; }
  pole(mesh, [0, 1.5, 0], [0, FIRE.pot - 0.1, 0], [0.012, 0.012], P.iron, 4);
  mesh.limb([[0, FIRE.pot - 0.5, 0], [0, FIRE.pot - 0.34, 0], [0, FIRE.pot - 0.12, 0]], [0.12, 0.25, 0.2], { sides: 10, steps: 3, color: P.iron });
}

/** Trunks sharpened and driven in side by side, none as tall or as straight as the next, some rotten through. */
function driveStakes(mesh) {
  const { random } = mesh, { length, stakes, height, thick } = FENCE, pitch = length / stakes;
  mesh.use('wood');
  for (let index = 0; index < stakes; index += 1) {
    const x = -length / 2 + pitch * (index + 0.5), z = (random() - 0.5) * 0.14, tall = height * (random() < 0.08 ? 0.5 : 0.82 + random() * 0.26), lean = (random() - 0.5) * 0.2, girth = thick * (0.8 + random() * 0.4), colour = mesh.shade(P.stake, 0.3);
    mesh.limb([[x, -0.5, z], [x + lean * 0.5, tall * 0.5, z], [x + lean, tall - 0.32, z]], [girth * 1.05, girth, girth * 0.94], { sides: 7, steps: 1, color: colour, capped: false });
    mesh.limb([[x + lean, tall - 0.33, z], [x + lean * 1.1, tall, z]], [girth * 0.94, 0.012], { sides: 7, steps: 1, color: mesh.shade(P.cut, 0.2), capped: false });
  }
  for (const y of [0.75, 1.6]) pole(mesh, [-length / 2 - 0.05, y, 0.21], [length / 2 + 0.05, y + (random() - 0.5) * 0.2, 0.21], [0.07, 0.055]);
  // Braces behind, and a skull to say whose it is.
  for (const x of [-length * 0.3, length * 0.32]) pole(mesh, [x, -0.2, 0.55], [x, 1.5, 0.24], [0.06, 0.05]);
}

function raiseLookout(mesh, form) {
  const { half, deck, rail, roof, leg } = LOOKOUT, boards = mesh.fine ? 8 : 3, wide = half * 2 / boards;
  mesh.use('wood');
  for (const x of [-1, 1]) for (const z of [-1, 1]) pole(mesh, [x * half * 1.12, -0.4, z * half * 1.12], [x * half * 0.9, z < 0 ? roof - 0.35 : roof, z * half * 0.9], [leg, leg * 0.75]);
  for (const side of [-1, 1]) { pole(mesh, [side * half, 0.5, -half], [side * half, deck - 0.3, half], [0.05, 0.045]); pole(mesh, [-half, side > 0 ? 0.6 : deck - 0.4, -half], [half, side > 0 ? deck - 0.4 : 0.6, -half], [0.05, 0.045]); }
  for (let index = 0; index < boards; index += 1) mesh.box([-half + wide * (index + 0.5), deck - 0.08 - mesh.random() * 0.03, (mesh.random() - 0.5) * 0.1], [wide - 0.03, 0.1, half * 2 + mesh.random() * 0.24], (mesh.random() - 0.5) * 0.03, mesh.shade(P.pole, 0.28));
  for (const height of [rail * 0.5, rail]) {
    for (const side of [-1, 1]) pole(mesh, [side * half, deck + height, -half], [side * half, deck + height, half], [0.04, 0.035]);
    pole(mesh, [-half, deck + height, -half], [half, deck + height, -half], [0.04, 0.035]);
  }
  // The ladder up its front.
  const foot = half + 0.46;
  for (const x of [-0.24, 0.24]) pole(mesh, [x, -0.1, foot], [x, deck + 0.7, half + 0.06], [0.04, 0.034]);
  for (let y = 0.3; y < deck; y += mesh.fine ? 0.33 : 1) { const z = lerp(foot, half + 0.06, y / (deck + 0.7)); pole(mesh, [-0.28, y, z], [0.28, y, z], [0.024, 0.024], P.cut, 5); }
  mesh.use('mortar');
  for (const under of [false, true]) mesh.sheet((u, v) => [lerp(-half - 0.3, half + 0.3, u), lerp(roof + 0.02, roof - 0.34, v) - Math.sin(Math.PI * u) * 0.16 * Math.sin(Math.PI * v) - (under ? 0.03 : 0), lerp(half + 0.3, -half - 0.3, v)], 6, 5,
    { color: (u, v) => scaled(P.hides[form % P.hides.length], (under ? 0.5 : 0.85) + 0.2 * Math.sin(u * 7 + v * 5)), size: [half * 2, half * 2], flip: under });
}

const PIECES = Object.freeze({
  banditTent: (mesh, form) => pitchTent(mesh, TENT[form]), campFire: layFire, stakeFence: driveStakes, lookoutStand: raiseLookout,
});

/** One piece of a camp (campForms) as packed mesh parts. */
export function pitchCamp({ variant, form, seed }, fine) {
  const mesh = new GrownMesh({ seed, fine });
  PIECES[variant](mesh, form);
  return mesh.parts();
}
