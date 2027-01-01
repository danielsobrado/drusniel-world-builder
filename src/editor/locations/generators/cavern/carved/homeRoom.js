import { angularRock, beam, box } from '../../../gen/propKit.js';
import { worn } from '../../../gen/wear.js';
import { CONTENTS, hangLamp } from './roomContents.js';
import { VAULT, profileOf } from './roomPlan.js';

const LEAF = 0.08, LEAF_GAP = 0.06;
/** The straps of a door stand this far off its leaf's own line, which is dented. */
const STRAP_OUT = 0.055;
const STONE = 0xffffff, IRON = 0x4a4038;
/** Crumbs of rock off the walls, swept to their feet: how many to a metre of its depth. */
const CRUMBS = 1.6;
/** Daylight coming down a well: its colour, its strength and how far it carries. */
const DAYLIGHT = Object.freeze({ tint: '#e9eefc', intensity: 8.5, range: 17, beam: 0.16, pool: 1.2 });

/**
 * Draws the room behind a door (roomPlan): its walls, the open leaf, its wells and what it is furnished with.
 * @param {{ b: object, skin: import('./CarvedSkin.js').CarvedSkin, tint: string, fittings: object }} draw
 * @param {object} home with its `room`
 * @param {{ ring: number[][], depth: number }} door the outline of its opening and where it comes out into the room
 */
export function drawRoom({ b, skin, tint, fittings }, home, { ring, depth }) {
  const { room, yaw } = home, { half, deep, height, wells, rise = height + 6 } = room, back = depth + deep, spot = (u, v, d) => skin.host(u, v, d);
  skin.hollow(profileOf(room), ring, depth, back, (v) => 0.95 - 0.3 * v / height,
    { roof: height * VAULT.shoulder - 1e-6, rise, spans: wells.map((well) => well.map((from) => depth + from)) });
  if (room.leaf) {
    const wide = Math.max(...ring.map(([u]) => u)) * 2;
    skin.leaf(ring.map(([u, v]) => [u + wide + LEAF_GAP, v]), depth, LEAF);
    ironwork(b, skin, ring, wide, depth);
  }
  let seed = b.seed;
  /** A worn block of a size, its foot's middle `u` along and `d` in, turned `turn` off the room's own line. */
  const put = (material, [w, h, t], [u, v, d], tone, look = {}, turn = 0) => {
    const { x, y, z } = spot(u, v, d);
    b.prop(material, worn(box(w, h, t, { x, y: y + h / 2, z }, yaw + turn), { seed: seed += 1, ...look }), tone);
  };
  for (const { kind, along: [from, to], in: [near, far], top } of room.furniture) {
    CONTENTS[kind]({ b, spot, put, fittings, yaw, half, height, top, u: (from + to) / 2, d: back - (near + far) / 2, size: [to - from, far - near] });
  }
  for (let crumb = 0; crumb < deep * CRUMBS; crumb += 1) {
    const side = crumb % 2 ? 1 : -1, size = b.range(0.04, 0.13);
    b.prop('carved', angularRock(size, size * 0.6, size * 0.8, spot(side * (half - b.range(0.08, 0.22)), size * 0.3, depth + b.range(0.4, deep - 0.3)), { yaw: b.range(0, 3) }), STONE);
  }
  if (room.lamp) hangLamp({ b, spot, height, tint, middle: depth + deep * 0.52 });
  for (const [from, to] of wells) {
    const middle = depth + (from + to) / 2;
    b.light(spot(0, height * 1.05, middle), DAYLIGHT.tint, DAYLIGHT.intensity, DAYLIGHT.range, { flat: true, daylight: true });
    b.shaft(spot(0, rise, middle), spot(0, 0, middle), to - from, DAYLIGHT.tint, DAYLIGHT.beam, { daylight: true, pool: DAYLIGHT.pool });
  }
}

/** Straps, studs and a ring on the open leaf, rusted unevenly and no longer quite level. */
function ironwork(b, skin, ring, wide, depth) {
  const tall = Math.max(...ring.map(([, v]) => v)), face = depth + LEAF + STRAP_OUT, middle = wide + LEAF_GAP, at = (u, v) => skin.host(u, v, face);
  for (const share of [0.16, 0.42, 0.64]) {
    const v = tall * share, reach = wide * 0.43, sag = b.range(-0.03, 0.03);
    b.prop('iron', worn(beam(at(middle - reach, v), at(middle + reach, v + sag), 0.085, 0.05), { seed: b.seed + Math.round(share * 100), amount: 0.02, stain: 0.6 }), IRON);
    for (const along of [-0.8, -0.27, 0.27, 0.8]) {
      const stud = at(middle + reach * along, v + sag * (along + 1) / 2);
      if (b.random() > 0.12) b.prop('iron', angularRock(0.028, 0.028, 0.028, stud, { detail: 0, flatBottom: 0 }), IRON);
    }
  }
}
