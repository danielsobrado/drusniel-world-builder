import assert from 'node:assert/strict';
import test from 'node:test';
import { shadeBreakdownTable } from '../scripts/lib/shade-breakdown.mjs';

const arm = (name, means) => ({ name, poses: [{ id: 'stand', floor: Object.fromEntries(Object.entries(means).map(([m, mean]) => [m, { mean }])) }] });

test('shade breakdown compares arms at the same pose, mode by mode', () => {
  const rows = shadeBreakdownTable([arm('B', { D00: 40, D16: 20 }), arm('A', { D00: 50, D16: 10 })], ['D00', 'D16']);
  assert.deepEqual(rows[0], ['pose', 'mode', 'B', 'A', 'A/B']);
  assert.deepEqual(rows[1], ['stand', 'D00', '40.0', '50.0', '1.250']);
  assert.deepEqual(rows[2], ['stand', 'D16', '20.0', '10.0', '0.500']);
});

test('a pose or mode missing from an arm shows as a gap, not a number', () => {
  const rows = shadeBreakdownTable([arm('B', { D00: 40 }), { name: 'A', poses: [] }], ['D00']);
  assert.deepEqual(rows[1], ['stand', 'D00', '40.0', '—', '—']);
});
