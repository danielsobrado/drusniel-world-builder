import { deckBoard } from '../../craft/BridgeCraft.js';
import { bridgeDeckElevationAtT } from './pathBridgeField.js';
import { BRIDGE_STONE, BRIDGE_WOOD, BridgeMeshBuilder } from './bridgeMeshBuilder.js';

const STONE_BASE = [0.43, 0.41, 0.39];
const STONE_CAP = [0.47, 0.45, 0.42];
const MORTAR = [0.24, 0.23, 0.21];
const TIMBER_STRINGER = [0.24, 0.17, 0.12];
const TIMBER_POST = [0.30, 0.21, 0.15];
const TIMBER_RAIL = [0.39, 0.29, 0.20];
const PLANK_WARM = [0.45, 0.34, 0.23];
const PLANK_COOL = [0.38, 0.31, 0.24];

/**
 * Dry ravine spans run to hundreds of metres; they are built at a third of the
 * water bridges' piece density (wider boards, longer bays) to stay cheap.
 */
function pieceScale(bridge) {
  return bridge.dry ? 3 : 1;
}

function hash1(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function seedOf(bridge, salt) {
  return bridge.midX * 0.37 + bridge.midZ * 0.73 + salt * 17.3;
}

function tinted(rgb, h, spread = 0.16) {
  const k = 1 - spread * 0.5 + h * spread;
  return [rgb[0] * k, rgb[1] * k * (0.99 + h * 0.02), rgb[2] * k * (1.01 - h * 0.03)];
}

/**
 * The end pier as dressed courses rather than one box: blocks of varied length,
 * staggered course to course, a little proud of a recessed mortar core so the
 * joints read as shadowed lines. `waterFace` is +1 when the face at `a1` looks
 * over the water, -1 when the one at `a0` does.
 */
function addCoursedPier(builder, bridge, a0, a1, yBot, yTop, halfLat, waterFace, seed) {
  const joint = 0.018;
  builder.addBeamSegment(bridge, a0 + joint, yBot, yTop - joint, -(halfLat - joint), halfLat - joint,
    a1 - joint, yBot, yTop - joint, -(halfLat - joint), halfLat - joint, MORTAR);
  let y = yBot;
  for (let course = 0; y < yTop - 0.05; course += 1) {
    const hc = hash1(seed + course * 5.31);
    const top = Math.min(yTop, y + 0.24 + hc * 0.14);
    let lat = -halfLat - (course % 2) * 0.27;
    for (let block = 0; lat < halfLat; block += 1) {
      const hb = hash1(seed + course * 13.7 + block * 2.9);
      const next = Math.min(halfLat, lat + 0.46 + hb * 0.42);
      const from = Math.max(-halfLat, lat);
      if (next - from > 0.08) {
        const proud = (hb - 0.3) * 0.035;
        const outA0 = waterFace < 0 ? a0 - proud : a0;
        const outA1 = waterFace > 0 ? a1 + proud : a1;
        builder.addBeamSegment(bridge, outA0, y, top - joint, from + joint, next - joint,
          outA1, y, top - joint, from + joint, next - joint, tinted(STONE_BASE, hash1(hb * 91.7 + course), 0.22), true);
      }
      lat = next;
    }
    y = top;
  }
}

function addStoneAbutments(builder, bridge) {
  const hw = bridge.halfWidth;
  const ends = [
    { a0: 0.0, a1: 0.72, thresholdOut: -0.04, thresholdIn: 0.42, baseY: bridge.groundA },
    { a0: bridge.length - 0.72, a1: bridge.length, thresholdOut: bridge.length + 0.04, thresholdIn: bridge.length - 0.42, baseY: bridge.groundB },
  ];

  for (let idx = 0; idx < 2; idx += 1) {
    const end = ends[idx];
    const tInner = idx === 0 ? end.a1 / bridge.length : end.a0 / bridge.length;
    const tOuter = idx === 0 ? end.a0 / bridge.length : end.a1 / bridge.length;
    const deckInner = bridgeDeckElevationAtT(bridge, tInner);
    const deckOuter = bridgeDeckElevationAtT(bridge, tOuter);
    // A dry span's abutment stands on its own bank; the bents reach the ravine floor.
    const footY = (bridge.dry ? end.baseY : Math.min(end.baseY, bridge.bedY)) - 1.1;

    addCoursedPier(builder, bridge, end.a0, end.a1, footY, deckInner - 0.06, hw + 0.26, idx === 0 ? 1 : -1, seedOf(bridge, idx));

    // Flared approach wingwalls framing the entry onto the deck
    for (const side of [-1, 1]) {
      const innerLat0 = side * (hw + 0.06);
      const innerLat1 = side * (hw + 0.36);
      const outerLat0 = side * (hw + 0.14);
      const outerLat1 = side * (hw + 0.48);
      const w0 = Math.min(innerLat0, innerLat1);
      const w1 = Math.max(innerLat0, innerLat1);
      const w2 = Math.min(outerLat0, outerLat1);
      const w3 = Math.max(outerLat0, outerLat1);
      if (idx === 0) {
        builder.addBeamSegment(
          bridge,
          -0.28, footY, deckOuter + 0.28, w2, w3,
          0.62, footY, deckInner + 0.14, w0, w1,
          STONE_CAP, true,
        );
      } else {
        builder.addBeamSegment(
          bridge,
          bridge.length - 0.62, footY, deckInner + 0.14, w0, w1,
          bridge.length + 0.28, footY, deckOuter + 0.28, w2, w3,
          STONE_CAP, true,
        );
      }
    }

    // Sloped stone threshold slab bridging earth soil onto timber planks
    const apronMinA = Math.min(end.thresholdOut, end.thresholdIn);
    const apronMaxA = Math.max(end.thresholdOut, end.thresholdIn);
    const yAtMinA = idx === 0 ? end.baseY - 0.05 : deckInner;
    const yAtMaxA = idx === 0 ? deckInner : end.baseY - 0.05;
    builder.addBeamSegment(
      bridge,
      apronMinA, yAtMinA - 0.14, yAtMinA + 0.01, -(hw + 0.06), hw + 0.06,
      apronMaxA, yAtMaxA - 0.14, yAtMaxA + 0.01, -(hw + 0.06), hw + 0.06,
      STONE_CAP, true,
    );
  }
}

function addArchedStringers(builder, bridge) {
  const hw = bridge.halfWidth;
  const segCount = Math.max(8, Math.ceil(bridge.length / (1.5 * pieceScale(bridge))));
  const latOffsets = hw >= 1.6
    ? [-(hw - 0.09), -(hw * 0.42), hw * 0.42, hw - 0.09]
    : [-(hw - 0.09), 0, hw - 0.09];
  const beamHalfWidth = 0.09;
  const beamDepth = 0.22;

  for (let i = 0; i < segCount; i += 1) {
    const t0 = 0.02 + (0.96 * i) / segCount;
    const t1 = 0.02 + (0.96 * (i + 1)) / segCount;
    const a0 = t0 * bridge.length;
    const a1 = t1 * bridge.length;
    const y0 = bridgeDeckElevationAtT(bridge, t0) - 0.06;
    const y1 = bridgeDeckElevationAtT(bridge, t1) - 0.06;

    for (const lat of latOffsets) {
      builder.addBeamSegment(
        bridge,
        a0, y0 - beamDepth, y0, lat - beamHalfWidth, lat + beamHalfWidth,
        a1, y1 - beamDepth, y1, lat - beamHalfWidth, lat + beamHalfWidth,
        TIMBER_STRINGER,
      );
    }
  }
}

function addDeckPlanksAndCurbs(builder, bridge, seed) {
  const hw = bridge.halfWidth;
  const pitch = 0.36 * pieceScale(bridge);
  const plankHalfLen = pitch / 2 - 0.025;
  const startAlong = 0.48;
  const endAlong = bridge.length - 0.48;
  const count = Math.max(2, Math.floor((endAlong - startAlong) / pitch) + 1);

  for (let i = 0; i < count; i += 1) {
    const along = startAlong + ((endAlong - startAlong) * i) / Math.max(1, count - 1);
    const t = along / bridge.length;
    const h = hash1(seed + i * 3.17);
    const topY = bridgeDeckElevationAtT(bridge, t) + (h - 0.5) * 0.014;
    const botY = topY - 0.072;
    const latExtend = hw + (h - 0.5) * 0.04;
    const baseTint = h > 0.45 ? PLANK_WARM : PLANK_COOL;
    const tint = [
      baseTint[0] * (0.94 + h * 0.12),
      baseTint[1] * (0.94 + h * 0.12),
      baseTint[2] * (0.94 + h * 0.12),
    ];
    deckBoard(builder, bridge, along, plankHalfLen, botY, topY, latExtend, tint, i);
  }

  // Wheel-guard curbs along both deck sides
  const segCount = Math.max(8, Math.ceil(bridge.length / (1.6 * pieceScale(bridge))));
  const curbHalf = 0.065;
  for (let i = 0; i < segCount; i += 1) {
    const t0 = (startAlong / bridge.length) + ((endAlong - startAlong) / bridge.length) * (i / segCount);
    const t1 = (startAlong / bridge.length) + ((endAlong - startAlong) / bridge.length) * ((i + 1) / segCount);
    const a0 = t0 * bridge.length;
    const a1 = t1 * bridge.length;
    const y0 = bridgeDeckElevationAtT(bridge, t0);
    const y1 = bridgeDeckElevationAtT(bridge, t1);
    for (const side of [-1, 1]) {
      const lat = side * (hw - 0.06);
      builder.addBeamSegment(
        bridge,
        a0, y0 - 0.01, y0 + 0.085, lat - curbHalf, lat + curbHalf,
        a1, y1 - 0.01, y1 + 0.085, lat - curbHalf, lat + curbHalf,
        TIMBER_POST,
      );
    }
  }
}

function addTrestlePiers(builder, bridge) {
  if (!bridge.piers?.length) return;
  const hw = bridge.halfWidth;
  const pileLats = hw >= 1.6 ? [-(hw - 0.14), 0, hw - 0.14] : [-(hw - 0.14), hw - 0.14];

  for (const pier of bridge.piers) {
    const along = pier.t * bridge.length;
    const deckY = bridgeDeckElevationAtT(bridge, pier.t);
    const capTop = deckY - 0.18;
    const capBot = capTop - 0.18;
    const footY = pier.bedY - 0.9;

    // Transverse pile cap
    builder.addBox(bridge, along, 0.14, capBot, capTop, 0, hw + 0.18, TIMBER_STRINGER);

    // Driven vertical pilings: round, barked trunks
    for (const lat of pileLats) {
      builder.addLog(bridge, [along, footY, lat], [along, capTop, lat], 0.12, TIMBER_STRINGER, 9, 0.11);
    }

    // Diagonal sway X-bracing between outer pilings above waterline
    const braceLow = Math.min(pier.waterY + 0.08, capBot - 0.65);
    const braceHigh = capBot - 0.04;
    if (braceHigh - braceLow > 0.35) {
      const leftW = pileLats[0];
      const rightW = pileLats[pileLats.length - 1];
      builder.addLog(bridge, [along - 0.13, braceLow, leftW], [along - 0.13, braceHigh, rightW], 0.05, TIMBER_POST, 6);
      builder.addLog(bridge, [along + 0.13, braceHigh, leftW], [along + 0.13, braceLow, rightW], 0.05, TIMBER_POST, 6);
    }
  }
}

function addRailings(builder, bridge) {
  const hw = bridge.halfWidth;
  const postStart = 0.42;
  const postEnd = bridge.length - 0.42;
  const bayCount = Math.max(3, Math.round((postEnd - postStart) / (1.85 * pieceScale(bridge))));
  const posts = [];
  for (let i = 0; i <= bayCount; i += 1) {
    const along = postStart + ((postEnd - postStart) * i) / bayCount;
    const t = along / bridge.length;
    posts.push({ along, y: bridgeDeckElevationAtT(bridge, t), isEnd: i === 0 || i === bayCount });
  }

  for (const side of [-1, 1]) {
    const lat = side * (hw + 0.04);
    for (const post of posts) {
      const radius = post.isEnd ? 0.085 : 0.068;
      const height = post.isEnd ? 1.02 : 0.90;
      const top = post.y + height;
      builder.addLog(bridge, [post.along, post.y - 0.18, lat], [post.along, top, lat], radius, TIMBER_POST, 8, radius * 0.94);
      // Chamfered cap sheds the rain off the end grain
      builder.addLog(bridge, [post.along, top, lat], [post.along, top + 0.06, lat], radius * 0.98, TIMBER_RAIL, 8, radius * 0.45);
    }

    for (let i = 0; i < posts.length - 1; i += 1) {
      const p0 = posts[i];
      const p1 = posts[i + 1];
      builder.addLog(bridge, [p0.along, p0.y + 0.81, lat], [p1.along, p1.y + 0.81, lat], 0.052, TIMBER_RAIL, 8);
      builder.addLog(bridge, [p0.along, p0.y + 0.43, lat], [p1.along, p1.y + 0.43, lat], 0.036, TIMBER_POST, 6);
    }
  }
}

export function buildPathBridgesGeometry(bridges, anchorX = 0, anchorZ = 0) {
  if (!bridges?.length) return null;
  const builder = new BridgeMeshBuilder(anchorX, anchorZ);
  for (let i = 0; i < bridges.length; i += 1) {
    const bridge = bridges[i];
    const seed = bridge.midX * 0.37 + bridge.midZ * 0.73 + i * 11;
    builder.waterSurface = bridge.waterSurface;
    builder.snow = bridge.snow ?? 0;
    builder.bucket = BRIDGE_STONE;
    addStoneAbutments(builder, bridge);
    builder.bucket = BRIDGE_WOOD;
    addArchedStringers(builder, bridge);
    addDeckPlanksAndCurbs(builder, bridge, seed);
    addTrestlePiers(builder, bridge);
    addRailings(builder, bridge);
  }
  return builder.build();
}
