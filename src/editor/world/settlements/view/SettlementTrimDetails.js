/**
 * Detailed multi-material trim builders for Skyrim / Nordic medieval streets:
 * - `buildShopSignParts`: wrought-iron wall bracket with curved scroll brace,
 *   hanging chains, heavy mitered timber frame with iron corner straps,
 *   planked painted signboard, and double-sided 3D trade emblems.
 * - `buildAwningParts`: stone post footings, heavy chamfered timber posts with
 *   knee braces, ledger beam, overhanging rafters, iron joint straps, draped
 *   catenary canvas canopy, and scalloped hanging valance.
 */

const WOOD_DARK = [0.36, 0.25, 0.16];
const WOOD_FRAME = [0.46, 0.34, 0.22];
const IRON = [0.14, 0.14, 0.16];
const IRON_BRIGHT = [0.22, 0.22, 0.25];
const BRASS = [0.58, 0.44, 0.18];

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

/** Add a 3D strut segment between points `a` and `b` using an oriented box approximation. */
function strut(builder, a, b, thickness, color) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / 0.14));
  for (let i = 0; i < steps; i += 1) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const mx = a[0] + dx * (t0 + t1) * 0.5;
    const my = a[1] + dy * (t0 + t1) * 0.5;
    const mz = a[2] + dz * (t0 + t1) * 0.5;
    const w = Math.max(thickness, Math.abs(dx) / steps + thickness * 0.55);
    const h = Math.max(thickness, Math.abs(dy) / steps + thickness * 0.55);
    const d = Math.max(thickness, Math.abs(dz) / steps + thickness * 0.55);
    builder.box(mx, my, mz, w, h, d, color);
  }
}

/** Double-sided 3D trade emblem mounted on the signboard faces (`+x` and `-x`). */
function addSignEmblem(iron, wood, variant, cy, cz) {
  const kind = variant % 4;
  for (const side of [-1, 1]) {
    const x = side * 0.042;
    if (kind === 0) {
      // Smithy anvil & hammer relief in forged iron.
      iron.box(x, cy - 0.07, cz, 0.022, 0.045, 0.2, IRON_BRIGHT);
      iron.box(x, cy - 0.02, cz, 0.022, 0.055, 0.11, IRON);
      iron.box(x, cy + 0.035, cz - 0.015, 0.024, 0.06, 0.26, IRON_BRIGHT);
      iron.box(x, cy + 0.045, cz + 0.14, 0.02, 0.036, 0.09, IRON_BRIGHT);
      wood.box(x, cy + 0.12, cz + 0.04, 0.018, 0.13, 0.026, BRASS);
      iron.box(x, cy + 0.16, cz - 0.01, 0.024, 0.05, 0.09, IRON_BRIGHT);
    } else if (kind === 1) {
      // Tavern tankard mug with brass bands and foam crown.
      wood.box(x, cy - 0.02, cz, 0.024, 0.22, 0.15, BRASS);
      iron.box(x, cy - 0.085, cz, 0.028, 0.022, 0.16, IRON_BRIGHT);
      iron.box(x, cy + 0.045, cz, 0.028, 0.022, 0.16, IRON_BRIGHT);
      // Mug handle.
      iron.box(x, cy - 0.01, cz + 0.1, 0.02, 0.13, 0.024, IRON_BRIGHT);
      iron.box(x, cy + 0.05, cz + 0.085, 0.02, 0.024, 0.05, IRON_BRIGHT);
      iron.box(x, cy - 0.07, cz + 0.085, 0.02, 0.024, 0.05, IRON_BRIGHT);
      // Frothy top rim.
      wood.box(x, cy + 0.11, cz, 0.026, 0.048, 0.17, [0.78, 0.74, 0.64]);
    } else if (kind === 2) {
      // Nordic round shield with central iron boss and crossed sword blade.
      iron.box(x, cy, cz, 0.02, 0.24, 0.24, IRON);
      wood.box(x, cy, cz, 0.024, 0.19, 0.19, BRASS);
      iron.box(x, cy, cz, 0.034, 0.075, 0.075, IRON_BRIGHT);
      // Sword hilt & blade behind shield.
      iron.box(x, cy + 0.16, cz, 0.018, 0.12, 0.032, IRON_BRIGHT);
      iron.box(x, cy - 0.16, cz, 0.018, 0.1, 0.026, IRON_BRIGHT);
      iron.box(x, cy - 0.12, cz, 0.022, 0.024, 0.11, BRASS);
    } else {
      // Apothecary chalice / goblet emblem.
      wood.box(x, cy + 0.06, cz, 0.024, 0.13, 0.16, BRASS);
      wood.box(x, cy + 0.13, cz, 0.026, 0.028, 0.19, shade(BRASS, 1.12));
      wood.box(x, cy - 0.05, cz, 0.022, 0.11, 0.045, BRASS);
      wood.box(x, cy - 0.12, cz, 0.026, 0.032, 0.15, shade(BRASS, 0.92));
      iron.box(x, cy - 0.01, cz, 0.028, 0.026, 0.07, IRON_BRIGHT);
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
  iron.box(0, 3.04, 0.02, 0.11, 0.74, 0.035, IRON);
  for (const ry of [2.74, 2.94, 3.16, 3.34]) {
    iron.box(0, ry, 0.042, 0.036, 0.036, 0.022, IRON_BRIGHT);
  }

  // Horizontal forged iron cantilever bar with curled spearhead finial at the tip.
  iron.box(0, 3.32, 0.58, 0.052, 0.052, 1.14, IRON);
  iron.box(0, 3.32, 1.18, 0.038, 0.09, 0.075, IRON_BRIGHT);
  iron.box(0, 3.32, 1.24, 0.028, 0.045, 0.06, IRON_BRIGHT);
  // Decorative top scroll curl near the wall.
  iron.box(0, 3.4, 0.24, 0.036, 0.11, 0.036, IRON);
  iron.box(0, 3.45, 0.32, 0.036, 0.036, 0.16, IRON);

  // Curved wrought-iron diagonal scroll brace supporting the cantilever arm.
  const bracePts = [
    [0, 2.74, 0.04],
    [0, 2.92, 0.18],
    [0, 3.09, 0.36],
    [0, 3.22, 0.56],
    [0, 3.3, 0.78],
  ];
  for (let i = 0; i < bracePts.length - 1; i += 1) {
    strut(iron, bracePts[i], bracePts[i + 1], 0.036, IRON);
  }
  // Small iron scroll ring tucked into the brace triangle.
  iron.box(0, 3.14, 0.2, 0.032, 0.12, 0.12, IRON_BRIGHT);

  // Twin hanging iron chains (rings + drop links) suspending the signboard.
  const cz = 0.64;
  const boardW = 0.78;
  const boardH = 0.58;
  const cy = 2.76;
  const topY = cy + boardH / 2;
  for (const hz of [cz - 0.26, cz + 0.26]) {
    iron.box(0, 3.32, hz, 0.07, 0.07, 0.06, IRON_BRIGHT);
    for (let link = 0; link < 3; link += 1) {
      const ly = 3.24 - link * 0.065;
      iron.box(0, ly, hz, link % 2 ? 0.038 : 0.022, 0.06, link % 2 ? 0.022 : 0.038, IRON_BRIGHT);
    }
    // Iron suspension eyelet bolted into the top rail.
    iron.box(0, topY + 0.02, hz, 0.068, 0.055, 0.055, IRON);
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
    wood.box(0, cy, pz, 0.054, innerH, plankW - 0.008, shade(paint, tone));
  }

  // Heavy outer wooden frame rails (top, bottom, left, right).
  const railT = 0.088;
  const railH = 0.075;
  wood.box(0, topY - railH / 2, cz, railT, railH, boardW + 0.02, WOOD_FRAME);
  wood.box(0, cy - boardH / 2 + railH / 2, cz, railT, railH, boardW + 0.02, shade(WOOD_FRAME, 0.9));
  wood.box(0, cy, cz - boardW / 2 + railH / 2, railT, boardH - railH * 2, railH, WOOD_DARK);
  wood.box(0, cy, cz + boardW / 2 - railH / 2, railT, boardH - railH * 2, railH, WOOD_DARK);

  // Forged iron L-straps & rivets clamping all four corners of the frame.
  for (const sy of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const yCorner = cy + sy * (boardH / 2 - 0.032);
      const zCorner = cz + sz * (boardW / 2 - 0.032);
      iron.box(0, yCorner, zCorner - sz * 0.045, railT + 0.014, 0.055, 0.14, IRON);
      iron.box(0, yCorner - sy * 0.045, zCorner, railT + 0.014, 0.14, 0.055, IRON);
      iron.box(0, yCorner, zCorner, railT + 0.026, 0.026, 0.026, IRON_BRIGHT);
    }
  }

  // Double-sided 3D trade emblem relief.
  addSignEmblem(iron, wood, variant, cy, cz);

  return { wood, iron };
}

/**
 * Skyrim-style timber-framed shop awning: dressed stone post footings, heavy
 * chamfered timber posts with diagonal knee braces, wall ledger & overhanging
 * rafters, forged iron joint straps, catenary-draped striped canvas, and a
 * scalloped hanging valance.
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

  // Dressed stone footing plinths under both front timber posts.
  for (const px of postXs) {
    stone.box(px, 0.11, postZ, 0.28, 0.22, 0.28, shade(stoneColor, 0.9));
    stone.box(px, 0.25, postZ, 0.22, 0.07, 0.22, shade(stoneColor, 1.02));
    // Forged iron post-shoe strap bolting timber to stone footing.
    iron.box(px, 0.34, postZ, 0.145, 0.12, 0.145, IRON);
    // Heavy timber post with collar cap.
    wood.box(px, 1.24, postZ, 0.115, 1.92, 0.115, WOOD_FRAME);
    wood.box(px, frontY - 0.04, postZ, 0.15, 0.09, 0.15, WOOD_DARK);
    // Iron joint collar at top of post.
    iron.box(px, frontY - 0.12, postZ, 0.132, 0.055, 0.132, IRON_BRIGHT);
  }

  // Front horizontal timber header beam overhanging the posts.
  wood.box(0, frontY + 0.02, postZ, width + 0.22, 0.11, 0.11, WOOD_FRAME);
  // Wall ledger timber beam mounted against the facade.
  wood.box(0, wallY - 0.04, 0.05, width + 0.16, 0.12, 0.1, WOOD_DARK);

  // Diagonal timber knee-braces supporting the front header beam.
  for (const [px, inward] of [[postXs[0], 1], [postXs[1], -1]]) {
    strut(wood, [px + inward * 0.04, frontY - 0.52, postZ], [px + inward * 0.48, frontY - 0.03, postZ], 0.075, WOOD_DARK);
    // Side brace angled back toward the wall.
    strut(wood, [px, frontY - 0.48, postZ - 0.04], [px, frontY + 0.16, postZ - 0.42], 0.07, WOOD_DARK);
  }

  // 4 sloped timber rafters supporting the canvas with overhanging rafter tails.
  const rafterCount = 4;
  for (let i = 0; i < rafterCount; i += 1) {
    const rx = -halfW + 0.08 + (width - 0.16) * i / (rafterCount - 1);
    strut(wood, [rx, wallY, 0.04], [rx, frontY - 0.03, postZ + 0.16], 0.068, WOOD_DARK);
    // Iron ring/hook at the front rafter tail.
    iron.box(rx, frontY - 0.04, postZ + 0.16, 0.042, 0.055, 0.042, IRON_BRIGHT);
  }

  // Draped catenary canvas canopy: subdivided across width & slope so it sags naturally between rafters.
  const dye = AWNING_CLOTH[variant % AWNING_CLOTH.length];
  const stripes = 12;
  const slopeSteps = 4;
  const rafterSpan = (width - 0.16) / (rafterCount - 1);
  const drapeAt = (x, t) => {
    const bayPhase = Math.abs(((x - (-halfW + 0.08)) / rafterSpan) % 1);
    const crossSag = Math.sin(bayPhase * Math.PI) * 0.045 * Math.sin(t * Math.PI);
    const slopeSag = Math.sin(t * Math.PI) * 0.05;
    const y = wallY + 0.04 + (frontY + 0.05 - (wallY + 0.04)) * t - crossSag - slopeSag;
    const z = 0.04 + (postZ + 0.12 - 0.04) * t;
    return [x, y, z];
  };

  for (let s = 0; s < stripes; s += 1) {
    const x0 = -halfW + width * s / stripes;
    const x1 = -halfW + width * (s + 1) / stripes;
    const stripeColor = (Math.floor(s / 2) % 2) ? CLOTH_STRIPE : dye;
    for (let k = 0; k < slopeSteps; k += 1) {
      const t0 = k / slopeSteps;
      const t1 = (k + 1) / slopeSteps;
      const p00 = drapeAt(x0, t1);
      const p10 = drapeAt(x1, t1);
      const p11 = drapeAt(x1, t0);
      const p01 = drapeAt(x0, t0);
      cloth.quad(p00, p10, p11, p01, stripeColor);
    }
    // Scalloped hanging valance along the front edge with alternating tab drops.
    const drop0 = 0.24 + (s % 2 === 0 ? 0.05 : -0.02);
    const drop1 = 0.24 + ((s + 1) % 2 === 0 ? 0.05 : -0.02);
    const top0 = drapeAt(x0, 1);
    const top1 = drapeAt(x1, 1);
    const valColor = shade(stripeColor, 0.86);
    cloth.quad(
      [x0, top0[1] - drop0, top0[2] + 0.02],
      [x1, top1[1] - drop1, top1[2] + 0.02],
      top1,
      top0,
      valColor,
    );
  }

  return { wood, iron, cloth, stone };
}
