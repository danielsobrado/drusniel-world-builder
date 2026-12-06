import assert from 'node:assert/strict';
import test from 'node:test';
import { findBridgeSpans } from '../src/editor/world/TrailBridges.js';

const of = (values) => Float64Array.from(values);

test('a ravine deeper than the fill limit is spanned bank to bank by a straight deck', () => {
  // A level road at 10 m over a 20 m deep ravine at samples 3..5; fill limit 4.
  const ground = of([10, 10, 10, -10, -10, -10, 10, 10]);
  const ideal = of([10, 10, 10, 10, 10, 10, 10, 10]);
  const clamped = of([10, 10, 10, -6, -6, -6, 10, 10]);
  const { deck, spans } = findBridgeSpans({ ideal, clamped, ground, fillLimit: 4, maxRise: 1 });
  assert.deepEqual(spans, [[2, 6]]);
  assert.deepEqual([...deck.slice(2, 7)], [10, 10, 10, 10, 10]);
  assert.ok(Number.isNaN(deck[1]) && Number.isNaN(deck[7]));
});

test('banks too far apart in height for the grade are walked out until the deck holds it', () => {
  const ground = of([0, 0, 1, -20, 9, 10, 10]);
  const ideal = of([0, 1, 2, 3, 4, 5, 6]);
  // The clamp cut the far bank down to 5 and filled the ravine only to -16.
  const clamped = of([0, 1, 2, -16, 5, 5, 6]);
  const { deck, spans } = findBridgeSpans({ ideal, clamped, ground, fillLimit: 4, maxRise: 1 });
  const [[a, b]] = spans;
  for (let k = a + 1; k <= b; k += 1) assert.ok(Math.abs(deck[k] - deck[k - 1]) <= 1 + 1e-9);
  assert.ok(a <= 2 && b >= 4);
});

test('ground within the fill limit makes no bridge', () => {
  const ground = of([0, 0, -3, 0]);
  const flat = of([0, 0, 0, 0]);
  const { deck, spans } = findBridgeSpans({ ideal: flat, clamped: flat, ground, fillLimit: 4, maxRise: 1 });
  assert.deepEqual(spans, []);
  assert.ok(deck.every(Number.isNaN));
});
