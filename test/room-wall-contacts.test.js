import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { buildingDoor } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { addRoom, houseShell, HOUSE_SHELL } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { fitWindowShelves, shelfUnits } from '../src/editor/world/settlements/view/interior/RoomShelves.js';
import { panelContacts, shelfBlockers, wallShelves } from '../src/editor/world/settlements/view/interior/WallContacts.js';
import { roomShadow } from '../src/editor/world/settlements/view/interior/RoomShadow.js';
import { roomOcclusion } from '../src/editor/world/settlements/view/interior/RoomOcclusion.js';
import { SIDE_PANE } from '../src/editor/world/settlements/view/interior/WindowFrame.js';

const { bounce } = yaml.load(readFileSync('config/qa/interior-bounce.yaml', 'utf8'));
const shelf = { type: 'shelves', facing: 1, x: 0, z0: -2, z1: 2, solid: [0, 0.36, -2, 2, 1.7] };

test('shelf runs stay continuous across asymmetrical windows and never change the plan', () => {
  const before = structuredClone(shelf);
  for (const middle of [-3, -2.64, -2, -1.3, 0, 0.8, 1.8, 2.2, 2.64, 3]) {
    const pieces = fitWindowShelves([shelf], middle);
    if (pieces.length > 1) assert.equal(pieces.reduce((n, p) => n + p.units, 0), shelfUnits(shelf.z1 - shelf.z0));
    let z = shelf.z0;
    for (const p of pieces) {
      assert.equal(p.z0, z);
      assert.ok(p.z1 - z >= SIDE_PANE.halfWidth - 1e-6);
      if (p.z1 > middle - SIDE_PANE.halfWidth && z < middle + SIDE_PANE.halfWidth) assert.ok(p.solid[4] < SIDE_PANE.sill);
      z = p.z1;
    }
    assert.equal(z, shelf.z1);
  }
  assert.deepEqual(shelf, before);
});

test('shelf gaps admit light, duplicate parts do not stack and scanned boards follow the prop scale', () => {
  const local = wallShelves([shelf], null, 40);
  const parts = shelfBlockers([shelf], local, 40);
  const shadow = roomShadow(40, parts);
  const ray = y => shadow([-1, y, 0], [1, 0, 0], [1, y, 0]);
  assert.equal(ray(40.60), true);
  assert.equal(ray(40.84), false);
  const shade = pieces => roomOcclusion({ x0: 0, x1: 4, back: -3, inner: 3 }, 40, 43, pieces)([0, 40.61, 0], [1, 0, 0]);
  assert.equal(shade(parts), shade([...parts, ...parts]));
  const props = new Map([['bookshelf-01', { size: [1, 2, 1], shelves: [1] }]]);
  const low = fitWindowShelves([shelf], 0)[1];
  assert.deepEqual(wallShelves([low], { props }, 40)[0].levels, [40 + low.height / 2]);
});

test('plaster samples preserve UV endpoints and follow frame seats and shelf heights', () => {
  const spec = { rail: 0.1, plate: 0.2, post: 0.1 };
  const wall = panelContacts(bounce.contact.wall, wallShelves([shelf], null, 0), [1, 0, 0], [-3, 0, 3], 0.5, 2.5, spec);
  const grid = wall.grid(0, 3);
  for (const samples of [grid.rows, grid.columns]) {
    assert.equal(samples[0], 0);
    assert.equal(samples.at(-1), 1);
    assert.ok(samples.every((v, i) => !i || samples[i - 1] < v));
  }
  for (const point of [[0, 1.12, 1], [0, 1.4, 0.05], [0, 2.3, 1]]) assert.ok(wall.shade(point) < 1);
  assert.equal(wall.shade([0, 1.4, 1]), 1);
});

test('a partition blocks projected light beyond diffuse range in either orientation, with or without tracing', () => {
  for (const axis of [0, 2]) for (const closed of [true, false]) for (const traced of [true, false]) {
    const building = { kind: 'house', variant: 0, door: buildingDoor('granite-slate', 'house', 0), x: 0, z: 0, yaw: axis, pad: 10 };
    const shell = houseShell(building);
    const x = (shell.x0 + shell.x1) / 2, z = (shell.back + shell.inner) / 2;
    const at = [x, 1, z], target = [x, building.pad + HOUSE_SHELL.floorOffset + 1, z];
    at[axis] -= 1;
    target[axis] += 1;
    const b = new InteriorBuilder(traced ? { bounce } : {});
    addRoom(b, building, shell, null, {
      windows: true, pieces: [], lights: [{ sky: true, opening: 1, at, radius: 0.1, strength: 1 }],
      partition(builder, y, top) {
        const half = closed ? 0 : 0.4;
        for (const [a, c] of [[-1, -half], [half, 1]]) {
          const bounds = axis ? [x + a, x + c, z - 0.02, z + 0.02] : [x - 0.02, x + 0.02, z + a, z + c];
          builder.use('wood').box(...bounds, y, top, [1, 1, 1]);
        }
      },
    });
    assert.equal(b.lightAt(target, [0, 1, 0])[4], 0);
    assert.equal(b.windowMask, closed ? 0 : 1);
  }
});
