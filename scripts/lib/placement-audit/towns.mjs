import { buildingEntry, SETTLEMENT_BUILDINGS } from '../../../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { rect, rectCorners } from '../../../src/editor/world/settlements/SettlementGeometry.js';

/** Share of a footprint that is asked about: plans leave its very corners to the eaves. */
const SOLE = 0.8;
/** Road cover from which ground is painted as road. */
const ROAD = 0.5;
const WATER = [null, 'the sea', 'a lake', 'a river'];
/** Stands on a road by design. */
const GATES = new Set(['gatehouse', 'gateBanner']);

/** Every town of the map: what stands in water or on a road the map lays. */
export function auditTowns({ generator, field, tileSize }, tally) {
  const trails = generator.ensureTrailGrading();
  for (const entry of field.entries) {
    const { plan } = field.ensurePlan(entry), { cellX, cellZ, name } = entry.settlement;
    const cell = ([x, z]) => [cellX + x / tileSize, cellZ + z / tileSize];
    const inspect = (what, points) => {
      tally.add(`${what} · all`, name);
      const water = points.map(point => generator.sampleWaterSurface(...cell(point))?.kind).find(Boolean);
      if (water) tally.add(`${what} · in ${WATER[water]}`, name);
      if (!GATES.has(what.split(' ').at(-1)) && points.some(point => (trails?.pathCover(...cell(point)) ?? 0) >= ROAD)) tally.add(`${what} · on a road`, name);
    };
    const corners = ({ x, z, width, depth, yaw }) => [[x, z], ...rectCorners(rect(x, z, width * SOLE, depth * SOLE, yaw))];
    for (const building of plan.buildings) inspect(GATES.has(building.kind) ? 'town gatehouse' : 'town building', corners(building));
    for (const plot of plan.fields) inspect('town field', corners(plot));
    for (const prop of plan.props) {
      if (!Object.hasOwn(SETTLEMENT_BUILDINGS, prop.kind)) continue;
      const [width, depth] = buildingEntry(prop.kind, prop.variant).footprint;
      inspect('town furniture', corners({ ...prop, width, depth }));
    }
  }
}
