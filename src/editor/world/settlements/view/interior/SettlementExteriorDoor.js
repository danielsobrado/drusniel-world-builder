/**
 * AAA Nordic / Skyrim-style exterior doorway for enterable settlement houses:
 * dressed stone threshold, heavy 3D timber jambs with plinths and corbelled
 * eared lintel, planked open door leaf with battens, diagonal Z-brace, forged
 * iron strap hinges with spearhead tips, rivets, and a ring-pull escutcheon.
 *
 * Uses `exterior` (dark void), `exteriorWood` (textured town timber),
 * `exteriorIron` (forged dark metal) and `exteriorStone` (textured town stone).
 */

import { stoneBox } from './CutStonework.js';
import { authoredProps } from '../../authoredProps.generated.js';

const DARK = [0.032, 0.026, 0.02];
const WHITE = [1, 1, 1];
const DOOR = authoredProps.interior.door;
const TIMBER_FRAME = [0.44, 0.34, 0.25];
const TIMBER_PLANK = [0.54, 0.42, 0.3];
const TIMBER_BATTEN = [0.38, 0.29, 0.21];
/** Metres a hinge's knuckle reaches onto the leaf. */
const KNUCKLE = 0.025;
const IRON = [0.16, 0.16, 0.18];
const IRON_BRIGHT = [0.24, 0.24, 0.27];
const STONE_STEP = [0.68, 0.65, 0.6];
/** Height of the threshold's upper slab over the floor: clear of the house's own doorstep, which ends 0.05 over it. */
const THRESHOLD_TOP = 0.068;

function shade(color, factor) {
  return [color[0] * factor, color[1] * factor, color[2] * factor];
}

/**
 * Draw a smooth 12-segment forged iron pull-ring on a beveled diamond
 * escutcheon plate mounted on a door face at `x`, facing `side` (+1 or -1).
 */
function ironRingHandle(b, x, y, z, side) {
  const faceX = side > 0 ? x + 0.002 : x - 0.022;
  // Beveled diamond escutcheon backplate (front face + perimeter).
  b.box(faceX, faceX + 0.02, z - 0.042, z + 0.042, y - 0.072, y + 0.072, IRON, { underside: true, density: 2.2 });
  // Smooth round boss stud holding the ring.
  const bossX = side > 0 ? x + 0.022 : x - 0.036;
  b.box(bossX, bossX + 0.018, z - 0.016, z + 0.016, y - 0.016, y + 0.016, IRON_BRIGHT, { underside: true, density: 2.2 });
  // Smooth 12-segment hanging forged iron pull-ring below the boss.
  const ringX = side > 0 ? x + 0.032 : x - 0.032;
  const majorR = 0.044;
  const minorR = 0.008;
  const cy = y - 0.052;
  const segments = 12;
  for (let i = 0; i < segments; i += 1) {
    const a0 = (Math.PI * 2 * i) / segments;
    const a1 = (Math.PI * 2 * (i + 1)) / segments;
    const z0 = z + Math.cos(a0) * majorR;
    const y0 = cy + Math.sin(a0) * majorR;
    const z1 = z + Math.cos(a1) * majorR;
    const y1 = cy + Math.sin(a1) * majorR;
    const dz = z1 - z0;
    const dy = y1 - y0;
    const len = Math.hypot(dz, dy) || 1;
    // Outward radial normal in YZ plane.
    const nz = dy / len;
    const ny = -dz / len;
    const o0z = z0 + nz * minorR; const o0y = y0 + ny * minorR;
    const i0z = z0 - nz * minorR; const i0y = y0 - ny * minorR;
    const o1z = z1 + nz * minorR; const o1y = y1 + ny * minorR;
    const i1z = z1 - nz * minorR; const i1y = y1 - ny * minorR;
    const xOuter = ringX + side * minorR;
    const xInner = ringX - side * minorR;
    b.quad([xOuter, i0y, i0z], [xOuter, o0y, o0z], [xOuter, o1y, o1z], [xOuter, i1y, i1z], [side, 0, 0], IRON_BRIGHT, 2.2);
    b.quad([xInner, o0y, o0z], [xOuter, o0y, o0z], [xOuter, o1y, o1z], [xInner, o1y, o1z], [0, ny, nz], IRON, 2.2);
    b.quad([xOuter, i0y, i0z], [xInner, i0y, i0z], [xInner, i1y, i1z], [xOuter, i1y, i1z], [0, -ny, -nz], IRON, 2.2);
  }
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
    b.box(x0 - proud, x1 + proud, pz0, pz1, bottom + 0.004, top - 0.004, shade(TIMBER_PLANK, tone), { underside: true, density: 0.95 });
  }
  // Recessed dark core behind plank seams so gaps never show sky.
  b.box(x0 + 0.016, x1 - 0.016, zStart + 0.01, zStart + length - 0.01, bottom + 0.01, top - 0.01, shade(TIMBER_BATTEN, 0.55), { underside: true, density: 0.9 });

  // Outer perimeter stiles & rails framing the planks (heavy Skyrim door silhouette).
  const stile = 0.085;
  const battenProud = 0.022;
  b.box(x0 - battenProud, x1 + battenProud, zStart, zStart + stile, bottom, top, TIMBER_BATTEN, { underside: true, density: 1.0 });
  b.box(x0 - battenProud, x1 + battenProud, zStart + length - stile, zStart + length, bottom, top, TIMBER_BATTEN, { underside: true, density: 1.0 });

  // Bottom, middle, and top horizontal cross-battens, let in between the stiles.
  for (const [ratio, h] of [[0.06, 0.13], [0.5, 0.11], [0.94, 0.13]]) {
    const cy = bottom + height * ratio;
    const y0 = Math.max(bottom, cy - h / 2);
    const y1 = Math.min(top, cy + h / 2);
    b.box(x0 - battenProud, x1 + battenProud, zStart + stile, zStart + length - stile, y0, y1, shade(TIMBER_BATTEN, 0.95), { underside: true, density: 1.0 });
  }

  // True smooth diagonal Z-brace beam between bottom and top battens on the inner face.
  const bz0 = zStart + stile;
  const bz1 = zStart + length - stile;
  const by0 = bottom + height * 0.12;
  const by1 = bottom + height * 0.88;
  const ddz = bz1 - bz0;
  const ddy = by1 - by0;
  const dlen = Math.hypot(ddz, ddy) || 1;
  const halfW = 0.046;
  const pnz = -ddy / dlen;
  const pny = ddz / dlen;
  const bxOut = x0 - battenProud * 0.88;
  const braceColor = shade(TIMBER_BATTEN, 0.92);
  const p0 = [bxOut, by0 - pny * halfW, bz0 - pnz * halfW];
  const p1 = [bxOut, by0 + pny * halfW, bz0 + pnz * halfW];
  const p2 = [bxOut, by1 + pny * halfW, bz1 + pnz * halfW];
  const p3 = [bxOut, by1 - pny * halfW, bz1 - pnz * halfW];
  const q0 = [x0, p0[1], p0[2]];
  const q1 = [x0, p1[1], p1[2]];
  const q2 = [x0, p2[1], p2[2]];
  const q3 = [x0, p3[1], p3[2]];
  b.quad(p0, p1, p2, p3, [-1, 0, 0], braceColor, 1.0);
  b.quad(p1, q1, q2, p2, [0, pny, pnz], shade(braceColor, 1.05), 1.0);
  b.quad(q0, p0, p3, q3, [0, -pny, -pnz], shade(braceColor, 0.82), 1.0);

  // Forged iron hardware: hinge knuckles, twin strap hinges, corner bands, ring handle.
  b.use('exteriorIron');
  const ironOut = battenProud + 0.014;
  for (const ratio of [0.22, 0.78]) {
    const hy = bottom + height * ratio;
    // Heavy hinge pintle knuckle at pivot edge.
    b.box(x0 - ironOut, x1 + ironOut, zStart - 0.032, zStart + KNUCKLE, hy - 0.055, hy + 0.055, IRON_BRIGHT, { underside: true });
    // Tapered strap hinges across both door faces, from the knuckle on.
    ironStrapHinge(b, x0 - ironOut, x1 + ironOut, hy, zStart + KNUCKLE, zStart + length * 0.74);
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
export function buildExteriorDoorway(b, building, shell, floor, doorTop, openEntrance = false, props = null) {
  const { doorLeft, doorRight, front } = shell;
  const proud = front + 0.1;

  // Shadowed interior opening void.
  if (!openEntrance) b.use('exterior').wall(doorLeft, proud, doorRight, proud, floor, doorTop, [0, 1], DARK);

  // Dressed stone threshold step protruding onto the street.
  b.use('exteriorStone');
  stoneBox(b, doorLeft - 0.22, doorRight + 0.22, proud - 0.06, proud + 0.34, building.pad - 0.06, floor + 0.015, STONE_STEP, { density: 0.65 });
  stoneBox(b, doorLeft - 0.16, doorRight + 0.16, proud - 0.02, proud + 0.26, floor + 0.015, floor + THRESHOLD_TOP, shade(STONE_STEP, 0.92), { density: 0.65 });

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
    b.box(x0, x1, zBack, zFront, building.pad + 0.28, doorTop, TIMBER_FRAME, { underside: true, density: 0.95 });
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
  if (!authoredLeaf(b, building, props, hinge, proud + 0.04, leaf * 0.92, floor + 0.02, doorTop - 0.01)) {
    buildOpenDoorLeaf(b, hinge, proud + 0.04, leaf * 0.92, floor + 0.02, doorTop - 0.01);
  }
}

/** A stable number in [0, 1) for a building. */
function doorHash(building) {
  const value = Math.sin(building.x * 41.3 + building.z * 17.9 + 5.1) * 43758.5453;
  return value - Math.floor(value);
}

/**
 * The furnishings pack's planked door (config/authored-props.yaml `interior.door`)
 * standing open in the leaf's place: its share of the houses, picked by where each
 * stands, fitted to the opening its design gave it. Graded like the town's timber.
 */
function authoredLeaf(b, building, props, hingeX, zStart, length, bottom, top) {
  const key = DOOR.props.find((name) => props?.props?.has(name));
  if (!key || doorHash(building) >= DOOR.share) return false;
  const prop = props.props.get(key);
  const [sx, sy, sz] = prop.size;
  // Turned a quarter so its width runs out from the hinge along the wall's normal.
  b.use('exteriorFurnishings').mesh(prop, hingeX, bottom, zStart + length / 2, Math.PI / 2,
    [length / sx, (top - bottom) / sy, 0.07 / sz], WHITE);
  return true;
}
