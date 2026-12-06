import { scanCoveredPolyline } from './MorphologyAuditSampling.js';
import { WATER_KIND_NONE, WATER_KIND_RIVER } from '../../water/WaterConstants.js';

function checkSettings(settings) {
  for (const name of ['sampleStepMeters', 'maxRoadGrade', 'maxWadeDepthMeters',
    'maxRiverRiseMeters', 'maxSettlementShiftMeters']) {
    if (!Number.isFinite(settings[name]) || settings[name] <= 0) throw new Error(`Invalid audit setting: ${name}.`);
  }
  if (!Number.isSafeInteger(settings.maxSamples) || settings.maxSamples < 1) throw new Error('Invalid audit sample budget.');
}

/** Offline diagnostic against the final water-adapted generator, not its baked intermediate. */
export function auditMorphologyPlayability(generator, settings) {
  checkSettings(settings);
  const source = generator.source;
  const metersPerCell = source.physical.widthMeters / source.bounds.widthCells;
  const regions = generator.regionalMorphology?.regions ?? [];
  if (!regions.length) throw new Error('A prepared mountain world is required.');
  const rectangles = regions.map((r) => ({
    minX: r.originX / metersPerCell, maxX: r.maxX / metersPerCell,
    minZ: r.originZ / metersPerCell, maxZ: r.maxZ / metersPerCell,
  }));
  const covered = (x, z) => rectangles.some((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ);
  const issues = [];
  let issueCount = 0;
  function issue(kind, id, x, z, value) {
    issueCount += 1;
    if (issues.length < 100) issues.push({ kind, id, cellX: x, cellZ: z, value });
  }
  const budget = { remaining: settings.maxSamples, exhausted: false };
  const settlements = { imported: source.settlements?.length ?? 0, covered: 0, missing: 0, displaced: 0, wet: 0 };
  const registry = generator.ensureSettlementField();
  for (const burg of source.settlements ?? []) {
    const resolved = registry?.findById(burg.id)?.settlement;
    // SettlementField drops burgs with no dry land nearby anywhere on the map;
    // only those inside the prepared regions are this audit's concern.
    if (!resolved && !covered(burg.cellX, burg.cellZ)) continue;
    if (!resolved) {
      settlements.missing += 1;
      issue('missing-settlement', burg.id, burg.cellX, burg.cellZ, null);
      continue;
    }
    if (!covered(burg.cellX, burg.cellZ) && !covered(resolved.cellX, resolved.cellZ)) continue;
    settlements.covered += 1;
    const shift = Math.hypot(resolved.cellX - burg.cellX, resolved.cellZ - burg.cellZ) * metersPerCell;
    if (shift > settings.maxSettlementShiftMeters) {
      settlements.displaced += 1;
      issue('settlement-displaced', burg.id, resolved.cellX, resolved.cellZ, shift);
    }
    const water = generator.sampleWater(resolved.cellX, resolved.cellZ);
    if (water.depth > settings.maxWadeDepthMeters) {
      settlements.wet += 1;
      issue('settlement-wet', burg.id, resolved.cellX, resolved.cellZ, water.depth);
    }
  }
  const toCell = ([x, z]) => ({
    x: source.bounds.minCellX + x / source.atlas.width * source.bounds.widthCells,
    z: source.bounds.minCellZ + z / source.atlas.height * source.bounds.heightCells,
  });
  const scanOptions = { stepCells: settings.sampleStepMeters / metersPerCell, metersPerCell, budget,
    sample: (x, z) => generator.sampleWater(x, z) };
  const roads = { imported: source.routes?.length ?? 0, covered: 0, samples: 0, sampledMeters: 0,
    steepIntervals: 0, deepWaterSamples: 0, bridgeSamples: 0, maxGrade: 0, gradingAvailable: false };
  const grading = generator.ensureTrailGrading();
  // On a bridge span the road is its deck, not the ground under it.
  const roadScan = { ...scanOptions, sample: (x, z) => {
    const water = generator.sampleWater(x, z);
    const deck = grading?.deckAt?.(x, z) ?? null;
    return deck === null ? { ...water, road: water.bedHeight } : { ...water, depth: 0, road: deck, bridge: true };
  } };
  roads.gradingAvailable = Boolean(grading);
  const routes = grading?.routes ?? (source.routes ?? []).map((route, index) => ({
    index, points: route.points.map(toCell),
  }));
  for (const route of routes) {
    if (budget.exhausted) break;
    const id = source.routes?.[route.index]?.id ?? route.index;
    const result = scanCoveredPolyline(route.points, rectangles, {
      ...roadScan,
      visit(current, previous) {
        const { x, z, value } = current;
        if (value.bridge) roads.bridgeSamples += 1;
        if (value.depth > settings.maxWadeDepthMeters) {
          roads.deepWaterSamples += 1;
          issue('road-water-crossing', id, x, z, value.depth);
        }
        if (!previous) return;
        const grade = Math.abs(value.road - previous.value.road) / (current.along - previous.along);
        roads.maxGrade = Math.max(roads.maxGrade, grade);
        if (grade > settings.maxRoadGrade) {
          roads.steepIntervals += 1;
          issue('road-grade', id, x, z, grade);
        }
      },
    });
    if (result.samples) roads.covered += 1;
    roads.samples += result.samples;
    roads.sampledMeters += result.sampledMeters;
  }
  const rivers = { imported: source.rivers?.length ?? 0, covered: 0, samples: 0, sampledMeters: 0,
    nonRiverSamples: 0, drySamples: 0, uphillIntervals: 0, maxRiseMeters: 0 };
  for (const river of source.rivers ?? []) {
    if (budget.exhausted) break;
    const result = scanCoveredPolyline(river.points.map(toCell), rectangles, {
      ...scanOptions,
      visit(current, previous) {
        const { x, z, value } = current;
        if (value.kind !== WATER_KIND_RIVER) {
          rivers.nonRiverSamples += 1;
          if (value.kind === WATER_KIND_NONE) {
            rivers.drySamples += 1;
            issue('river-dry', river.id, x, z, value.depth);
          }
          // A mouth or lake junction may legitimately belong to another water body.
          return;
        }
        if (!previous || previous.value.kind !== WATER_KIND_RIVER || previous.value.bodyId !== value.bodyId) return;
        const rise = value.surfaceHeight - previous.value.surfaceHeight;
        rivers.maxRiseMeters = Math.max(rivers.maxRiseMeters, rise);
        if (rise > settings.maxRiverRiseMeters) {
          rivers.uphillIntervals += 1;
          issue('river-uphill', river.id, x, z, rise);
        }
      },
    });
    if (result.samples) rivers.covered += 1;
    rivers.samples += result.samples;
    rivers.sampledMeters += result.sampledMeters;
  }
  const incomplete = budget.exhausted || (roads.imported > 0 && !roads.gradingAvailable)
    || roads.samples + rivers.samples + settlements.covered === 0;
  return { scope: 'prepared-regions-only', regions: regions.length, settings, incomplete, issueCount,
    issues, settlements, roads, rivers, verdict: issueCount ? 'FAIL' : incomplete ? 'INCOMPLETE' : 'PASS_SAMPLED_SCOPE' };
}
