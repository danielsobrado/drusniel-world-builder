import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldMapPointer } from '../src/editor/map/WorldMapPointer.js';

class Surface extends EventTarget {
  captured = new Set();
  setPointerCapture(id) { this.captured.add(id); }
  releasePointerCapture(id) { this.captured.delete(id); }
  hasPointerCapture(id) { return this.captured.has(id); }

  send(type, clientX = 0, clientY = 0, extra = {}) {
    const event = new Event(type, { cancelable: true });
    this.dispatchEvent(Object.assign(event, { pointerId: 1, clientX, clientY, ...extra }));
    return event;
  }
}

function setUp({ canPress = () => true } = {}) {
  const calls = [];
  const surface = new Surface();
  const listening = new AbortController();
  const pointer = new WorldMapPointer({
    surfaces: [surface],
    signal: listening.signal,
    canPress,
    onZoom: (event, factor) => calls.push(['zoom', factor > 1 ? 'in' : 'out']),
    onDrag: (deltaX, deltaY) => calls.push(['drag', deltaX, deltaY]),
    onClick: () => calls.push(['click']),
    onHover: () => calls.push(['hover']),
    onHoverEnd: () => calls.push(['hover end']),
  });
  return { calls, listening, pointer, surface };
}

test('a press that barely moves is a click', () => {
  const { calls, surface } = setUp();
  surface.send('pointerdown', 10, 10);
  surface.send('pointermove', 12, 11);
  surface.send('pointerup', 12, 11);
  assert.deepEqual(calls, [['click']]);
  assert.equal(surface.captured.size, 0);
});

test('a press that travels drags the map and is not a click', () => {
  const { calls, surface } = setUp();
  surface.send('pointerdown', 10, 10);
  surface.send('pointermove', 30, 10);
  surface.send('pointermove', 35, 12);
  surface.send('pointerup', 35, 12);
  assert.deepEqual(calls, [['hover end'], ['drag', 20, 0], ['drag', 5, 2]]);
});

test('a press the browser cancels is not a click', () => {
  const { calls, surface } = setUp();
  surface.send('pointerdown', 10, 10);
  surface.send('pointercancel', 10, 10);
  surface.send('pointerup', 10, 10);
  assert.deepEqual(calls, []);
});

test('after a press is cancelled, moving hovers instead of dragging', () => {
  const { calls, pointer, surface } = setUp();
  surface.send('pointerdown', 10, 10);
  pointer.cancel();
  surface.send('pointermove', 90, 90);
  assert.deepEqual(calls, [['hover']]);
});

test('nothing is pressed while there is no map', () => {
  const { calls, surface } = setUp({ canPress: () => false });
  surface.send('pointerdown', 10, 10);
  surface.send('pointerup', 10, 10);
  assert.deepEqual(calls, []);
});

test('the wheel zooms in place of scrolling the page', () => {
  const { calls, surface } = setUp();
  assert.equal(surface.send('wheel', 0, 0, { deltaY: -100 }).defaultPrevented, true);
  surface.send('wheel', 0, 0, { deltaY: 100 });
  assert.deepEqual(calls, [['zoom', 'in'], ['zoom', 'out']]);
});

test('it stops listening with its signal', () => {
  const { calls, listening, surface } = setUp();
  listening.abort();
  surface.send('pointermove', 1, 1);
  surface.send('pointerleave');
  assert.deepEqual(calls, []);
});
