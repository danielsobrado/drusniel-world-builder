import { buildingEaves, buildingEntry, buildingOpeningZones, SETTLEMENT_BUILDINGS } from './SettlementBuildingCatalog.js';
import { FARM_BELT } from './SettlementProfile.js';
import { rect } from './SettlementGeometry.js';
import { SettlementOccupancy } from './SettlementOccupancy.js';
import { pickVariant } from './SettlementSignature.js';

/** Generic fill by zone: core (around the square), mid town, and outskirts. */
const ZONE_MIX = Object.freeze({
  core: Object.freeze([['townhouse', 4], ['shop', 2], ['house', 2]]),
  mid: Object.freeze([['house', 6], ['townhouse', 1]]),
  edge: Object.freeze([['house', 1]]),
});

/** Metres of paved apron between the market square's rim and its house fronts. */
export const SQUARE_APRON = 1.2;

/**
 * A town is not one mix of buildings laid in rings. Sectors of it take a
 * character: craftsmen and stores along one road, the well-to-do toward the
 * keep, the waterfront given over to trade. A district overrides the zone mix
 * within its sector, outside the very core, which stays the market's.
 */
const DISTRICT_MIX = Object.freeze({
  craft: Object.freeze([['shop', 3], ['warehouse', 2], ['house', 3]]),
  wealthy: Object.freeze([['townhouse', 6], ['shop', 1]]),
  quay: Object.freeze([['warehouse', 4], ['shop', 2], ['tavern', 1], ['house', 1]]),
});
/** Half-width of a district's sector, in radians. */
const DISTRICT_SPREAD = 0.55;

function bearingGap(a, b) {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

/** The districts of one town, as `{ kind, bearing, wardId?, kitFamily?, foundationType? }`; towns and larger only. */
export function planDistricts({ profile, bearings, quayBearing, keep, random }) {
  if (profile.rank < 2 && !(profile.hasRegionalIdentity && profile.recipe?.multiPeopleDistricts?.length > 0)) return [];
  const districts = [];
  if (quayBearing !== null && quayBearing !== undefined) districts.push({ kind: 'quay', bearing: quayBearing });
  if (keep) districts.push({ kind: 'wealthy', bearing: Math.atan2(keep.x, keep.z) });

  if (profile.hasRegionalIdentity && profile.recipe?.multiPeopleDistricts?.length > 0) {
    const wards = profile.recipe.multiPeopleDistricts;
    wards.forEach((ward, index) => {
      const baseBearing = bearings[index % Math.max(1, bearings.length)] ?? (index * Math.PI * 2 / wards.length);
      const kind = ward.id === 'goblin-wetland-ward'
        ? 'goblinWetland'
        : (ward.id === 'orc-upland-ward' ? 'orcUpland' : 'salvageTrade');
      districts.push({
        kind,
        bearing: baseBearing,
        wardId: ward.id,
        cultureKey: ward.cultureKey,
        localBranch: ward.localBranch,
        kitFamily: ward.kitFamily,
        foundationType: ward.foundationType,
      });
    });
    return districts;
  }

  // Craftsmen take the road that is furthest from everything already spoken for.
  const free = bearings
    .map((bearing) => ({ bearing, room: Math.min(Math.PI, ...districts.map((district) => bearingGap(district.bearing, bearing))) }))
    .sort((left, right) => right.room - left.room)[0];
  const craftKind = profile.hasRegionalIdentity && profile.identity?.loreRealm === 'stonehold'
    ? 'forgeheart'
    : (profile.hasRegionalIdentity && profile.identity?.loreRealm === 'zuraldi' ? 'passTrade' : 'craft');
  districts.push({ kind: craftKind, bearing: free && free.room > DISTRICT_SPREAD * 1.5 ? free.bearing : random() * Math.PI * 2 });
  return districts;
}

function districtAt(districts, anchor, radius) {
  if (anchor.distance < radius * 0.22) return null;
  const bearing = Math.atan2(anchor.x, anchor.z);
  return districts.find((district) => bearingGap(district.bearing, bearing) < DISTRICT_SPREAD) ?? null;
}

function zoneOf(distance, radius) {
  const ratio = distance / radius;
  if (ratio < 0.38) return 'core';
  if (ratio < 0.8) return 'mid';
  return 'edge';
}

function weighted(random, table) {
  const total = table.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;
  for (const [kind, weight] of table) {
    roll -= weight;
    if (roll <= 0) return kind;
  }
  return table[0][0];
}

/** Landmarks this class of settlement must have, with the zone each prefers. */
function landmarkQueue(profile, random, skipFirstLandmark = false) {
  if (profile.hasRegionalIdentity && profile.recipe?.mandatoryLandmarks?.length) {
    const queue = profile.trial.map((kind) => ({ kind, zone: 'core' }));
    const landmarks = skipFirstLandmark
      ? profile.recipe.mandatoryLandmarks.slice(1)
      : profile.recipe.mandatoryLandmarks;
    for (const landmark of landmarks) {
      const fb = landmark.runtime.fallback;
      if (!SETTLEMENT_BUILDINGS[fb.settlementKind]) continue;
      queue.push({
        kind: fb.settlementKind,
        variant: fb.settlementVariant ?? 0,
        zone: landmark.zone ?? 'core',
        assetId: landmark.assetId,
        assetClass: landmark.assetClass,
        kitPrefab: fb.kitPrefab,
      });
    }
    if (profile.rank >= 1) queue.push({ kind: 'tavern', zone: 'core' }, { kind: 'smithy', zone: 'mid' });
    if (profile.rank >= 2) queue.push({ kind: 'bakery', zone: 'mid' });
    const shops = profile.rank >= 2 ? profile.rank : 0;
    for (let index = 0; index < shops; index += 1) queue.push({ kind: 'shop', zone: 'core' });
    const warehouses = profile.trade ? Math.max(1, profile.rank - 1) + (profile.port ? 1 : 0) : 0;
    for (let index = 0; index < warehouses; index += 1) queue.push({ kind: 'warehouse', zone: random() < 0.5 ? 'core' : 'mid' });
    return queue;
  }

  const queue = [];
  if (profile.chapel) queue.push({ kind: 'chapel', zone: 'core' });
  if (profile.rank >= 1) queue.push({ kind: 'tavern', zone: 'core' }, { kind: 'smithy', zone: 'mid' });
  if (profile.rank >= 2) queue.push({ kind: 'bakery', zone: 'mid' });
  const shops = profile.rank >= 2 ? profile.rank + 1 : 0;
  for (let index = 0; index < shops; index += 1) queue.push({ kind: 'shop', zone: 'core' });
  const warehouses = profile.trade ? Math.max(1, profile.rank - 1) + (profile.port ? 1 : 0) : 0;
  for (let index = 0; index < warehouses; index += 1) queue.push({ kind: 'warehouse', zone: random() < 0.5 ? 'core' : 'mid' });
  return queue;
}

/**
 * Anchor points along every street, both sides, nearest the centre first — so
 * the core fills before the outskirts, and all streets fill evenly.
 */
function frontageAnchors(streets, random, { spacing = 3, maxDistance }) {
  const anchors = [];
  for (const street of streets) {
    if (street.kind === 'walk') continue;
    for (let index = 1; index < street.points.length; index += 1) {
      const [ax, az] = street.points[index - 1];
      const [bx, bz] = street.points[index];
      const length = Math.hypot(bx - ax, bz - az);
      const along = Math.atan2(bx - ax, bz - az);
      for (let s = 0; s < length; s += spacing) {
        const x = ax + (bx - ax) * s / length;
        const z = az + (bz - az) * s / length;
        const distance = Math.hypot(x, z);
        if (distance > maxDistance) continue;
        for (const side of [-1, 1]) {
          anchors.push({ x, z, along, side, street, distance, jitter: random() * 12 });
        }
      }
    }
  }
  return anchors.sort((left, right) => (left.distance + left.jitter) - (right.distance + right.jitter));
}

/**
 * How tightly each zone builds: a town core is terraced, eave to eave and hard
 * on the street; the outskirts stand apart in their own yards.
 */
const ZONE_DENSITY = Object.freeze({
  core: Object.freeze({ clearance: 0.3, setback: [0.25, 1.15] }),
  mid: Object.freeze({ clearance: 0.8, setback: [0.65, 2.25] }),
  edge: Object.freeze({ clearance: 1.6, setback: [1.4, 3.4] }),
});

/** A plot for one building off an anchor, with its doors and windows clear and nobody else's shut, or null. */
function tryPlace(occupancy, styleKey, anchor, kind, variant, setback, clearance) {
  const [width, depth] = buildingEntry(kind, variant).footprint;
  const box = SettlementOccupancy.frontage({
    x: anchor.x,
    z: anchor.z,
    along: anchor.along,
    side: anchor.side,
    halfStreet: anchor.street.width / 2,
    setback,
    width,
    depth,
  });
  return occupancy.fits(box, clearance === undefined ? undefined : { clearance })
    && occupancy.opens(box, buildingOpeningZones(styleKey, kind, variant), buildingEaves(kind, variant)) ? box : null;
}

function claimPlot(occupancy, styleKey, box, kind, variant) {
  occupancy.claim(box, { top: buildingEaves(kind, variant) });
  occupancy.reserveOpenings(box, buildingOpeningZones(styleKey, kind, variant));
}

function building(box, kind, variant, anchor, meta = null) {
  return {
    kind,
    variant,
    x: box.x,
    z: box.z,
    yaw: box.yaw,
    width: box.halfWidth * 2,
    depth: box.halfDepth * 2,
    front: anchor ? [anchor.x, anchor.z] : null,
    ...(meta ?? {}),
  };
}

/** Keep or lord's hall, set back from the square on a quarter no main street takes. */
function placeKeep(occupancy, profile, bearings, random) {
  const kind = profile.rank >= 3 || profile.walled ? 'keep' : 'hall';
  const variant = 0;
  const [width, depth] = buildingEntry(kind, variant).footprint;
  const gaps = bearings.length
    ? bearings.map((bearing, index) => {
      const next = bearings[(index + 1) % bearings.length] + (index + 1 === bearings.length ? Math.PI * 2 : 0);
      return bearing + ((next - bearing + Math.PI * 4) % (Math.PI * 2)) / 2;
    })
    : [random() * Math.PI * 2];
  for (const bearing of gaps) {
    for (const ratio of [0.3, 0.38, 0.46, 0.55]) {
      const distance = profile.radius * ratio;
      const box = rect(Math.sin(bearing) * distance, Math.cos(bearing) * distance, width, depth, bearing + Math.PI);
      if (occupancy.fits(box, { clearance: 3 })) return building(box, kind, variant, null);
    }
  }
  return null;
}

/**
 * The rim of each square as a street nothing is paved for: plots are anchored
 * on it like on any other, so a square is walled by house fronts instead of
 * ringed by a meadow.
 */
function squareFrontage(squares) {
  return squares.map(({ x, z, radius }) => {
    const steps = Math.max(12, Math.round(Math.PI * 2 * radius / 4));
    const points = Array.from({ length: steps + 1 }, (_, index) => {
      const angle = Math.PI * 2 * (index % steps) / steps;
      return [x + Math.sin(angle) * radius, z + Math.cos(angle) * radius];
    });
    return { kind: 'frontage', width: SQUARE_APRON * 2, points };
  });
}

/** Town plots: landmarks first, then a zone-weighted fill up to the class's target. */
export function planBuildings({ profile, signature = null, occupancy, streets, bearings, quayBearing = null, random }) {
  const buildings = [], styleKey = profile.style.key;
  const regional = Boolean(profile.hasRegionalIdentity && profile.recipe);
  const baseFoundation = regional ? profile.recipe.architecture.foundationType : null;
  let keep = null;
  if (profile.keep) {
    keep = placeKeep(occupancy, profile, bearings, random);
    if (keep) {
      if (regional) {
        const primaryLandmark = profile.recipe.mandatoryLandmarks[0];
        if (primaryLandmark) {
          keep.assetId = primaryLandmark.assetId;
          keep.assetClass = primaryLandmark.assetClass;
          keep.kitPrefab = primaryLandmark.runtime.fallback.kitPrefab;
        }
        keep.foundationType = baseFoundation;
      }
      buildings.push(keep);
      occupancy.claim(rect(keep.x, keep.z, keep.width, keep.depth, keep.yaw));
    }
  }
  const districts = planDistricts({ profile, bearings, quayBearing, keep, random });
  const queue = landmarkQueue(profile, random, Boolean(keep && regional));
  const anchors = frontageAnchors([...squareFrontage(occupancy.squares), ...streets], random, { maxDistance: profile.radius });
  const regionalZoneMix = regional ? profile.recipe.zoneMix : ZONE_MIX;
  const regionalDistrictMix = regional ? { ...DISTRICT_MIX, ...profile.recipe.districtMix } : DISTRICT_MIX;

  const isStonehold = profile.identity?.loreRealm === 'stonehold'
    || profile.recipe?.architecture?.kitFamily === 'Stonehold';
  let outerStoneholdCount = 0;

  for (const anchor of anchors) {
    if (buildings.length >= profile.buildings) break;
    const zone = zoneOf(anchor.distance, profile.radius);
    if (isStonehold && zone === 'edge') {
      // Dwarven holds keep most of the city inside the mountain (core + mid) and only a few small buildings outside
      if (outerStoneholdCount >= 4) continue;
      const smallKind = outerStoneholdCount === 1 ? 'smithy' : 'house';
      const smallVariant = smallKind === 'house' ? (outerStoneholdCount % 2 === 0 ? 2 : 0) : 0;
      const smallBox = tryPlace(occupancy, styleKey, anchor, smallKind, smallVariant, 2.2, 5.5);
      if (!smallBox) continue;
      claimPlot(occupancy, styleKey, smallBox, smallKind, smallVariant);
      outerStoneholdCount += 1;
      buildings.push(building(smallBox, smallKind, smallVariant, anchor, regional ? { foundationType: baseFoundation } : null));
      continue;
    }
    const landmarkIndex = queue.findIndex(
      (entry) => entry.zone === zone || (zone === 'edge' && entry.zone === 'mid') || (regional && entry.assetId),
    );
    // Villages and hamlets have no town core unless regional recipe specifies core landmarks.
    const district = districtAt(districts, anchor, profile.radius);
    const mixTable = district
      ? (regionalDistrictMix[district.kind] ?? DISTRICT_MIX.craft)
      : (profile.rank >= 2 || regional ? regionalZoneMix[zone] : ZONE_MIX.edge);
    let chosenLandmark = landmarkIndex >= 0 ? queue[landmarkIndex] : null;
    const plot = { distanceRatio: anchor.distance / profile.radius };
    let kind = chosenLandmark ? chosenLandmark.kind : weighted(random, mixTable);
    let variant = chosenLandmark?.variant !== undefined
      ? chosenLandmark.variant % SETTLEMENT_BUILDINGS[kind].length
      : pickVariant(signature, kind, random, plot);
    // Hamlets and villages have no terraces: every house keeps a yard.
    const density = ZONE_DENSITY[profile.rank >= 2 ? zone : 'edge'];
    const setback = density.setback[0] + random() * density.setback[1];
    let box = tryPlace(occupancy, styleKey, anchor, kind, variant, setback, density.clearance);
    if (!box && chosenLandmark) {
      chosenLandmark = null;
      kind = weighted(random, mixTable);
      variant = pickVariant(signature, kind, random, plot);
      box = tryPlace(occupancy, styleKey, anchor, kind, variant, setback, density.clearance);
    }
    if (!box) continue;
    if (chosenLandmark && landmarkIndex >= 0) queue.splice(landmarkIndex, 1);
    claimPlot(occupancy, styleKey, box, kind, variant);
    const meta = regional
      ? {
        ...(chosenLandmark?.assetId ? { assetId: chosenLandmark.assetId, assetClass: chosenLandmark.assetClass } : {}),
        ...(chosenLandmark?.kitPrefab ? { kitPrefab: chosenLandmark.kitPrefab } : {}),
        ...(district?.wardId ? { wardId: district.wardId, localBranch: district.localBranch, kitFamily: district.kitFamily } : {}),
        foundationType: district?.foundationType ?? baseFoundation,
      }
      : null;
    buildings.push(building(box, kind, variant, anchor, meta));
  }
  return buildings;
}

/**
 * The farm belt: farmsteads along the main roads beyond the town, each with a
 * fenced field behind it running away from the road.
 */
export function planFarms({ profile, signature = null, occupancy, streets, random }) {
  const farms = [];
  const fields = [], styleKey = profile.style.key;
  if (profile.recipe?.streetConfig?.suppressSurfaceFarms || profile.identity?.loreRealm === 'stonehold') {
    return { farms, fields };
  }
  const mains = streets.filter(({ kind }) => kind === 'main');
  const anchors = frontageAnchors(mains, random, { spacing: 7, maxDistance: profile.radius * FARM_BELT.outer })
    .filter(({ distance }) => distance > profile.radius * FARM_BELT.inner);
  for (const anchor of anchors) {
    if (farms.length >= profile.farms * 2) break;
    const kind = farms.length % 2 === 0 ? 'farmhouse' : (random() < 0.6 ? 'barn' : 'house');
    const variant = pickVariant(signature, kind, random, { distanceRatio: anchor.distance / profile.radius });
    const box = tryPlace(occupancy, styleKey, anchor, kind, variant, 3 + random() * 4);
    if (!box) continue;
    claimPlot(occupancy, styleKey, box, kind, variant);
    farms.push(building(box, kind, variant, anchor));
    // A field behind the farmstead, fenced on all four sides.
    const fieldWidth = 22 + random() * 18;
    const fieldDepth = 18 + random() * 16;
    const back = [-Math.sin(box.yaw), -Math.cos(box.yaw)];
    const offset = box.halfDepth + 3 + fieldDepth / 2;
    const field = rect(box.x + back[0] * offset, box.z + back[1] * offset, fieldWidth, fieldDepth, box.yaw);
    // Asked for with the fence that will stand along its edge.
    const fence = buildingEntry('fence', 0).footprint[1];
    if (occupancy.fits(rect(field.x, field.z, fieldWidth + fence, fieldDepth + fence, field.yaw), { clearance: 2 })) {
      occupancy.claim(field, { soft: true });
      fields.push({ x: field.x, z: field.z, width: fieldWidth, depth: fieldDepth, yaw: field.yaw });
    }
  }
  return { farms, fields };
}
