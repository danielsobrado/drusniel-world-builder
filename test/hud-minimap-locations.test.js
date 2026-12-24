import assert from 'node:assert/strict';
import test from 'node:test';
import { HudMinimap } from '../src/editor/player/hud/HudMinimap.js';
import { HUD_PHASE } from '../src/editor/player/hud/hudState.js';

test('the map is put away inside an instanced location, which no map shows', () => {
  let mapped = true, docked = 0;
  const map = Object.assign(Object.create(HudMinimap.prototype), {
    enabled: true, home: {}, element: { hidden: true }, isMapped: () => mapped, getFocusPoint: () => null, updateHeading() { docked += 1; },
  });
  map.render(HUD_PHASE.walking);
  assert.equal(map.element.hidden, false);
  mapped = false;
  map.update(0, 0);
  assert.deepEqual([map.element.hidden, docked], [true, 0]);
  map.render(HUD_PHASE.walking);
  assert.equal(map.element.hidden, true);
  mapped = true;
  map.update(0, 0);
  assert.deepEqual([map.element.hidden, docked], [false, 1]);
});
