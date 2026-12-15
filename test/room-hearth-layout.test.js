import test from 'node:test';
import assert from 'node:assert/strict';
import { CHIMNEY_DEPTH, JOIST_DROP, MANTEL_TOP } from '../src/editor/world/settlements/view/interior/HearthLayout.js';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { planRoom } from '../src/editor/world/settlements/view/interior/RoomPlan.js';
import { drawPiece } from '../src/editor/world/settlements/view/interior/RoomFurnitureMesh.js';

const shell = { back: -3, inner: 3, x0: -4, x1: 4, doorLeft: -0.6, doorRight: 0.6 };
const floor = 14;

function ornament(kind, ceiling) {
  const { pieces } = planRoom({ kind, x: 0, z: 0 }, shell, ceiling);
  return pieces.find(piece => piece.type === 'trophy' || piece.type === 'shield');
}

function checkBounds(piece, ceiling, pack) {
  const builder = new InteriorBuilder();
  builder.enter({ x: 0, z: 0, yaw: 0 });
  drawPiece(builder, piece, floor, ceiling, pack);
  const groups = builder.arrays();
  assert.ok(groups.length);
  for (const { positions, materialKey } of groups) {
    if (pack) assert.equal(materialKey, 'props');
    for (let i = 0; i < positions.length; i += 3) {
      const height = positions[i + 1] - floor;
      assert.ok(height > MANTEL_TOP && height < ceiling - JOIST_DROP, JSON.stringify({ height, ceiling, piece, materialKey }));
      assert.ok(-positions[i + 2] > shell.back + CHIMNEY_DEPTH);
    }
  }
}

test('wall ornaments clear the actual projecting chimney courses, mantel and joist', () => {
  for (const kind of ['tavern', 'house']) {
    assert.equal(ornament(kind, 2), undefined);
    for (const ceiling of [2.2, 2.36, 2.52, 2.7, 3.4]) {
      const piece = ornament(kind, ceiling);
      assert.ok(piece.scale > 0 && piece.scale <= 1);
      checkBounds(piece, ceiling, null);
    }
  }
});

test('scanned wall art uses its back extent even with an asymmetric mesh origin', () => {
  const prop = {
    size: [0.6, 1, 0.2], minZ: -0.18,
    positions: [-0.3, 0, -0.18, 0.3, 0, -0.18, 0, 1, 0.02],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], indices: [0, 1, 2], uvs: [0, 0, 1, 0, 0.5, 1],
  };
  checkBounds(ornament('house', 2.36), 2.36, { props: new Map([['shield-kite-01', prop]]) });
});
