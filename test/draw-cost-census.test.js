import assert from 'node:assert/strict';
import test from 'node:test';
import { DrawCostCensus } from '../src/editor/performance/qa/DrawCostCensus.js';
import { DRAW_STAGES } from '../src/editor/performance/qa/drawCensusConstants.js';
import { RendererCreationDiagnostics } from '../src/render/RendererCreationDiagnostics.js';
import { parseQaParams } from '../src/editor/performance/qa/parseQaParams.js';
import { frameTotals, groupDraws, mergeSavings, MERGES, ownerSavings, slowestFrames } from '../scripts/lib/draw-census.mjs';

const texture = (id) => ({ isSampledTexture: true, texture: { id } });
const material = (name, rest = {}) => ({ name, uuid: name, version: 0, transparent: false, ...rest });

/** A renderer whose every stage takes one millisecond, and whose draws may render a scene of their own. */
function fixture() {
  let time = 0;
  const clock = () => time, step = () => { time += 1; };
  const renderer = {
    _objects: { get: (draw) => { step(); return draw; } },
    _nodes: { needsRefresh: step, updateBefore: (draw) => { step(); draw.before?.(); }, updateForRender: step },
    _geometries: { updateForRender: step }, _bindings: { updateForRender: step, updateSharedForRender: step },
    _pipelines: { updateForRender: step }, backend: { draw: step },
    _renderScene(draws) { time += 100; for (const draw of draws) this._renderObjectDirect(draw); },
    _renderObjectDirect(draw) {
      this._objects.get(draw);
      this._nodes.needsRefresh(draw);
      this._nodes.updateBefore(draw);
      this._geometries.updateForRender(draw);
      this._nodes.updateForRender(draw);
      this._bindings.updateForRender(draw);
      this._pipelines.updateForRender(draw);
      this.backend.draw(draw);
      time += 2;
    },
  };
  const wrap = (target, name, operation) => {
    const original = target[name];
    target[name] = function () { return operation.call(this, original, arguments); };
  };
  const state = { pass: 'output' }, census = new DrawCostCensus({ clock, passName: () => state.pass });
  census.attach(renderer, wrap);
  return { renderer, census, state };
}

const draw = (name, of, { textures = [1], pipeline = 'p', geometry = { id: name }, ...rest } = {}) => ({
  object: { name }, material: of, pipeline: typeof pipeline === 'string' ? (pipelines[pipeline] ??= {}) : pipeline, geometry,
  getBindings: () => [{ bindings: textures.map(texture) }], getIndirect: () => null, ...rest });
const pipelines = {};

test('draws are counted by kind, their first use apart, and only while recording', () => {
  const { renderer, census } = fixture(), stone = material('stone');
  const draws = [draw('wall-1', stone), draw('wall-2', stone)];
  renderer._renderScene([draws[0]]);
  census.start();
  renderer._renderScene(draws);
  census.endFrame();
  renderer._renderScene(draws);
  census.endFrame();
  const { frames, kinds } = census.report();
  assert.equal(frames, 2);
  assert.equal(kinds.length, 1, 'indices do not make a kind');
  const [wall] = kinds;
  assert.deepEqual([wall.family, wall.material, wall.pass], ['wall', 'stone', 'output']);
  assert.deepEqual([wall.draws, wall.firstDraws, wall.geometries], [4, 1, 2]);
  assert.deepEqual([wall.ms, wall.firstMs], [30, 10]);
  assert.deepEqual(wall.frames, [[0, 2, 10, 10], [1, 2, 20, 0]]);
  assert.equal(wall.stages.encode, 3);
  renderer._renderScene(draws);
  assert.equal(census.report().kinds[0].draws, 4, 'nothing is added after the report');
});

test('a scene rendered while a draw is prepared is not the draw\'s own time', () => {
  const { renderer, census, state } = fixture(), inner = draw('inner', material('inner'));
  const outer = draw('outer', material('outer'), { before: () => {
    state.pass = 'shadow';
    try { renderer._renderScene([inner]); } finally { state.pass = 'output'; }
  } });
  renderer._renderScene([outer]);
  census.start();
  renderer._renderScene([outer]);
  census.endFrame();
  const kinds = census.report().kinds;
  assert.deepEqual(kinds.map(kind => [kind.pass, kind.family, kind.ms]).sort(), [['output', 'outer', 10], ['shadow', 'inner', 10]]);
  assert.equal(kinds.find(kind => kind.family === 'outer').stages.nodesBefore, 1);
});

test('several indirect offsets are several commands of one draw', () => {
  const { renderer, census } = fixture();
  census.start();
  renderer._renderScene([draw('town', material('town'), { getIndirect: () => ({}), getIndirectOffset: () => [0, 20, 40] })]);
  census.endFrame();
  const [town] = census.report().kinds;
  assert.deepEqual([town.draws, town.commands], [1, 3]);
});

test('the census is off unless the address asks for it', () => {
  assert.equal(parseQaParams('?qa=move').drawCensus, false);
  assert.equal(parseQaParams('?qa=move&drawCensus=1').drawCensus, true);
  const renderer = { isRenderer: true, backend: {} };
  const trace = { enabled: false, clock: () => 0 };
  assert.equal(new RendererCreationDiagnostics(renderer, trace).drawCensus, undefined);
});

const kind = (family, frames, rest = {}) => ({ pass: 'output', family, material: family, materialId: family, pipeline: 1, textures: '1',
  transparent: false, commands: 0, draws: frames.reduce((sum, row) => sum + row[1], 0), ms: frames.reduce((sum, row) => sum + row[2], 0),
  firstMs: frames.reduce((sum, row) => sum + row[3], 0), stages: Object.fromEntries(DRAW_STAGES.map(([stage]) => [stage, 0])), frames, ...rest });

test('a merge leaves one draw a frame, and never touches blended draws', () => {
  const census = { frames: 2, kinds: [
    kind('a', [[0, 3, 3, 0], [1, 1, 1, 0]]), kind('b', [[0, 1, 1, 0]], { materialId: 'b' }),
    kind('glass', [[0, 9, 9, 0]], { transparent: true }), kind('alone', [[0, 1, 5, 0]], { pipeline: 2 })] };
  assert.deepEqual(frameTotals(census).draws, [14, 1]);
  const byMaterial = mergeSavings(census, MERGES.sameMaterial);
  assert.equal(byMaterial.length, 1);
  assert.deepEqual([byMaterial[0].removedDraws, byMaterial[0].atMost], [1, 1]);
  const perObject = { frames: 1, kinds: [kind('ground', [[0, 1, 1, 0]]), kind('ground', [[0, 1, 1, 0]], { textures: '2' })] };
  assert.deepEqual(mergeSavings(perObject, MERGES.sameMaterial), [], 'one material may still bind textures of each object');
  assert.equal(mergeSavings(perObject, MERGES.sameProgram)[0].removedDraws, 1);
  const byTextures = mergeSavings(census, MERGES.sameTextures);
  assert.deepEqual([byTextures[0].removedDraws, byTextures[0].atMost], [1.5, 1.5]);
});

test('the command each geometry still needs is kept from the likely saving', () => {
  const census = { frames: 1, kinds: [kind('a', [[0, 4, 4, 0]], { stages: { encode: 1 } })] };
  const [group] = mergeSavings(census, MERGES.sameProgram);
  assert.deepEqual([group.atMost, group.likely], [3, 2.25]);
});

test('the slowest frames name what was worse than usual', () => {
  const census = { frames: 4, kinds: [kind('steady', [0, 1, 2, 3].map(frame => [frame, 1, 5, 0])), kind('new', [[2, 1, 0, 20]])] };
  const { frames, groups } = slowestFrames(census, 0.25, row => row.family);
  assert.equal(frames, 1);
  assert.deepEqual([groups[0].key, groups[0].excess, groups[1].excess], ['new', 20, 0]);
  assert.equal(groupDraws(census, row => row.family)[0].key, 'steady');
});

test('an owner adds up what its materials would save', () => {
  const census = { frames: 1, kinds: [kind('front-wood', [[0, 2, 2, 0]]), kind('front-iron', [[0, 4, 4, 0]]), kind('sky', [[0, 1, 9, 0]])] };
  const [fronts, sky] = ownerSavings(census, { Fronts: ['front'] });
  assert.deepEqual([fronts.key, fronts.draws, fronts.removedDraws, fronts.atMost], ['Fronts', 6, 4, 4]);
  assert.deepEqual([sky.key, sky.atMost], ['sky', 0]);
});
