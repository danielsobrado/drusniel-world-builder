import { block, hewnBeam, laidPlinth } from '../../gen/propKit.js';
import { createRng } from '../../gen/noise.js';
import { crystal } from '../kits.js';
import { litPrism } from '../glowCrystals.js';
import { bellCluster, lanternCap, loamMound, shelfBrackets } from '../umbraFungus.js';
import { curlFronds, fungusPatch } from '../umbraUndergrowth.js';
import {
  buildDrowAqueduct, buildDrowCompoundWallAndGate, buildDrowGatePortal, buildDrowLampPost,
  buildDrowMarketStall, buildDrowSpireCrown, buildDrowWardenGate,
} from '../umbraArchitecture.js';
import { DEEP, PILLAR_REACH } from './CavernRock.js';
import { bedsIn } from './placeDressing.js';
import { turned } from './TurnedBuilder.js';

const P = (x, y, z) => ({ x, y, z });
const TEAL = '#79e3c4';
const GROWTH_TINTS = ['#79e3c4', '#9b7ef0', '#6fd0ff'];

/**
 * Draws the parts of an Umbra'kor cavern city. Every district is written facing one way
 * about its own `at` and turned by its plan, and how much stands in it comes from the plan too.
 * The homes are cut into the rock round all of it (carved/CarvedHomes).
 */
/** Metres from the middle of the entrance tunnel to what lights it: against the wall, clear of the way. */
const TUNNEL_EDGE = 2.3;
/** Stronger than a street's lamps: here there is no void light to help them. */
const TUNNEL_POWER = 6;
/** What lights the tunnel, by its side and its metres in from the gate. */
const TUNNEL_LIGHTS = [
  { side: 1, back: 1.5, crystal: true }, { side: -1, back: 5 }, { side: -1, back: 9.5, crystal: true },
  { side: 1, back: 13 }, { side: 1, back: 17, crystal: true },
];

export class CavernDistricts {
  constructor(b, { windowTint, crystalTint, cloth, gateWeb = false }) {
    Object.assign(this, { b, windowTint, crystalTint, cloth, gateWeb });
    this.growths = 0;
  }

  lamp(b, at, size = 1, power = 2.2) {
    crystal(b, at, size, { tint: this.crystalTint, intensity: power * 1.6, range: 16 * size, gain: 1 });
  }

  /** Glowing growth where people walk, each patch with a small cold light: streets read as lit paths through the dark. */
  growth(b, at) {
    const range = (lo, hi) => b.range(lo, hi);
    const ground = b.terrainAt(at.x, at.y + 1.5, at.z) ?? at.y;
    fungusPatch(b, P(at.x, ground, at.z), range);
    b.light(P(at.x, ground + 1.1, at.z), GROWTH_TINTS[this.growths++ % GROWTH_TINTS.length], 1.5, 10, { halo: 0.6 });
    b.nav.block(at, 0.8, 1.5);
  }

  gate({ at, crystals }) {
    buildDrowGatePortal(this.b, P(at.x, at.y, at.z + 8.5), this.crystalTint, { web: this.gateWeb });
    for (const crystal of crystals) this.lampIn(this.b, at, crystal);
  }

  /**
   * The way in from the surface: growth at the foot of one wall, then of the other, and the city's own
   * crystal between. Nothing else reaches in here, and unlit rock is black.
   */
  tunnel(gate) {
    for (const { side, back, crystal } of TUNNEL_LIGHTS) {
      const at = P(gate.x + side * TUNNEL_EDGE, gate.y, gate.z - back);
      if (crystal) this.lamp(this.b, P(at.x, this.b.terrainAt(at.x, at.y + 1.5, at.z) ?? at.y, at.z), 0.75, TUNNEL_POWER);
      else this.growth(this.b, at);
    }
  }

  /** A crystal given in the frame of the place it stands on. */
  lampIn(b, at, { x, z, size, power }) {
    this.lamp(b, P(at.x + x, at.y, at.z + z), size, power);
  }

  /** The stalls and lights among the houses of the market, and the crown on its great house. */
  market({ at, core, ring, crystals }, { crowned }) {
    const { b, windowTint, cloth } = this;
    if (crowned) buildDrowSpireCrown(b, at, this.crystalTint);
    if (core === 'pillar') b.nav.block(at, PILLAR_REACH, 30);
    for (const { angle, stall, radius } of ring) {
      if (!stall) continue;
      b.station('stall', P(at.x + Math.cos(angle) * (radius - 1.4), at.y, at.z + Math.sin(angle) * (radius - 1.4)));
      buildDrowMarketStall(b, P(at.x + Math.cos(angle) * radius, at.y, at.z + Math.sin(angle) * radius), Math.atan2(-Math.cos(angle), -Math.sin(angle)), { windowTint, cloth });
    }
    for (const { angle, radius } of crystals) this.lamp(b, P(at.x + Math.cos(angle) * radius, at.y, at.z + Math.sin(angle) * radius), 0.9, 2);
  }

  /** Warm lamps where people trade and live: the only fire-coloured light in the city. */
  lampPosts(points) {
    for (const at of points) buildDrowLampPost(this.b, at, this.windowTint);
  }

  /** A hanging mass of crystal at the tip of the great stalactite over the market. */
  spindle(tip) {
    const { b, crystalTint } = this;
    for (let index = 0; index < 9; index += 1) {
      const angle = index / 9 * Math.PI * 2;
      b.prop('crystal', litPrism(P(tip.x + Math.cos(angle) * 1.2, tip.y + 2.5, tip.z + Math.sin(angle) * 1.2),
        P(tip.x + Math.cos(angle) * b.range(0.3, 2.4), tip.y - b.range(1.5, 5), tip.z + Math.sin(angle) * b.range(0.3, 2.4)), 0.5, { seed: index + 5 }), crystalTint);
    }
    b.light(P(tip.x, tip.y - 3, tip.z), crystalTint, 70, 70, { radius: 4, halo: 7 });
  }

  district(district) {
    this[district.role](turned(this.b, district.at, district.yaw), district);
  }

  /** The lights along a terrace of homes. */
  homes(b, { at, crystals }) {
    for (const crystal of crystals) this.lampIn(b, at, crystal);
  }

  /** A great house behind its own wall, its gate toward the void (-X). */
  compound(b, { at, crystals }) {
    buildDrowCompoundWallAndGate(b, at);
    for (const crystal of crystals) this.lampIn(b, at, crystal);
  }

  /** The light at the edge of homes no bridge reaches. */
  perch({ at }) {
    this.lamp(this.b, P(at.x - Math.sign(at.x) * 4.5, at.y, at.z), 1, 2.2);
  }

  /** Fungus beds by the water, an aqueduct along the rock behind them (-Z). */
  beds(b, { at, rows, crystals }) {
    const range = (lo, hi) => b.range(lo, hi);
    for (const { x, z } of bedsIn(rows)) this.#bed(b, P(at.x + x, at.y, at.z + z), range);
    buildDrowAqueduct(b, at, range);
    for (const crystal of crystals) this.lampIn(b, at, crystal);
  }

  #bed(b, at, range) {
    b.station('bed', at);
    b.prop('masonry', laidPlinth(5.6, 0.5, 2.4, at, { thick: 0.3, courseHeight: 0.5 }));
    const curb = (x0, z0, x1, z1) => hewnBeam(P(at.x + x0, at.y + 0.55, at.z + z0), P(at.x + x1, at.y + 0.55, at.z + z1), 0.13, 0.16);
    b.prop('timber', [block(4.9, 0.58, 1.7, at),
      ...[-0.88, 0.88].map((z) => curb(-2.55, z, 2.55, z)), ...[-2.48, 2.48].map((x) => curb(x, -0.82, x, 0.82))], 0x2a211b);
    const seed = Math.round(at.x * 13 + at.z * 7);
    const loam = loamMound(P(at.x, at.y + 0.65, at.z), 2.48, 0.9, 0.13, seed);
    const groundAt = loam.groundAt;
    b.prop('loam', loam.geometry);
    // The crop stands in troops, a tall one with its young round it; tufts, fronds and brackets take the gaps and the kerb.
    for (let troop = 0; troop < 4; troop += 1) {
      const mx = at.x - 1.75 + troop * 1.17 + b.range(-0.2, 0.2), mz = at.z + b.range(-0.25, 0.25), turn = b.range(0, 6.28);
      for (let cap = 0; cap < 3; cap += 1) {
        const out = cap ? b.range(0.2, 0.36) : 0, tall = cap ? b.range(0.16, 0.5) : b.range(0.6, 1.05);
        const cx = mx + Math.cos(turn + cap * 2.4) * out, cz = mz + Math.sin(turn + cap * 2.4) * out;
        b.prop('fungus', lanternCap(P(cx, groundAt(cx, cz) - 0.03, cz), tall, tall * b.range(0.26, 0.42), range), 0xffffff, 0.75);
      }
      const fx = at.x - 1.2 + troop * 1.17 - 0.58, fz = at.z + (troop % 2 ? 1 : -1) * b.range(0.35, 0.6);
      b.prop('fungus', curlFronds(P(fx, groundAt(fx, fz) - 0.02, fz), 4, range, 0.75), 0xffffff, 0.6);
    }
    for (let tuft = 0; tuft < 3; tuft += 1) {
      const cx = at.x + b.range(-2.1, 2.1), cz = at.z + (tuft % 2 ? 1 : -1) * b.range(0.4, 0.7);
      b.prop('fungus', bellCluster(P(cx, groundAt(cx, cz) - 0.02, cz), 3 + Math.floor(b.range(0, 4)), range), 0xffffff, 0.55);
    }
    const roll = createRng(seed);
    const localRange = (lo, hi) => lo + (hi - lo) * roll();
    for (let patch = 0; patch < 8; patch += 1) {
      const cx = at.x + (patch - 3.5) * 0.54 + localRange(-0.24, 0.24);
      const cz = at.z + (patch % 2 ? 1 : -1) * localRange(0.22, 0.66);
      const tint = patch % 3 === 0 ? 0xbac9ff : 0xb9dfb7;
      for (let tuft = 0; tuft < 2; tuft += 1) {
        const tx = cx + localRange(-0.21, 0.21), tz = cz + localRange(-0.13, 0.13);
        b.prop('fungus', bellCluster(P(tx, groundAt(tx, tz) - 0.018, tz), 3, localRange, localRange(0.42, 0.85)),
          tint, localRange(0.21, 0.37));
      }
    }
    for (const side of [1, -1]) {
      const bx = at.x + b.range(-2.2, 2.2);
      b.prop('fungus', shelfBrackets(P(bx, at.y + b.range(0.12, 0.26), at.z + side * 1.205), side > 0 ? 0 : Math.PI, 2 + Math.floor(b.range(0, 2)), range), 0xffffff, 0.7);
    }
    b.light(P(at.x, at.y + 1.65, at.z), TEAL, 0.86, 7, { radius: 1, halo: 0 });
    b.nav.block(P(at.x - 1.6, at.y, at.z), 1.3, 2);
    b.nav.block(P(at.x + 1.6, at.y, at.z), 1.3, 2);
  }

  /** The warden gate that closes the way into the deep. */
  deep({ at, yaw }) {
    const b = turned(this.b, at, yaw);
    const from = (x, y, z) => P(at.x + x, at.y + y, at.z + z);
    buildDrowWardenGate(b, from(...DEEP.gate));
    this.lamp(b, from(-27.5, -0.4, -3), 0.9, 2);
    b.light(from(-45, 0, -15), '#6b4fb0', 1.3, 14, { halo: 2.2 });
  }

  /** The growth that lines a place's edge, in the place's own frame. */
  placeGrowth({ at, yaw = 0, growth }) {
    const b = turned(this.b, at, yaw);
    for (const { x, z } of growth) this.growth(b, P(at.x + x, at.y, at.z + z));
  }
}
