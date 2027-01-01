import assert from 'node:assert/strict';
import test from 'node:test';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { SETTLEMENT_BUILDINGS, buildingDoor, buildingRecipe } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { houseShell, roomLevels, settlementInteriorJob } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { houses } from '../src/labs/houses.js';
import { coplanarFaces } from './helpers/coplanarFaces.js';

/** Metres round a doorway that belong to it, and what may stand in a doorway's depth. */
const BESIDE = 0.3, BEFORE = 0.6;

/** A house as the towns draw it, beside its doorway and room: an unturned house at the origin, where the mesh stands back to front. */
function house(style, kind, variant) {
  const door = buildingDoor(style.key, kind, variant), building = { kind, variant, door, x: 0, z: 0, yaw: 0, pad: 0, grammar: {} };
  const shell = houseShell(building);
  if (!shell) return null;
  const mesh = houses.generate(houses.normalize(buildingRecipe(style, kind, variant)), { levels: ['near'] })[0].parts.map(({ slot, index, attributes }) => ({
    name: `house ${slot}`, indices: index, positions: attributes.position.array.map((value, at) => (at % 3 === 1 ? value : -value)),
  }));
  const drawn = drainJob(settlementInteriorJob({ buildings: [building] })).filter(({ materialKey }) => materialKey !== 'exterior')
    .map(({ materialKey: name, positions, indices, colors, windowFrame }) => ({ name, positions, indices, colors: windowFrame ? null : colors }));
  return { shell, mesh, drawn, levels: roomLevels(building) };
}

const report = (overlaps) => overlaps.slice(0, 5).map(({ names, at, area }) => `${names} at ${at} (${(area * 1e4).toFixed(0)} cm²)`).join('; ');

for (const style of SETTLEMENT_STYLES.slice(0, 2)) {
  test(`a ${style.key} house and the doorway drawn on it share no plane`, () => {
    for (const [kind, entries] of Object.entries(SETTLEMENT_BUILDINGS)) entries.forEach(({ archetype }, variant) => {
      const built = archetype === 'house' && house(style, kind, variant);
      if (!built) return;
      const { shell, mesh, drawn, levels } = built;
      const inDoorway = ({ points, normal }) => {
        const [x, y, z] = [0, 1, 2].map((axis) => (points[0][axis] + points[1][axis] + points[2][axis]) / 3);
        // Plan z runs out of the front; the wall behind the frame hides what looks back into it.
        return x > shell.doorLeft - BESIDE && x < shell.doorRight + BESIDE && -z > shell.inner && -z < shell.front + BEFORE
          && y > levels.floor + 0.03 && y < levels.doorTop && (Math.abs(normal[0]) > 0.9 || normal[1] > 0.9 || normal[2] < -0.9);
      };
      const overlaps = coplanarFaces([...mesh, ...drawn.filter(({ name }) => name.startsWith('exterior'))], { keep: inDoorway })
        .filter(({ names }) => names.includes('exterior'));
      assert.equal(overlaps.length, 0, `${kind} ${variant}: ${report(overlaps)}`);
    });
  });
}

test('a door leaf and a hearth are laid in planes of their own', () => {
  const { shell, drawn, levels } = house(SETTLEMENT_STYLES[0], 'house', 0);
  // The frame's back lies against the wall.
  const street = coplanarFaces(drawn.filter(({ name }) => name.startsWith('exterior')), { keep: ({ normal }) => normal[2] < 0.9 });
  assert.equal(street.length, 0, report(street));
  // Inside, pieces meet unseen against the walls and on the floor: count what stands clear of both.
  const clear = ({ points }) => points.every(([x, y, z]) => x > shell.x0 + 0.05 && x < shell.x1 - 0.05 && -z > shell.back + 0.05
    && -z < shell.inner - 0.05 && y > levels.floor + 0.01 && y < levels.top - 0.3);
  const room = coplanarFaces(drawn.filter(({ name }) => ['stone', 'plain', 'ember'].includes(name)), { keep: clear });
  assert.equal(room.length, 0, report(room));
});

test('the check finds faces that do share a plane', () => {
  const slab = (name, size, y) => ({ name, positions: new Float32Array([0, y, 0, 0, y, size, size, y, 0]), indices: null, colors: null });
  assert.equal(coplanarFaces([slab('a', 1, 0), slab('b', 0.5, 0.0002)]).length, 1);
  assert.equal(coplanarFaces([slab('a', 1, 0), slab('b', 0.5, 0.004)]).length, 0);
});
