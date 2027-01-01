import { buildingEntry } from './SettlementBuildingCatalog.js';
import { rect } from './SettlementGeometry.js';
import { marketHallReach, squareHeart } from './SettlementMarkets.js';
import { terraceHeart, terraceSpots } from './SettlementTerraces.js';
import { hasTrait } from './SettlementSignature.js';
import { STREET_WIDTH } from './SettlementStreets.js';

/** How far goods reach in over the edge of a building's plot, metres: its wall stands 0.6 m or more inside it. */
const INTO_PLOT = 0.45;

/**
 * Where a prop stands before a building's front, its back to the wall, at the corner on `side` (-1 or 1) and `inward`
 * metres from it. A prop `broadside` lies with its length along the wall.
 */
function beforeFront(building, kind, variant, side, { inward = 0, broadside = false } = {}) {
  const { footprint } = buildingEntry(kind, variant);
  const [across, deep] = broadside ? [footprint[1], footprint[0]] : footprint;
  const along = (building.width / 2 - across / 2 - inward) * side;
  const out = building.depth / 2 + deep / 2 - INTO_PLOT;
  const sin = Math.sin(building.yaw), cos = Math.cos(building.yaw);
  return [building.x + cos * along + sin * out, building.z - sin * along + cos * out];
}

const plotOf = (building) => rect(building.x, building.z, building.width, building.depth, building.yaw);

function placeProp(occupancy, props, kind, variant, x, z, yaw, { ignoreStreets = false, ignoreFootprint = null } = {}) {
  const [width, depth] = buildingEntry(kind, variant).footprint;
  const box = rect(x, z, width, depth, yaw);
  if (!occupancy.fits(box, { clearance: 0.4, streetClearance: 0.2, ignoreStreets, ignoreFootprint })) return false;
  occupancy.claim(box, { soft: true });
  props.push({ kind, variant, x, z, yaw });
  return true;
}

export function pointAlong(points, distance) {
  let remaining = distance;
  for (let index = 1; index < points.length; index += 1) {
    const [ax, az] = points[index - 1];
    const [bx, bz] = points[index];
    const length = Math.hypot(bx - ax, bz - az);
    if (remaining <= length) {
      const t = remaining / length;
      return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, along: Math.atan2(bx - ax, bz - az) };
    }
    remaining -= length;
  }
  return null;
}

/**
 * The point `distance` metres from the town's centre along a street that runs
 * out from it — a road beyond an avenue starts out at the avenue's end, not at
 * the square. Null when the street does not reach that far or starts beyond it.
 */
function pointFromCentre(points, distance) {
  const start = Math.hypot(points[0][0], points[0][1]);
  return distance < start ? null : pointAlong(points, distance - start);
}

function polylineLength(points) {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    total += Math.hypot(points[index][0] - points[index - 1][0], points[index][1] - points[index - 1][1]);
  }
  return total;
}

/** Street lanterns at the kerb, alternating sides, inside the town. */
function streetLanterns({ profile, signature, occupancy, streets, props, random }) {
  const variant = profile.rank >= 2 ? 0 : 1;
  const spacing = (20 - profile.rank * 1.5) * (hasTrait(signature, 'lantern-lit') ? 0.7 : 1);
  for (const street of streets) {
    if (street.kind === 'walk') continue;
    const length = polylineLength(street.points);
    let side = 1;
    for (let s = spacing * (0.4 + random() * 0.6); s < length; s += spacing) {
      const at = pointAlong(street.points, s);
      if (!at || Math.hypot(at.x, at.z) > profile.radius * 1.02) continue;
      const offset = street.width / 2 + 0.7;
      // An avenue is lit down both kerbs; any other street alternates.
      for (const kerb of street.avenue ? [1, -1] : [side]) {
        const x = at.x + Math.cos(at.along) * kerb * offset;
        const z = at.z - Math.sin(at.along) * kerb * offset;
        placeProp(occupancy, props, 'lantern', variant, x, z, at.along + Math.PI / 2 * kerb, { ignoreStreets: true });
      }
      side = -side;
    }
  }
}

/** Planters down both kerbs of a planted avenue, between its lanterns. */
function avenuePlanters({ signature, occupancy, streets, props }) {
  if (!hasTrait(signature, 'planted-avenue')) return;
  for (const street of streets) {
    if (!street.avenue) continue;
    const length = polylineLength(street.points);
    for (let s = 6; s < length; s += 9) {
      const at = pointAlong(street.points, s);
      if (!at) continue;
      const offset = street.width / 2 + 0.9;
      for (const kerb of [1, -1]) {
        const x = at.x + Math.cos(at.along) * kerb * offset;
        const z = at.z - Math.sin(at.along) * kerb * offset;
        placeProp(occupancy, props, 'planter', 0, x, z, at.along, { ignoreStreets: true });
      }
    }
  }
}

/** What stands at the kerbs of an avenue, every so many metres by turns left and right, and the roadway always left free. */
const KERB_GOODS = Object.freeze({ every: 26, drift: 12, from: 14, gap: 0.35, roadway: 5.5, carts: 0.6 });

/** Carts and casks along an avenue: one is twice as wide as its traffic needs, and stood empty from wall to wall. */
function avenueKerbs({ occupancy, streets, props, random }) {
  for (const street of streets) {
    if (!street.avenue || street.market) continue;
    const length = polylineLength(street.points);
    let side = random() < 0.5 ? -1 : 1;
    for (let s = KERB_GOODS.from; s < length; s += KERB_GOODS.every + random() * KERB_GOODS.drift) {
      const kind = random() < KERB_GOODS.carts ? 'cart' : 'barrels', turn = (random() - 0.5) * 0.16;
      const width = buildingEntry(kind, 0).footprint[0], across = street.width / 2 - width / 2 - KERB_GOODS.gap;
      side = -side;
      const at = pointAlong(street.points, s);
      if (!at || across - width / 2 + street.width / 2 < KERB_GOODS.roadway) continue;
      placeProp(occupancy, props, kind, 0, at.x + Math.cos(at.along) * side * across, at.z - Math.sin(at.along) * side * across,
        at.along + turn, { ignoreStreets: true });
    }
  }
}

/** A short paved walk from each house door to its street, and a planter by some doors. */
function doorWalks({ signature, buildings, occupancy, props, walks, random, access }) {
  const planters = hasTrait(signature, 'flower-town') ? 0.75 : 0.4;
  for (const [index, building] of buildings.entries()) {
    if (!building.front) continue;
    const front = [Math.sin(building.yaw), Math.cos(building.yaw)];
    const door = doorPlanPosition(building);
    const route = access.get(index);
    if (route && polylineLength(route) > 0.8) {
      walks.push({ kind: 'walk', width: STREET_WIDTH.walk, points: route });
    }
    if (random() < planters) {
      const across = [front[1], -front[0]];
      const side = random() < 0.5 ? -1 : 1;
      // Clear of the wall and of the walk: out past the eaves drip, beside the door.
      const x = door[0] + front[0] * 1.3 + across[0] * side * 1.9;
      const z = door[1] + front[1] * 1.3 + across[1] * side * 1.9;
      placeProp(occupancy, props, 'planter', 0, x, z, building.yaw, { ignoreStreets: true });
    }
  }
}

const TRADE_KINDS = new Set(['shop', 'tavern', 'bakery', 'warehouse', 'smithy']);

/** Goods stood out by the door of every place of trade: barrels and crates against the wall. */
function tradeGoods({ buildings, occupancy, props, random }) {
  for (const building of buildings) {
    if (!building.front || !TRADE_KINDS.has(building.kind) || random() > 0.8) continue;
    const side = random() < 0.5 ? -1 : 1;
    const count = 1 + Math.floor(random() * 2);
    for (let index = 0; index < count; index += 1) {
      const variant = Math.floor(random() * 2);
      const at = beforeFront(building, 'barrels', variant, side, { inward: index * 2.3 });
      placeProp(occupancy, props, 'barrels', variant, ...at, building.yaw + (random() - 0.5) * 0.3, { ignoreStreets: true, ignoreFootprint: plotOf(building) });
    }
  }
}

/** Furniture in a square may stand on its paving and on the way to a door, but never before the door itself. */
const IN_SQUARE = Object.freeze({ clearance: 0.1, ignoreSquares: true, ignoreStreets: true, ignoreAccess: true, clearOfDoors: true });

/**
 * The furniture of one square, by its market kind: a well, or a fountain in a
 * grand square or a fountain town, at its heart — a market hall instead where it
 * has one — stalls ringed round it facing in, benches and lanterns at the rim.
 * A grand square rings its stalls twice; a harbour market heaps goods off the
 * boats; a gate market keeps carts for the road.
 */
function squareFurniture({ profile, signature, occupancy, square, props, random }) {
  const { x: cx, z: cz, radius: squareRadius, kind } = square;
  // Off the road through the square, off the water at its edge and out of one another's way.
  const put = (propKind, variant, angle, distance, yaw) => {
    const x = cx + Math.sin(angle) * distance, z = cz + Math.cos(angle) * distance;
    const box = rect(x, z, ...buildingEntry(propKind, variant).footprint, yaw);
    if (!occupancy.fits(box, IN_SQUARE)) return;
    occupancy.claim(box, { soft: true });
    props.push({ kind: propKind, variant, x, z, yaw });
  };
  const fountain = kind === 'grand-square' || (kind === 'square' && cx === 0 && cz === 0 && hasTrait(signature, 'fountain-square'));
  if (kind !== 'market-hall') {
    const heart = fountain ? 'fountain' : 'well', yaw = random() * Math.PI * 2;
    const box = square.terrace ? squareHeart({ ...terraceHeart(square.terrace), radius: 0 }, buildingEntry(heart, 0).footprint, 0, occupancy)
      : squareHeart(square, buildingEntry(heart, 0).footprint, yaw, occupancy);
    if (box) {
      occupancy.claim(box, { soft: true });
      props.push({ kind: heart, variant: 0, x: box.x, z: box.z, yaw: square.terrace ? 0 : yaw });
    }
  }
  if (square.terrace) {
    for (const { kind: spot, x, z, yaw } of terraceSpots(square.terrace)) {
      const heap = (side) => {
        const at = [x + Math.cos(yaw) * side - cx, z - Math.sin(yaw) * side - cz];
        put('barrels', Number(random() < 0.5), Math.atan2(...at), Math.hypot(...at), yaw + (random() - 0.5) * 0.7);
      };
      // A pitch in four has no stall: goods stand there in heaps.
      if (spot === 'stall' && random() < 0.25) { heap(-1.2); heap(1.2); continue; }
      const angle = Math.atan2(x - cx, z - cz), distance = Math.hypot(x - cx, z - cz);
      put(spot, spot === 'stall' ? Number(random() < 0.5) : 0, angle, distance, yaw);
    }
    occupancy.claim(rect(cx, cz, squareRadius * 2, squareRadius * 2, 0), { soft: true });
    return;
  }
  const stalls = profile.market || kind !== 'square' ? 2 + profile.rank * 2 : 0;
  // Stall rings as [share of the radius, count]; round a hall, midway from its corners to the rim.
  const rings = {
    'grand-square': [[0.45, stalls], [0.74, stalls + 2]],
    'market-hall': [[(marketHallReach() + 2.5 + squareRadius * 0.9) / 2 / squareRadius, stalls]],
  }[kind] ?? [[0.62, stalls]];
  const phase = random() * Math.PI * 2;
  for (const [share, count] of rings) {
    for (let index = 0; index < count; index += 1) {
      // Each ring turned by its own share, so a grand square's two rings do not line up.
      const angle = phase + Math.PI * 2 * index / count + share;
      const radius = squareRadius * share;
      put('stall', index % 2, angle, radius, angle + Math.PI);
      if (random() < 0.5) put('barrels', index % 2, angle + 0.35, radius * 1.05, angle);
    }
  }
  if (kind === 'harbour') {
    // The day's catch and cargo, stacked between the stalls and the quay side.
    for (let index = 0; index < 4; index += 1) put('barrels', index % 2, random() * Math.PI * 2, squareRadius * 0.3, random() * Math.PI);
  }
  const rim = Math.max(4, profile.rank * 2 + 2);
  for (let index = 0; index < rim; index += 1) {
    const angle = phase + Math.PI * (2 * index + 1) / rim;
    put(index % 2 === 0 ? 'lantern' : 'bench', 0, angle, squareRadius * 0.92, angle + Math.PI);
  }
  const carts = kind === 'gate-market' ? 2 : (profile.rank >= 2 || kind === 'harbour' ? 1 : 0);
  for (let index = 0; index < carts; index += 1) {
    const angle = phase + index * Math.PI;
    put('cart', 0, angle, squareRadius * (kind === 'market-hall' ? 0.88 : 0.3), angle);
  }
  occupancy.claim(rect(cx, cz, squareRadius * 2, squareRadius * 2, 0), { soft: true });
}

/** Stalls down the middle of a market street, with room for door-to-street routes. */
function marketStreetStalls({ occupancy, streets, props }) {
  for (const street of streets) {
    if (!street.market) continue;
    const length = polylineLength(street.points);
    let side = 1;
    for (let s = 5; s < length - 4;) {
      const variant = s % 16 < 8 ? 0 : 1;
      let placed = false;
      for (const [along, across] of [[0, 0], [-2, 0], [2, 0], [0, -2], [0, 2], [0, -3.5], [0, 3.5]]) {
        const at = pointAlong(street.points, s + along);
        if (!at) continue;
        const x = at.x + Math.cos(at.along) * across;
        const z = at.z - Math.sin(at.along) * across;
        placed = placeProp(occupancy, props, 'stall', variant, x, z,
          at.along + Math.PI / 2 * side, { ignoreStreets: true });
        if (placed) break;
      }
      // Check the gap beyond a doorway before skipping a full stall spacing.
      s += placed ? 8 : 2;
      if (placed) side = -side;
    }
  }
}

/** A signpost where each main road enters the town, and a wayside shrine or cross further out. */
function roadMarkers({ profile, occupancy, streets, props, random }) {
  for (const street of streets.filter(({ kind, avenue }) => kind === 'main' && !avenue)) {
    for (const [kind, distance] of [['signpost', profile.radius * 1.04], ['shrine', profile.radius * (1.3 + random() * 0.3)]]) {
      const at = pointFromCentre(street.points, distance);
      if (!at) continue;
      const side = random() < 0.5 ? -1 : 1;
      const offset = street.width / 2 + 1.4;
      placeProp(
        occupancy,
        props,
        kind,
        kind === 'shrine' ? Math.floor(random() * 2) : 0,
        at.x + Math.cos(at.along) * side * offset,
        at.z - Math.sin(at.along) * side * offset,
        at.along - Math.PI / 2 * side,
        { ignoreStreets: true },
      );
    }
  }
}

/** Rail fences round each farm field, in 4 m lengths, leaving a gate gap on the farm side. */
function fieldFences({ fields, props }) {
  const length = buildingEntry('fence', 0).width;
  for (const field of fields) {
    const box = rect(field.x, field.z, field.width, field.depth, field.yaw);
    const sides = [
      { center: [0, field.depth / 2], run: field.width, yaw: field.yaw, gate: true },
      { center: [0, -field.depth / 2], run: field.width, yaw: field.yaw },
      { center: [field.width / 2, 0], run: field.depth, yaw: field.yaw + Math.PI / 2 },
      { center: [-field.width / 2, 0], run: field.depth, yaw: field.yaw + Math.PI / 2 },
    ];
    for (const side of sides) {
      const count = Math.max(1, Math.floor(side.run / length));
      for (let index = 0; index < count; index += 1) {
        if (side.gate && index === Math.floor(count / 2)) continue;
        const offset = -side.run / 2 + length * (index + 0.5) + (side.run - count * length) / 2;
        const local = side.yaw === field.yaw ? [offset, side.center[1]] : [side.center[0], offset];
        const x = box.x + box.ax[0] * local[0] + box.az[0] * local[1];
        const z = box.z + box.ax[1] * local[0] + box.az[1] * local[1];
        // Fence runs along local x; a side fence is turned a quarter.
        props.push({ kind: 'fence', variant: 0, x, z, yaw: side.yaw === field.yaw ? field.yaw : field.yaw + Math.PI / 2 });
      }
    }
  }
}

function regionalOverlayProps({ profile, occupancy, streets, squareRadius, props, random }) {
  if (!profile.hasRegionalIdentity || !profile.recipe) return;
  const candidates = [
    ...(profile.recipe.regionalProps ?? []),
    ...(profile.recipe.overlayModules ?? []),
  ];
  if (!candidates.length) return;
  const mains = streets.filter(({ kind }) => kind === 'main');
  let placedCount = 0;
  const maxRegionalProps = Math.min(candidates.length * 2, 6 + profile.rank * 3);

  for (let index = 0; index < candidates.length && placedCount < maxRegionalProps; index += 1) {
    const item = candidates[index];
    const fb = item.runtime?.fallback;
    if (!fb) continue;
    const kind = fb.settlementKind;
    const variant = fb.settlementVariant ?? 0;
    let placed = false;

    if (squareRadius > 0 && index < 3) {
      const angle = (Math.PI * 2 * index) / Math.max(3, candidates.length) + 0.25;
      const radius = squareRadius * 0.78;
      const x = Math.sin(angle) * radius;
      const z = Math.cos(angle) * radius;
      const box = rect(x, z, ...buildingEntry(kind, variant).footprint, angle + Math.PI);
      if (occupancy.fits(box, IN_SQUARE)) {
        occupancy.claim(box, { soft: true });
        props.push({
          kind,
          variant,
          x,
          z,
          yaw: angle + Math.PI,
          assetId: item.assetId,
          kitProp: fb.kitProp,
          ...(item.areaOverlay ? { areaOverlay: item.areaOverlay } : {}),
        });
        placed = true;
      }
    }

    if (!placed && mains.length > 0) {
      const street = mains[index % mains.length];
      const reach = Math.hypot(...street.points[0]) + polylineLength(street.points);
      const distance = Math.min(reach * 0.65, Math.max(squareRadius + 8, profile.radius * (0.35 + (index % 4) * 0.14)));
      const at = pointFromCentre(street.points, distance);
      if (at) {
        const side = index % 2 === 0 ? 1 : -1;
        const offset = street.width / 2 + 1.6;
        const x = at.x + Math.cos(at.along) * side * offset;
        const z = at.z - Math.sin(at.along) * side * offset;
        if (placeProp(occupancy, props, kind, variant, x, z, at.along - (Math.PI / 2) * side, { ignoreStreets: true })) {
          const last = props.at(-1);
          last.assetId = item.assetId;
          last.kitProp = fb.kitProp;
          if (item.areaOverlay) last.areaOverlay = item.areaOverlay;
          placed = true;
        }
      }
    }
    if (placed) placedCount += 1;
  }
}

/**
 * Oriented access corridor polygon covering a building's actual doorway and
 * exterior entry-stair zone. Used to reject any rotated prop footprint that
 * would obstruct entrance traversal.
 */
export function doorPlanPosition(building) {
  const sin = Math.sin(building.yaw);
  const cos = Math.cos(building.yaw);
  const x = building.door?.x ?? 0;
  const z = building.door?.z ?? building.depth / 2;
  return [building.x + cos * x + sin * z, building.z - sin * x + cos * z];
}

export function accessCorridorRect(from, to, width) {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return null;
  return rect((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, width, length, Math.atan2(dx, dz));
}

export function settlementEntranceRoutes(buildings, foundationPlan) {
  const exits = new Map();
  for (const step of foundationPlan?.steps ?? []) {
    if (step.exit) exits.set(step.buildingIndex, step.exit);
  }
  const unresolved = new Set(foundationPlan?.unresolvedEntrances ?? []);
  const routes = new Map();
  for (const [index, building] of buildings.entries()) {
    if (!building.front || unresolved.has(index)) continue;
    routes.set(index, [exits.get(index) ?? doorPlanPosition(building), building.front]);
  }
  return routes;
}

export function doorAccessRect(building) {
  if (!building?.front) return null;
  const sin = Math.sin(building.yaw);
  const cos = Math.cos(building.yaw);
  const [doorX, doorZ] = doorPlanPosition(building);
  const clearWidth = Math.max(2.2, (building.door?.width ?? 1.0) + 1.2);
  const streetReach = (building.front[0] - doorX) * sin + (building.front[1] - doorZ) * cos;
  const corridorDepth = Math.max(3.2, streetReach);
  const cx = doorX + sin * corridorDepth / 2;
  const cz = doorZ + cos * corridorDepth / 2;
  return rect(cx, cz, clearWidth, corridorDepth, building.yaw);
}

const HOMES = new Set(['house', 'townhouse', 'farmhouse']);
/** The share of homes with something put out beside the door, of those with more on its other side, and how much of it is benches. */
const HOME_GOODS = Object.freeze({ first: 0.75, second: 0.4, bench: 0.4 });

/**
 * Context-aware street-front vignettes by building trade: tavern benches and
 * casks, smithy work carts/barrels, and residential stoop benches/barrels so
 * streets feel inhabited rather than bare corridors. Strictly avoids road
 * corridors (`ignoreStreets: false`) and tests the entire rotated prop
 * footprint against resolved doorway/entry-stair access polygons.
 */
function streetVignettes({ buildings, occupancy, props, random }) {
  for (const building of buildings) {
    if (!building.front) continue;
    const side = random() < 0.5 ? -1 : 1;
    const trySide = (propKind, variant, side, yaw, broadside = false) => {
      const [px, pz] = beforeFront(building, propKind, variant, side, { broadside });
      const [width, depth] = buildingEntry(propKind, variant).footprint;
      const box = rect(px, pz, width, depth, yaw);
      // Strict street clearance: never obstruct roadway or pedestrian corridor.
      if (!occupancy.fits(box, { clearance: 0.45, streetClearance: 0.55, ignoreStreets: false, ignoreFootprint: plotOf(building) })) return false;
      occupancy.claim(box, { soft: true });
      props.push({ kind: propKind, variant, x: px, z: pz, yaw });
      return true;
    };
    if (building.kind === 'tavern') {
      trySide('bench', 0, side, building.yaw);
      trySide('barrels', Math.floor(random() * 2), -side, building.yaw + 0.2);
    } else if (building.kind === 'smithy' || building.kind === 'warehouse') {
      trySide('barrels', Math.floor(random() * 2), side, building.yaw + (random() - 0.5) * 0.4);
      if (random() < 0.45) {
        trySide('cart', 0, -side, building.yaw + Math.PI / 2 + (random() - 0.5) * 0.3, true);
      }
    } else if (HOMES.has(building.kind)) {
      for (const [at, share] of [[side, HOME_GOODS.first], [-side, HOME_GOODS.second]]) {
        if (random() >= share) continue;
        const kind = random() < HOME_GOODS.bench ? 'bench' : 'barrels';
        trySide(kind, kind === 'barrels' ? Math.floor(random() * 2) : 0, at, building.yaw + (random() - 0.5) * 0.12);
      }
    }
  }
}

export function planDecor({ profile, signature = null, occupancy, streets, squareRadius, squares = [], buildings, fields, random, vignetteRandom = random, foundationPlan = null, entranceRoutes = null }) {
  const props = [];
  const walks = [];
  const access = entranceRoutes ?? settlementEntranceRoutes(buildings, foundationPlan);
  for (const [index, building] of buildings.entries()) {
    const entrance = doorAccessRect(building);
    if (entrance) occupancy.reserveAccess(entrance);
    const route = access.get(index);
    for (let i = 1; i < (route?.length ?? 0); i++) {
      const corridor = accessCorridorRect(route[i - 1], route[i], Math.max(2.2, STREET_WIDTH.walk));
      if (corridor) occupancy.reserveAccess(corridor);
    }
  }
  for (const square of squares) squareFurniture({ profile, signature, occupancy, square, props, random });
  marketStreetStalls({ occupancy, streets, props });
  streetLanterns({ profile, signature, occupancy, streets, props, random });
  avenuePlanters({ signature, occupancy, streets, props });
  doorWalks({ signature, buildings, occupancy, props, walks, random, access });
  tradeGoods({ buildings, occupancy, props, random });
  roadMarkers({ profile, occupancy, streets, props, random });
  fieldFences({ fields, props });
  regionalOverlayProps({ profile, occupancy, streets, squareRadius, props, random });
  streetVignettes({ buildings, occupancy, props, random: vignetteRandom });
  avenueKerbs({ occupancy, streets, props, random: vignetteRandom });
  return { props, walks };
}
