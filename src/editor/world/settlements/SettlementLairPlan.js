import { BEAST_DEN } from './lairs/LairKinds.js';
import { buildingDoor, buildingEaves, buildingEntry, buildingOpeningZones } from './SettlementBuildingCatalog.js';
import { rect } from './SettlementGeometry.js';
import { SettlementOccupancy } from './SettlementOccupancy.js';
import { looseStone } from './SettlementStones.js';

/** Most metres the ground may fall under one piece, and metres before a door where it is asked whether one can walk up to it. */
const PAD_FALL = 3.2, DOORSTEP = 4;
const FACINGS = 16;
/** Loose rock round a den: how many, and how far out it lies. */
const DEN_ROCK = Object.freeze({ count: 9, out: [7.5, 15] });
/** Metres from a camp's fire to its tents and to its fence; tents at least, and how often there is one more and another. */
const TENTS_OUT = 6.6, FENCE_OUT = 14.5, TENTS = 2, MORE_TENTS = [0.7, 0.35];
/** Lengths of fence round a camp, of which those before its way in are left out, as is now and then another. */
const FENCES = 13, GATE = 0.62, GONE = 0.2;
/** What lies about a camp: kind, and metres out from the fire. */
const LOOT = Object.freeze([['barrels', 4.4], ['barrels', 9.8], ['cart', 10.6], ['bench', 2.7], ['bench', 2.7], ['lantern', 11.6]]);
const TRIES = 20;

/** Puts pieces on their plots, each with its way in free. */
class Pitch {
  constructor({ profile, roads = [], sampleHeight, isBuildable }) {
    this.styleKey = profile.style.key;
    this.sampleHeight = sampleHeight;
    this.occupancy = new SettlementOccupancy({ streets: [], roads, isBuildable, sampleHeight, maxPadFall: PAD_FALL });
    this.buildings = [];
    this.props = [];
  }

  box(kind, variant, x, z, yaw) { return rect(x, z, ...buildingEntry(kind, variant).footprint, yaw); }

  fits(kind, variant, box, clearance) {
    return this.occupancy.fits(box, { clearance }) && this.occupancy.opens(box, buildingOpeningZones(this.styleKey, kind, variant), buildingEaves(kind, variant));
  }

  build(kind, variant, box) {
    this.occupancy.claim(box, { top: buildingEaves(kind, variant) });
    this.occupancy.reserveOpenings(box, buildingOpeningZones(this.styleKey, kind, variant));
    this.buildings.push({ kind, variant, x: box.x, z: box.z, yaw: box.yaw, width: box.halfWidth * 2, depth: box.halfDepth * 2,
      front: [box.x + Math.sin(box.yaw) * (box.halfDepth + 1), box.z + Math.cos(box.yaw) * (box.halfDepth + 1)],
      pad: this.sampleHeight(box.x, box.z), door: buildingDoor(this.styleKey, kind, variant), windows: [] });
  }

  /** Metres the ground before a piece is from the piece's own level. */
  step(box) {
    const out = box.halfDepth + DOORSTEP;
    return Math.abs(this.sampleHeight(box.x + Math.sin(box.yaw) * out, box.z + Math.cos(box.yaw) * out) - this.sampleHeight(box.x, box.z));
  }

  stone(kind, bearing, out, random) {
    const stone = looseStone(kind, Math.sin(bearing) * out, Math.cos(bearing) * out, random), box = rect(stone.x, stone.z, stone.scale, stone.scale, stone.yaw);
    if (!this.occupancy.fits(box, { clearance: 0.2, clearOfDoors: true })) return;
    this.occupancy.claim(box);
    this.props.push(stone);
  }

  parts() { return { occupancy: this.occupancy, squares: [], streets: [], buildings: this.buildings, props: this.props, rocks: [] }; }
}

/** A cave of beasts, its mouth to the most level ground, and the rock that came down round it. */
export function planDen(site) {
  const { random } = site, pitch = new Pitch(site), variant = Math.floor(random() * 3), turn = random() * Math.PI * 2;
  const facings = Array.from({ length: FACINGS }, (_, index) => pitch.box(BEAST_DEN, variant, 0, 0, turn + Math.PI * 2 * index / FACINGS));
  pitch.build(BEAST_DEN, variant, facings.reduce((best, box) => (pitch.step(box) < pitch.step(best) ? box : best)));
  const { count, out: [least, most] } = DEN_ROCK;
  for (let index = 0; index < count; index += 1) pitch.stone(index % 3 ? 'boulder' : 'outcrop', random() * Math.PI * 2, least + random() * (most - least), random);
  return pitch.parts();
}

/** A camp of outlaws: tents round a fire, a fence of stakes with a way in and a lookout beside it, and what they have taken. */
export function planCamp(site) {
  const { random } = site, pitch = new Pitch(site), way = random() * Math.PI * 2, at = (bearing, out) => [Math.sin(bearing) * out, Math.cos(bearing) * out];
  pitch.build('campFire', Math.floor(random() * 2), pitch.box('campFire', 0, 0, 0, random() * Math.PI * 2));

  const tents = TENTS + MORE_TENTS.filter((chance) => random() < chance).length;
  for (let index = 0; index < tents; index += 1) {
    const variant = Math.floor(random() * 3), bearing = way + Math.PI + (index - (tents - 1) / 2) * 1.15 + (random() - 0.5) * 0.25, box = pitch.box('banditTent', variant, ...at(bearing, TENTS_OUT + random() * 1.4), bearing + Math.PI + (random() - 0.5) * 0.3);
    if (pitch.fits('banditTent', variant, box, 0.5)) pitch.build('banditTent', variant, box);
  }

  const aside = random() < 0.5 ? -1 : 1, watch = way + aside * 0.95, stand = Math.floor(random() * 2), lookout = pitch.box('lookoutStand', stand, ...at(watch, FENCE_OUT - 3.6), watch);
  if (pitch.fits('lookoutStand', stand, lookout, 0.4)) pitch.build('lookoutStand', stand, lookout);

  for (let index = 0; index < FENCES; index += 1) {
    const turn = Math.PI * 2 * index / FENCES, off = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
    if (off < GATE || random() < GONE) continue;
    const variant = Math.floor(random() * 3), box = pitch.box('stakeFence', variant, ...at(way + turn, FENCE_OUT), way + turn);
    if (pitch.fits('stakeFence', variant, box, 0)) pitch.build('stakeFence', variant, box);
  }

  for (const [kind, out] of LOOT) for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const variant = Math.floor(random() * 2), bearing = random() * Math.PI * 2, box = pitch.box(kind, variant, ...at(bearing, out), bearing + Math.PI);
    if (!pitch.occupancy.fits(box, { clearance: 0.15, clearOfDoors: true })) continue;
    pitch.occupancy.claim(box, { soft: true });
    pitch.props.push({ kind, variant, x: box.x, z: box.z, yaw: box.yaw });
    break;
  }
  for (let index = 0; index < 4; index += 1) pitch.stone('boulder', way + Math.PI + (random() - 0.5) * 4, FENCE_OUT + 3 + random() * 5, random);
  return pitch.parts();
}

/** How the lairs (SettlementLairs) are laid out, by kind: parts of a settlement plan. */
export const LAIR_PLANS = Object.freeze({ den: planDen, camp: planCamp });
