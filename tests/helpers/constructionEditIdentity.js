/**
 * Cross-cutting invariants that span the individual wall-builder fixes:
 *
 *  - identity and geometry are preserved through a sequence of edits, and only
 *    the edit's own neighbourhood may move (phase 11: "A local edit preserves
 *    unaffected cell identities, colors and decoration keys");
 *  - equal `contentHash` means byte-identical generated geometry (the cache-key
 *    contract `ConstructionView` relies on);
 *  - near, coarse and shell agree about the opening silhouette, so a distance
 *    transition can neither open nor close a passage (phase 10 "coarse
 *    face-coverage gate" and the phase 11 note that every LOD transition
 *    preserves the opening masks);
 *  - save/load and edit/undo reconstruct the same authored state and the same
 *    deterministic plan, and a save never carries generated masonry.
 */

import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { normalizeConstructionRecord } from '../../src/editor/construction/ConstructionSchema.js';
import {
  createCubicBezierPathFromStroke,
  sampleCubicBezierPath,
} from '../../src/editor/construction/curve/CubicBezierPath.js';
import { planConstruction } from '../../src/editor/construction/planning/ConstructionPlanner.js';
import { createCurveArcTable } from '../../src/editor/construction/masonry/CurveArcTable.js';
import { constructionStyle } from '../../src/editor/construction/masonry/ConstructionStyleCatalog.js';
import { coarsePlacementsForModule } from '../../src/editor/construction/render/ConstructionCoarsePlacements.js';
import {
  buildWallGeometry,
} from '../../src/editor/construction/render/ConstructionShell.js';
import { buildModuleMasonry } from '../../src/editor/construction/compile/ConstructionMasonryBuilder.js';
import {
  createConstructionMaterials,
  disposeConstructionMaterials,
} from '../../src/editor/construction/render/ConstructionMaterials.js';
import { selectConstructionLod } from '../../src/editor/construction/render/ConstructionLod.js';
import { moduleBuildKey } from '../../src/editor/construction/compile/ConstructionLodState.js';
import { ConstructionStore } from '../../src/editor/construction/ConstructionStore.js';
import { executeConstructionCommand } from '../../src/editor/construction/ConstructionCommands.js';
import {
  uncoveredFaceShare,
  wallOpenings,
} from '../../scripts/lib/constructionFaceCoverage.mjs';

export const ORIGIN = { x: 0, z: 0 };

export const SEGMENT_PREFIX = 'construction-1-segment';

export const ANCHOR_PREFIX = 'construction-1-anchor';

/** A five-anchor, four-segment wall — enough segments for an edit at one end
 *  to leave a genuinely distant span. */
export function strokePoints(lastAnchorX = 32) {
  return [[0, 0], [8, 1], [16, -1], [24, 2], [lastAnchorX, 0]];
}

export function baseRecord({
  styleKey = 'coursed-rubble',
  thickness = 0.8,
  seed = 11,
  features = [],
  top = { style: 'flat', base: 3.5, profile: [] },
  lastAnchorX = 32,
} = {}) {
  return normalizeConstructionRecord({
    version: 1,
    id: 'construction-1',
    revision: 1,
    seed,
    kind: 'wall',
    label: 'Identity wall',
    style: { key: styleKey, version: 1, materials: {} },
    dimensions: { height: 3.5, thickness },
    top,
    path: createCubicBezierPathFromStroke(strokePoints(lastAnchorX), {
      simplifyTolerance: 0.001,
      anchorPrefix: ANCHOR_PREFIX,
      segmentPrefix: SEGMENT_PREFIX,
    }),
    features,
  });
}

export function storeWith(record = baseRecord()) {
  const store = new ConstructionStore();
  executeConstructionCommand(store, { type: 'create', record });
  return store;
}

export function plan(store) {
  return planConstruction(store.get('construction-1'), { maxModuleLength: 8 });
}

export function moduleMap(planData) {
  return new Map(planData.modules.map((module) => [module.id, module]));
}

/**
 * Exact equality of two modules' generated placements.
 *
 * `contentHash` is the renderer's cache key, so "the placements are identical"
 * here means byte-for-byte: no numeric tolerance, because a tolerant comparison
 * would let the very drift the hash is supposed to rule out slip through.
 */
export function samePlacements(actual, expected) {
  return JSON.stringify(actual) === JSON.stringify(expected);
}

/**
 * Whether two modules' placements are the same up to `epsilon`.
 *
 * Re-sampling a Bézier can perturb a saved stone's coordinates in the last few
 * bits, and the planner's hash quantises positions to 0.1 mm, so "the stones
 * moved" has to mean "moved more than that", not "differs in the 12th decimal".
 */
export function placementsMatch(actual, expected, epsilon = 1e-6) {
  try {
    assertSameGeometry(actual, expected, epsilon, 'placements');
    return true;
  } catch {
    return false;
  }
}

/**
 * Deep equality with a numeric tolerance. Byte-identical for `epsilon = 0`,
 * tolerant enough that the Bézier sampler's re-sampling cannot masquerade as a
 * geometry change.
 */
export function assertSameGeometry(actual, expected, epsilon, where) {
  if (Array.isArray(actual) || Array.isArray(expected)) {
    assert.ok(Array.isArray(actual) && Array.isArray(expected), `${where}: array mismatch`);
    assert.equal(actual.length, expected.length, `${where}: length ${actual.length} vs ${expected.length}`);
    for (let index = 0; index < actual.length; index += 1) {
      assertSameGeometry(actual[index], expected[index], epsilon, `${where}[${index}]`);
    }
    return;
  }
  if (actual && expected && typeof actual === 'object') {
    const keys = Object.keys(actual);
    assert.deepEqual(Object.keys(expected), keys, `${where}: key set differs`);
    for (const key of keys) assertSameGeometry(actual[key], expected[key], epsilon, `${where}.${key}`);
    return;
  }
  if (typeof actual === 'number' && typeof expected === 'number') {
    if (Object.is(actual, expected)) return;
    assert.ok(
      Math.abs(actual - expected) <= epsilon,
      `${where}: ${actual} vs ${expected} differ by ${Math.abs(actual - expected)}`,
    );
    return;
  }
  assert.equal(actual, expected, `${where}: ${String(actual)} vs ${String(expected)}`);
}

/**
 * A fingerprint of one module's real, generated masonry geometry: the meshed
 * vertex positions and indices, not just the plan record. Built with the same
 * builder the near LOD uses.
 */
export function moduleGeometryFingerprint(record, module) {
  const arcTable = createCurveArcTable(sampleCubicBezierPath(record.path));
  const materials = createConstructionMaterials(record);
  try {
    const built = buildModuleMasonry(module.placements ?? [], {
      record,
      materials,
      arcTable,
      moduleOrigin: ORIGIN,
      groundHeightAt: () => 0,
    });
    const chunks = [];
    for (const mesh of built.meshes) {
      chunks.push([...mesh.geometry.getAttribute('position').array].map((n) => n.toFixed(6)).join(','));
      const index = mesh.geometry.getIndex();
      chunks.push(index ? [...index.array].join(',') : '');
      mesh.geometry.dispose();
    }
    return chunks.join('|');
  } finally {
    disposeConstructionMaterials();
  }
}

/** Modules on `segmentIds` that exist in both plans, paired before/after. */
export function farPairs(beforePlan, afterPlan, segmentIds) {
  const after = moduleMap(afterPlan);
  const pairs = [];
  for (const module of beforePlan.modules) {
    if (!segmentIds.includes(module.segmentId)) continue;
    const changed = after.get(module.id);
    if (changed) pairs.push([module, changed]);
  }
  return pairs;
}

export function segmentIdsOf(record) {
  return record.path.segments.map(({ id }) => id);
}

export function doorwayRecord() {
  const path = createCubicBezierPathFromStroke(
    [[0, 0], [8, 0.01], [16, -0.01], [24, 0]],
    { simplifyTolerance: 0.001, anchorPrefix: ANCHOR_PREFIX, segmentPrefix: SEGMENT_PREFIX },
  );
  const segmentId = path.segments[1].id;
  return normalizeConstructionRecord({
    version: 1,
    id: 'construction-1',
    revision: 1,
    seed: 5,
    kind: 'wall',
    style: { key: 'coursed-rubble', version: 1, materials: {} },
    dimensions: { height: 3.5, thickness: 0.8 },
    top: { style: 'flat', base: 3.5, profile: [] },
    path,
    features: [{
      id: 'door-1',
      kind: 'door',
      segmentId,
      arcFraction: 0.5,
      width: 2.4,
      height: 2.6,
      sill: 0,
      profile: 'flat',
      dressed: true,
      group: null,
    }],
  });
}

/** Covered vertical spans of the masonry at arc `s`, joints up to `jt` closed. */
export function coveredColumn(placements, s, jt) {
  const polygons = [];
  for (const placement of placements) {
    if (placement.contourPolygons) {
      polygons.push(...placement.contourPolygons.map(polygon => polygon.map(ring =>
        ring.map(([a, b]) => [placement.s + a, placement.y + b]))));
      continue;
    }
    const ring = placement.mortarCorners ?? placement.corners;
    if (ring) {
      polygons.push([ring.map(([a, b]) => [placement.s + a, placement.y + b])]);
      continue;
    }
    const halfWidth = (placement.packedWidth ?? placement.width ?? 0) / 2;
    const halfHeight = (placement.height ?? 0) / 2;
    if (halfWidth > 0 && halfHeight > 0) {
      polygons.push([[
        [placement.s - halfWidth, placement.y - halfHeight],
        [placement.s + halfWidth, placement.y - halfHeight],
        [placement.s + halfWidth, placement.y + halfHeight],
        [placement.s - halfWidth, placement.y + halfHeight],
      ]]);
    }
  }
  const spans = [];
  for (const polygon of polygons) {
    const ys = [];
    // Even/odd crossings preserve concavities and holes in fitted stones.
    for (const ring of polygon) {
      for (let index = 0; index < ring.length; index += 1) {
        const [s0, y0] = ring[index];
        const [s1, y1] = ring[(index + 1) % ring.length];
        if ((s0 <= s && s < s1) || (s1 <= s && s < s0)) {
          ys.push(y0 + (y1 - y0) * ((s - s0) / (s1 - s0)));
        }
      }
    }
    ys.sort((a, b) => a - b);
    for (let index = 0; index + 1 < ys.length; index += 2) {
      spans.push([ys[index], ys[index + 1]]);
    }
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [bottom, top] of spans) {
    const last = merged.at(-1);
    if (last && bottom <= last[1] + jt) last[1] = Math.max(last[1], top);
    else merged.push([bottom, top]);
  }
  return merged;
}

export function solidInMasonry(placements, s, y, jt = 0.02) {
  return coveredColumn(placements, s, jt).some(([bottom, top]) => y >= bottom && y <= top);
}

export function openSpanFor(predicate, centre, y, reach = 3) {
  let low = null;
  let high = null;
  for (let s = centre - reach; s <= centre + reach; s += 0.005) {
    if (predicate(s, y)) {
      if (low == null) low = s;
      high = s;
    }
  }
  return low == null ? null : [low, high];
}

export function openTopFor(predicate, centre, maxY = 3.4) {
  let top = null;
  for (let y = 0; y <= maxY; y += 0.005) if (predicate(centre, y)) top = y;
  return top;
}

