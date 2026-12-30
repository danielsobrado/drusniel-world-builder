import { SETTLEMENT_BUILDINGS, architecturePoolSuffix, buildingRecipe, generatedHouseArchitecture, poolKey } from '../../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { isAuthoredKind } from '../../src/editor/world/settlements/SettlementAuthoredKinds.js';
import { isCraftedKind } from '../../src/editor/world/settlements/SettlementCraftedKinds.js';
import { isGrownKind } from '../../src/editor/world/settlements/grown/GrownKinds.js';
import { SETTLEMENT_STYLES } from '../../src/editor/world/settlements/SettlementProfile.js';
import { SETTLEMENT_SURFACE_SETS, dressingFor } from '../../src/editor/world/settlements/surfaces/SettlementDressing.js';
import { normalizeProceduralRecipe } from '../../src/editor/workshop/ProceduralAssetStore.js';

/** Kinds the settlement mesh worker builds. Loose stone, trim and downloads are made elsewhere and would not be cached. */
const isWorkerKind = (kind) => !isCraftedKind(kind) && !isAuthoredKind(kind);

/** What decides a mesh, as text: two designs with one identity are one mesh. */
export function meshIdentity({ style, kind, variant, architecture }) {
  const recipe = buildingRecipe(style, kind, variant, { architecture });
  return JSON.stringify(recipe.archetype === 'formed' ? recipe : normalizeProceduralRecipe(recipe));
}

/** Every design of the catalogue in every style, as a plain town asks for it. */
export function catalogueDesigns() {
  return SETTLEMENT_STYLES.flatMap((style) => Object.entries(SETTLEMENT_BUILDINGS).filter(([kind]) => isWorkerKind(kind)).flatMap(([kind, entries]) => (
    entries.map((_, variant) => ({ key: poolKey(style.key, kind, variant), style, kind, variant, architecture: null })))));
}

const placeType = ({ settlement }, { profile }) => (settlement.outpost ? 'outpost' : profile.gatePost ? 'gate' : 'town');

/** What one place of the map asks the mesh worker for, and the surfaces it wears. The same choices as SettlementSite and SettlementPlacements. */
export function placeMeshes(entry, plan) {
  const { profile } = plan, { style } = profile, designs = new Map();
  for (const { kind, variant, grammar } of [...plan.buildings, ...plan.props]) {
    if (!isWorkerKind(kind)) continue;
    const architecture = generatedHouseArchitecture(kind, variant, grammar);
    const key = poolKey(style.key, kind, variant) + architecturePoolSuffix(architecture);
    const known = designs.get(key);
    if (known) known.placements += 1;
    else designs.set(key, { key, style, kind, variant, architecture, placements: 1 });
  }
  const preference = profile.hasRegionalIdentity ? profile.recipe?.architecture?.dressingPreference : null;
  const dressing = dressingFor(entry.settlement, style, preference, { grown: plan.buildings.some(({ kind }) => isGrownKind(kind)) });
  const { timberTone, timber, plaster, stone, rubble, roof } = dressing;
  return {
    id: entry.settlement.id, name: entry.settlement.name, type: placeType(entry, plan), style: style.key, dressing: dressing.key,
    realm: profile.identity?.loreRealm ?? null,
    wears: [timberTone, timber, plaster, stone, rubble, roof].join('|'),
    bakedSets: [...new Set(Object.values(dressing))].filter((name) => SETTLEMENT_SURFACE_SETS[name]?.surface),
    designs: [...designs.values()],
  };
}

export const isHouse = ({ kind, variant }) => SETTLEMENT_BUILDINGS[kind][variant % SETTLEMENT_BUILDINGS[kind].length].archetype === 'house';

/** Smallest, median and largest of some numbers. */
export function spread(values) {
  const sorted = [...values].sort((a, b) => a - b), middle = sorted.length >> 1;
  return { least: sorted[0], median: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2, most: sorted.at(-1) };
}
