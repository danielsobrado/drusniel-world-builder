/**
 * What the night runs, in order. Timed runs compare a switch off (A) with the game as it is (B) at one commit.
 * A row: id, item of the long-run queue, route, query of A, query of B, order, and options:
 *   gpu    frames timed on the graphics card at a time; none without it
 *   extra  more arguments of run-perf-qa.mjs
 *   keep   browser profiles kept: 'pair' for each two runs, 'arm' for each arm
 *   trade  a dearer graphics card is the price of the change, so it is no failure by itself
 *   proof  how proof.mjs sees that a script took the pictures `asked` for
 *   judge  how verdict.mjs reads the results, with its `limit` in milliseconds and the counters that must be above 0 on B
 */
const off = (...switches) => switches.map((name) => `${name}=0`).join('&');
const join = (...queries) => queries.filter(Boolean).join('&');

const town = (burg = 21) => `settlement-approach --burg ${burg} --warmup 10`;
const land = 'chunk-cross --warmup 8';
const ROUTES = { town: town(), forest: `${land} --pose core-rainforest`, coast: `${land} --pose coast` };
const reversal = 'lod-reversal --warmup 8';
const STORM = 'hour=12&weather=storm', EVENING = 'hour=20';
const PAIRS = 'ABBA', THREE = 'ABABAB', BOTH_WAYS = 'ABBABAAB';

const GPU_SWITCHES = [
  ['gpuDetailRows', 'forest', ['gpuDetailDispatches'], ['gpuDetailFallbacks']],
  ['gpuDetailRows', 'coast', ['gpuDetailDispatches'], ['gpuDetailFallbacks']],
  ['gpuTownRows', 'town', ['gpuStreetGroups', 'streetVisibleBlockers']],
  ['gpuStreetGrid', 'town', ['gpuStreetGridFaces']],
  ['gpuWallClip', 'town', ['gpuWallClipInputs']],
  ['gpuTrimGroups', 'town'],
  ['crowdDirtyRows', 'town'],
  ['gpuStoneGroups', 'hold', []],
  ['gpuMeadowOrigins', 'reversal', ['meadowGpuOriginRows']],
  ['gpuMeadowRanks', 'reversal', ['meadowGpuRankTransferBytes']],
  ['gpuForestPaint', 'forest', ['forestGpuPaintBytes']],
  ['gpuTerrainLayers', 'land', ['terrainArrayLayerWrites'], ['terrainArrayFallbacks']],
  ['gpuWaterBatches', 'storm', ['swashComputeSubmissions']],
];
const PLANTS = off('labGrass', 'groveTrees', 'townPlants', 'meadowFlowers');
const LOOKS = ['core-deciduous-off-12', 'edge-deciduous-grassland-off-12', 'core-rainforest-off-12', 'core-taiga-snow-12'];
const VIEW = off('groundRelief', 'softBackground', 'treeHiding');

/** @param {{ url: string, out: string, flicker: number }} place `flicker`: how many scenes its script knows @returns {object[]} */
export function nightPlan({ url, out, flicker }) {
  const jobs = [];
  const timed = (id, item, route, a, b, order, options = {}) => jobs.push({ id, item, route, a, b, order, judge: 'none', ...options });
  const script = (id, item, minutes, name, args, options = {}) => jobs.push({ id, item, minutes, args: [`scripts/${name}.mjs`, '--url', url, '--out', `${out}/${id}`, ...args], judge: 'none', ...options });
  const allOff = off(...new Set(GPU_SWITCHES.map(([name]) => name)));

  timed('warm-town', null, ROUTES.town, '', '', 'B');
  timed('warm-forest', null, ROUTES.forest, '', '', 'B');
  for (const [name, route] of Object.entries(ROUTES)) timed(`110-reads-${name}`, 110, route, '', 'auditTransfers=1', 'B', { judge: 'noReads' });
  timed('110-reads-control', 110, ROUTES.forest, '', 'auditTransfers=1', 'B', { gpu: 16, judge: 'readsSeen' });
  for (const [name, route] of Object.entries(ROUTES)) timed(`110-all-${name}`, 110, route, allOff, '', BOTH_WAYS, { judge: 'faster' });
  for (const [name, where, working = [], zero = []] of GPU_SWITCHES) {
    const route = { ...ROUTES, hold: town(88), reversal, land, storm: ROUTES.coast }[where], air = where === 'storm' ? STORM : '';
    timed(`110-${name}-${where}`, 110, route, join(off(name), air), air, PAIRS, { judge: 'notSlower', working, zero });
  }
  for (const [name, route] of Object.entries(ROUTES)) {
    timed(`110-gpu-${name}`, 110, route, allOff, '', PAIRS, { gpu: 16, judge: 'cost', trade: true });
    timed(`110-compute-${name}`, 110, route, `${allOff}&gpuComputeTimings=1`, 'gpuComputeTimings=1', 'AB', { gpu: 1 });
  }
  timed('100-street-culling', 100, ROUTES.town, off('streetCull'), '', PAIRS, { gpu: 16, judge: 'cost', gain: true, working: ['streetVisibleBlockers'] });

  timed('103-view-town', 103, ROUTES.town, VIEW, '', PAIRS, { gpu: 16, judge: 'cost', limit: 0.6 });
  timed('103-view-land', 103, land, VIEW, '', PAIRS, { gpu: 16, judge: 'cost', limit: 0.6 });
  timed('103-evening-air', 103, ROUTES.town, join(EVENING, off('streetAir')), EVENING, PAIRS, { gpu: 16, judge: 'cost', limit: 0.6 });
  timed('104-grass', 104, land, off('labGrass'), '', THREE, { gpu: 16, judge: 'cost', limit: 0.2 });
  timed('105-trees', 105, `${land} --pose core-deciduous`, off('groveTrees'), '', THREE, { gpu: 16, judge: 'cost' });
  timed('108-plants-town', 108, ROUTES.town, off('townPlants'), '', THREE, { gpu: 16, judge: 'cost', limit: 0.3 });
  timed('108-flowers-land', 108, land, off('meadowFlowers'), '', THREE, { gpu: 16, judge: 'cost', limit: 0.2 });
  timed('109-all-land', 109, land, join(PLANTS, VIEW), '', THREE, { gpu: 16, judge: 'cost', limit: 1.5 });
  timed('109-all-town', 109, ROUTES.town, join(PLANTS, VIEW), '', THREE, { gpu: 16, judge: 'cost', limit: 1.5 });
  timed('107-castles', 107, town(10), '', 'townCastles=library', PAIRS, { gpu: 16, judge: 'cost', notShipped: true });
  timed('92-second-visit', 92, ROUTES.town, '', '', 'ABAB', { keep: 'pair', judge: 'secondVisit' });
  timed('85-writes-coast', 85, ROUTES.coast, off('cacheWriteQueue'), '', PAIRS, { judge: 'writes' });
  timed('85-writes-town', 85, ROUTES.town, off('cacheWriteQueue'), '', PAIRS, { judge: 'writes' });
  timed('85-reload-coast', 85, ROUTES.coast, off('cacheWriteQueue'), '', 'ABAB', { keep: 'arm', judge: 'reload' });
  timed('91-people-evening', 91, ROUTES.town, join(EVENING, off('peopleCache')), EVENING, PAIRS, { extra: ['--revisit'], judge: 'notSlower' });

  for (const [burg, rooms] of [[11, 'tavern,house,shop,chapel'], [17, 'house']]) {
    script(`112-rooms-${burg}`, 112, 60, 'run-room-light-qa', ['--burg', `${burg}`, '--rooms', rooms, '--hours', '12,18.6,0', '--walk', '30', '--headed', '--arms', 'on=;off=interiorShadows=0'], { judge: 'rooms', proof: 'rooms', asked: rooms.split(',') });
  }
  if (flicker) {
    script('114-flicker-test', 114, 15, 'run-flicker-qa', ['--self-test'], { judge: 'works' });
    script('114-flicker', 114, 120, 'run-flicker-qa', ['--resume'], { judge: 'flicker', scenes: flicker });
  }
  for (const [arm, query] of [['without', PLANTS], ['with', '']]) {
    script(`104-pictures-${arm}`, '104, 105', 40, 'run-environment-look-qa', ['--url', `${url}?${query}`, '--no-gates', '--only', LOOKS.join()],
      { judge: 'pictures', proof: 'looks', asked: LOOKS });
  }
  script('102-people', 102, 30, 'run-people-qa', ['--races', 'giant,rakhnid', '--camp'], { judge: 'pictures', proof: 'people', asked: 3 });
  for (const part of ['groundRelief', 'softBackground', 'treeHiding']) {
    timed(`103-${part}-town`, 103, ROUTES.town, off(part), '', 'AB', { gpu: 16 });
    timed(`103-${part}-land`, 103, land, off(part), '', 'AB', { gpu: 16 });
  }
  timed('74-bird-crash', 74, 'chunk-cross --warmup 40 --pose core-rainforest --density dense-forest', '', 'qaEnvironmentLooks=1', 'B'.repeat(12), { gpu: 16, judge: 'birds' });
  if (flicker) script('114-flicker-rest', 114, 720, 'run-flicker-qa', ['--out', `${out}/114-flicker`, '--resume']);
  return process.env.NIGHT_RUN_FLICKER_LATER ? jobs.filter(({ id }) => !['114-flicker', '114-flicker-rest'].includes(id)) : jobs;
}

/** One short run of each kind, to learn in the evening whether the night will work. */
export function trialPlan(place) {
  const short = { order: 'B', judge: 'works' }, all = new Map(nightPlan(place).map((job) => [job.id, job]));
  const timed = ['110-reads-forest', '110-gpu-town', '110-gpuWaterBatches-storm', '103-evening-air', '91-people-evening', '85-writes-coast']
    .map((id) => ({ ...all.get(id), ...short, id: `trial-${id}` }));
  const script = (id, args, asked) => ({ ...all.get(id), asked, judge: 'works', minutes: 15, id: `trial-${id}`,
    args: [...all.get(id).args.slice(0, 3), '--out', `${place.out}/trial-${id}`, ...args] });
  return [...timed,
    script('112-rooms-11', ['--burg', '11', '--rooms', 'house', '--hours', '12', '--walk', '10', '--headed', '--arms', 'on='], ['house']),
    script('102-people', ['--races', 'giant', '--people', '1'], 1),
    ...(all.has('114-flicker') ? [{ ...script('114-flicker', ['--only', 'house-street.11']), proof: 'flicker' }] : []),
    script('104-pictures-with', ['--no-gates', '--only', LOOKS[0]], [LOOKS[0]])];
}
