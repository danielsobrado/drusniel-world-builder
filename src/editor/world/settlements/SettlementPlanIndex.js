import { SETTLEMENT_BUILDINGS, buildingEntry } from './SettlementBuildingCatalog.js';
import { PlanGrid, rect } from './SettlementGeometry.js';
import { SETTLEMENT_STONES } from './SettlementStones.js';
import { terraceHeight } from './SettlementTerraces.js';
const PAD_BLEND = 3;
/** Widest margin `standing` is asked with, metres. */
export const STANDING_REACH = 2;

/** Loose stone smaller than this may have a plant over it, metres. */
const LEAST_STONE = 1;

/** Ground a prop takes up, or null for what a plant may stand by: trim on walls, animals, pebbles. */
function propFootprint({ kind, variant, scale }) {
  if (Object.hasOwn(SETTLEMENT_BUILDINGS, kind)) return buildingEntry(kind, variant).footprint;
  return Object.hasOwn(SETTLEMENT_STONES, kind) && scale >= LEAST_STONE ? [scale, scale] : null;
}

/** What stands or is tilled in a plan without being road or building: fields, fences, wells, stones. */
function* standingGround(plan) {
  for (const { x, z, width, depth, yaw } of plan.fields ?? []) yield rect(x, z, width, depth, yaw);
  for (const prop of plan.props ?? []) {
    const footprint = propFootprint(prop);
    if (footprint) yield rect(prop.x, prop.z, ...footprint, prop.yaw);
  }
}

function insertSegment(grid, [ax, az], [bx, bz], halfWidth) {
  const item = {
    street: true,
    halfWidth,
    distance(x, z) {
      const dx = bx - ax;
      const dz = bz - az;
      const lengthSquared = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / lengthSquared));
      return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    },
  };
  grid.insert(item, (ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az) / 2 + halfWidth);
}

/** One footprint or street segment per unit; the synchronous terrain worker uses the same index. */
export function* settlementPlanIndexJob(plan) {
  const grid = new PlanGrid(12);
  for (const building of plan.buildings) {
    yield;
    const box = rect(building.x, building.z, building.width, building.depth, building.yaw);
    grid.insert({ box, pad: building.pad }, box.x, box.z, box.radius + PAD_BLEND);
  }
  for (const step of plan.foundationPlan?.steps ?? []) {
    yield;
    const box = rect(step.planX, step.planZ, step.width, step.depth, step.yaw);
    grid.insert({ box, ungraded: true }, box.x, box.z, box.radius + 0.8);
  }
  // Standing rock: nothing grows through it, and the ground keeps its slope.
  for (const rock of plan.rocks ?? []) {
    yield;
    const box = rect(rock.x, rock.z, rock.width, rock.depth, rock.yaw);
    grid.insert({ box, ungraded: true }, box.x, box.z, box.radius + 0.8);
  }
  for (const street of plan.streets) {
    for (let index = 1; index < street.points.length; index += 1) {
      yield;
      insertSegment(grid, street.points[index - 1], street.points[index], street.width / 2);
    }
  }
  // Worn ground counts as street: road tile, and so no trees or grass on it.
  for (const { points, halfWidths } of plan.approaches ?? []) {
    for (let index = 1; index < points.length; index += 1) {
      yield;
      insertSegment(grid, points[index - 1], points[index], (halfWidths[index - 1] + halfWidths[index]) / 2);
    }
  }
  const standing = new PlanGrid(12);
  for (const box of standingGround(plan)) {
    yield;
    standing.insert({ box }, box.x, box.z, box.radius + STANDING_REACH);
  }
  return { grid, standing, squares: [...(plan.squares ?? []), ...(plan.courtyards ?? [])] };
}

export function indexPlan(plan) {
  const job = settlementPlanIndexJob(plan);
  for (;;) { const step = job.next(); if (step.done) return step.value; }
}


/** Lay a terrain vertex to a terraced square, then blend it towards the nearest dominant building pad. */
export function gradeSettlementIndex(index, x, z, height) {
  for (const { terrace } of index.squares) if (terrace) height = terraceHeight(terrace, x, z, height);
  let weight = 0;
  let pad = 0;
  for (const item of index.grid.near(x, z, 0)) {
    if (item.street || item.ungraded) continue;
    const dx = x - item.box.x;
    const dz = z - item.box.z;
    const outsideX = Math.max(0, Math.abs(dx * item.box.ax[0] + dz * item.box.ax[1]) - item.box.halfWidth);
    const outsideZ = Math.max(0, Math.abs(dx * item.box.az[0] + dz * item.box.az[1]) - item.box.halfDepth);
    const t = Math.max(0, Math.min(1, 1 - Math.hypot(outsideX, outsideZ) / PAD_BLEND));
    const amount = t * t * (3 - 2 * t);
    if (amount > weight) {
      weight = amount;
      pad = item.pad;
    }
  }
  return height + (pad - height) * weight;
}
