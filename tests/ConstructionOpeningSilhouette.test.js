import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import {
  createCubicBezierPathFromStroke,
  sampleCubicBezierPath,
} from '../src/editor/construction/curve/CubicBezierPath.js';
import { planConstruction } from '../src/editor/construction/planning/ConstructionPlanner.js';
import { createCurveArcTable } from '../src/editor/construction/masonry/CurveArcTable.js';
import { constructionStyle } from '../src/editor/construction/masonry/ConstructionStyleCatalog.js';
import { coarsePlacementsForModule } from '../src/editor/construction/render/ConstructionCoarsePlacements.js';
import {
  buildWallGeometry,
} from '../src/editor/construction/render/ConstructionShell.js';
import { selectConstructionLod } from '../src/editor/construction/render/ConstructionLod.js';
import {
  uncoveredFaceShare,
  wallOpenings,
} from '../scripts/lib/constructionFaceCoverage.mjs';
import { ORIGIN, doorwayRecord, solidInMasonry, openSpanFor, openTopFor } from './helpers/constructionEditIdentity.js';

test('near, coarse and shell agree about the opening silhouette', () => {
  const record = doorwayRecord();
  const planned = planConstruction(record, { maxModuleLength: 8 });
  const near = planned.modules.flatMap((module) => module.placements ?? []);
  const coarse = planned.modules.flatMap((module) => coarsePlacementsForModule({
    record,
    module,
    totalLength: planned.totalLength,
  }));
  assert.ok(near.length > 0 && coarse.length > 0, 'both LODs must emit masonry');

  const arcTable = createCurveArcTable(sampleCubicBezierPath(record.path));
  const s = arcTable.toArc(record.features[0].segmentId, record.features[0].arcFraction);

  // Shell LOD: the carved ribbon the view shows at distance.
  const geometry = buildWallGeometry(record, { getCanonicalHeight: () => 0 }, ORIGIN);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  mesh.updateMatrixWorld(true);
  const shellSolid = (arc, y) => {
    const frame = arcTable.frameAt(arc);
    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(frame.x - frame.normalX * 6, y, frame.z - frame.normalZ * 6),
      new THREE.Vector3(frame.normalX, 0, frame.normalZ),
    );
    return raycaster.intersectObject(mesh, false).length > 0;
  };

  try {
    const y = 0.6; // well inside the doorway, below the crown
    const nearSpan = openSpanFor((arc, yy) => !solidInMasonry(near, arc, yy), s, y);
    const coarseSpan = openSpanFor((arc, yy) => !solidInMasonry(coarse, arc, yy), s, y);
    const shellSpan = openSpanFor((arc, yy) => !shellSolid(arc, yy), s, y);
    assert.ok(nearSpan && coarseSpan && shellSpan, 'every LOD must show a passage');
    assert.ok(nearSpan[1] - nearSpan[0] > 2.0, `the near void is too narrow: ${nearSpan}`);

    // Near and coarse are the same contour packed two ways.
    assert.ok(Math.abs(nearSpan[0] - coarseSpan[0]) < 0.02, `near/coarse left edge ${nearSpan[0]} vs ${coarseSpan[0]}`);
    assert.ok(Math.abs(nearSpan[1] - coarseSpan[1]) < 0.02, `near/coarse right edge ${nearSpan[1]} vs ${coarseSpan[1]}`);
    // The shell follows the same authored contour within its trapezoid bands.
    assert.ok(Math.abs(nearSpan[0] - shellSpan[0]) < 0.06, `near/shell left edge ${nearSpan[0]} vs ${shellSpan[0]}`);
    assert.ok(Math.abs(nearSpan[1] - shellSpan[1]) < 0.06, `near/shell right edge ${nearSpan[1]} vs ${shellSpan[1]}`);
    assert.ok(Math.abs((nearSpan[0] + nearSpan[1]) / 2 - (shellSpan[0] + shellSpan[1]) / 2) < 0.02, 'the shell void is off the near void centre');

    // Same crown: the passage must not open higher at one band than another.
    const crownNear = openTopFor((arc, yy) => !solidInMasonry(near, arc, yy), s);
    const crownCoarse = openTopFor((arc, yy) => !solidInMasonry(coarse, arc, yy), s);
    const crownShell = openTopFor((arc, yy) => !shellSolid(arc, yy), s);
    assert.ok(crownNear && crownCoarse && crownShell, 'every LOD must show an open crown');
    assert.ok(Math.abs(crownNear - crownCoarse) < 0.02, `crown near/coarse ${crownNear} vs ${crownCoarse}`);
    assert.ok(Math.abs(crownNear - crownShell) < 0.05, `crown near/shell ${crownNear} vs ${crownShell}`);

    // Outside the opening, and above the crown, every band is solid wall.
    for (const arc of [s - 3, s + 3]) {
      assert.ok(solidInMasonry(near, arc, 1), `near has a hole at ${arc}`);
      assert.ok(solidInMasonry(coarse, arc, 1), `coarse has a hole at ${arc}`);
      assert.ok(shellSolid(arc, 1), `shell has a hole at ${arc}`);
    }
    for (const solid of [(arc, yy) => solidInMasonry(near, arc, yy), (arc, yy) => solidInMasonry(coarse, arc, yy), shellSolid]) {
      assert.ok(solid(s, 3.0), 'material above the crown must survive in every band');
    }

    // The coarse face-coverage gate (phase 10): reducing to coarse must not
    // uncover more of the wall face outside the opening than near does.
    const style = constructionStyle(record.style.key);
    const face = {
      length: planned.totalLength,
      bodyTop: record.top.base - style.coping.height,
      openings: wallOpenings(record),
    };
    const extra = uncoveredFaceShare(coarse, face) - uncoveredFaceShare(near, face);
    assert.ok(extra < 0.003, `coarse uncovers ${(extra * 100).toFixed(2)}% more than near`);

    // Near, coarse and shell are all reachable band selections: a distance
    // transition picks between these three plans, no more.
    assert.equal(selectConstructionLod({ pixels: 400 }), 'near');
    assert.equal(selectConstructionLod({ pixels: 60 }), 'coarse');
    assert.equal(selectConstructionLod({ pixels: 5 }), 'shell');
  } finally {
    mesh.material.dispose();
    geometry.dispose();
  }
});

// ---------------------------------------------------------------------------
// 4. Save/load and undo round-trip
// ---------------------------------------------------------------------------

