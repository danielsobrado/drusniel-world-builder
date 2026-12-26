/**
 * What kind of place an Azgaar burg is, and what it looks like.
 *
 * Azgaar reports population in thousands. A town's size follows its population:
 * about one building per PEOPLE_PER_BUILDING people, capped at MAX_BUILDINGS, in a
 * radius that holds that many lots (kept tight, so a walled town is built up to its
 * wall rather than camped in a field). Classes rank the place (which landmarks,
 * walls and markets it earns) and set a hamlet's floor; the style is
 * chosen from the burg's culture so neighbouring towns of one people share
 * stone, roof and render. Pure data, safe in terrain workers.
 */

import { resolvePlaceIdentity } from '../../../worldIdentity/PlaceIdentityResolver.js';
import { REGION_BUILDINGS } from '../../../worldIdentity/RegionBuildings.generated.js';
import { resolveSceneRecipe } from '../../../worldIdentity/SceneRecipeResolver.js';
import { hashInts } from './hashInts.js';

export { hashInts };

export const SETTLEMENT_CLASSES = Object.freeze([
  Object.freeze({ id: 'hamlet', maxPopulation: 0.6, radius: 55, buildings: 10, farms: 3 }),
  Object.freeze({ id: 'village', maxPopulation: 2.5, radius: 85, buildings: 26, farms: 5 }),
  Object.freeze({ id: 'town', maxPopulation: 10, radius: 115, buildings: 84, farms: 7 }),
  Object.freeze({ id: 'city', maxPopulation: 40, radius: 150, buildings: 170, farms: 9 }),
  Object.freeze({ id: 'metropolis', maxPopulation: Infinity, radius: 185, buildings: 240, farms: 10 }),
]);

const CLASS_RANK = Object.freeze(Object.fromEntries(SETTLEMENT_CLASSES.map(({ id }, index) => [id, index])));

/** Medieval occupancy: people per building, counting houses, shops and workshops. */
export const PEOPLE_PER_BUILDING = 7;
/** The most buildings one burg plans, so the largest cities stay affordable to plan and draw. */
export const MAX_BUILDINGS = 1500;
/** Plan area per building (m²): its lot plus its share of street and yard. */
export const LOT_AREA = 320;
const MAX_FARMS = 32;

/** Buildings and radius for a population (thousands), never below the class's own floor. */
export function townSize(population, size = classFor(population)) {
  const people = Math.max(0, Number.isFinite(population) ? population : 0) * 1000;
  const buildings = Math.min(MAX_BUILDINGS, Math.max(size.buildings, Math.round(people / PEOPLE_PER_BUILDING)));
  const radius = Math.max(size.radius, Math.sqrt(buildings * LOT_AREA / Math.PI));
  const farms = Math.min(MAX_FARMS, Math.max(size.farms, Math.round(buildings / 45)));
  return { buildings, radius, farms };
}

/** What shows above ground of a town that lives below it (SettlementGatePost), in metres. */
export const GATE_POST = Object.freeze({ radius: 30, reach: 42, courtRadius: 9, distance: 15, wardens: 4 });

/** Width of the edge, inside a town's reach, over which its drained ground gives way to the country round it: nothing of the town's stands there. */
export const DRAINED_EDGE_METRES = 12;

/** Ground a lone ruin or tower takes up (SettlementOutposts), in metres, and how many wardens keep a tower. */
export const OUTPOST = Object.freeze({ radius: 27, reach: 27 + DRAINED_EDGE_METRES, wardens: 2 });

/** Ground a cave of beasts and a camp of outlaws take up (SettlementLairs), in metres. The reach leaves room to drain a bog (SettlementField.settledShare). */
export const LAIR = Object.freeze({ den: Object.freeze({ radius: 9, reach: 24, wardens: 0 }), camp: Object.freeze({ radius: 19, reach: 33, wardens: 0 }) });

/** Farm belt, as a multiple of the town radius. */
export const FARM_BELT = Object.freeze({ inner: 1.12, outer: 1.75 });

/**
 * `finishes`: the renders its houses wear. `dressings`: what stands at their corners and round their openings
 * (HouseDressing), dealt out over the pooled variants (dressingFor): granite country frames in timber, limestone and
 * sandstone country builds its corners in stone, and every town mixes the two.
 */
export const SETTLEMENT_STYLES = Object.freeze([
  Object.freeze({ key: 'granite-slate', style: 'granite', topStyle: 'slate', finishes: ['limewash', 'ochre', 'masonry'], dressings: ['timber', 'quoined', 'timber', 'stone'] }),
  Object.freeze({ key: 'limestone-terracotta', style: 'limestone', topStyle: 'terracotta', finishes: ['limewash', 'ochre', 'rose'], dressings: ['stone', 'quoined', 'stone', 'timber'] }),
  Object.freeze({ key: 'sandstone-terracotta', style: 'sandstone', topStyle: 'terracotta', finishes: ['ochre', 'rose', 'limewash'], dressings: ['stone', 'stone', 'quoined'] }),
  Object.freeze({ key: 'limestone-slate', style: 'limestone', topStyle: 'slate', finishes: ['limewash', 'masonry', 'ochre'], dressings: ['quoined', 'stone', 'timber'] }),
  // Realm roof lines (VisualIdentityCatalog roofPitch): a culture style with a steep or low roof.
  Object.freeze({ key: 'granite-slate-steep', style: 'granite', topStyle: 'slate', finishes: ['limewash', 'masonry', 'ochre'], roofPitch: 50, roofOverhang: 0.5, walls: 'logs' }),
  Object.freeze({ key: 'granite-slate-low', style: 'granite', topStyle: 'slate', finishes: ['masonry', 'ochre', 'limewash'], dressings: ['quoined', 'timber', 'stone'], roofPitch: 30, roofOverhang: 0.55 }),
  Object.freeze({ key: 'limestone-terracotta-low', style: 'limestone', topStyle: 'terracotta', finishes: ['limewash', 'rose', 'ochre'], dressings: ['stone', 'quoined'], roofPitch: 28, roofOverhang: 0.6 }),
]);

/** The styles a culture without a realm is hashed into; the rest are realm roof lines. */
const CULTURE_STYLES = SETTLEMENT_STYLES.slice(0, 4);

export function classFor(population) {
  const value = Number.isFinite(population) ? population : 0;
  return SETTLEMENT_CLASSES.find((entry) => value < entry.maxPopulation) ?? SETTLEMENT_CLASSES.at(-1);
}

export function classRank(classId) {
  return CLASS_RANK[classId] ?? 0;
}

const STYLE_BY_KEY = Object.freeze(
  Object.fromEntries(SETTLEMENT_STYLES.map((entry) => [entry.key, entry])),
);

export function hasExplicitRegionalContext(settlement = {}) {
  return Boolean(
    settlement && (
      settlement.culture !== undefined && settlement.culture !== null
      || settlement.cultureKey
      || settlement.loreRealm
      || settlement.stateName
      || settlement.localBranch
      || settlement.province !== undefined && settlement.province !== null
      || settlement.provinceName
    ),
  );
}

/** A realm's roof line: its style's steep or low sibling when its roofPitch is far from the pooled 40°. */
function withRoofLine(style, roofPitch) {
  if (!Number.isFinite(roofPitch)) return style;
  const line = roofPitch >= 46 ? 'steep' : (roofPitch <= 34 ? 'low' : null);
  return (line && STYLE_BY_KEY[`${style.key}-${line}`]) ?? style;
}

export function styleFor(settlement, recipe = null) {
  if (recipe?.architecture?.settlementStyleKey) {
    const styleKey = recipe.architecture.settlementStyleKey;
    const roofPitch = recipe.architecture.roofPitch;
    if (STYLE_BY_KEY[styleKey]) return withRoofLine(STYLE_BY_KEY[styleKey], roofPitch);
    if (styleKey === 'swamp-thatch' || styleKey === 'timber-thatch' || styleKey === 'goblin') {
      // Reed and stilt peoples: no thatch in the pool, so the steep slate roof stands in.
      return STYLE_BY_KEY['granite-slate-steep'];
    }
  }
  const culture = Number.isFinite(settlement.culture) ? settlement.culture : settlement.id;
  return CULTURE_STYLES[hashInts(culture, 0x5717e) % CULTURE_STYLES.length];
}

const NO_TRIAL = Object.freeze([]);

/** New building kinds this town is the first to show, one of each (config/region-peoples.yaml). */
function trialBuildings(realm, name) {
  const trial = REGION_BUILDINGS[realm]?.trial;
  return trial?.towns.includes(name) ? trial.buildings : NO_TRIAL;
}

/** Whether this town's steep squares are laid out as terraces (config/region-peoples.yaml). */
const terracesOf = (realm, name) => REGION_BUILDINGS[realm]?.terraces?.towns.includes(name) ?? false;

/** A place where nobody lives in what one sees: a gate to what is below, or an outpost. `wardens` is all who stand there. */
function bareProfile({ size, style, identity, recipe }, { radius, reach, wardens }, what) {
  return Object.freeze({
    ...size, style, identity, recipe, ...what, wardens, radius, reach,
    hasRegionalIdentity: true,
    kitStyleKey: recipe.architecture.settlementStyleKey,
    rank: 0, buildings: 1, farms: 0,
    walled: false, keep: false, square: false, chapel: false, market: false, trade: false, port: false,
  });
}

/**
 * Everything the planner needs to know about a burg beyond its position:
 * size class, the outer radius its plan may touch, its style, landmarks,
 * and resolved Drusniel PlaceIdentity + SceneRecipe.
 */
export function settlementProfile(settlement, options = {}) {
  const size = classFor(settlement.population);
  const rank = classRank(size.id);
  const scaled = townSize(settlement.population, size);
  const radius = scaled.radius * (0.9 + (hashInts(settlement.id, 0x7ad1) % 1000) / 1000 * 0.2);
  const walled = Boolean(settlement.walls) && rank >= 2;
  const hasRegionalIdentity = hasExplicitRegionalContext(settlement);
  const identity = resolvePlaceIdentity(settlement, options);
  const recipe = resolveSceneRecipe(identity, options);
  const style = hasRegionalIdentity ? styleFor(settlement, recipe) : styleFor(settlement);
  // A people that lives below shows only its gate, whatever the size of the town under it.
  const gate = hasRegionalIdentity && identity.geography.isUnderground ? REGION_BUILDINGS[identity.loreRealm]?.gate : null;
  const place = { size, style, identity, recipe };
  if (LAIR[settlement.outpost]) return bareProfile(place, LAIR[settlement.outpost], { outpost: settlement.outpost });
  if (settlement.outpost) return bareProfile(place, { ...OUTPOST, wardens: settlement.outpost === 'tower' ? OUTPOST.wardens : 0 }, { outpost: settlement.outpost });
  // `gatePost`: the landmark that stands there.
  if (gate) return bareProfile(place, GATE_POST, { gatePost: gate });
  const farms = hasRegionalIdentity && recipe.streetConfig.suppressSurfaceFarms ? 0 : scaled.farms;
  return Object.freeze({
    ...size,
    buildings: scaled.buildings,
    farms,
    rank,
    radius,
    reach: radius * FARM_BELT.outer + DRAINED_EDGE_METRES,
    style,
    kitStyleKey: hasRegionalIdentity ? recipe.architecture.settlementStyleKey : style.key,
    hasRegionalIdentity,
    identity,
    recipe,
    walled,
    keep: Boolean(settlement.citadel) || (Boolean(settlement.capital) && rank >= 2),
    square: rank >= 1 || Boolean(settlement.plaza),
    chapel: rank >= 1 || Boolean(settlement.temple),
    market: rank >= 1,
    trade: rank >= 2,
    terraces: hasRegionalIdentity && terracesOf(identity.loreRealm, settlement.name),
    trial: hasRegionalIdentity ? trialBuildings(identity.loreRealm, settlement.name) : NO_TRIAL,
    port: Boolean(settlement.port) || (hasRegionalIdentity && identity.geography.hasWaterAccess && Boolean(settlement.port)),
  });
}
