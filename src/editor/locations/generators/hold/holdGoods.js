import { angularRock, beam, hewnBeam, rod, stoneBlock, stoneBox } from '../../gen/propKit.js';
import { worn } from '../../gen/wear.js';
import { anvil } from '../forgeProps.js';
import { barrel, brazier, crate, lantern } from '../kits.js';
import { buildOreCart } from '../mineProps.js';
import { buildIngotCraneTrolley } from '../stoneholdExtraProps.js';
import { buildAlpinePine } from '../stoneholdDressing.js';

/** What stands in the streets of a hold. Each piece says how much floor it takes; `draw(b, at, yaw, look)` stands it there. */

const TIMBER = 0x74543a, IRON = 0x4c4844;
const P = (x, y, z) => ({ x, y, z });
const frameAt = (at, yaw) => {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return (x, y, z) => P(at.x + x * c + z * s, at.y + y, at.z - x * s + z * c);
};

/** A stone trough of earth, and what grows in it in the light. */
function planted(b, at, yaw, [long, wide, tall]) {
  const L = frameAt(at, yaw);
  for (const side of [-1, 1]) {
    b.prop('masonry', stoneBlock(long, tall, 0.2, L(0, 0, side * (wide / 2 - 0.1)), { yaw, bevel: 0.04, irregular: 0.3 }));
    b.prop('masonry', stoneBlock(0.2, tall, wide - 0.3, L(side * (long / 2 - 0.1), 0, 0), { yaw, bevel: 0.04, irregular: 0.3 }));
  }
  b.prop('earth', worn(stoneBox(long - 0.3, 0.3, wide - 0.3, L(0, tall - 0.2, 0), { yaw, bevel: 0.02 }), { seed: b.seed + Math.round(at.x * 7), edge: 0.2, amount: 0.12 }), 0x6b5744);
  return L;
}

const GREENS = [0x5f7a3c, 0x4e6b38, 0x73863f, 0x8a8f4a];

export const GOODS = Object.freeze({
  /** A trader's stand: two trestles and a plank top under a sagging awning. */
  stall: {
    radius: 1.35, block: 1.2,
    draw(b, at, yaw, { cloth }) {
      const L = frameAt(at, yaw), lean = () => b.range(-0.05, 0.05);
      for (const x of [-1.05, 1.05]) for (const z of [-0.6, 0.6]) b.prop('timber', hewnBeam(L(x, 0, z), L(x + lean(), z < 0 ? 2.1 : 2.5, z + lean()), 0.11, 0.11, { irregular: 0.4 }), TIMBER);
      b.prop('timber', worn(stoneBox(2.3, 0.1, 0.85, L(0, 0.92, 0), { yaw, bevel: 0.015 }), { seed: b.seed + Math.round(at.z * 5), edge: 0.4, amount: 0.05, stain: 0.5 }), TIMBER);
      // Strips of cloth from ridge to eave, each with its own sag.
      for (let strip = 0; strip < 6; strip += 1) {
        const x = -1.25 + strip * 0.42, sag = b.range(0.08, 0.18), tone = strip % 2 ? cloth[0] : cloth[1];
        const line = [[0.72, 2.56], [0.1, 2.34 - sag], [-0.95, 2.02 - sag * 0.4], [-1, 1.8]].map(([z, y]) => L(x + 0.21, y, z));
        for (let index = 1; index < line.length; index += 1) b.prop('awning', beam(line[index - 1], line[index], 0.43, 0.025), tone);
      }
      for (let good = 0; good < 8; good += 1) {
        const x = b.range(-1, 1), z = b.range(-0.28, 0.28), pick = b.random();
        if (pick < 0.45) b.prop('bronze', stoneBox(0.3, 0.09, 0.13, L(x, 1.02, z), { yaw: yaw + b.range(-0.6, 0.6), bevel: 0.02, irregular: 0.2 }), 0xe0b878);
        else if (pick < 0.75) b.prop('masonry', angularRock(0.09, 0.08, 0.09, L(x, 1.04, z), { yaw: b.range(0, 3) }), 0x8a7a68);
        else b.prop('masonry', worn(rod(L(x, 0.97, z), L(x, 1.2, z), 0.07, 0.05, 10), { seed: good + 9, amount: 0.015, scale: 6 }), 0x8a6a52);
      }
    },
  },

  /** A mountain pine in a tub of stone. */
  pine: {
    radius: 0.95, block: 0.85,
    draw(b, at, yaw) {
      planted(b, at, yaw, [1.4, 1.4, 0.6]);
      buildAlpinePine(b, P(at.x, at.y + 0.5, at.z), { height: b.range(3.2, 4.6), seed: Math.round(Math.abs(at.x * 13 + at.z * 7)) + 1 });
    },
  },

  /** Herbs and barley on a terrace, by its parapet. */
  garden: {
    radius: 0.72, block: 0.55, long: true,
    draw(b, at, yaw) {
      const L = planted(b, at, yaw, [2.1, 0.8, 0.46]), tone = GREENS[Math.floor(b.random() * GREENS.length)];
      for (let tuft = 0; tuft < 16; tuft += 1) {
        const x = b.range(-0.85, 0.85), z = b.range(-0.22, 0.22), tall = b.range(0.2, 0.5);
        for (let blade = 0; blade < 3; blade += 1) b.prop('leaf', rod(L(x, 0.42, z), L(x + b.range(-0.16, 0.16), 0.42 + tall, z + b.range(-0.14, 0.14)), 0.03, 0.004, 4), blade ? tone : GREENS[3]);
      }
    },
  },

  /** A bronze mirror on a yoke, turned to send the sun down into the cut. */
  mirror: {
    radius: 0.6, block: 0.5,
    draw(b, at, yaw) {
      const L = frameAt(at, yaw);
      b.prop('masonry', stoneBlock(0.8, 0.5, 0.8, at, { yaw, bevel: 0.05, batter: 0.08, irregular: 0.25 }));
      b.prop('iron', rod(L(0, 0.45, 0), L(0, 1.5, 0), 0.07, 0.055, 8), IRON);
      for (const side of [-1, 1]) b.prop('iron', beam(L(0, 1.45, 0), L(side * 0.92, 2.3, 0), 0.06, 0.06), IRON);
      const face = L(0, 2.3, 0), tip = L(0, 2.3 - 0.035, 0.05);
      b.prop('mirror', rod(tip, L(0, 2.3 - 0.042, 0.06), 0.8, 0.8, 22), '#fff0cc', 0.8);
      b.prop('bronze', worn(rod(face, tip, 0.88, 0.86, 22), { seed: b.seed + Math.round(at.x), edge: 0.5, amount: 0.02, stain: 0.2 }), 0xfff0d0);
    },
  },

  brazier: { radius: 0.9, block: 0, draw: (b, at, yaw, { fire }) => brazier(b, at, { tint: fire, intensity: 4.6, range: 14, size: 0.9, trimMaterial: 'carved', bronzeRim: true }) },

  /** What a smith or a miller has standing about. */
  stores: {
    radius: 0.95, block: 0.85,
    draw(b, at, yaw) {
      const L = frameAt(at, yaw);
      crate(b, L(-0.35, 0, -0.1), 0.74, yaw + 0.2);
      barrel(b, L(0.45, 0, 0.1), 0.32, 0.85);
      if (b.random() < 0.6) crate(b, L(-0.32, 0.74, -0.06), 0.5, yaw - 0.35);
    },
  },

  /** A bench of one stone, worn in the middle. */
  bench: {
    radius: 0.8, block: 0.5, long: true,
    draw(b, at, yaw) {
      const L = frameAt(at, yaw);
      b.prop('carved', worn(stoneBox(1.7, 0.14, 0.46, L(0, 0.43, 0), { yaw, bevel: 0.03 }), { seed: b.seed + Math.round(at.x * 3), edge: 0.3, amount: 0.05 }));
      for (const side of [-0.6, 0.6]) b.prop('masonry', stoneBlock(0.26, 0.37, 0.4, L(side, 0, 0), { yaw, bevel: 0.03, irregular: 0.3 }));
    },
  },

  cart: { radius: 1.15, block: 1, draw: (b, at, yaw) => buildOreCart(b, at, { yaw, loaded: true }) },
});

/** What a hold is proud of, in the middle of its floor. */
export const LANDMARKS = Object.freeze({
  /** The great anvil on its steps. */
  anvil(b, at, yaw) {
    for (const [size, up] of [[3.4, 0], [2.5, 0.36]]) b.prop('masonry', stoneBlock(size, 0.38, size, P(at.x, at.y + up, at.z), { yaw, bevel: 0.06, batter: 0.06, irregular: 0.22 }));
    b.prop('carved', worn(stoneBlock(1.7, 0.9, 1.2, P(at.x, at.y + 0.72, at.z), { yaw }), { seed: b.seed, edge: 0.5, amount: 0.06 }));
    anvil(b, P(at.x, at.y + 1.6, at.z), { yaw, scale: 1.7 });
  },

  /** A cistern fed from the mountain, with a spout on each side of its post. */
  cistern(b, at, yaw) {
    const L = frameAt(at, yaw);
    for (const side of [-1, 1]) {
      b.prop('masonry', stoneBlock(3.4, 0.8, 0.36, L(0, 0, side * 1.52), { yaw, bevel: 0.05, irregular: 0.24 }));
      b.prop('masonry', stoneBlock(0.36, 0.8, 2.7, L(side * 1.52, 0, 0), { yaw, bevel: 0.05, irregular: 0.24 }));
      b.prop('bronze', rod(L(side * 0.3, 1.7, 0), L(side * 0.72, 1.6, 0), 0.07, 0.06, 8), 0xe0b878);
      b.prop('water', rod(L(side * 0.72, 1.56, 0), L(side * 0.86, 0.6, 0), 0.035, 0.06, 6));
    }
    b.prop('water', stoneBox(2.7, 0.04, 2.7, L(0, 0.6, 0), { yaw, bevel: 0.005, irregular: 0 }));
    b.prop('carved', worn(stoneBlock(0.7, 2.3, 0.7, at, { yaw, batter: 0.16 }), { seed: b.seed, edge: 0.5, amount: 0.06 }));
    b.prop('bronze', stoneBlock(0.86, 0.14, 0.86, P(at.x, at.y + 2.28, at.z), { yaw, bevel: 0.02 }), 0xe0b878);
  },

  /** The ore crane, with a loaded cart under its jib. */
  crane(b, at, yaw) {
    const L = frameAt(at, yaw);
    b.prop('masonry', stoneBlock(1.6, 0.6, 1.6, L(-0.8, 0, 0), { yaw, bevel: 0.06, batter: 0.06, irregular: 0.24 }));
    b.prop('timber', hewnBeam(L(-0.8, 0.5, 0), L(-0.8, 4.6, 0), 0.34, 0.34, { irregular: 0.25 }), TIMBER);
    b.prop('timber', hewnBeam(L(-1.6, 3.9, 0), L(1.5, 4.5, 0), 0.26, 0.3, { irregular: 0.25 }), TIMBER);
    b.prop('timber', hewnBeam(L(-0.8, 2.5, 0), L(0.4, 4.1, 0), 0.2, 0.2, { irregular: 0.25 }), TIMBER);
    for (const up of [1, 2.1, 3.4]) b.prop('iron', stoneBox(0.42, 0.12, 0.42, L(-0.8, up, 0), { yaw, bevel: 0.02 }), IRON);
    b.prop('iron', rod(L(1.3, 4.4, 0), L(1.3, 1.9, 0), 0.025, 0.025, 5), IRON);
    b.prop('masonry', angularRock(0.34, 0.3, 0.32, L(1.3, 1.7, 0), { yaw }), 0x8a8078);
    lantern(b, L(-0.46, 2.7, 0), { intensity: 2.4, range: 7, halo: 0.3 });
    buildIngotCraneTrolley(b, L(1.1, 0, 0), yaw + Math.PI / 2);
  },
});
