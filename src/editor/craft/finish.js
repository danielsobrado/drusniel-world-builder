import { craft } from './settings.generated.js';

export const clamp = x => Math.max(0, Math.min(1, x));
export const tone = (color, factor) => color.map(value => clamp(value * factor));
export const TAU = Math.PI * 2;

export function seedOf(...keys) {
  let h = 2166136261;
  for (const key of keys) {
    const s = String(key);
    for (let i = 0; i < s.length; ++i) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    h = Math.imul(h ^ 255, 16777619);
  }
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

export const noise = (...keys) => seedOf(...keys) / 4294967296;
const unit = (value, fallback) => Number.isFinite(value) ? clamp(value) : fallback;

/** Uses only persistent settlement inputs. Never sample the moving camera or current rain. */
export function finishFor(item, region = {}) {
  region ??= {};
  const { kind, variant, seed, x, z } = item;
  const grammar = item.grammar ?? {};
  const r = craft.regional;
  const id = seedOf(seed, kind, variant, x, z);
  const local = craft.groups.regional;
  const heritage = local ? seedOf(region.cultureSeed ?? region.identity?.cultureKey, region.ancestry ?? region.identity?.primaryAncestry, grammar.style) : 0;
  const quality = local ? unit(region.quality, unit(grammar.maintenance, r.quality)) : r.quality;
  const moisture = local ? unit(region.moisture, region.identity?.geography?.isWetland ? r.wetland
    : region.identity?.geography?.hasWaterAccess ? r.waterfront : r.neutral) : r.neutral;
  const traffic = local ? unit(region.wear, 0.45) : 0.45;
  const age = unit(item.age, 0.2 + 0.7 * noise(id, 'age'));
  const work = local && Object.hasOwn(r.heat, kind);
  return {
    id, heritage, quality, moisture, age,
    wear: clamp(r.traffic * traffic + r.age * age + r.neglect * (1 - quality) + (work ? r.tradeWear : 0)),
    damp: clamp(moisture * (1 - r.protection * quality) + (local ? unit(region.moss, 0) * r.moss : 0)),
    soot: work ? r.heat[kind] : 0.25,
  };
}

export function patina(color, finish, { contact = 0, foot = 0, heat = 0, grain = 0 } = {}) {
  const w = craft.wear;
  const polished = contact * finish.wear * w.traffic;
  const damp = finish.damp * foot * w.moisture;
  const soot = heat * finish.soot * w.soot;
  return color.map((v, i) => clamp(v * (1 + polished + grain * w.grain - damp * (i === 1 ? 0.72 : 1) - soot)));
}

export const fine = recipe => (recipe.detail ?? craft.limits.highDetail) >= craft.limits.highDetail;
