import { WATCHTOWER } from './ruins/ruinForms.js';
import { buildingDoor, buildingEaves, buildingEntry, buildingOpeningZones } from './SettlementBuildingCatalog.js';
import { rect } from './SettlementGeometry.js';
import { SettlementOccupancy } from './SettlementOccupancy.js';
import { looseStone } from './SettlementStones.js';

/** What a ruin may chiefly be, by how often. */
const MAIN = Object.freeze([['brokenTower', 3], ['fallenHall', 3], ['buriedArch', 2], ['sealedStair', 2]]);
/** How often an outpost has a second piece, and a third. */
const MORE = Object.freeze([0.7, 0.35]);
/** Metres from the middle that further pieces stand, and tries at a place for each. */
const APART = Object.freeze([13, 21]);
const TRIES = 24, FACINGS = 16;
/** Metres before a door where the ground is asked whether one can walk up to it. */
const DOORSTEP = 4;
/** Most metres the ground may fall under one piece: they are old, and partly in the hill. */
const PAD_FALL = 3.2;
/** What the wardens keep at their door: kind, metres along the front and out from it, and turn from its facing. */
const KEPT = Object.freeze([['lantern', [-1.9, 1.3], 0], ['barrels', [3.1, 1.6], 0.2], ['bench', [-3.6, 0.9], 0]]);
const STONES = 6;

const pickOf = (rows, random) => {
  let left = random() * rows.reduce((sum, [, weight]) => sum + weight, 0);
  return rows.find(([, weight]) => (left -= weight) < 0)?.[0] ?? rows[0][0];
};

/**
 * What stands at a lone ruin or a kept tower (SettlementOutposts): one to three pieces on a rise, loose rock round
 * them, and at a tower what its wardens need. No street leads there and nobody lives there.
 *
 * @returns {{ occupancy, squares, streets, buildings, props, rocks }} parts of a settlement plan
 */
export function planOutpost({ profile, roads = [], random, sampleHeight, isBuildable }) {
  const occupancy = new SettlementOccupancy({ streets: [], roads, isBuildable, sampleHeight, maxPadFall: PAD_FALL, within: profile.radius }), styleKey = profile.style.key;
  const buildings = [];
  const stand = (kind, variant, box) => {
    const zones = buildingOpeningZones(styleKey, kind, variant);
    occupancy.claim(box, { top: buildingEaves(kind, variant) });
    occupancy.reserveOpenings(box, zones);
    buildings.push({ kind, variant, x: box.x, z: box.z, yaw: box.yaw, width: box.halfWidth * 2, depth: box.halfDepth * 2,
      front: [box.x + Math.sin(box.yaw) * (box.halfDepth + 1), box.z + Math.cos(box.yaw) * (box.halfDepth + 1)],
      pad: sampleHeight(box.x, box.z), door: buildingDoor(styleKey, kind, variant), windows: [] });
  };
  const footprintOf = (kind, variant) => buildingEntry(kind, variant).footprint;
  /** How far the ground at a door is from the piece's own level. */
  const stepTo = (box) => Math.abs(sampleHeight(box.x + Math.sin(box.yaw) * (box.halfDepth + DOORSTEP), box.z + Math.cos(box.yaw) * (box.halfDepth + DOORSTEP)) - sampleHeight(box.x, box.z));

  const main = profile.outpost === 'tower' ? WATCHTOWER : pickOf(MAIN, random), form = Math.floor(random() * 2), turn = random() * Math.PI * 2;
  const facings = Array.from({ length: FACINGS }, (_, index) => rect(0, 0, ...footprintOf(main, form), turn + Math.PI * 2 * index / FACINGS));
  const open = facings.filter((box) => occupancy.fits(box));
  stand(main, form, (open.length ? open : facings).reduce((best, box) => (stepTo(box) < stepTo(best) ? box : best)));

  const others = MAIN.filter(([kind]) => kind !== main);
  for (const chance of MORE) {
    if (random() > chance || !others.length) break;
    const kind = pickOf(others, random), variant = Math.floor(random() * 2);
    others.splice(others.findIndex(([name]) => name === kind), 1);
    for (let attempt = 0; attempt < TRIES; attempt += 1) {
      const bearing = random() * Math.PI * 2, out = APART[0] + random() * (APART[1] - APART[0]);
      const box = rect(Math.sin(bearing) * out, Math.cos(bearing) * out, ...footprintOf(kind, variant), bearing + Math.PI + (random() - 0.5) * 1.6);
      if (!occupancy.fits(box, { clearance: 1.5 }) || !occupancy.opens(box, buildingOpeningZones(styleKey, kind, variant), buildingEaves(kind, variant))) continue;
      stand(kind, variant, box);
      break;
    }
  }

  const props = [], rocks = [];
  if (main === WATCHTOWER) {
    const [tower] = buildings, frame = rect(tower.x, tower.z, 1, 1, tower.yaw), face = tower.depth / 2;
    for (const [kind, [along, out], aside] of KEPT) {
      const box = rect(tower.x + frame.ax[0] * along + frame.az[0] * (face + out), tower.z + frame.ax[1] * along + frame.az[1] * (face + out), ...footprintOf(kind, 0), tower.yaw + aside);
      if (!occupancy.fits(box, { clearance: 0.1, clearOfDoors: true })) continue;
      occupancy.claim(box, { soft: true });
      props.push({ kind, variant: 0, x: box.x, z: box.z, yaw: box.yaw });
    }
  }
  for (let index = 0; index < STONES; index += 1) {
    const bearing = random() * Math.PI * 2, out = 8 + random() * 16, kind = index % 3 ? 'boulder' : 'outcrop';
    const stone = looseStone(kind, Math.sin(bearing) * out, Math.cos(bearing) * out, random), box = rect(stone.x, stone.z, stone.scale, stone.scale, stone.yaw);
    if (!occupancy.fits(box, { clearance: 0.6, clearOfDoors: true })) continue;
    occupancy.claim(box);
    props.push(stone);
  }
  return { occupancy, squares: [], streets: [], buildings, props, rocks };
}
