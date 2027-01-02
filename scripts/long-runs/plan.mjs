/**
 * The timed runs that wait for a PC, in order. Each compares two addresses of one commit: A without the change, B with it.
 * A row: id, item of the long-run queue, route, query of A, query of B, order, and options:
 *   gpu      frames timed on the graphics card at a time; none without it
 *   judge    how verdict.mjs reads the results, with its `limit` in milliseconds
 *   working  counters that must be above 0 on B, or the run says nothing
 *   trade    a dearer graphics card is the price of the change, so it is no failure by itself
 */
const TOWN = (burg) => `settlement-approach --burg ${burg} --warmup 10`;
const LAND = (pose) => `chunk-cross --warmup 8 --pose ${pose}`;
const HATLEHAM = TOWN(21), COAST = LAND('coast'), FOREST = LAND('core-rainforest');
const STORM = 'hour=12&weather=storm', EIGHT = 'ABBABAAB', GPU_FRAMES = 16;
const GPU_SWITCHES = ['gpuDetailRows', 'gpuTownRows', 'gpuStreetGrid', 'gpuWallClip', 'gpuTrimGroups', 'crowdDirtyRows', 'gpuStoneGroups',
  'gpuMeadowOrigins', 'gpuMeadowRanks', 'gpuForestPaint', 'gpuTerrainLayers'];

const warm = (name, route) => ({ id: `warm-${name}`, item: null, route, a: '', b: '', order: 'B', judge: 'none' });
const people = (burg) => ({ id: `102-people-${burg}`, item: 102, route: TOWN(burg), a: '', b: '', order: 'BB', gpu: GPU_FRAMES, judge: 'holds60' });

export const RUNS = Object.freeze([
  warm('town', HATLEHAM), warm('coast', COAST), warm('forest', FOREST),
  { id: '116-water-storm', item: 116, route: COAST, a: `${STORM}&gpuWaterBatches=0`, b: `${STORM}&gpuWaterBatches=1`, order: EIGHT, judge: 'notSlower' },
  { id: '116-gpu-coast', item: 116, route: COAST, a: GPU_SWITCHES.map((name) => `${name}=0`).join('&'), b: '', order: EIGHT, gpu: GPU_FRAMES, judge: 'cost', trade: true },
  { id: '116-admission-reads', item: 116, route: HATLEHAM, a: '', b: 'measuredGpuAdmission=1&auditTransfers=1', order: 'B', judge: 'noReads' },
  { id: '116-admission-town', item: 116, route: HATLEHAM, a: 'measuredGpuAdmission=0', b: 'measuredGpuAdmission=1', order: EIGHT, gpu: GPU_FRAMES, judge: 'cost' },
  { id: '116-v06-forest', item: 116, route: FOREST, a: 'vegetationResponse=off', b: 'vegetationResponse=V06', order: EIGHT, gpu: GPU_FRAMES, judge: 'cost', limit: 0.5 },
  { id: '99-street-first', item: 99, route: HATLEHAM, a: 'streetTierFirst=0', b: 'streetTierFirst=1', order: EIGHT, gpu: GPU_FRAMES, judge: 'sooner' },
  people(293), people(364),
]);
