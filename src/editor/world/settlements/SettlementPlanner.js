import { buildingDoor, buildingEaves, buildingOpeningZones, buildingWindows } from './SettlementBuildingCatalog.js';
import { getArchitectureGrammarConfig, resolveBuildingGrammar } from './SettlementArchitectureGrammar.js';
import { planEntranceAccess, reservePedestrianRoute, PEDESTRIAN_POLICY } from './SettlementPedestrianRoutes.js';
import { planPedestrianSpaces } from './SettlementPedestrianSpaces.js';
import { planDecor } from './SettlementDecor.js';
import { entranceAdjustedPad } from './SettlementEntranceGrade.js';
import { planDefences } from './SettlementDefences.js';
import { gateProfileFor, planGateApproaches } from './SettlementGateApproach.js';
import { rect, rectCorners } from './SettlementGeometry.js';
import { marketHalls, placeSquares } from './SettlementMarkets.js';
import { contourRefineLanes, planPedestrianAlleys } from './SettlementMorphology.js';
import { createSettlementTerrainHeightSampler, planBuildingFoundations } from './view/SettlementFoundationGeometry.js';
import { gradeSettlementIndex, indexPlan } from './SettlementPlanIndex.js';
import { SettlementOccupancy } from './SettlementOccupancy.js';
import { planBuildings, planFarms } from './SettlementPlots.js';
import { SETTLEMENT_PLAN_VERSION } from './SettlementPlanVersion.js';
import { DRAINED_EDGE_METRES, hashInts, settlementProfile } from './SettlementProfile.js';
import { settlementSignature } from './SettlementSignature.js';
import { roadsOut } from './SettlementRoads.js';
import { planStones } from './SettlementStones.js';
import { planGatePost } from './SettlementGatePost.js';
import { LAIR_PLANS } from './SettlementLairPlan.js';
import { planOutpost } from './SettlementOutpostPlan.js';
import { planTerrace, terraceFootprints, terraceHeight } from './SettlementTerraces.js';
import { planTrim } from './SettlementTrim.js';
import { planWallDressing } from './SettlementWallDressing.js';
import { planPlanting } from './SettlementPlanting.js';
import { planYardProps } from './SettlementYardProps.js';
import { planRandom, planStreets } from './SettlementStreets.js';

export { SETTLEMENT_PLAN_VERSION };
/** Part of every town's seed. Raising it redraws every town; the version only invalidates what was stored. */
const SETTLEMENT_LAYOUT_EPOCH = 14;
/** Independent domain-separated RNG stream tags so retuning one stage never reshuffles another. */
const RNG_TAGS = Object.freeze({
  morphology: 0x402f,
  grammar: 0x92a4,
  decor: 0xdec0,
  vignettes: 0x716e,
  stones: 0x570e,
  outcrops: 0x0c7,
  trimShop: 0x7211,
  trimIvy: 0x1770,
  trimStair: 0x57a1,
  trimLivestock: 0x117e,
  trimWeeds: 0xfeed,
  gates: 0x6a7e,
  yards: 0x9a2d,
  planting: 0x9b57,
});

const NO_FOUNDATIONS = Object.freeze({ plinths: Object.freeze([]), steps: Object.freeze([]), unresolvedEntrances: Object.freeze([]) });

/** The plan of a place nobody lives in: a gate (planGatePost), an outpost (planOutpost) or a lair (LAIR_PLANS), as `parts`. */
function barePlan({ settlement, profile, signature, parts: { occupancy, ...parts }, grammarRandom, plantRandom, architectureGrammar }) {
  const planting = planPlanting({ styleKey: profile.style.key, buildings: parts.buildings, occupancy, random: plantRandom });
  return Object.freeze({
    version: SETTLEMENT_PLAN_VERSION,
    id: settlement.id,
    name: settlement.name ?? '',
    profile,
    identity: profile.identity,
    recipe: profile.recipe,
    signature,
    squareRadius: parts.squares[0]?.radius ?? 0,
    ...parts,
    props: [...parts.props, ...planting],
    buildings: parts.buildings.map((building) => ({ ...building, grammar: resolveBuildingGrammar(building, profile, grammarRandom, architectureGrammar) })),
    courtyards: [],
    unresolvedAccessRoutes: [],
    foundationPlan: NO_FOUNDATIONS,
    approaches: [],
    fields: [],
  });
}

/**
 * Plan one settlement: streets, market square, landmark and house plots,
 * defences, the farm belt, walkway decor and loose stone.
 *
 * Deterministic in its inputs — the world seed, the burg, the roads near it
 * and the ground — so terrain workers and the main thread derive the same plan
 * independently, and nothing is stored with the world. Coordinates are plan
 * space (see SettlementGeometry); `sampleHeight` and `isBuildable` take plan
 * space too.
 *
 * Every building carries `pad`, the level its footprint is flattened to: the
 * ground at its centre, adjusted within a bounded entrance tolerance. The terrain grades to it and the renderer stands the
 * building on it, so the two cannot disagree.
 */
export function planSettlement({
  settlement,
  worldSeed,
  roads = [],
  routeBearings = [],
  sampleHeight = () => 12,
  isBuildable = () => true,
  geography = undefined,
  architectureGrammar = getArchitectureGrammarConfig(),
  tileSize = 0,
}) {
  const profile = settlementProfile(settlement, geography ? { geography } : {});
  const random = planRandom(hashInts(worldSeed, settlement.id, SETTLEMENT_LAYOUT_EPOCH));
  const ways = roadsOut(roads, profile.radius);
  const bearingsOut = roads.length ? ways.map(({ bearing }) => bearing) : routeBearings;
  const signature = settlementSignature(settlement, profile, worldSeed, bearingsOut.length);
  const partsOf = profile.gatePost ? planGatePost : LAIR_PLANS[profile.outpost] ?? (profile.outpost ? planOutpost : null);
  if (partsOf) {
    const parts = partsOf({ profile, roads, routeBearings, random, sampleHeight, isBuildable });
    const [grammarRandom, plantRandom] = [RNG_TAGS.grammar, RNG_TAGS.planting].map((tag) => planRandom(hashInts(worldSeed, settlement.id, tag)));
    return barePlan({ settlement, profile, signature, parts, grammarRandom, plantRandom, architectureGrammar });
  }
  const { streets: rawStreets, squareRadius, bearings, quayBearing } = planStreets({ profile, signature, routeBearings: bearingsOut, ways, random, isBuildable });
  const stream = (tag) => planRandom(hashInts(worldSeed, settlement.id, tag));
  const maxPadFall = profile.hasRegionalIdentity && profile.identity?.activeOverlays?.includes('mountain-pass') ? 5.2 : undefined;
  const openSquares = placeSquares({ profile, signature, streets: rawStreets, squareRadius, quayBearing, isBuildable });
  const vertexAt = (axis) => (axis === 'x' ? -settlement.cellX : -settlement.cellZ) * tileSize;
  const squares = profile.terraces ? openSquares.map((square) => {
    const terrace = planTerrace({ square, sampleHeight, tileSize, vertexAt });
    return terrace ? { ...square, terrace } : square;
  }) : openSquares;
  // The hillside as its terraces leave it. Plots are still chosen on the hillside itself, so terracing moves no house.
  const groundHeight = (x, z) => squares.reduce((height, { terrace }) => (terrace ? terraceHeight(terrace, x, z, height) : height), sampleHeight(x, z));
  const contouredStreets = contourRefineLanes(rawStreets, sampleHeight, isBuildable);
  const alleys = planPedestrianAlleys({ streets: contouredStreets, squares, profile, isBuildable, random: stream(RNG_TAGS.morphology) });
  const streets = [...contouredStreets, ...alleys];
  const occupancy = new SettlementOccupancy({ streets, squares, roads, isBuildable, sampleHeight, maxPadFall, within: profile.reach - DRAINED_EDGE_METRES });
  // A market hall stands in its square, where nothing else may: claimed before any plot is.
  const halls = marketHalls(squares, occupancy);
  for (const hall of halls) {
    const box = rect(hall.x, hall.z, hall.width, hall.depth, hall.yaw);
    occupancy.claim(box, { top: buildingEaves(hall.kind, hall.variant) });
    occupancy.reserveOpenings(box, buildingOpeningZones(profile.style.key, hall.kind, hall.variant));
  }
  const buildings = [...halls, ...planBuildings({ profile, signature, occupancy, streets, bearings, quayBearing, random })];
  const defences = planDefences({ profile, occupancy, streets, roads, random });
  const { farms, fields } = planFarms({ profile, signature, occupancy, streets, random });
  const styleKey = profile.style.key;
  const grammarRandom = stream(RNG_TAGS.grammar);
  // Resolve pads, doors, windows, and semantic architectural grammar BEFORE decor/trim
  // so doorway/entry-step access corridors and maintenance-driven overgrowth use real metadata.
  const withPad = (item) => {
    const building = {
      ...item,
      pad: groundHeight(item.x, item.z),
      door: item.front ? buildingDoor(styleKey, item.kind, item.variant) : null,
      // Cut into the room behind the door and lit by the sun through them.
      windows: item.front ? buildingWindows(styleKey, item.kind, item.variant) : [],
      grammar: resolveBuildingGrammar(item, profile, grammarRandom, architectureGrammar),
    };
    return { ...building, pad: entranceAdjustedPad(building, groundHeight) };
  };
  const resolvedBuildings = buildings.map(withPad);
  const resolvedFarms = farms.map(withPad);
  const resolvedDefences = defences.map(withPad);
  const allBuildings = [...resolvedBuildings, ...resolvedFarms, ...resolvedDefences];
  const padIndex = indexPlan({ buildings: allBuildings, streets: [] });
  const gradedHeight = (x, z) => gradeSettlementIndex(padIndex, x, z, groundHeight(x, z));
  const heightAt = tileSize > 0 ? createSettlementTerrainHeightSampler((x, z) => gradedHeight((x - settlement.cellX) * tileSize, (z - settlement.cellZ) * tileSize), settlement, tileSize) : gradedHeight;
  const rawHeightAt = tileSize > 0 ? createSettlementTerrainHeightSampler((x, z) => groundHeight((x - settlement.cellX) * tileSize, (z - settlement.cellZ) * tileSize), settlement, tileSize) : groundHeight;
  const stairBox = (step) => rect(step.planX, step.planZ, step.width, step.depth, step.yaw);
  for (const { terrace } of squares) if (terrace) for (const box of terraceFootprints(terrace)) occupancy.claim(box);
  const foundationPlan = planBuildingFoundations({ buildings: allBuildings }, heightAt, {
    plinthHeightAt: rawHeightAt,
    canPlace: (building, steps) => {
      const ignoreFootprint = rect(building.x, building.z, building.width, building.depth, building.yaw);
      return steps.every((step) => {
        const box = stairBox(step);
        return rectCorners(box).every(([x, z]) => isBuildable(x, z))
          && occupancy.fits(box, { clearance: 0.05, streetClearance: 0.1, ground: false, ignoreFootprint });
      });
    },
    reserve: (steps) => { for (const step of steps) occupancy.claim(stairBox(step)); },
  });

  const entranceAccess = planEntranceAccess({ buildings: allBuildings, foundationPlan, occupancy, heightAt });
  for (const route of entranceAccess.routes.values()) reservePedestrianRoute(occupancy, route, PEDESTRIAN_POLICY.width);
  const { links, courtyards } = planPedestrianSpaces({ streets, occupancy, heightAt, profile });
  const { props, walks } = planDecor({
    profile,
    signature,
    occupancy,
    streets,
    squareRadius,
    squares,
    buildings: [...resolvedBuildings, ...resolvedFarms],
    fields,
    random: stream(RNG_TAGS.decor),
    vignetteRandom: stream(RNG_TAGS.vignettes),
    foundationPlan,
    entranceRoutes: entranceAccess.routes,
  });
  // Independent streams per secondary layer so retuning never reshuffles buildings or sibling layers.
  const stones = planStones({
    profile,
    occupancy,
    buildings: [...resolvedBuildings, ...resolvedFarms],
    fields,
    random: stream(RNG_TAGS.stones),
    outcropRandom: stream(RNG_TAGS.outcrops),
  });
  const trim = planTrim({
    squares,
    profile,
    occupancy,
    buildings: [...resolvedBuildings, ...resolvedFarms, ...resolvedDefences],
    fields,
    random: stream(RNG_TAGS.trimShop),
    streams: {
      shop: stream(RNG_TAGS.trimShop),
      ivy: stream(RNG_TAGS.trimIvy),
      stair: stream(RNG_TAGS.trimStair),
      livestock: stream(RNG_TAGS.trimLivestock),
      weeds: stream(RNG_TAGS.trimWeeds),
    },
  });
  const gateSeed = stream(RNG_TAGS.gates);
  const gateProfile = gateProfileFor(profile);
  const gateways = planGateApproaches({ streets, defences: resolvedDefences, occupancy, gateProfile, random: gateSeed });
  const wallDressing = planWallDressing({ defences: resolvedDefences, wall: gateProfile.wall, occupancy, random: gateSeed });
  // After everything above, from their own stream: haystacks, carts, woodpiles and wharves move nothing planned before them.
  const yards = planYardProps({ profile, occupancy, buildings: [...resolvedBuildings, ...resolvedFarms],
    random: stream(RNG_TAGS.yards), quayBearing, isBuildable, sampleHeight: gradedHeight });
  const planting = planPlanting({ styleKey, occupancy, buildings: [...resolvedBuildings, ...resolvedFarms], random: stream(RNG_TAGS.planting) });
  return Object.freeze({
    version: SETTLEMENT_PLAN_VERSION,
    id: settlement.id,
    name: settlement.name ?? '',
    profile,
    identity: profile.identity,
    recipe: profile.recipe,
    signature,
    squareRadius,
    // Every square, primary (at the origin, squareRadius) first: { x, z, radius, kind, name }.
    squares,
    streets: [...streets, ...walks, ...links],
    courtyards,
    unresolvedAccessRoutes: entranceAccess.unresolved,
    buildings: allBuildings,
    foundationPlan,
    props: [...props, ...stones, ...trim, ...gateways.props, ...wallDressing, ...yards, ...planting],
    // Worn ground in front of each gate: { points, halfWidths }, gate first.
    approaches: gateways.approaches,
    fields,
  });
}
