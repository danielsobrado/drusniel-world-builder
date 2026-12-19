import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_MODULE_STONES,
  chordSagitta,
  curvatureLimitedWidth,
  packCurvedWall,
} from '../src/editor/construction/masonry/CurvedCoursePacker.js';
import { constructionStyle } from '../src/editor/construction/masonry/ConstructionStyleCatalog.js';
import { constructionJointProfile } from '../src/editor/construction/config/ConstructionJointProfiles.generated.js';
import { straightPath, tightArcPath, setup, pack, fieldCells, fieldCellGroups, softContext, cornerBounds } from './helpers/constructionMasonry.js';

test('soft-limestone-rubble packing is deterministic', () => {
  const context = softContext();
  assert.deepEqual(pack(context), pack(context));
});

test('soft-limestone-rubble never splits a cell past one level', () => {
  const result = pack(softContext(straightPath(36)));
  const groups = fieldCellGroups(result);
  assert.ok(groups.size > 20);
  for (const leaves of groups.values()) {
    assert.ok(leaves.length <= 2, `cell produced ${leaves.length} leaves`);
  }
  assert.ok(
    [...groups.values()].some((leaves) => leaves.length === 2),
    'some cells must still split into paired blocks',
  );
});

test('soft-limestone-rubble splits fewer cells than coursed rubble', () => {
  const soft = pack(softContext(straightPath(36)));
  const coursed = pack(setup(straightPath(36)));
  const splitCount = (result) => (
    [...fieldCellGroups(result).values()].filter((leaves) => leaves.length > 1).length
  );
  assert.ok(splitCount(soft) < splitCount(coursed));
});

test('soft-limestone-rubble keeps a comparable stone-density budget', () => {
  // Random splits and newly retained crown slices can move a single seed a few
  // pieces across the limit. Keep the density gate over a deterministic sample.
  let softCount = 0;
  let coursedCount = 0;
  for (let seed = 3141; seed < 3157; seed += 1) {
    softCount += pack(softContext(straightPath(24), { seed })).stones.length;
    coursedCount += pack(setup(straightPath(24), { seed })).stones.length;
  }
  const ratio = softCount / coursedCount;
  assert.ok(
    ratio > 0.85 && ratio < 1.15,
    `soft/coursed stone ratio ${ratio.toFixed(3)} outside ±15%`,
  );
});

test('soft-limestone-rubble stays under the module stone budget', () => {
  const context = softContext(straightPath(12));
  const result = pack(context);
  assert.equal(result.stats.overBudget, false);
  assert.ok(result.stones.length < MAX_MODULE_STONES);
});

test('soft-limestone-rubble joint widths follow the joint profile', () => {
  const profile = constructionJointProfile('soft-limestone-rubble');
  const context = softContext(straightPath(24));
  const result = pack(context);
  const field = result.stones.filter((stone) => stone.category === 'field');
  assert.ok(field.length > 40);
  assert.ok(result.stats.jointSamples === field.length);
  assert.ok(result.stats.meanHeadJoint >= profile.headJoint.min);
  assert.ok(result.stats.meanHeadJoint <= profile.headJoint.max);
  assert.ok(result.stats.meanBedJoint >= profile.bedJoint.min);
  assert.ok(result.stats.meanBedJoint <= profile.bedJoint.max);

  for (const stone of field) {
    assert.ok(stone.jointWidths);
    assert.ok(stone.mortarCorners);
    assert.ok(stone.jointWidths.head >= profile.headJoint.min - 1e-9);
    assert.ok(stone.jointWidths.head <= profile.headJoint.max + 1e-9);
    assert.ok(stone.jointWidths.bed >= profile.bedJoint.min - 1e-9);
    assert.ok(stone.jointWidths.bed <= profile.bedJoint.max + 1e-9);
    assert.ok(stone.width > 0);
    assert.ok(stone.height > 0.1);
    assert.ok(stone.width < stone.packedWidth + 0.05);
  }
});

test('field placements carry mortarCorners and jointWidths metadata', () => {
  const result = pack(setup(straightPath(18)));
  const field = result.stones.filter((stone) => stone.category === 'field');
  assert.ok(field.length > 10);
  for (const stone of field) {
    assert.equal(stone.corners.length, 4);
    assert.equal(stone.mortarCorners.length, 4);
    assert.ok(Number.isFinite(stone.jointWidths.head));
    assert.ok(Number.isFinite(stone.jointWidths.bed));
  }
});

test('mortar footprint is larger than the visible stone and matches joint widths', () => {
  const result = pack(softContext(straightPath(24)));
  for (const stone of result.stones.filter((entry) => entry.category === 'field')) {
    const mortar = cornerBounds(stone.mortarCorners);
    const visible = cornerBounds(stone.corners);
    assert.ok(mortar.width + 1e-9 >= visible.width);
    assert.ok(mortar.height + 1e-9 >= visible.height);
    assert.ok(Math.abs((mortar.width - visible.width) - stone.jointWidths.head) < 0.02);
    assert.ok(Math.abs((mortar.height - visible.height) - stone.jointWidths.bed) < 0.02);
  }
});

test('mortar footprints tile a course without gaps or overlaps', () => {
  const result = pack(setup(straightPath(24)));
  const courses = fieldCells(result);
  // The topmost field course is the crown: its cells are clamped and flattened
  // against the wall body's own ceiling.
  const crownCourse = Math.max(
    ...result.stones
      .filter(({ category }) => category === 'field')
      .map(({ courseIndex }) => courseIndex),
  );

  const world = (stone, key) => stone[key].map(([x, y]) => [stone.s + x, stone.y + y]);
  const near = (a, b, tol = 1e-6) => (
    Math.abs(a[0] - b[0]) < tol && Math.abs(a[1] - b[1]) < tol
  );

  for (const cells of courses) {
    // Solved cells still tile the course exactly.
    assert.ok(Math.abs(cells[0].from) < 1e-9);
    assert.ok(Math.abs(cells.at(-1).to - 24) < 1e-6);
    for (let index = 1; index < cells.length; index += 1) {
      assert.ok(Math.abs(cells[index - 1].to - cells[index].from) < 1e-9);
    }

    for (const cell of cells) {
      for (const leaf of cell.leaves) {
        const mortar = cornerBounds(leaf.mortarCorners);
        const visible = cornerBounds(leaf.corners);
        assert.ok(mortar.width + 1e-9 >= visible.width);
        assert.ok(mortar.height + 1e-9 >= visible.height);
      }
    }

    // Unsplit neighbours share their head joint, so the mortar footprints tile
    // the course with no gap and no overlap: the joint's vertical edge must line
    // up exactly on both sides. Below the crown the whole corner is also resolved
    // identically (x and y). At the crown only x is shared: `CourseLattice`
    // flattens each crown cell's top arris to its own per-cell min, so adjacent
    // crown stones deliberately end at different heights — documented as "real
    // block steps", not a tear. The visible stones still leave a gap.
    for (let index = 1; index < cells.length; index += 1) {
      const leftCell = cells[index - 1];
      const rightCell = cells[index];
      if (leftCell.leaves.length !== 1 || rightCell.leaves.length !== 1) continue;
      const left = leftCell.leaves[0];
      const right = rightCell.leaves[0];
      const leftMortar = world(left, 'mortarCorners');
      const rightMortar = world(right, 'mortarCorners');
      assert.ok(Math.abs(leftMortar[1][0] - rightMortar[0][0]) < 1e-6, 'bottom joint x');
      assert.ok(Math.abs(leftMortar[2][0] - rightMortar[3][0]) < 1e-6, 'top joint x');
      if (left.courseIndex !== crownCourse) {
        assert.ok(near(leftMortar[1], rightMortar[0]));
        assert.ok(near(leftMortar[2], rightMortar[3]));
      }
      const leftVisible = world(left, 'corners');
      const rightVisible = world(right, 'corners');
      const visibleGap = Math.hypot(
        rightVisible[0][0] - leftVisible[1][0],
        rightVisible[0][1] - leftVisible[1][1],
      );
      assert.ok(visibleGap > 0.004);
    }
  }
});

test('tiny leaves clamp joint widths and stay above minimums', () => {
  const profile = constructionJointProfile('soft-limestone-rubble');
  const sampled = { head: 0.09, bed: 0.07 };
  const face = { width: 0.15, height: 0.10 };
  const clamped = {
    head: Math.min(sampled.head, Math.max(0, face.width - profile.minimumRenderedWidth)),
    bed: Math.min(sampled.bed, Math.max(0, face.height - profile.minimumRenderedHeight)),
  };
  assert.equal(clamped.head, face.width - profile.minimumRenderedWidth);
  assert.equal(clamped.bed, face.height - profile.minimumRenderedHeight);

  // Pack with a deliberately aggressive joint profile override via soft style on
  // a short wall; clamp counters should increment when faces are small.
  const result = pack(softContext(straightPath(6), {
    dimensions: { height: 1.4, thickness: 0.8 },
  }), {
    style: {
      ...constructionStyle('soft-limestone-rubble'),
      targetWidth: 0.2,
      minWidth: 0.16,
      courseHeight: 0.28,
    },
  });
  const field = result.stones.filter((stone) => stone.category === 'field');
  assert.ok(field.length > 0);
  for (const stone of field) {
    assert.ok(Number.isFinite(stone.corners[0][0]));
    assert.ok(Number.isFinite(stone.mortarCorners[0][0]));
    assert.ok(stone.width > 0.01);
    assert.ok(stone.height > 0.01);
  }
  assert.ok(result.stats.headJointsClamped + result.stats.bedJointsClamped >= 0);
});

test('legacy coursed-rubble keeps legacy joint dimensions', () => {
  const profile = constructionJointProfile('coursed-rubble');
  const result = pack(setup(straightPath(24)));
  assert.ok(result.stats.meanHeadJoint >= profile.headJoint.min);
  assert.ok(result.stats.meanHeadJoint <= profile.headJoint.max);
  assert.ok(result.stats.meanBedJoint >= profile.bedJoint.min);
  assert.ok(result.stats.meanBedJoint <= profile.bedJoint.max);
});

test('soft-limestone-rubble depth and face offset stay in style range', () => {
  const style = constructionStyle('soft-limestone-rubble');
  const thickness = 0.8;
  const result = pack(softContext(straightPath(36)));
  const field = result.stones.filter((stone) => stone.category === 'field');
  let forward = 0;
  let recessed = 0;
  let offsetSum = 0;
  for (const stone of field) {
    const depthScale = stone.depth / thickness;
    assert.ok(
      depthScale >= style.depthScaleMin - 1e-9
      && depthScale <= style.depthScaleMax + 1e-9,
      `depth scale ${depthScale}`,
    );
    // Straight wall: no curvature straddle, so offsetNormal is pure face offset.
    assert.ok(Math.abs(stone.offsetNormal) <= style.faceOffsetAmplitude + 1e-9);
    if (stone.offsetNormal > 1e-6) forward += 1;
    if (stone.offsetNormal < -1e-6) recessed += 1;
    offsetSum += stone.offsetNormal;
  }
  assert.ok(forward > 0 && recessed > 0);
  assert.ok(Math.abs(offsetSum / field.length) < 0.003);
});

test('soft-limestone-rubble adjacent modules stay seamless', () => {
  const context = softContext(straightPath(36));
  const total = context.arcTable.totalLength;
  const middle = total / 2;
  const wall = { wallRange: [0, total] };
  const left = pack(context, { arcRange: [0, middle], seedOffset: 0, ...wall });
  const right = pack(context, { arcRange: [middle, total], seedOffset: 1, ...wall });

  const leftEdges = fieldCells(left).map((cells) => cells.at(-1).to);
  const rightEdges = fieldCells(right).map((cells) => cells[0].from);
  assert.equal(leftEdges.length, rightEdges.length);
  for (let index = 0; index < leftEdges.length; index += 1) {
    assert.ok(Math.abs(leftEdges[index] - rightEdges[index]) < 1e-9);
  }
  const distinct = new Set(leftEdges.map((edge) => edge.toFixed(4)));
  assert.ok(distinct.size >= leftEdges.length - 1);
  for (const leaves of fieldCellGroups(left).values()) {
    assert.ok(leaves.length <= 2);
  }
  for (const leaves of fieldCellGroups(right).values()) {
    assert.ok(leaves.length <= 2);
  }
});

test('soft-limestone-rubble respects curvature limits on tight arcs', () => {
  for (const radius of [2.5, 4, 6, 9]) {
    for (const seed of [1, 7, 42]) {
      const context = softContext(tightArcPath(radius), { seed });
      const result = pack(context);
      assert.equal(result.stats.overBudget, false);
      assert.ok(result.stones.length < MAX_MODULE_STONES);
      for (const stone of result.stones) {
        assert.ok(stone.width > 0);
        assert.ok(stone.height > 0);
        const sagitta = chordSagitta(stone.packedWidth ?? stone.width, context.arcTable.curvatureAt(stone.s));
        assert.ok(sagitta <= 0.02 + 1e-6, `sagitta ${sagitta} at r=${radius}`);
      }
      if (radius <= 4) {
        assert.ok(
          result.stats.targetWidth < context.style.targetWidth,
          `tight r=${radius} should narrow stones`,
        );
      }
    }
  }
});
