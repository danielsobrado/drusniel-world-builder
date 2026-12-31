import { buildingEaves, buildingEntry, buildingOpeningZones, SETTLEMENT_BUILDINGS } from '../../../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { SettlementOccupancy } from '../../../src/editor/world/settlements/SettlementOccupancy.js';
import { PLANTING_KINDS } from '../../../src/editor/world/settlements/SettlementPlanting.js';
import { TOWN_PLANTING } from '../../../src/editor/world/settlements/TownPlanting.generated.js';
import { PlanGrid, rect, rectCorners, rectsOverlap } from '../../../src/editor/world/settlements/SettlementGeometry.js';

/** Metres between the points asked about under a footprint: a stream or a pool can lie between two dry corners. */
const STEP = 2;
/** Share of a footprint that may not stand on painted road: plans leave its very corners to the eaves. */
const SOLE = 0.8;
/** Metres by which a plant may touch the strip before an opening: they often share an edge. */
const TOUCH = 0.01;
/** Road cover from which ground is painted as road. */
const ROAD = 0.5;
const WATER = [null, 'the sea', 'a lake', 'a river'];
/** Stands on a road by design. */
const GATES = new Set(['gatehouse', 'gateBanner']);
/** Authored yard props (SettlementYardProps) are counted apart; a wharf stands in water by design. */
const YARD_LABELS = Object.freeze({ haystack: 'town yard prop', woodpile: 'town yard prop', farmCart: 'town yard prop', wharf: 'town wharf' });

/** A plant against a wall (SettlementPlanting) as the box it fills, its variant's height with it; null for anything else. */
function wallPlant(prop) {
  if (!PLANTING_KINDS.includes(prop.kind)) return null;
  const { form, sizes } = TOWN_PLANTING.plants[prop.kind], [width, height] = sizes[prop.variant];
  // A bush is round and turned at will, so it fills the square inside its circle.
  if (form !== 'vine') return { ...prop, width: width * Math.SQRT1_2, depth: width * Math.SQRT1_2, height };
  // A vine is posed on the wall itself and grows out from it.
  const { depth } = TOWN_PLANTING.vine;
  return { ...prop, x: prop.x + Math.sin(prop.yaw) * depth / 2, z: prop.z + Math.cos(prop.yaw) * depth / 2, width, depth, height };
}

/** Walls stand on a footprint far deeper than they are thick. */
const THIN = new Set(['wall']);

/** Doors and windows of a town with another building straight before them. */
function auditOpenings({ buildings, profile, props }, tally, name) {
  const growing = new PlanGrid(16);
  for (const plant of props.map(wallPlant).filter(Boolean)) {
    const box = rect(plant.x, plant.z, plant.width, plant.depth, plant.yaw);
    growing.insert({ plant, box }, box.x, box.z, box.radius);
  }
  const grid = new PlanGrid(16), standing = buildings.map(building => ({ building, box: rect(building.x, building.z, building.width, building.depth, building.yaw) }));
  for (const entry of standing) if (!THIN.has(entry.building.kind)) grid.insert(entry, entry.box.x, entry.box.z, entry.box.radius);
  for (const { building, box } of standing) {
    for (const strip of SettlementOccupancy.before(box, buildingOpeningZones(profile.style.key, building.kind, building.variant))) {
      tally.add(`town ${strip.kind} · all`, name);
      for (const other of grid.near(strip.x, strip.z, strip.radius)) {
        if (other.building === building || buildingEaves(other.building.kind, other.building.variant) <= strip.sill || !rectsOverlap(strip, other.box, 0)) continue;
        tally.add(`town ${strip.kind} · shut by a building`, name);
        break;
      }
      for (const { plant, box: other } of growing.near(strip.x, strip.z, strip.radius)) {
        if (plant.height > strip.sill && rectsOverlap(strip, other, -TOUCH)) tally.add('wall plant · before an opening', name);
      }
    }
  }
}

/** Points all over a footprint, its edges included. */
function pointsUnder({ x, z, width, depth, yaw }) {
  const box = rect(x, z, width, depth, yaw), across = Math.max(1, Math.ceil(width / STEP)), along = Math.max(1, Math.ceil(depth / STEP)), points = [];
  for (let i = 0; i <= across; i += 1) for (let j = 0; j <= along; j += 1) {
    const u = (i / across - 0.5) * width, v = (j / along - 0.5) * depth;
    points.push([x + box.ax[0] * u + box.az[0] * v, z + box.ax[1] * u + box.az[1] * v]);
  }
  return points;
}

/** The towns of the map, or part `part` of `parts`: what stands in water, on a road the map lays, or past the ground its town keeps. */
export function auditTowns({ generator, field, tileSize }, tally, [part, parts] = [1, 1]) {
  const trails = generator.ensureTrailGrading();
  for (const [index, entry] of field.entries.entries()) {
    if (index % parts !== part - 1) continue;
    const { plan } = field.ensurePlan(entry), { cellX, cellZ, name } = entry.settlement;
    const cell = ([x, z]) => [cellX + x / tileSize, cellZ + z / tileSize];
    const inspect = (what, thing) => {
      tally.add(`${what} · all`, name);
      const points = corners(thing), water = pointsUnder(thing).map(point => generator.sampleWaterSurface(...cell(point))?.kind).find(Boolean);
      if (water) tally.add(`${what} · in ${WATER[water]}`, name);
      if (!GATES.has(what.split(' ').at(-1)) && points.some(point => (trails?.pathCover(...cell(point)) ?? 0) >= ROAD)) tally.add(`${what} · on a road`, name);
      if (rectCorners(rect(thing.x, thing.z, thing.width, thing.depth, thing.yaw)).some(([x, z]) => Math.hypot(x, z) > plan.profile.reach)) tally.add(`${what} · past its ground`, name);
    };
    const corners = ({ x, z, width, depth, yaw }) => [[x, z], ...rectCorners(rect(x, z, width * SOLE, depth * SOLE, yaw))];
    for (const building of plan.buildings) inspect(entry.settlement.outpost ? 'outpost piece' : GATES.has(building.kind) ? 'town gatehouse' : 'town building', building);
    auditOpenings(plan, tally, name);
    for (const plot of plan.fields) inspect('town field', plot);
    for (const prop of plan.props) {
      const plant = wallPlant(prop);
      if (plant) inspect('wall plant', plant);
      if (!Object.hasOwn(SETTLEMENT_BUILDINGS, prop.kind)) continue;
      const [width, depth] = buildingEntry(prop.kind, prop.variant).footprint;
      inspect(YARD_LABELS[prop.kind] ?? 'town furniture', { ...prop, width, depth });
    }
  }
}
