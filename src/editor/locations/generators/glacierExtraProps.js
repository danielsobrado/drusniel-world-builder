import { spindle } from '../gen/iceKit.js';
import { box, rod, stoneBlock, stoneBox } from '../gen/propKit.js';
import { DARK, LOG, PALE, STONE } from './frostgardKit.js';
import { atFrame, emitDetailedUndergroundProp } from './propFrame.js';

/** Ice grows out of the ice it stands on, without a plinth or a skirt. */
const GROWN = Object.freeze({ addSkirt: false });

/** 1. Tall crystals that stand close together like the pipes of an organ, grown out of the ice of the floor. */
export function buildOrganPipeIceFormation(b, at, scale = 1.0) {
  b.crystals.push({ at, main: 3.4 * scale, rise: 2.6, crowd: 0.8 });
  b.nav.block(at, 1.1 * scale, 3.8 * scale);
}

/** 2. A rose of crystals that lean out on every side. */
export function buildHoarfrostRoseCluster(b, at, scale = 1.0) {
  b.crystals.push({ at, main: 1.9 * scale, girth: 0.8, crowd: 1 });
  b.nav.block(at, 0.95 * scale, 1.85 * scale);
}

/** 3. Stalagmites of refrozen drip: a tall one and two lesser, each in swellings where the melt came and went. */
export function buildFrozenMeltMushroomColumn(b, at, scale = 1.0) {
  emitDetailedUndergroundProp(b, at, GROWN, (p) => {
    const s = scale;
    const column = (x, z, tall, wide, turn) => {
      // [share of the height, radius]: a foot that spreads into the ground, then a swelling for every spell of melt.
      const rings = [[1.03, 0], [1, 0.1], [0.92, 0.2], [0.85, 0.3], [0.78, 0.27], [0.68, 0.36], [0.6, 0.46], [0.52, 0.42],
        [0.4, 0.52], [0.3, 0.66], [0.22, 0.64], [0.12, 0.86], [0, 1.25], [-0.1, 1.4], [-0.16, 0]];
      return spindle(rings.map(([up, r]) => ({ x: at.x + x, y: at.y + up * tall, z: at.z + z, r: r * wide })), 18, (u, t) => {
        const lobe = 1 + 0.12 * Math.sin(3 * u + turn) + 0.07 * Math.sin(7 * u + turn * 2 + t * 5);
        return [Math.cos(u) * lobe, Math.sin(u) * lobe];
      });
    };
    p.prop('iceBlock', column(0, 0, 2.6 * s, 0.7 * s, 0.4), 0xd4e8f2);
    p.prop('iceBlock', column(0.95 * s, 0.35 * s, 1.5 * s, 0.45 * s, 2.1), 0xd4e8f2);
    p.prop('iceBlock', column(-0.5 * s, 0.9 * s, 0.9 * s, 0.38 * s, 4.4), 0xd4e8f2);
    p.nav.block(at, 0.72 * s, 3.2 * s);
  });
}

/** 4. Stone cairn ice-anchor mooring post braced with crossed timber stakes & rope coil. */
export function buildBoneMooringAnchor(b, at, yaw = 0) {
  emitDetailedUndergroundProp(b, at, { skirtMat: 'masonry', skirtTint: STONE }, (p) => {
    const L = atFrame(at, yaw);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      p.prop('masonry', stoneBlock(0.45, 0.36, 0.42, L(Math.cos(a) * 0.38, -0.04, Math.sin(a) * 0.38), { yaw: a, bevel: 0.06, irregular: 0.6 }), STONE);
    }
    p.prop('timber', rod(L(-0.22, -0.1, 0), L(0.26, 1.25, 0), 0.09, 0.075, 7), LOG);
    p.prop('timber', rod(L(0.28, -0.1, 0), L(-0.22, 1.15, 0), 0.085, 0.07, 7), DARK);
    p.prop('timber', rod(L(0, 0.56, -0.22), L(0, 0.62, 0.24), 0.22, 0.2, 8), PALE);
    p.nav.block(at, 0.7, 1.4);
  });
}

/** 5. Hollow cut ice-block sanctuary shrine sheltering a wind-shielded ember flame. */
export function buildRunicIceLanternShrine(b, at, yaw = 0) {
  emitDetailedUndergroundProp(b, at, { skirtMat: 'masonry', skirtTint: STONE }, (p) => {
    const L = atFrame(at, yaw);
    p.prop('masonry', stoneBox(1.15, 0.42, 1.15, L(0, 0.2, 0), { yaw, bevel: 0.05 }), STONE);
    for (const sx of [-0.36, 0.36]) {
      p.prop('clearIce', stoneBox(0.22, 0.88, 0.76, L(sx, 0.84, 0), { yaw, bevel: 0.03 }), 0xffffff);
    }
    p.prop('clearIce', stoneBox(0.96, 0.28, 0.88, L(0, 1.42, 0), { yaw, bevel: 0.04 }), 0xffffff);
    p.prop('roof', stoneBox(1.06, 0.14, 0.96, L(0, 1.62, 0), { yaw, bevel: 0.03 }), 0xffffff);
    p.prop('iron', rod(L(0, 0.42, 0), L(0, 0.66, 0), 0.18, 0.22, 8), 0x2b2e36);
    p.prop('glow', box(0.18, 0.2, 0.18, L(0, 0.72, 0), yaw), '#ffae52', 2.4);
    p.light(L(0, 0.88, 0), '#ffae52', 3.4, 13, { halo: 0.85, flicker: 0.12 });
    p.nav.block(at, 0.75, 1.8);
  });
}
