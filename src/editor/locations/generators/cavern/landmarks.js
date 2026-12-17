import { hewnBeam, rod, stoneBlock, stoneBox } from '../../gen/propKit.js';
import { atFrame, emitDetailedUndergroundProp } from '../propFrame.js';
import { buildSpiderWebBalustradeShrine, buildVeilFungusParasol } from '../umbraExtraProps.js';

const SKIRT = Object.freeze({ skirtMat: 'masonry', skirtTint: 0x383246 });
const IRON = 0x23262e, IRON_TRIM = 0x343947, TRIM = 0xe8e4f2;

/** A tall blade of basalt split by a seam of pale script: the temple's word, read by all who come down. */
function buildScriptPylon(b, at, yaw, { lineTint }) {
  emitDetailedUndergroundProp(b, at, SKIRT, (p) => {
    const L = atFrame(at, yaw);
    p.prop('masonry', rod(L(0, -0.06, 0), L(0, 0.24, 0), 1.3, 1.18, 8));
    p.prop('masonry', rod(L(0, 0.22, 0), L(0, 0.5, 0), 0.98, 0.86, 8), TRIM);
    for (const side of [-1, 1]) {
      p.prop('carved', stoneBlock(0.5, 3.5, 0.62, L(side * 0.33, 0.48, 0), { yaw, bevel: 0.04, batter: 0.12 }));
      p.prop('carved', rod(L(side * 0.31, 3.94, 0), L(side * 0.2, 5.1 + side * 0.22, 0), 0.24, 0.02, 5), TRIM);
    }
    for (let y = 0.8; y < 3.7; y += 0.34) {
      for (const face of [-1, 1]) p.prop('glow', stoneBox(0.05, 0.2 + (y * 7 % 1) * 0.1, 0.03, L(((y * 5) % 1 - 0.5) * 0.07, y, face * 0.22), { yaw }), lineTint, 2.4);
    }
    p.light(L(0, 2.3, 0.9), lineTint, 3.4, 13, { halo: 1.1 });
    p.nav.block(at, 1.15, 4);
  });
}

/** A watch fire in an iron cage on a squat battered drum: lit while the wardens hold the way. */
function buildWatchFire(b, at, yaw, { windowTint }) {
  emitDetailedUndergroundProp(b, at, SKIRT, (p) => {
    const L = atFrame(at, yaw);
    p.prop('masonry', rod(L(0, -0.06, 0), L(0, 0.3, 0), 1.32, 1.24, 8), TRIM);
    p.prop('carved', rod(L(0, 0.28, 0), L(0, 1.45, 0), 1.06, 0.78, 8));
    p.prop('iron', rod(L(0, 1.4, 0), L(0, 1.56, 0), 0.84, 0.84, 8), IRON_TRIM);
    for (let index = 0; index < 8; index += 1) {
      const angle = index / 8 * Math.PI * 2, x = Math.cos(angle), z = Math.sin(angle);
      p.prop('iron', hewnBeam(L(x * 0.62, 1.5, z * 0.62), L(x * 0.78, 2.35, z * 0.78), 0.07, 0.07), IRON);
      p.prop('iron', rod(L(x * 0.78, 2.33, z * 0.78), L(x * 0.9, 2.75, z * 0.9), 0.04, 0.01, 5), IRON_TRIM);
    }
    for (let index = 0; index < 7; index += 1) {
      const angle = index * 2.4, reach = 0.16 + index * 0.05;
      p.prop('glow', rod(L(Math.cos(angle) * reach, 1.58, Math.sin(angle) * reach), L(Math.cos(angle) * reach * 1.5, 1.86, Math.sin(angle) * reach * 1.5), 0.17, 0.06, 5), windowTint, 1.9);
    }
    p.flame(L(0, 1.75, 0), { width: 1, height: 1.35 });
    p.light(L(0, 2.6, 0), windowTint, 5.5, 17, { halo: 1.5 });
    p.nav.block(at, 1.2, 3);
  });
}

/** What each faction sets by its gate, for all who come down to see: `landmark` of a city's params. */
export const LANDMARKS = Object.freeze({
  pylon: buildScriptPylon,
  web: (b, at, yaw) => buildSpiderWebBalustradeShrine(b, at, yaw),
  watchfire: buildWatchFire,
  garden: (b, at) => buildVeilFungusParasol(b, at, 1.25),
});
