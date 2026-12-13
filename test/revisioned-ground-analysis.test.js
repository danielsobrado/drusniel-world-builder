import assert from 'node:assert/strict';
import test from 'node:test';
import { RevisionedGroundAnalysis } from '../src/editor/weather/ground/RevisionedGroundAnalysis.js';

function fixture() {
  const original = {}, mrt = {};
  let target = original, currentMrt = mrt;
  const events = [];
  const output = { dispose: () => events.push('target disposed') };
  const quad = {
    material: { dispose: () => events.push('material disposed') },
    render() { assert.equal(target, output); assert.equal(currentMrt, null); events.push('draw'); },
  };
  const renderer = {
    getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    getMRT: () => currentMrt, setMRT: value => { currentMrt = value; },
  };
  return { analysis: new RevisionedGroundAnalysis(output, quad), quad, renderer, original, mrt, events };
}

test('only a new ground publication refreshes analysis and restores renderer state', () => {
  const { analysis, renderer, original, mrt, events } = fixture();
  assert.equal(analysis.ensure(renderer, 1), true);
  assert.equal(analysis.ensure(renderer, 1), false);
  assert.equal(analysis.ensure(renderer, 2), true);
  assert.deepEqual(events, ['draw', 'draw']);
  assert.equal(renderer.getRenderTarget(), original);
  assert.equal(renderer.getMRT(), mrt);
});

test('failed draw invalidates analysis and restores target before retry', () => {
  const { analysis, quad, renderer, original, mrt } = fixture();
  analysis.ensure(renderer, 1);
  const draw = quad.render;
  quad.render = () => { throw Error('draw failed'); };
  assert.throws(() => analysis.ensure(renderer, 2), /draw failed/);
  assert.equal(analysis.revision, null);
  assert.equal(renderer.getRenderTarget(), original);
  assert.equal(renderer.getMRT(), mrt);
  quad.render = draw;
  assert.equal(analysis.ensure(renderer, 2), true);
});

test('invalid revisions do not draw and disposal is idempotent', () => {
  const { analysis, renderer, events } = fixture();
  for (const revision of [0, -1, NaN, 1.5]) assert.throws(() => analysis.ensure(renderer, revision), RangeError);
  analysis.dispose();
  analysis.dispose();
  assert.throws(() => analysis.ensure(renderer, 1), /disposed/);
  assert.deepEqual(events, ['material disposed', 'target disposed']);
});

test('a cached revision cannot be reused after a renderer or device replacement', () => {
  for (const change of ['renderer', 'backend', 'device', 'lost']) {
    const { analysis, renderer, events } = fixture();
    renderer.backend = { device: {} };
    analysis.ensure(renderer, 1);
    let next = renderer;
    if (change === 'renderer') next = { ...renderer };
    if (change === 'backend') renderer.backend = { device: renderer.backend.device };
    if (change === 'device') renderer.backend.device = {};
    if (change === 'lost') renderer._isDeviceLost = true;
    assert.throws(() => analysis.ensure(next, 1), /unavailable or changed/);
    assert.equal(analysis.revision, null);
    assert.deepEqual(events, ['draw']);
  }
});

test('an uninitialized renderer cannot publish an analysis', () => {
  const { analysis, renderer, events } = fixture();
  renderer.hasInitialized = () => false;
  assert.throws(() => analysis.ensure(renderer, 1), /unavailable or changed/);
  assert.equal(analysis.revision, null);
  assert.deepEqual(events, []);
  renderer.hasInitialized = () => true;
  assert.equal(analysis.ensure(renderer, 1), true);
});
