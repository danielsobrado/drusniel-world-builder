import { beam, rod } from '../../../gen/propKit.js';
import { lantern } from '../../kits.js';
import { bellCluster } from '../../umbraFungus.js';
import { CarvedSkin } from './CarvedSkin.js';
import { carveFacade, distantStyle, styleOf } from './carveFacade.js';
import { blockFront } from './homeRock.js';
import { drawRoom } from './homeRoom.js';
import { cliffHost, columnHost } from './rockHosts.js';

const P = (x, y, z) => ({ x, y, z });
const IRON_TINT = 0x2b2e36;
/** How brightly the thin carved lines glow. */
const LINE_GAIN = 0.8;
/** How far a face's edge runs back into the raw rock: more than one cell of the cavern's volume. */
const RETURN = 2.2;
/** Metres between the posts of a rail, and how far in from the edge of its walk it stands. */
const POST = 0.9, RAIL_IN = 0.13;
/** Longest bridge a hanging house is given, and how steeply it may sag, in metres. */
const SPAN = 34, SAG = 0.05;

/**
 * The one way across to a hanging house: from its walk to the nearest rock level with it.
 * @returns {?{ reach: number, dx: number, dz: number }} metres from the house's middle to that rock, and which way
 */
export function bridgeWay(grid, { at, radius }) {
  let best = null;
  for (let turn = 0; turn < 32; turn += 1) {
    const angle = turn / 32 * Math.PI * 2, dx = Math.sin(angle), dz = Math.cos(angle);
    for (let reach = radius + 2.5; reach < SPAN; reach += 0.5) {
      if (grid.sample(at.x + dx * reach, at.y, at.z + dz * reach) > 0) continue;
      if (!best || reach < best.reach) best = { reach, dx, dz };
      break;
    }
  }
  return best;
}

/** Grain of the wear one can walk right up to, metres. */
const FINE_GRAIN = 0.45;
const RUST = [0x2b2e36, 0x33302f, 0x3d302a, 0x26282e];

const hashPlace = ({ x, y, z }) => Math.abs(Math.round(x * 73 + y * 151 + z * 283)) + 1;
/** Which way a post leans, as a share of the way to the next one; the same whenever it is asked for. */
const bent = ({ at }, post) => Math.sin(hashPlace(at) + post * 12.9898) * 0.07;
const rusty = (b) => RUST[Math.floor(b.random() * RUST.length)];

/** Draws the homes of a city (planHomes) in its people's style. */
export class CarvedHomes {
  /** @param {import('../../../LocationBuilder.js').LocationBuilder} b */
  constructor(b, { carving, windowTint, lineTint, fittings }) {
    Object.assign(this, { b, carving, windowTint, lineTint, fittings });
  }

  draw(homes) {
    for (const home of homes) this[home.type](home);
  }

  /** A home's face, worn by the years; far off none of that would show. */
  #skin(host, { at, far, room }) {
    return new CarvedSkin(host, { wear: far ? null : hashPlace(at), ...(room ? { grain: FINE_GRAIN } : {}) });
  }

  #lay(skin, { beds }) {
    const { b } = this;
    for (const { material, geometry } of skin.parts()) {
      if (material === 'window') b.prop('glow', geometry, this.windowTint, this.carving.windowGain);
      else if (material === 'line') b.prop('glow', geometry, this.lineTint, LINE_GAIN);
      else if (material === 'door') b.prop(this.fittings.door[0], geometry, this.fittings.door[1]);
      else if (material === 'bronze') b.prop('bronze', geometry);
      else if (material === 'iron') b.prop('iron', geometry, IRON_TINT);
      else b.prop('carved', geometry);
    }
    const range = (lo, hi) => b.range(lo, hi);
    for (const { at } of beds) b.prop('glow', bellCluster(skin.host(...at), 3 + Math.floor(b.range(0, 3)), range, 1.15), 0xffffff, 0.75);
  }

  /** One light before the door and, on tall faces, one higher up; the rest of the windows only glow. */
  #lights(host, { height, far, great }, { storey, door: [width, tall, rim] }) {
    const { b, windowTint } = this;
    if (this.fittings.lamp === 'lantern') {
      // A lantern on a bracket beside the door; by day the sky does the rest.
      const u = width / 2 + rim + 0.42, v = Math.min(tall, 2.3), at = host(u, v, -0.5);
      b.prop('iron', beam(host(u, v + 0.34, 0.2), host(u, v + 0.4, -0.52), 0.05, 0.06), IRON_TINT);
      b.prop('iron', rod(host(u, v - 0.1, 0.1), host(u, v + 0.32, -0.36), 0.02, 0.02, 5), IRON_TINT);
      lantern(b, at, { tint: windowTint, intensity: 2.6, range: 7, halo: 0.35 });
      return;
    }
    b.light(host(0, Math.min(height - 1, storey * 0.95), -1.5), windowTint, far ? 5 : 4.6, far ? 13 : 10, { radius: 0.9, halo: 0.8 });
    if (height > 8 || great) b.light(host(0, height * 0.72, -1.7), windowTint, 5, 12, { radius: 1, halo: 0.9 });
  }

  front(home) {
    const { at, yaw, width, height, far, gallery, room } = home, host = cliffHost(at, yaw, { batter: this.carving.batter });
    const own = styleOf(this.carving, home), style = far ? distantStyle(own) : own;
    const skin = this.#skin(host, home), face = carveFacade(skin, { width, height, gallery: Boolean(gallery), open: Boolean(room) }, style, () => this.b.random());
    if (room) drawRoom({ b: this.b, skin, tint: this.windowTint, fittings: this.fittings }, home, face.way);
    skin.returns([-width / 2, -0.3], [width / 2, height], RETURN);
    this.#lay(skin, face);
    if (face.gallery) this.#rail(host, home, gallery.rail, face.gallery);
    this.#lights(host, home, face);
    blockFront(this.b.nav, home, room && { width: face.door[0], depth: face.way.depth });
  }

  spire(home) {
    const { at, yaw, radius, height } = home, host = columnHost(at, yaw, v => radius * (1 - 0.2 * Math.max(0, Math.min(1.15, v / height))));
    const skin = this.#skin(host, home), width = Math.PI * 2 * radius;
    const face = carveFacade(skin, { width, height, closed: true }, this.carving, () => this.b.random());
    skin.returns([-width / 2, 0], [width / 2, height], radius * 0.5, { sides: false });
    this.#lay(skin, face);
    this.#lights(host, home, face);
    this.b.nav.block(at, radius, height);
  }

  hanging(home) {
    const { at, yaw, radius, top, height } = home, host = columnHost(at, yaw, v => radius + (top - radius) * Math.max(0, Math.min(1, v / height)));
    const skin = this.#skin(host, home), width = Math.PI * 2 * radius;
    const face = carveFacade(skin, { width, height, closed: true }, this.carving, () => this.b.random());
    // A walk all round its foot, and the rail that keeps people on it.
    skin.shelf([-width / 2, width / 2], 0.02, { thick: 0.35, out: 1.25, shade: 1.02, split: 20 });
    skin.returns([-width / 2, 0], [width / 2, height], 1.6, { sides: false });
    this.#lay(skin, face);
    this.#rail(host, home, [-width / 2, width / 2], { v: 0, out: 1.25 });
    this.#lights(host, home, face);
    this.#bridge(home);
  }

  /** An iron rail along the edge of a walk, from one place along the face to another. */
  #rail(host, home, [from, to], { v, out }) {
    const { b } = this, posts = Math.max(4, Math.round((to - from) / POST)), at = (index, y) => host(from + (to - from) * index / posts, v + y, RAIL_IN - out);
    for (let index = 0; index < posts; index += 1) {
      // Knocked about: posts lean, and a lower bar is missing here and there.
      const [lean, next] = [index, index + 1].map(post => bent(home, post));
      b.prop('iron', rod(at(index, -0.15), at(index + lean, 1.05), 0.035, 0.025, 5), rusty(b));
      for (const y of b.random() < 0.08 ? [1.03] : [0.55, 1.03]) b.prop('iron', beam(at(index + lean * y, y), at(index + 1 + (index + 1 < posts ? next * y : 0), y), 0.04, 0.04), rusty(b));
    }
  }

  #bridge(home) {
    const { b } = this, { at, radius } = home, way = bridgeWay(b.grid, home);
    if (!way) return;
    const { reach, dx, dz } = way, from = radius + 0.4, to = reach + 1.6, steps = Math.max(6, Math.round((to - from) / 1.6));
    const spot = (index, across, y) => {
      const t = index / steps, away = from + (to - from) * t, sag = -Math.sin(t * Math.PI) * (to - from) * SAG;
      return P(at.x + dx * away + dz * across, at.y - 0.12 + sag + y, at.z + dz * away - dx * across);
    };
    for (let index = 0; index < steps; index += 1) {
      b.prop('carved', beam(spot(index, 0, -0.12), spot(index + 1, 0, -0.12), 1.3, 0.24));
      for (const side of [-0.6, 0.6]) {
        b.prop('iron', rod(spot(index, side, 0), spot(index, side, 1), 0.03, 0.022, 5), IRON_TINT);
        b.prop('iron', beam(spot(index, side, 0.98), spot(index + 1, side, 0.98), 0.04, 0.04), IRON_TINT);
      }
    }
  }
}
