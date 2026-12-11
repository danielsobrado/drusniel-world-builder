import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleWorkshopProceduralSurface } from '../src/editor/workshop/ProceduralWorkshopSynthTextures.js';

// Head-joint centres along u in the middle of the course at v: runs where relief drops into the joint.
function headJoints(kind, v) {
  const joints = [];
  let start = -1;
  for (let i = 0; i <= 600; i += 1) {
    const inJoint = i < 600 && sampleWorkshopProceduralSurface(kind, i / 600, v)[3] < 0.2;
    if (inJoint && start < 0) start = i;
    if (!inJoint && start >= 0) { joints.push((start + i - 1) / 1200); start = -1; }
  }
  return joints;
}

test('limestone head joints stay staggered across the tile seam', () => {
  const top = headJoints('chiseledLimestone', 4.5 / 5);
  const bottom = headJoints('chiseledLimestone', 0.5 / 5);
  assert.ok(top.length && bottom.length);
  const gap = Math.min(...top.flatMap((a) => bottom.map((b) => Math.abs(a - b))));
  assert.ok(gap > 0.06, `joints ${gap.toFixed(3)} apart line up across the seam`);
});
