import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { buildingDoor } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { addRoom, HOUSE_SHELL, houseShell } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { RoomBakeCache } from '../src/editor/world/settlements/view/interior/RoomBakeCache.js';
import { RoomBounce, validateBounce } from '../src/editor/world/settlements/view/interior/RoomBounce.js';
import { roomMood, moodLights, NEUTRAL_MOOD } from '../src/editor/world/settlements/view/interior/RoomMood.js';
import { RoomSurfaces } from '../src/editor/world/settlements/view/interior/RoomSurfaces.js';

const { bounce } = yaml.load(readFileSync('config/qa/interior-bounce.yaml', 'utf8'));
const building = { kind: 'tavern', x: 20, z: 12, yaw: 0.4, pad: 40, variant: 0, door: buildingDoor('granite-slate', 'tavern', 0) };
const up = [0, 1, 0];

test('daylight, hearth and candle bounce can be isolated without changing direct illumination', () => {
  const sources = [{ hearth: true, color: [1, 0, 0] }, { color: [0, 1, 0] }, { sky: true }];
  const table = { default: NEUTRAL_MOOD, realms: { cool: { hearthBounce: 0, daylightBounce: 2 } }, kinds: { shop: { candleBounce: 0.5 } } };
  const lights = moodLights(sources, roomMood(table, 'cool', 'shop'));
  const b = new InteriorBuilder();
  b.enter(building, lights.map(l => ({ ...l, strength: 1, radius: 2, at: [0, 1, 0] })));
  const direct = [...b.lightAt([0, 0, 0], up)];
  assert.ok(direct[0] > 0 && direct[0] === direct[1] && direct[1] === direct[3]);
  assert.deepEqual(b.lightAt([0, 0, 0], up, true), [0, direct[1] / 2, 0, direct[3] * 2, 0, 0]);
});

test('a closed divider stops a nearby emitter and separates floor samples, an open door admits light', () => {
  const shell = houseShell(building);
  const x = (shell.x0 + shell.x1) / 2, z = (shell.back + shell.inner) / 2;
  const floor = building.pad + HOUSE_SHELL.floorOffset;
  const sample = closed => {
    const b = new InteriorBuilder({ bounce });
    addRoom(b, building, shell, null, {
      pieces: [], windows: true, lights: [
        { at: [x - 1, 1, z], strength: 2, radius: 2, color: [1, 1, 1] },
        { at: [x - 1, 1, z], strength: 2, radius: 2, sky: true, opening: 1 },
      ],
      partition(builder, y, top) {
        const panel = (a, end) => builder.use('wood').box(x - 0.01, x + 0.01, a, end, y - 0.05, top, [1, 1, 1]);
        panel(shell.back, z - 0.6);
        panel(z + 0.6, shell.inner);
        if (closed) panel(z - 0.6, z + 0.6);
      },
    });
    const target = [x + 0.04, floor, z];
    b.bounce.patches.clear();
    const left = b.bounce.at([x - 0.04, floor, z], up);
    const right = b.bounce.at(target, up);
    if (closed) assert.notEqual(left, right);
    const direct = b.lightAt(target, up);
    assert.equal(b.windowMask, closed ? 0 : 1);
    assert.equal(direct[4], direct[0]);
    return [direct[0], right[0]];
  };
  const open = sample(false), closed = sample(true);
  assert.ok(open[0] > 0 && open[1] > 0);
  assert.equal(closed[0], 0);
  assert.ok(closed[1] < open[1] * 0.05, JSON.stringify({ open, closed }));
});

test('close geometry shades the receiver while distant surfaces leave it alone', () => {
  const surfaces = new RoomSurfaces(bounce.reflectance);
  surfaces.enter(building);
  surfaces.use('wood').slab(-0.2, 0.2, -0.2, 0.2, 0.035, false, [1, 1, 1]);
  const room = new RoomBounce(surfaces, () => [0, 0, 0, 0, 0, 0], bounce);
  room.at([0, 0, 0], up);
  const near = room.visibility;
  assert.ok(near < 1 && near >= 1 - bounce.contact.strength);
  room.at([1, 0, 0], up);
  assert.equal(room.visibility, 1);
  room.at([0, 0, 0], up);
  assert.equal(room.visibility, near);
  assert.throws(() => validateBounce({ ...bounce, contact: { strength: 2, reach: 1 } }));
  assert.throws(() => validateBounce({ ...bounce, cacheBytes: -1 }));
});

test('worker cache owns its buffers, invalidates settings and prop changes and evicts the least recent bake', () => {
  const cache = new RoomBakeCache();
  const data = { building, lighting: { bounce: { cacheBytes: 10000 } }, refine: true, lightOnly: true };
  const generate = () => ({ groups: [], channels: [{ fire: new Float32Array(900).fill(0.5) }] });
  const first = cache.bake(data, generate);
  structuredClone(first, { transfer: [first.channels[0].fire.buffer] });
  const warm = cache.bake({ ...data, token: 7 }, generate);
  assert.ok(warm.cacheHit);
  assert.deepEqual(warm.channels, generate().channels);
  warm.channels[0].fire.fill(0);
  const edited = { ...data, building: { ...building, yaw: 0.5 } };
  assert.ok(!cache.bake(edited, generate).cacheHit);
  assert.deepEqual(cache.bake(data, generate).channels, generate().channels);
  assert.ok(!cache.bake({ ...data, lighting: { ...data.lighting, moods: [NEUTRAL_MOOD] } }, generate).cacheHit);
  assert.ok(cache.bake(data, generate).cacheHit);
  assert.ok(!cache.bake(edited, generate).cacheHit);
  assert.ok(cache.bytes <= 10000);
  assert.ok(!cache.bake({ ...data, props: null }, generate).cacheHit);
  cache.bake({ ...data, lighting: { bounce: { cacheBytes: 1 } } }, generate);
  assert.equal(cache.bytes, 0);
});
