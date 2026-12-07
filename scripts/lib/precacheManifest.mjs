import { PIPELINE_MISS_PREFIX } from '../../src/editor/performance/qa/renderSpikeReport.js';
import { DRAW_FIRST_USE_PREFIX } from '../../src/render/preparation/DrawFamily.js';

/**
 * Families worth warming after boot, from perf QA counter sets: deferred pools that
 * were first used cold, and draws a visible frame compiled because preparation never
 * saw them. Ranked by how often that happened; bounded, deterministic.
 */
export function selectWarmFamilies(counterSets, { minUses = 2, max = 64 } = {}) {
  const uses = new Map();
  const add = (family, value) => uses.set(family, (uses.get(family) ?? 0) + value);
  for (const counters of counterSets) {
    for (const [name, value] of Object.entries(counters ?? {})) {
      if (!(value > 0)) continue;
      if (name.startsWith(DRAW_FIRST_USE_PREFIX) && name.endsWith(':cold')) {
        add(name.slice(DRAW_FIRST_USE_PREFIX.length, -':cold'.length), value);
      } else if (name.startsWith(PIPELINE_MISS_PREFIX) && name.endsWith(':unrequested')) {
        const parts = name.slice(PIPELINE_MISS_PREFIX.length).split(':');
        add(parts[parts.length - 2], value);
      }
    }
  }
  return [...uses].filter(([, count]) => count >= minUses)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max)
    .map(([family, count]) => ({ family, uses: count }));
}

/** Replaces the single-line `warmFamilies:` list, keeping the rest of the YAML and its comments. */
export function writeWarmFamilies(yaml, families) {
  const pattern = /^(\s*warmFamilies:\s*)\[[^\]\n]*\]/m;
  if (!pattern.test(yaml)) throw new Error('config has no single-line warmFamilies list');
  return yaml.replace(pattern, `$1[${families.map(family => JSON.stringify(family)).join(', ')}]`);
}
