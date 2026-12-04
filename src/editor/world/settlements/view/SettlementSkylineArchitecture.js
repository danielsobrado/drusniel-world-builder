import { buildingRecipe, generatedHouseArchitecture } from '../SettlementBuildingCatalog.js';
import { resolveGeneratedHouseGrammar } from '../../../workshop/village/GeneratedHouseGrammar.js';

const INSET = 0.92;
const RAD = Math.PI / 180;
const AUTHORED = Object.freeze({
  cottage: { axis: 'x', maxHeight: 8 },
  townhouse: { axis: 'x', maxHeight: 14, minPitch: 45, pitchScale: 1.15 },
  rowhouse: { axis: 'z', minPitch: 50, pitchScale: 1.2 },
  shop: { axis: 'x', maxHeight: 8 },
  tavern: { axis: 'x', maxHeight: 7, minPitch: 50, pitchScale: 1.25 },
  'deck-tavern': { axis: 'x', maxHeight: 12, minPitch: 40 },
  smithy: { axis: 'x', maxHeight: 6 },
  bakery: { axis: 'x', maxHeight: 4, minPitch: 45 },
  warehouse: { axis: 'z', maxHeight: 12, minPitch: 45 },
  chapel: { axis: 'z', maxHeight: 8, minPitch: 50, pitchScale: 1.2 },
  'market-hall': { axis: 'x' },
  farmhouse: { axis: 'x', maxHeight: 4.2, minPitch: 48, pitchScale: 1.2 },
  barn: { axis: 'z', maxHeight: 6, minPitch: 42 },
});
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** A cheap silhouette descriptor derived from the same recipe as the detailed house. */
export function skylineHouseProfile(building, style) {
  const architecture = generatedHouseArchitecture(building.kind, building.variant, building.grammar);
  const recipe = buildingRecipe(style, building.kind, building.variant, { architecture });
  if (recipe.archetype !== 'house') return null;
  const authored = AUTHORED[recipe.variant] ?? {};
  const generated = recipe.variant === 'generated' ? resolveGeneratedHouseGrammar(recipe) : null;
  const axis = generated ? (generated.ridgeAlongX ? 'x' : 'z') : authored.axis ?? 'x';
  const form = generated?.shed ? 'shed' : generated?.hip > 0 ? 'hip' : 'gable';
  const width = Math.min(building.width, generated?.width ?? recipe.width) * INSET;
  const depth = Math.min(building.depth, generated?.depth ?? recipe.depth) * INSET;
  const wallHeight = generated?.eave ?? Math.min(recipe.height, authored.maxHeight ?? recipe.height);
  const pitch = clamp(Math.max(authored.minPitch ?? 15, recipe.roofPitch * (generated?.pitchScale ?? authored.pitchScale ?? 1)), 15, 64);
  const across = axis === 'x' ? depth : width;
  const along = axis === 'x' ? width : depth;
  const rise = across / 2 * Math.tan(pitch * RAD);
  const hipRun = form === 'hip' ? Math.min(along / 2, across / 2 * generated.hip) : 0;
  const chimney = generated ? generated.chimney !== 'none' : ['shop', 'tavern', 'deck-tavern', 'smithy', 'bakery', 'rowhouse', 'townhouse', 'cottage', 'farmhouse'].includes(recipe.variant);
  return { axis, form, width, depth, wallHeight, rise, hipRun, chimney,
    bellcote: recipe.variant === 'chapel', timberUpper: generated?.upperWall === 'boards' && generated.storeys > 1,
    groundHeight: generated?.groundHeight ?? wallHeight };
}
