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

test('workshop-only generators repeat exactly over one UV tile', () => {
  for (const kind of ['weatheredAshlar', 'mossyFortress', 'chiseledLimestone', 'slateShingle']) {
    for (let i = 0; i < 64; i += 1) {
      const u = (i * 0.618034) % 1, v = (i * 0.414214) % 1;
      const here = sampleWorkshopProceduralSurface(kind, u, v);
      for (const there of [sampleWorkshopProceduralSurface(kind, u + 1, v), sampleWorkshopProceduralSurface(kind, u, v + 1)]) {
        here.forEach((value, channel) => assert.ok(Math.abs(value - there[channel]) < 1e-9, `${kind} channel ${channel}`));
      }
    }
  }
});
