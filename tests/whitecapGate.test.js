import test from 'node:test';
import assert from 'node:assert/strict';
import { whitecapGate, WHITECAP_BREAKUP } from '../src/editor/water/SeaSurfMath.js';

test('whitecaps sit on the dominant crest line, never in its trough', () => {
  assert.ok(whitecapGate(Math.PI / 2, 1) > 0.99);
  assert.equal(whitecapGate(-Math.PI / 2, 1), 0);
  // The band is wide enough to run along the crest, narrow enough to leave the faces clear.
  assert.equal(whitecapGate(Math.asin(WHITECAP_BREAKUP.crestStart) - 0.01, 1), 0);
});

test('the scatter field decides which crests break', () => {
  assert.equal(whitecapGate(Math.PI / 2, WHITECAP_BREAKUP.scatterStart), 0);
  const mid = whitecapGate(Math.PI / 2, (WHITECAP_BREAKUP.scatterStart + WHITECAP_BREAKUP.scatterEnd) / 2);
  assert.ok(mid > 0.3 && mid < 0.7, `partial cap ${mid}`);
});

test('the scatter tile divides the 512-cell lattice wrap, so chunks stay seamless', () => {
  assert.equal(512 % WHITECAP_BREAKUP.scatterCells, 0);
});
