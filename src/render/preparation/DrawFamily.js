import { PerfCounters } from '../../editor/performance/qa/PerfCounters.js';

/**
 * The semantic family of a draw: its name without slot or prototype indices
 * (`stylized-pine-near-3` → `stylized-pine-near`). Families are what the warm list
 * and the miss counters name; mesh UUIDs, positions and uniform values never are.
 */
export function drawFamily(object) {
  const name = typeof object?.name === 'string' ? object.name.replace(/([-_:.]\d+)+$/, '') : '';
  if (name) return name;
  const material = object?.material;
  return `unnamed#${material?.name || material?.type || 'none'}`;
}

/** A deferred draw's first population: `warm` if preparation finished before it was needed. */
export function recordDrawFirstUse(preparation, mesh) {
  if (!preparation?.settings?.enabled) return;
  PerfCounters.inc(`${DRAW_FIRST_USE_PREFIX}${drawFamily(mesh)}:${preparation.isMaterialReady(mesh, mesh.material) ? 'warm' : 'cold'}`);
}
export const DRAW_FIRST_USE_PREFIX = 'drawFirstUse:';
