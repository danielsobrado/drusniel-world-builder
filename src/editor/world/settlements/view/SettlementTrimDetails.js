/**
 * Smooth, PBR-ready multi-material trim builders for Skyrim / Nordic medieval streets:
 * - `buildShopSignParts`: riveted wrought-iron wall plate, smooth tubular scroll
 *   brace & curl, 3D torus chain links, heavy mitered timber frame with iron
 *   corner straps, planked painted signboard, and smooth double-sided trade emblems.
 * - `buildAwningParts`: stone post footings, heavy timber posts with true oriented
 *   diagonal knee-braces, ledger beam, sloped rafters, forged iron straps & rings,
 *   smooth-normal catenary-draped woven canvas, and scalloped hanging valance.
 */

const WOOD_DARK = [0.36, 0.25, 0.16];
const WOOD_FRAME = [0.46, 0.34, 0.22];
const IRON = [0.22, 0.22, 0.24];
const IRON_BRIGHT = [0.34, 0.34, 0.38];
const BRASS = [0.62, 0.47, 0.2];

/** Aged earth-pigment board paints (linear RGB), worn over town timber grain. */
const SIGN_BOARDS = [
  [0.38, 0.12, 0.08], // Tavern crimson
  [0.12, 0.17, 0.22], // Apothecary slate blue
  [0.42, 0.32, 0.13], // Bakery ochre
  [0.14, 0.22, 0.12], // General goods pine green
];

const AWNING_CLOTH = [
  [0.38, 0.12, 0.09],
  [0.13, 0.17, 0.23],
  [0.42, 0.34, 0.17],
];
const CLOTH_STRIPE = [0.64, 0.59, 0.49];

function shade(color, factor) {
  return [color[0] * factor, color[1] * factor, color[2] * factor];
}

/** Double-sided smooth 3D trade emblem mounted on the signboard faces (`+x` and `-x`). */
function addSignEmblem(iron, wood, variant, cy, cz) {
  const kind = variant % 4;
  for (const side of [-1, 1]) {
    const x = side * 0.036;
    const xOut = side * 0.056;
    if (kind === 0) {
      // Smithy anvil & hammer relief in forged iron.
      iron.box(x + side * 0.008, cy - 0.075, cz, 0.022, 0.042, 0.2, IRON_BRIGHT);
      iron.box(x + side * 0.008, cy - 0.025, cz, 0.022, 0.055, 0.1, IRON);
      iron.box(x + side * 0.01, cy + 0.03, cz - 0.015, 0.024, 0.056, 0.25, IRON_BRIGHT);
      iron.cylinder([x + side * 0.01, cy + 0.036, cz + 0.1], [x + side * 0.01, cy + 0.044, cz + 0.2], 0.028, 0.006, 12, IRON_BRIGHT);
      wood.cylinder([x + side * 0.008, cy + 0.06, cz + 0.07], [x + side * 0.008, cy + 0.17, cz - 0.02], 0.012, 0.012, 10, BRASS);
      iron.box(x + side * 0.012, cy + 0.16, cz - 0.02, 0.024, 0.048, 0.088, IRON_BRIGHT);
    } else if (kind === 1) {
      // Tavern tankard mug: smooth rounded barrel with iron hoops, curved handle & foam crown.
      wood.cylinder([x + side * 0.012, cy - 0.11, cz], [x + side * 0.012, cy + 0.09, cz], 0.072, 0.064, 14, BRASS);
      iron.cylinder([x + side * 0.012, cy - 0.08, cz], [x + side * 0.012, cy - 0.06, cz], 0.076, 0.075, 14, IRON_BRIGHT);
      iron.cylinder([x + side * 0.012, cy + 0.035, cz], [x + side * 0.012, cy + 0.055, cz], 0.07, 0.069, 14, IRON_BRIGHT);
      iron.tube([
        [x + side * 0.012, cy + 0.05, cz + 0.062],
        [x + side * 0.012, cy + 0.04, cz + 0.11],
        [x + side * 0.012, cy - 0.015, cz + 0.12],
        [x + side * 0.012, cy - 0.065, cz + 0.105],
        [x + side * 0.012, cy - 0.07, cz + 0.068],
      ], 0.011, 10, IRON_BRIGHT);
      wood.cylinder([x + side * 0.012, cy + 0.09, cz], [x + side * 0.012, cy + 0.13, cz], 0.074, 0.056, 14, [0.78, 0.74, 0.64]);
    } else if (kind === 2) {
      // Nordic round shield with smooth iron rim ring, central boss & crossed sword.
      wood.cylinder([x, cy, cz], [xOut, cy, cz], 0.135, 0.13, 18, BRASS);
      iron.ring([x + side * 0.014, cy, cz], [side, 0, 0], 0.135, 0.012, 18, 8, IRON_BRIGHT);
      iron.cylinder([xOut, cy, cz], [xOut + side * 0.022, cy, cz], 0.044, 0.012, 14, IRON_BRIGHT);
      iron.beam([x + side * 0.008, cy - 0.21, cz], [x + side * 0.008, cy + 0.21, cz], 0.016, 0.026, IRON_BRIGHT);
      iron.beam([x + side * 0.01, cy - 0.12, cz - 0.065], [x + side * 0.01, cy - 0.12, cz + 0.065], 0.016, 0.02, BRASS);
    } else {
      // Apothecary turned chalice / goblet.
      wood.cylinder([x + side * 0.012, cy - 0.13, cz], [x + side * 0.012, cy - 0.1, cz], 0.072, 0.026, 16, BRASS);
      wood.cylinder([x + side * 0.012, cy - 0.1, cz], [x + side * 0.012, cy, cz], 0.018, 0.022, 14, BRASS);
      iron.cylinder([x + side * 0.012, cy - 0.025, cz], [x + side * 0.012, cy, cz], 0.032, 0.032, 14, IRON_BRIGHT);
      wood.cylinder([x + side * 0.012, cy, cz], [x + side * 0.012, cy + 0.12, cz], 0.036, 0.088, 16, BRASS);
      wood.cylinder([x + side * 0.012, cy + 0.12, cz], [x + side * 0.012, cy + 0.14, cz], 0.092, 0.094, 16, shade(BRASS, 1.12));
    }
  }
}

/**
 * Skyrim-style wrought-iron bracket & framed wooden shop signboard.
 * Local +z projects out over the street from the wall at z = 0.
 */
export function buildShopSignParts(createBuilder, variant) {
  const wood = createBuilder();
  const iron = createBuilder();

  // Heavy riveted wrought-iron wall mounting plate.
  iron.box(0, 3.04, 0.02, 0.11, 0.74, 0.032, IRON);
  for (const ry of [2.74, 2.94, 3.16, 3.34]) {
    iron.cylinder([0, ry, 0.034], [0, ry, 0.052], 0.018, 0.01, 10, IRON_BRIGHT);
  }

  // Horizontal forged iron cantilever bar with smooth tapered spearhead finial at tip.
  iron.beam([0, 3.32, 0.02], [0, 3.32, 1.16], 0.044, 0.044, IRON);
  iron.cylinder([0, 3.32, 1.15], [0, 3.32, 1.29], 0.034, 0.004, 12, IRON_BRIGHT);
  // Smooth wrought-iron S-scroll curl on top near the wall.
  iron.tube([
    [0, 3.33, 0.16],
    [0, 3.41, 0.2],
    [0, 3.45, 0.29],
    [0, 3.42, 0.37],
    [0, 3.36, 0.38],
  ], 0.014, 10, IRON);

  // Smooth curved wrought-iron diagonal scroll brace supporting the cantilever arm.
  iron.tube([
    [0, 2.74, 0.04],
    [0, 2.93, 0.17],
    [0, 3.11, 0.35],
    [0, 3.24, 0.56],
    [0, 3.31, 0.8],
  ], 0.018, 12, IRON);
  // Decorative forged iron scroll ring nestled inside the brace triangle.
  iron.ring([0, 3.15, 0.21], [1, 0, 0], 0.072, 0.012, 16, 8, IRON_BRIGHT);

  // Twin smooth 3D torus hanging chains suspending the signboard.
  const cz = 0.64;
  const boardW = 0.78;
  const boardH = 0.58;
  const cy = 2.76;
  const topY = cy + boardH / 2;
  for (const hz of [cz - 0.26, cz + 0.26]) {
    iron.ring([0, 3.32, hz], [0, 0, 1], 0.036, 0.01, 14, 8, IRON_BRIGHT);
    for (let link = 0; link < 3; link += 1) {
      const ly = 3.25 - link * 0.062;
      const axis = link % 2 === 0 ? [1, 0, 0] : [0, 0, 1];
      iron.ring([0, ly, hz], axis, 0.026, 0.0085, 14, 8, IRON_BRIGHT);
    }
    iron.cylinder([0, topY - 0.02, hz], [0, topY + 0.04, hz], 0.022, 0.018, 10, IRON);
  }

  // Planked painted signboard recessed inside a heavy mitered wooden frame.
  const paint = SIGN_BOARDS[variant % SIGN_BOARDS.length];
  const planks = 4;
  const innerW = boardW - 0.12;
  const innerH = boardH - 0.12;
  const plankW = innerW / planks;
  for (let i = 0; i < planks; i += 1) {
    const pz = cz - innerW / 2 + plankW * (i + 0.5);
    const tone = 0.9 + ((i * 5 + variant) % 4) * 0.06;
    wood.box(0, cy, pz, 0.052, innerH, plankW - 0.008, shade(paint, tone));
  }

  // Heavy outer wooden frame rails (top, bottom, left, right).
  const railT = 0.088;
  const railH = 0.075;
  wood.box(0, topY - railH / 2, cz, railT, railH, boardW + 0.02, WOOD_FRAME);
  wood.box(0, cy - boardH / 2 + railH / 2, cz, railT, railH, boardW + 0.02, shade(WOOD_FRAME, 0.9));
  wood.box(0, cy, cz - boardW / 2 + railH / 2, railT, boardH - railH * 2, railH, WOOD_DARK);
  wood.box(0, cy, cz + boardW / 2 - railH / 2, railT, boardH - railH * 2, railH, WOOD_DARK);

  // Forged iron L-straps & domed rivets clamping all four corners of the frame.
  for (const sy of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const yCorner = cy + sy * (boardH / 2 - 0.032);
      const zCorner = cz + sz * (boardW / 2 - 0.032);
      iron.box(0, yCorner, zCorner - sz * 0.045, railT + 0.012, 0.052, 0.14, IRON);
      iron.box(0, yCorner - sy * 0.045, zCorner, railT + 0.012, 0.14, 0.052, IRON);
      for (const side of [-1, 1]) {
        iron.cylinder([side * (railT / 2 + 0.006), yCorner, zCorner], [side * (railT / 2 + 0.018), yCorner, zCorner], 0.014, 0.007, 10, IRON_BRIGHT);
      }
    }
  }

  addSignEmblem(iron, wood, variant, cy, cz);
  return { wood, iron };
}

/**
 * Skyrim-style timber-framed shop awning with smooth-normal catenary-draped
 * woven canvas, true oriented diagonal knee-braces & rafters, stone footings,
 * and forged iron straps & tie rings.
 */
export function buildAwningParts(createBuilder, variant, stoneColor) {
  const wood = createBuilder();
  const iron = createBuilder();
  const cloth = createBuilder();
  const stone = createBuilder();

  const width = 3.04;
  const halfW = width / 2;
  const postZ = 1.28;
  const frontY = 2.18;
  const wallY = 2.82;
  const postXs = [-halfW + 0.08, halfW - 0.08];

  // Dressed stone footing plinths, forged iron shoes, and heavy timber posts.
  for (const px of postXs) {
    stone.stone(px, 0.11, postZ, 0.28, 0.22, 0.28, shade(stoneColor, 0.9));
    stone.stone(px, 0.25, postZ, 0.22, 0.07, 0.22, shade(stoneColor, 1.02));
    iron.box(px, 0.34, postZ, 0.142, 0.12, 0.142, IRON);
    wood.box(px, 1.24, postZ, 0.115, 1.92, 0.115, WOOD_FRAME);
    wood.box(px, frontY - 0.04, postZ, 0.15, 0.09, 0.15, WOOD_DARK);
    iron.box(px, frontY - 0.12, postZ, 0.132, 0.052, 0.132, IRON_BRIGHT);
  }

  // Front horizontal timber header beam & wall ledger beam.
  wood.box(0, frontY + 0.02, postZ, width + 0.22, 0.11, 0.11, WOOD_FRAME);
  wood.box(0, wallY - 0.04, 0.05, width + 0.16, 0.12, 0.1, WOOD_DARK);

  // True oriented diagonal timber knee-braces (smooth beams, zero stair-steps).
  for (const [px, inward] of [[postXs[0], 1], [postXs[1], -1]]) {
    wood.beam([px + inward * 0.04, frontY - 0.52, postZ], [px + inward * 0.5, frontY - 0.02, postZ], 0.075, 0.075, WOOD_DARK);
    wood.beam([px, frontY - 0.48, postZ - 0.04], [px, frontY + 0.16, postZ - 0.42], 0.07, 0.07, WOOD_DARK);
  }

  // 4 true oriented sloped timber rafters with iron tie-rings at the eaves.
  const rafterCount = 4;
  for (let i = 0; i < rafterCount; i += 1) {
    const rx = -halfW + 0.08 + (width - 0.16) * i / (rafterCount - 1);
    wood.beam([rx, wallY, 0.04], [rx, frontY - 0.03, postZ + 0.16], 0.068, 0.082, WOOD_DARK);
    iron.ring([rx, frontY - 0.06, postZ + 0.16], [1, 0, 0], 0.028, 0.008, 12, 8, IRON_BRIGHT);
  }

  // Smooth-normal draped catenary canvas canopy: analytical normals eliminate polygon faceting.
  const dye = AWNING_CLOTH[variant % AWNING_CLOTH.length];
  const cols = 18;
  const slopeSteps = 6;
  const rafterSpan = (width - 0.16) / (rafterCount - 1);
  const drapeAt = (x, t) => {
    const bayPhase = Math.abs((((x - (-halfW + 0.08)) / rafterSpan) % 1 + 1) % 1);
    const crossSag = Math.sin(bayPhase * Math.PI) * 0.045 * Math.sin(t * Math.PI);
    const slopeSag = Math.sin(t * Math.PI) * 0.055;
    const y = wallY + 0.04 + (frontY + 0.05 - (wallY + 0.04)) * t - crossSag - slopeSag;
    const z = 0.04 + (postZ + 0.12 - 0.04) * t;
    return [x, y, z];
  };
  const normalAt = (x, t) => {
    const epsX = 0.02;
    const epsT = 0.02;
    const px0 = drapeAt(Math.max(-halfW, x - epsX), t);
    const px1 = drapeAt(Math.min(halfW, x + epsX), t);
    const pt0 = drapeAt(x, Math.max(0, t - epsT));
    const pt1 = drapeAt(x, Math.min(1, t + epsT));
    const dx = [px1[0] - px0[0], px1[1] - px0[1], px1[2] - px0[2]];
    const dt = [pt1[0] - pt0[0], pt1[1] - pt0[1], pt1[2] - pt0[2]];
    // dt × dx points upward/outward (+y, +z).
    const nx = dt[1] * dx[2] - dt[2] * dx[1];
    const ny = dt[2] * dx[0] - dt[0] * dx[2];
    const nz = dt[0] * dx[1] - dt[1] * dx[0];
    const len = Math.hypot(nx, ny, nz) || 1;
    return [nx / len, ny / len, nz / len];
  };

  for (let s = 0; s < cols; s += 1) {
    const x0 = -halfW + width * s / cols;
    const x1 = -halfW + width * (s + 1) / cols;
    const stripeColor = (Math.floor((s * 6) / cols) % 2) ? CLOTH_STRIPE : dye;
    for (let k = 0; k < slopeSteps; k += 1) {
      const t0 = k / slopeSteps;
      const t1 = (k + 1) / slopeSteps;
      cloth.smoothQuad(
        drapeAt(x0, t1), drapeAt(x1, t1), drapeAt(x1, t0), drapeAt(x0, t0),
        normalAt(x0, t1), normalAt(x1, t1), normalAt(x1, t0), normalAt(x0, t0),
        stripeColor,
      );
    }
    // Smooth scalloped hanging valance along the front edge.
    const dropAt = (x) => 0.24 + Math.sin(((x + halfW) / width) * Math.PI * 12) * 0.04;
    const top0 = drapeAt(x0, 1);
    const top1 = drapeAt(x1, 1);
    const bot0 = [x0, top0[1] - dropAt(x0), top0[2] + 0.025];
    const bot1 = [x1, top1[1] - dropAt(x1), top1[2] + 0.025];
    // Lit part-way like the slope it hangs from, or the same cloth turns black at the fold.
    const valN = [0, 0.6, 0.8];
    cloth.smoothQuad(bot0, bot1, top1, top0, valN, valN, valN, valN, shade(stripeColor, 0.95));
  }

  return { wood, iron, cloth, stone };
}
