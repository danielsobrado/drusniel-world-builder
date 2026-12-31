import { buildingEntry } from './SettlementBuildingCatalog.js';
import { rect, rectCorners } from './SettlementGeometry.js';
import { SettlementOccupancy } from './SettlementOccupancy.js';
import { GATE_POST } from './SettlementProfile.js';
import { SETTLEMENT_STONES, looseStone } from './SettlementStones.js';
import { STREET_WIDTH } from './SettlementStreets.js';

/**
 * What a town that lives below the ground shows above it: one gate, shut into a mass of
 * rock, and the lit court its road ends in. Positions are in plan space; the gate's own
 * frame is [along its face, out of its arch], with the rock at its back.
 */

/**
 * The rock the gate stands in, from the ground up: kind, place, size in metres, and how far it is
 * turned from the gate's face. Each stone rests on those before it (restingHeight).
 */
const ROCKS = Object.freeze([
  // Shuts the passage behind the arch.
  ['crag', [0, -8.4], 9.5, 1.57],
  ['crag', [-6.4, -9.8], 11, 1.2],
  ['crag', [6.6, -10.2], 11, 2],
  ['spur', [-10.8, -3.4], 11, 0.5],
  ['spur', [11, -3.8], 10.5, 2.2],
  ['spur', [-14.2, -7], 9.5, 1.4],
  ['crag', [14.4, -7.6], 11, 0.3],
  ['crag', [-18.6, -3.4], 8, 2.6],
  ['spur', [18.8, -3.6], 6.5, 1],
  ['crag', [-11, -14.4], 10, 0.8],
  ['crag', [10.6, -15], 10, 2.4],
  ['crag', [0, -17], 11, 1.7],
  ['crag', [-5, -11], 12, 1.8],
  ['crag', [5.6, -11.4], 12, 1.2],
  ['spur', [-11.6, -9], 9, 2.8],
  ['spur', [11.8, -9.6], 8.5, 0.9],
  ['spur', [-1.6, -11.6], 9, 1.5],
  ['crag', [3.4, -13], 9, 0.6],
  ['outcrop', [-15.4, 1.6], 3.8, 0],
  ['outcrop', [15, 1.4], 4.2, 1],
  ['boulder', [-12.2, 4.6], 1.7, 0],
  ['boulder', [17.4, 4.4], 1.5, 2],
]);
/** What the guard keeps at hand: kind, place, and turn from the gate's facing. */
const FURNITURE = Object.freeze([
  ['lantern', [-4.4, 4.9], 0],
  ['lantern', [4.4, 4.9], 0],
  ['lantern', [-7, 14], Math.PI / 2],
  ['lantern', [7, 14], -Math.PI / 2],
  ['bench', [-7.4, 5], 0],
  ['barrels', [7.4, 5], 0.2],
]);
/** Metres further out that a thing is moved to find room. */
const STEPS_OUT = Object.freeze([0, 0.5, 1, 1.5, 2, 2.5, 3]);
/** Rock keeps trees and grass off this share of its size. */
const ROCK_CLEARING = 0.75;
/** How much a rock's size varies from town to town. */
const ROCK_VARIATION = 0.08;
/** How much of a stone's height is under what it rests on. */
const ROCK_BURIED = 0.2;
/** Metres of stone under a stone's middle that make it part of the pile. */
const LEAST_PILE = 2;
const BEARINGS = 48;
/** Metres of hill behind a gate that still count in its favour, and what a metre of climb from court to gate costs. */
const HIGHEST_HILL = 12, CLIMB_COST = 1.5;
/** Metres of wall and rock either side of the gate's middle that have to find dry, open ground. */
const FLANK = 15;

const at = (bearing, distance) => [Math.sin(bearing) * distance, Math.cos(bearing) * distance];

/**
 * The bearing to set the gate on. It has to find ground for the gate and its flanks off the roads and
 * off the water; among those that do, the most hill behind and the most level way to it wins. A town
 * always needs its way in, so where no bearing is free the one with the most room is taken.
 */
function hillside({ occupancy, random, width, depth }) {
  const turn = random() * Math.PI * 2;
  let best = null;
  for (let index = 0; index < BEARINGS; index += 1) {
    const bearing = turn + Math.PI * 2 * index / BEARINGS;
    const [x, z] = at(bearing, GATE_POST.distance), aside = [Math.cos(bearing), -Math.sin(bearing)];
    const free = (along, w, d) => occupancy.fits(rect(x + aside[0] * along, z + aside[1] * along, w, d, bearing), { clearance: 0 });
    const room = (free(0, width, depth) ? 3 : 0) + [-1, 1].filter((side) => free(side * (width + FLANK) / 2, FLANK - width / 2, depth)).length;
    const [court, threshold, hill] = [4, GATE_POST.distance - depth / 2, GATE_POST.distance + 13].map((distance) => occupancy.sampleHeight(...at(bearing, distance)));
    const lie = Math.min(HIGHEST_HILL, hill - threshold) - Math.abs(threshold - court) * CLIMB_COST;
    if (!best || room > best.room || (room === best.room && lie > best.lie)) best = { bearing, room, lie };
  }
  return best.bearing;
}

/** Height of a stone's domed top above its foot, at a share of the way from its middle to its edge. */
const domeAt = (stone, x, z) => {
  const share = Math.hypot(x - stone.x, z - stone.z) / (stone.scale * 0.55);
  return share < 1 ? stone.foot + stone.scale * SETTLEMENT_STONES[stone.kind].rise * (1 - share * share) : -Infinity;
};

/**
 * Where a stone's foot comes to rest: on the stones under its middle, its gaps closed by those beside
 * it, or on the lowest ground it covers, so that no edge hangs.
 */
function restingHeight(box, stones, sampleHeight) {
  const on = [[box.x, box.z], ...rectCorners(box)].map(([x, z]) => {
    const ground = sampleHeight(x, z), pile = Math.max(...stones.map((stone) => domeAt(stone, x, z)), -Infinity);
    return { ground, height: Math.max(ground, pile) };
  });
  if (on[0].height > on[0].ground + LEAST_PILE) return on.reduce((sum, { height }) => sum + height, 0) / on.length;
  return Math.min(...on.map(({ ground }) => ground));
}

/**
 * @param {object} options
 * @param {object} options.profile a profile whose `gatePost` names its landmark
 * @param {object[]} options.roads the map's roads, or
 * @param {number[]} options.routeBearings where they come in, in a world that does not lay them
 * @param {() => number} options.random
 * @param {(x: number, z: number) => number} options.sampleHeight
 * @param {(x: number, z: number) => boolean} options.isBuildable
 * @returns {{ occupancy, squares, streets, buildings, props, rocks }} parts of a settlement plan
 */
export function planGatePost({ profile, roads, routeBearings, random, sampleHeight, isBuildable }) {
  const landmark = profile.recipe.mandatoryLandmarks.find(({ assetId }) => assetId === profile.gatePost);
  const { settlementKind: kind, settlementVariant: variant, kitPrefab } = landmark.runtime.fallback;
  const [width, depth] = buildingEntry(kind, variant).footprint;
  const squares = [{ x: 0, z: 0, radius: GATE_POST.courtRadius, kind: 'forecourt', name: '' }];
  const laid = roads.length ? roads : routeBearings.map((route) => ({ kind: 'road', width: STREET_WIDTH.main, points: [[0, 0], at(route, GATE_POST.reach)] }));
  // Rock may stand on any slope, and everything here asks before it stands.
  const occupancyOf = (streets) => new SettlementOccupancy({ streets, squares, roads: laid, isBuildable, sampleHeight, maxPadFall: Infinity });
  const bearing = hillside({ occupancy: occupancyOf([]), random, width, depth });
  const [gateX, gateZ] = at(bearing, GATE_POST.distance);
  const yaw = bearing + Math.PI;
  const frame = rect(gateX, gateZ, 1, 1, yaw);
  const place = ([along, out]) => [gateX + frame.ax[0] * along + frame.az[0] * out, gateZ + frame.ax[1] * along + frame.az[1] * out];

  const gate = {
    kind, variant, x: gateX, z: gateZ, yaw, width, depth, front: null,
    assetId: landmark.assetId, assetClass: landmark.assetClass, kitPrefab,
    foundationType: profile.recipe.architecture.foundationType,
  };

  const threshold = place([0, depth / 2]);
  const way = { kind: 'main', width: STREET_WIDTH.main, points: [[0, 0], threshold, [gateX, gateZ]], bearing };
  const occupancy = occupancyOf([way]);

  const stones = [], rocks = [], claims = [];
  for (const [rock, spot, metres, turn] of ROCKS) {
    const [x, z] = place(spot);
    const scale = metres * (1 - ROCK_VARIATION + random() * ROCK_VARIATION * 2);
    const box = rect(x, z, scale * ROCK_CLEARING, scale * ROCK_CLEARING, yaw + turn);
    const stone = looseStone(rock, x, z, random);
    if (!occupancy.fits(box, { streetClearance: 0 })) continue;
    const foot = restingHeight(box, stones, sampleHeight) - scale * SETTLEMENT_STONES[rock].rise * ROCK_BURIED;
    if (foot < sampleHeight(x, z)) rocks.push({ x, z, width: box.halfWidth * 2, depth: box.halfDepth * 2, yaw: box.yaw });
    stones.push({ ...stone, yaw: box.yaw, scale, foot });
    claims.push(box);
  }
  // Stones lean on one another and on the gate, so they are claimed together.
  for (const box of [...claims, rect(gateX, gateZ, width, depth, yaw)]) occupancy.claim(box);

  const furniture = [];
  for (const [item, [along, out], turn] of FURNITURE) {
    const footprint = buildingEntry(item, 0).footprint;
    const box = STEPS_OUT.map((step) => rect(...place([along, out + step]), ...footprint, yaw + turn))
      .find((candidate) => occupancy.fits(candidate, { clearance: 0.2, streetClearance: 0.2, ignoreSquares: true }));
    if (!box) continue;
    occupancy.claim(box, { soft: true });
    furniture.push({ kind: item, variant: 0, x: box.x, z: box.z, yaw: box.yaw });
  }
  return {
    occupancy,
    squares,
    streets: [way],
    // Level with its court, so a walker goes straight in and the hill is cut behind.
    buildings: [{ ...gate, pad: sampleHeight(...threshold), door: null, windows: [] }],
    props: [...stones.map(({ foot, ...stone }) => ({ ...stone, sink: sampleHeight(stone.x, stone.z) - foot })), ...furniture],
    rocks,
  };
}
