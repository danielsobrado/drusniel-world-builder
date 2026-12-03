/**
 * AAA Nordic / Skyrim-style exterior doorway for enterable settlement houses:
 * dressed stone threshold, heavy 3D timber jambs with plinths and corbelled
 * eared lintel, planked open door leaf with battens, diagonal Z-brace, forged
 * iron strap hinges with spearhead tips, rivets, and a ring-pull escutcheon.
 *
 * Uses `exterior` (dark void), `exteriorWood` (textured town timber),
 * `exteriorIron` (forged dark metal) and `exteriorStone` (textured town stone).
 */

const DARK = [0.032, 0.026, 0.02];
const TIMBER_FRAME = [0.44, 0.34, 0.25];
const TIMBER_PLANK = [0.54, 0.42, 0.3];
const TIMBER_BATTEN = [0.38, 0.29, 0.21];
const IRON = [0.16, 0.16, 0.18];
const IRON_BRIGHT = [0.24, 0.24, 0.27];
const STONE_STEP = [0.68, 0.65, 0.6];

function shade(color, factor) {
  return [color[0] * factor, color[1] * factor, color[2] * factor];
}

/**
 * Draw a forged iron pull-ring (4-segment diamond loop) on an escutcheon plate
 * mounted on a door face at `x`, facing `side` (+1 or -1).
 */
function ironRingHandle(b, x, y, z, side) {
  const faceX = side > 0 ? x + 0.002 : x - 0.026;
  // Diamond-proportioned escutcheon backplate.
  b.box(faceX, faceX + 0.024, z - 0.045, z + 0.045, y - 0.075, y + 0.075, IRON, { underside: true });
  // Boss stud holding the ring.
  const bossX = side > 0 ? x + 0.02 : x - 0.042;
  b.box(bossX, bossX + 0.022, z - 0.018, z + 0.018, y - 0.018, y + 0.018, IRON_BRIGHT, { underside: true });
  // Hanging pull-ring below the boss.
  const ringX = side > 0 ? x + 0.024 : x - 0.04;
  const r = 0.046;
  const t = 0.014;
  const cy = y - 0.052;
  b.box(ringX, ringX + 0.016, z - r, z + r, cy + r - t, cy + r, IRON_BRIGHT, { underside: true });
  b.box(ringX, ringX + 0.016, z - r, z + r, cy - r, cy - r + t, IRON_BRIGHT, { underside: true });
  b.box(ringX, ringX + 0.016, z - r, z - r + t, cy - r + t, cy + r - t, IRON_BRIGHT, { underside: true });
  b.box(ringX, ringX + 0.016, z + r - t, z + r, cy - r + t, cy + r - t, IRON_BRIGHT, { underside: true });
}

/**
 * Forged iron strap hinge wrapping across a door face from `z0` (hinge edge)
 * to `z1`, with a flared spearhead tip and raised rivets.
 */
function ironStrapHinge(b, x0, x1, y, z0, z1) {
  const halfH = 0.036;
  const bodyEnd = z0 + (z1 - z0) * 0.84;
  // Main strap bar.
  b.box(x0, x1, z0, bodyEnd, y - halfH, y + halfH, IRON, { underside: true });
  // Flared spearhead / fleur tip.
  const tipMid = z0 + (z1 - z0) * 0.92;
  b.box(x0, x1, bodyEnd, tipMid, y - halfH * 1.45, y + halfH * 1.45, IRON, { underside: true });
  b.box(x0, x1, tipMid, z1, y - halfH * 0.65, y + halfH * 0.65, IRON_BRIGHT, { underside: true });
  // Raised iron rivets along the strap.
  const rivets = 4;
  for (let i = 0; i < rivets; i += 1) {
    const rz = z0 + (bodyEnd - z0) * (0.16 + 0.72 * i / (rivets - 1));
    b.box(x0 - 0.008, x1 + 0.008, rz - 0.012, rz + 0.012, y - 0.012, y + 0.012, IRON_BRIGHT, { underside: true });
  }
}

/**
 * Heavy 3D planked door leaf standing swung open beside the doorway, with
 * recessed plank grooves, cross-battens, iron strap hinges, rivets and ring pull.
 */
function buildOpenDoorLeaf(b, hingeX, zStart, length, bottom, top) {
  const height = top - bottom;
  const thick = 0.068;
  const x0 = hingeX - thick / 2;
  const x1 = hingeX + thick / 2;

  b.use('exteriorWood');
  // 5 vertical heavy oak planks with slight tone & depth relief between seams.
  const plankCount = 5;
  const seam = 0.012;
  const step = length / plankCount;
  for (let i = 0; i < plankCount; i += 1) {
    const pz0 = zStart + i * step + seam * 0.5;
    const pz1 = zStart + (i + 1) * step - seam * 0.5;
    const tone = 0.88 + ((i * 7 + 3) % 5) * 0.055;
    const proud = (i % 2) * 0.005;
    b.box(x0 - proud, x1 + proud, pz0, pz1, bottom, top, shade(TIMBER_PLANK, tone), { underside: true, density: 0.95 });
  }
  // Recessed dark core behind plank seams so gaps never show sky.
  b.box(x0 + 0.014, x1 - 0.014, zStart, zStart + length, bottom + 0.005, top - 0.005, shade(TIMBER_BATTEN, 0.55), { underside: true, density: 0.9 });

  // Outer perimeter stiles & rails framing the planks (heavy Skyrim door silhouette).
  const stile = 0.085;
  const battenProud = 0.022;
  b.box(x0 - battenProud, x1 + battenProud, zStart, zStart + stile, bottom, top, TIMBER_BATTEN, { underside: true, density: 1.0 });
  b.box(x0 - battenProud, x1 + battenProud, zStart + length - stile, zStart + length, bottom, top, TIMBER_BATTEN, { underside: true, density: 1.0 });

  // Bottom, middle, and top horizontal cross-battens.
  for (const [ratio, h] of [[0.06, 0.13], [0.5, 0.11], [0.94, 0.13]]) {
    const cy = bottom + height * ratio;
    const y0 = Math.max(bottom, cy - h / 2);
    const y1 = Math.min(top, cy + h / 2);
    b.box(x0 - battenProud, x1 + battenProud, zStart + 0.01, zStart + length - 0.01, y0, y1, shade(TIMBER_BATTEN, 0.95), { underside: true, density: 1.0 });
  }

  // Diagonal Z-brace segments between bottom and top battens on the inner face.
  const braceSteps = 5;
  const bz0 = zStart + stile;
  const bz1 = zStart + length - stile;
  const by0 = bottom + height * 0.13;
  const by1 = bottom + height * 0.87;
  for (let s = 0; s < braceSteps; s += 1) {
    const t0 = s / braceSteps;
    const t1 = (s + 1) / braceSteps;
    const sz0 = bz0 + (bz1 - bz0) * t0;
    const sz1 = bz0 + (bz1 - bz0) * t1;
    const sy0 = by0 + (by1 - by0) * t0;
    const sy1 = by0 + (by1 - by0) * t1;
    b.box(x0 - battenProud * 0.85, x0, sz0, sz1, Math.min(sy0, sy1) - 0.045, Math.max(sy0, sy1) + 0.045, shade(TIMBER_BATTEN, 0.9), { underside: true, density: 1.0 });
  }

  // Forged iron hardware: hinge knuckles, twin strap hinges, corner bands, ring handle.
  b.use('exteriorIron');
  const ironOut = battenProud + 0.014;
  for (const ratio of [0.22, 0.78]) {
    const hy = bottom + height * ratio;
    // Heavy hinge pintle knuckle at pivot edge.
    b.box(x0 - ironOut, x1 + ironOut, zStart - 0.032, zStart + 0.025, hy - 0.055, hy + 0.055, IRON_BRIGHT, { underside: true });
    // Tapered strap hinges across both door faces.
    ironStrapHinge(b, x0 - ironOut, x1 + ironOut, hy, zStart, zStart + length * 0.74);
  }
  // Iron corner reinforcement L-bands at outer corners.
  for (const cy of [bottom + 0.055, top - 0.055]) {
    b.box(x0 - ironOut, x1 + ironOut, zStart + length - 0.22, zStart + length + 0.008, cy - 0.03, cy + 0.03, IRON, { underside: true });
  }
  // Forged iron ring pull on both faces.
  const handleY = bottom + height * 0.48;
  const handleZ = zStart + length - 0.14;
  ironRingHandle(b, x1 + battenProud, handleY, handleZ, 1);
  ironRingHandle(b, x0 - battenProud, handleY, handleZ, -1);
}

/**
 * Build the complete exterior doorway assembly for one enterable settlement house:
 * shadowed opening, dressed stone threshold, heavy corbelled timber portal frame
 * with iron tie-straps, and the swung-open Skyrim-style planked door leaf.
 */
export function buildExteriorDoorway(b, building, shell, floor, doorTop) {
  const { doorLeft, doorRight, front } = shell;
  const proud = front + 0.1;

  // Shadowed interior opening void.
  b.use('exterior');
  b.wall(doorLeft, proud, doorRight, proud, floor, doorTop, [0, 1], DARK);

  // Dressed stone threshold step protruding onto the street.
  b.use('exteriorStone');
  b.box(doorLeft - 0.22, doorRight + 0.22, proud - 0.06, proud + 0.34, building.pad - 0.06, floor + 0.015, STONE_STEP, { density: 0.65 });
  b.box(doorLeft - 0.16, doorRight + 0.16, proud - 0.02, proud + 0.26, floor + 0.015, floor + 0.05, shade(STONE_STEP, 0.92), { density: 0.65 });

  // Heavy 3D timber doorway jambs, plinth bases, overhanging eared lintel, and knee corbels.
  b.use('exteriorWood');
  const postW = 0.15;
  const postD = 0.16;
  const zBack = proud - 0.02;
  const zFront = proud + postD;

  for (const [x0, x1] of [[doorLeft - postW, doorLeft], [doorRight, doorRight + postW]]) {
    // Stepped jamb base plinth.
    b.box(x0 - 0.025, x1 + 0.025, zBack, zFront + 0.025, building.pad - 0.02, building.pad + 0.28, shade(TIMBER_FRAME, 0.85), { underside: true, density: 0.95 });
    // Main vertical jamb post.
    b.box(x0, x1, zBack, zFront, building.pad + 0.28, doorTop + 0.02, TIMBER_FRAME, { underside: true, density: 0.95 });
  }

  // Overhanging eared lintel beam + stepped top drip cap.
  const ear = 0.2;
  const lintelH = 0.18;
  b.box(doorLeft - postW - ear, doorRight + postW + ear, zBack, zFront + 0.04, doorTop, doorTop + lintelH, shade(TIMBER_FRAME, 0.92), { underside: true, density: 0.95 });
  b.box(doorLeft - postW - ear - 0.04, doorRight + postW + ear + 0.04, zBack, zFront + 0.075, doorTop + lintelH, doorTop + lintelH + 0.055, shade(TIMBER_FRAME, 1.04), { underside: true, density: 0.95 });

  // Carved stepped knee-corbels supporting the overhanging lintel ears.
  for (const side of [-1, 1]) {
    const base = side < 0 ? doorLeft - postW : doorRight + postW;
    const xA = side < 0 ? base - ear * 0.85 : base;
    const xB = side < 0 ? base : base + ear * 0.85;
    b.box(xA, xB, zBack + 0.02, zFront + 0.015, doorTop - 0.14, doorTop, shade(TIMBER_FRAME, 0.86), { underside: true, density: 0.95 });
    const innerA = side < 0 ? base - ear * 0.45 : base;
    const innerB = side < 0 ? base : base + ear * 0.45;
    b.box(innerA, innerB, zBack + 0.02, zFront - 0.01, doorTop - 0.26, doorTop - 0.14, shade(TIMBER_FRAME, 0.8), { underside: true, density: 0.95 });
  }

  // Forged iron corner tie-straps & bolts at the lintel-jamb joints.
  b.use('exteriorIron');
  for (const cx of [doorLeft - postW * 0.5, doorRight + postW * 0.5]) {
    b.box(cx - 0.032, cx + 0.032, zFront - 0.005, zFront + 0.055, doorTop - 0.16, doorTop + lintelH - 0.02, IRON, { underside: true });
    b.box(cx - 0.018, cx + 0.018, zFront + 0.045, zFront + 0.068, doorTop + lintelH * 0.5 - 0.018, doorTop + lintelH * 0.5 + 0.018, IRON_BRIGHT, { underside: true });
    b.box(cx - 0.018, cx + 0.018, zFront + 0.045, zFront + 0.068, doorTop - 0.11, doorTop - 0.074, IRON_BRIGHT, { underside: true });
  }

  // Open door leaf swung out beside the right jamb.
  const leaf = doorRight - doorLeft;
  const hinge = doorRight + postW + 0.02;
  buildOpenDoorLeaf(b, hinge, proud + 0.04, leaf * 0.92, floor + 0.02, doorTop - 0.01);
}
