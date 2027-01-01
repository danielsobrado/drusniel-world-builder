import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Group } from 'three/webgpu';
import yaml from 'js-yaml';
import { readProps } from './lib/interior-review/baseline.mjs';
import { reviewWorld } from './lib/interior-review/world.mjs';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { ApproachPredictor } from '../src/editor/world/settlements/approachPrediction.js';
import { SettlementSite } from '../src/editor/world/settlements/view/SettlementSite.js';
import { SETTLEMENT_VIEW } from '../src/editor/world/settlements/view/SettlementView.js';
import { settlementDoorwayJob, settlementInteriorJob } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { interiorCellJob } from '../src/editor/world/settlements/view/interior/InteriorCellBake.js';
import { interiorCells } from '../src/editor/world/settlements/view/interior/InteriorCells.js';
import { NEUTRAL_MOOD } from '../src/editor/world/settlements/view/interior/RoomMood.js';
import { InteriorCellStreamer } from '../src/editor/world/settlements/view/interior/InteriorCellStreamer.js';

const load = name => yaml.load(readFileSync('config/qa/' + name + '.yaml', 'utf8'));
const settings = load('interior-cells');
const check = load('interior-cells-check');
/** `--bounce` streams the rooms with their traced bounce instead of proving them equal to the standard bake. */
const bounce = process.argv.includes('--bounce') ? load('interior-bounce').bounce : null;
const lighting = buildings => bounce && { bounce, moods: buildings.map(() => NEUTRAL_MOOD) };
const draw = { range: SETTLEMENT_VIEW.interiorRange, hysteresis: SETTLEMENT_VIEW.interiorHysteresis };
const props = await readProps();
const { plan, town } = reviewWorld();
const { size } = settings.cells;

const bytes = groups => groups.flatMap(Object.values).reduce((sum, a) => sum + (ArrayBuffer.isView(a) ? a.byteLength : 0), 0);
const quantile = (values, q) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * q)];
const mb = value => Number((value / 1e6).toFixed(1));
function timed(work, repeat = 3) {
  let best = Infinity, result;
  for (let i = 0; i < repeat; i++) {
    const start = performance.now();
    result = work();
    best = Math.min(best, performance.now() - start);
  }
  return [result, best];
}

function triangleDigests(groups) {
  const out = [];
  for (const group of groups) {
    const count = group.positions.length / 3;
    const fields = Object.entries(group).filter(([name, value]) => ArrayBuffer.isView(value) && name !== 'indices')
      .map(([, value]) => [new Uint8Array(value.buffer, value.byteOffset, value.byteLength), value.byteLength / count]);
    for (let i = 0; i < group.indices.length; i += 3) {
      const hash = createHash('md5').update(group.materialKey);
      for (let k = 0; k < 3; k++) for (const [value, stride] of fields) {
        hash.update(value.subarray(group.indices[i + k] * stride, (group.indices[i + k] + 1) * stride));
      }
      out.push(hash.digest('base64'));
    }
  }
  return out.sort();
}

const [whole, wholeMs] = timed(() => drainJob(settlementInteriorJob(plan, props)));
const [doorways, doorwayMs] = timed(() => drainJob(settlementDoorwayJob(plan)));
const cells = interiorCells(plan.buildings, size);
const baked = new Map(cells.map(({ key, buildings }) => {
  const [result, ms] = timed(() => drainJob(interiorCellJob(buildings, props, size, lighting(buildings))), bounce ? 1 : 3);
  return [key, { result, ms }];
}));
const rooms = [...baked.values()].flatMap(({ result }) => result.groups);
if (!bounce) assert.deepEqual(triangleDigests([...doorways, ...rooms]), triangleDigests(whole));
const times = [...baked.values()].map(({ ms }) => ms);
console.log(bounce ? 'Triangles' : 'Identical triangles', whole.reduce((n, g) => n + g.indices.length / 3, 0));
console.log('Whole town', { ms: Math.round(wholeMs), MB: mb(bytes(whole)), batches: whole.length });
console.log('Up front with cells', { ms: Math.round(doorwayMs), MB: mb(bytes(doorways)), batches: doorways.length });
console.log('Cells', { count: cells.length, rooms: cells.reduce((n, c) => n + c.buildings.length, 0),
  medianMs: Math.round(quantile(times, 0.5)), maxMs: Math.round(quantile(times, 1)),
  maxMB: mb(Math.max(...[...baked.values()].map(({ result }) => bytes(result.groups)))) });

/** The production streamer and publication without a GPU. Results arrive after the measured worker time. */
function session(slowdown) {
  const queue = [];
  let now = 0, free = 0;
  const streamer = new InteriorCellStreamer(settings, () => ({
    postMessage({ token, buildings }) {
      const cell = cells.find(({ buildings: own }) => own[0].x === buildings[0].x && own[0].z === buildings[0].z);
      const { result, ms } = baked.get(cell.key);
      free = Math.max(free, now) + ms * slowdown;
      queue.push({ due: free, worker: this, data: { token, ms, baked: { ...result, groups: result.groups.map(g => ({ ...g })) } } });
    },
    terminate() {},
  }));
  const site = Object.assign(Object.create(SettlementSite.prototype), {
    id: town.burgId, centre: town.centre, plan, paving: new Group(), props, surfaces: {}, pavingArrays: [], interiorArrays: doorways,
    cellStreamer: streamer, getDrawPreparation: () => null, releaseSurfaces() {},
  });
  streamer.attach(site);
  site.installPaving();
  const predictor = new ApproachPredictor();
  const view = { terrainView: {}, sites: new Map([[site.id, site]]), predictor };
  return {
    site, streamer,
    step(x, z, dt) {
      now += dt * 1000;
      const focus = { x: town.centre.x + x, z: town.centre.z + z };
      predictor.update(focus, now);
      while (queue[0]?.due <= now) {
        const { worker, data } = queue.shift();
        worker.onmessage({ data });
      }
      streamer.update(view, focus, now, draw, () => false);
      site.cullInteriors(focus, draw.range, draw.hysteresis);
      return { needed: streamer.needed, bytes: streamer.residentBytes, draws: site.interiorMeshes.filter(m => m.visible).length };
    },
    settle(x, z) { for (let i = 0; i < 600 && (i < 2 || streamer.pending); i++) this.step(x, z, check.step); },
  };
}

const bounds = cells.reduce((b, c) => [Math.min(b[0], c.minX), Math.max(b[1], c.maxX), Math.min(b[2], c.minZ), Math.max(b[3], c.maxZ)],
  [Infinity, -Infinity, Infinity, -Infinity]);
const middle = [(bounds[0] + bounds[1]) / 2, (bounds[2] + bounds[3]) / 2];
const out = settings.cells.leave + draw.range;
const routes = {
  'west to east': [[bounds[0] - out, middle[1]], [bounds[1] + out, middle[1]]],
  'north to south': [[middle[0], bounds[2] - out], [middle[0], bounds[3] + out]],
  'corner to corner and back': [[bounds[0] - out, bounds[2] - out], [bounds[1], bounds[3]], [bounds[0] - out, bounds[2] - out]],
};
const { sprint, horse } = yaml.load(readFileSync('config/world-scale.yaml', 'utf8')).movement;
for (const speed of [sprint, horse.gallop]) for (const slowdown of check.workerSlowdown) for (const [name, points] of Object.entries(routes)) {
  const run = session(slowdown);
  const samples = [];
  run.settle(...points[0]);
  for (let leg = 1; leg < points.length; leg++) {
    const [[ax, az], [bx, bz]] = [points[leg - 1], points[leg]];
    const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / (speed * check.step));
    for (let i = 1; i <= steps; i++) samples.push(run.step(ax + (bx - ax) * i / steps, az + (bz - az) * i / steps, check.step));
  }
  const late = samples.filter(s => s.needed > 0).length * check.step;
  console.log(`Run ${name} at ${speed} m/s, worker ×${slowdown}`, { seconds: Math.round(samples.length * check.step),
    lateSeconds: Number(late.toFixed(1)), medianMB: mb(quantile(samples.map(s => s.bytes), 0.5)), peakMB: mb(quantile(samples.map(s => s.bytes), 1)) });
  run.site.dispose();
  assert.equal(run.streamer.residentBytes, 0);
}

const standing = [];
const centres = cells.flatMap(c => c.buildings);
for (let x = bounds[0]; x <= bounds[1]; x += check.grid) for (let z = bounds[2]; z <= bounds[3]; z += check.grid) {
  if (!centres.some(b => Math.hypot(b.x - x, -b.z - z) < check.gridReach)) continue;
  const run = session(1);
  run.settle(x, z);
  standing.push(run.step(x, z, check.step));
  run.site.dispose();
}
console.log('Standing in town', { positions: standing.length,
  medianMB: mb(quantile(standing.map(s => s.bytes), 0.5)), peakMB: mb(quantile(standing.map(s => s.bytes), 1)),
  medianDraws: quantile(standing.map(s => s.draws), 0.5), peakDraws: quantile(standing.map(s => s.draws), 1) });
const wholeDraws = (() => {
  const site = Object.assign(Object.create(SettlementSite.prototype), { id: town.burgId, centre: town.centre, plan, paving: new Group(),
    props, surfaces: {}, pavingArrays: [], interiorArrays: whole, getDrawPreparation: () => null, releaseSurfaces() {} });
  site.installPaving();
  const draws = [];
  for (let x = bounds[0]; x <= bounds[1]; x += check.grid) for (let z = bounds[2]; z <= bounds[3]; z += check.grid) {
    if (!centres.some(b => Math.hypot(b.x - x, -b.z - z) < check.gridReach)) continue;
    for (const mesh of site.interiorMeshes) mesh.visible = false;
    site.cullInteriors({ x: town.centre.x + x, z: town.centre.z + z }, draw.range, draw.hysteresis);
    draws.push(site.interiorMeshes.filter(m => m.visible).length);
  }
  site.dispose();
  return draws;
})();
console.log('Whole-town room draws from the same positions', { median: quantile(wholeDraws, 0.5), peak: quantile(wholeDraws, 1) });
