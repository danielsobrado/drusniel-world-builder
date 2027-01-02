/** After the night: the failed comparisons again with twice the runs, then the extra switches. Same rows as plan.mjs. */
import { nightPlan as night } from './plan.mjs';
export { trialPlan } from './plan.mjs';

const MORE = 'ABBABAAB', PAIRS = 'ABBA';
const again = ['103-view-land', '110-gpuTerrainLayers-land', '110-crowdDirtyRows-town', '110-gpuMeadowRanks-reversal'];

export function nightPlan(place) {
  const all = new Map(night(place).map((job) => [job.id, job]));
  const town = all.get('110-all-town').route, land = all.get('103-view-land').route;
  const extra = (id, route, a, b) => ({ id, item: 'extra', route, a, b, order: PAIRS, gpu: 16, judge: 'cost', notShipped: true });
  const repeat = (ids) => ids.map((id) => ({ ...all.get(id), id: `again-${id}`, order: MORE }));
  const forest = all.get('74-bird-crash').route.replace('--warmup 40', '--warmup 8'), V06 = 'vegetationResponse=V06';
  const ADMIT = 'shadowCascades=2&farShadowAdmission=1';
  return [
    ...repeat(again),
    { ...extra('v06-old-and-new', forest, V06, V06), order: MORE, changed: 'B' },
    { ...extra('v06-off-and-new', forest, 'vegetationResponse=off', V06), changed: 'AB' },
    extra('two-shadows-town', town, '', 'shadowCascades=2'),
    extra('two-shadows-land', land, '', 'shadowCascades=2'),
    extra('far-shadow-less-often-town', town, 'shadowCascades=2', ADMIT),
    extra('far-shadow-less-often-land', land, 'shadowCascades=2', ADMIT),
    extra('measured-admission-town', town, ADMIT, `${ADMIT}&measuredGpuAdmission=1`),
  ];
}
