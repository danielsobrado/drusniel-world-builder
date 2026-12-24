import assert from 'node:assert/strict';
import test from 'node:test';
import { hasPlasterWalls } from '../src/editor/workshop/ProceduralWorkshopMaterials.js';
import { PLASTER_PALETTES } from '../src/editor/workshop/WorkshopPalettes.js';
import { dressedHouseRecipe, LOG_BEDDING_FINISH } from '../src/editor/world/settlements/view/SettlementWallFinish.js';
import { boxFacades, facadeBeam } from '../src/editor/workshop/village/HouseFacade.js';
import { layLogWall } from '../src/editor/workshop/village/HouseLogWall.js';

const spread = (attribute, get) => {
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < attribute.count; i += 1) { const v = attribute[get](i); low = Math.min(low, v); high = Math.max(high, v); }
  return high - low;
};

test('a log town has no rendered wall, so the joints of its stone base are mortar', () => {
  assert.equal(hasPlasterWalls({ archetype: 'house' }), true);
  assert.equal(hasPlasterWalls({ archetype: 'house', walls: 'logs' }), false);
  assert.equal(dressedHouseRecipe({ archetype: 'house', walls: 'logs', finish: 'ochre' }, null).finish, LOG_BEDDING_FINISH);
  assert.equal(dressedHouseRecipe({ archetype: 'house', finish: 'ochre' }, null).finish, 'ochre');
  assert.ok(PLASTER_PALETTES[LOG_BEDDING_FINISH]);
});

test('the grain runs along a log as along every other beam', () => {
  const facade = boxFacades({ x0: -3, x1: 3, y0: 0, y1: 3, z0: -2, z1: 2, thickness: 0.2 }).front;
  const added = [];
  layLogWall({ recipe: {}, random: () => 0.5, add: (_, geometry) => added.push(geometry) }, facade, { thickness: 0.2 });
  const along = geometry => spread(geometry.getAttribute('uv'), 'getY') / spread(geometry.getAttribute('uv'), 'getX');
  const beam = along(facadeBeam(facade, [0, 1, 0], [6, 1, 0], 0.3, { proud: 0.3 }));
  const logs = added.slice(1);
  assert.ok(logs.length > 3);
  for (const log of logs) assert.equal(along(log) > 1, beam > 1, `log ${along(log).toFixed(2)}, beam ${beam.toFixed(2)}`);
});
