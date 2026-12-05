import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { BED_RECESS, buildWallCourses } from '../src/editor/workshop/ProceduralWorkshopMasonry.js';

const recipe = { seed: 7, detail: 1, archetype: 'house', width: 6, depth: 0.42, height: 3.2 };
const door = { centerX: 0.6, bottom: 0, width: 1.2, springHeight: 1.8, radius: 0.6, rectangular: false };
const boxOf = (geometry) => new THREE.Box3().setFromBufferAttribute(geometry.getAttribute('position'));

test('a house wall is bedded in mortar behind its stones, open at its door', () => {
  const bedding = [];
  const stones = buildWallCourses(recipe, { openings: [door], bedding });
  assert.ok(stones.length > 20 && bedding.length > 0);
  const beds = bedding.map(boxOf);

  // The bed fills the wall face but the doorway: probe a grid of points on the wall plane.
  for (let x = -2.9; x <= 2.9; x += 0.1) {
    for (let y = 0.05; y <= 3.15; y += 0.1) {
      const inDoor = Math.abs(x - door.centerX) < door.width / 2 - 0.05 && y < door.springHeight - 0.2;
      const bedded = beds.some((box) => x >= box.min.x && x <= box.max.x && y >= box.min.y && y <= box.max.y);
      if (inDoor) assert.ok(!bedded, `mortar plugs the door at ${x.toFixed(1)}, ${y.toFixed(1)}`);
      else if (Math.abs(x - door.centerX) > door.width / 2 + 0.25 || y > door.springHeight + door.radius + 0.4) {
        assert.ok(bedded, `a hole through the wall at ${x.toFixed(1)}, ${y.toFixed(1)}`);
      }
    }
  }
  // Recessed into the joints from both faces, so it never covers a stone face.
  for (const box of beds) {
    assert.ok(box.max.z <= recipe.depth / 2 - BED_RECESS + 0.005 && box.min.z >= -recipe.depth / 2 + BED_RECESS - 0.005);
  }
  // Without a bed asked for, the courses are unchanged.
  assert.equal(buildWallCourses(recipe, { openings: [door] }).length, stones.length);
});
