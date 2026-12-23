import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { QA_CHUNK_METRES } from '../src/editor/performance/qa/lodReversalRoute.js';
import { QA_MOVEMENT_SPEEDS } from '../src/editor/performance/qa/qaMovementSpeeds.js';
import { createMovementPlan, parseQaParams } from '../src/editor/performance/qa/parseQaParams.js';

test('LOD reversal repeats approach and retreat in one measurement', () => {
  const plan = createMovementPlan(parseQaParams('?qa=lod-reversal&settle=1&duration=20'));
  assert.equal(plan.phases[0].settle, true);
  assert.deepEqual(plan.phases.slice(1).map(phase => phase.keys[0]), ['KeyW', 'KeyS', 'KeyW', 'KeyS']);
  assert.equal(plan.phases.slice(1).reduce((total, phase) => total + phase.durationSeconds, 0), 20);
});

test('LOD revisit returns to canonical origin independent of rebasing', () => {
  const plan = createMovementPlan(parseQaParams('?qa=lod-revisit&originThreshold=6000'));
  assert.equal(plan.phases[2].canonicalOffset.x, 12000);
  assert.deepEqual(plan.phases[3].canonicalOffset, { x: 0, z: 0 });
});

test('every LOD reversal leg crosses a chunk border with metres to spare', () => {
  // On 2026-12-22 the route started on a border: two of four runs never crossed one and started no LOD pair.
  const config = yaml.load(readFileSync(new URL('../editor.config.yaml', import.meta.url), 'utf8'));
  assert.equal(QA_CHUNK_METRES, config.world.chunkSize * config.map.tileSize);
  const chunkAt = z => Math.floor(-z / QA_CHUNK_METRES);
  for (const query of ['', '&duration=20', '&speed=walk']) {
    const plan = createMovementPlan(parseQaParams(`?qa=lod-reversal${query}`));
    const speed = QA_MOVEMENT_SPEEDS.walkSpeed * (plan.running ? QA_MOVEMENT_SPEEDS.runMultiplier : 1);
    // Key presses end on a frame, so each turn drifts; the recorded runs ended up to 2.4 m off.
    for (const drift of [-3, 0, 3]) {
      let z = plan.spawn.z + drift;
      for (const phase of plan.phases.filter(phase => phase.record)) {
        const from = chunkAt(z);
        z += (phase.keys[0] === 'KeyW' ? -1 : 1) * speed * phase.durationSeconds;
        assert.notEqual(chunkAt(z), from, `${query || 'default'} ${phase.id} with ${drift} m drift`);
      }
    }
  }
});

test('an explicit start still overrides the LOD reversal start', () => {
  assert.deepEqual({ ...parseQaParams('?qa=lod-reversal&x=5&z=7').spawn }, { x: 5, z: 7 });
  assert.equal(parseQaParams('?qa=lod-revisit').spawn.z, 0);
});
