import test from 'node:test';
import assert from 'node:assert/strict';
import { gateProfileFor, planGateApproaches } from '../src/editor/world/settlements/SettlementGateApproach.js';

test('a gate with no street beyond it still plans its approach road', () => {
  // No main street reaches past the gate, so the road is the gate plus one 54 m leg at an
  // angle whose float length lands just under 54: the last station used to come back null.
  let seed = 1;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const yaw of [0.3, 1.1, 2.7, 4.2, 5.9]) {
    const gate = { kind: 'gatehouse', x: 40 * Math.sin(yaw), z: 40 * Math.cos(yaw), yaw };
    const plan = planGateApproaches({
      streets: [{ kind: 'main', points: [[0, 0], [10 * Math.sin(yaw), 10 * Math.cos(yaw)]], width: 5 }],
      defences: [gate],
      occupancy: { isBuildable: () => true, isFree: () => true, fits: () => true, claim: () => true, occupied: () => false },
      gateProfile: gateProfileFor({}),
      random,
    });
    assert.ok(plan.approaches.length >= 1, `yaw ${yaw}`);
    for (const point of plan.approaches[0].points) assert.ok(point.every(Number.isFinite), `yaw ${yaw}`);
  }
});
