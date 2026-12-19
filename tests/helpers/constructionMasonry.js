/** A tight arc: roughly a 4 m radius quarter turn. */

import {
  MAX_MODULE_STONES,
  chordSagitta,
  curvatureLimitedWidth,
  packCurvedWall,
} from '../../src/editor/construction/masonry/CurvedCoursePacker.js';
import { createCurveArcTable } from '../../src/editor/construction/masonry/CurveArcTable.js';
import { createWallTopProfile } from '../../src/editor/construction/masonry/WallTopProfile.js';
import { constructionStyle } from '../../src/editor/construction/masonry/ConstructionStyleCatalog.js';
import { normalizeConstructionRecord } from '../../src/editor/construction/ConstructionSchema.js';
import {
  createCubicBezierPathFromStroke,
  sampleCubicBezierPath,
} from '../../src/editor/construction/curve/CubicBezierPath.js';
import { constructionJointProfile } from '../../src/editor/construction/config/ConstructionJointProfiles.generated.js';
import { constructionRuinProfile } from '../../src/editor/construction/config/ConstructionRuinConfig.generated.js';
import { resolveRuinSupport } from '../../src/editor/construction/masonry/RuinSupportResolver.js';

export const STYLE = constructionStyle('coursed-rubble');

export function straightPath(length = 24) {
  return createCubicBezierPathFromStroke([
    [0, 0], [length / 3, 0], [(length * 2) / 3, 0], [length, 0],
  ], { simplifyTolerance: 0.01 });
}

/** A tight arc: roughly a 4 m radius quarter turn. */
export function tightArcPath(radius = 4) {
  const points = [];
  for (let index = 0; index <= 12; index += 1) {
    const angle = (index / 12) * (Math.PI / 2);
    points.push([Math.cos(angle) * radius, Math.sin(angle) * radius]);
  }
  return createCubicBezierPathFromStroke(points, { simplifyTolerance: 0.01 });
}

export function record(path, overrides = {}) {
  // The fixture's own height, so a flat top still sits at the wall's own level
  // when a test overrides the dimensions.
  const height = overrides.dimensions?.height ?? 3.5;
  return normalizeConstructionRecord({
    version: 1,
    id: 'construction-1',
    revision: 1,
    seed: 3141,
    kind: 'wall',
    style: { key: 'coursed-rubble', version: 1 },
    dimensions: { height, thickness: 0.8 },
    path,
    features: [],
    // A flat, capped top at the wall height: an unset `top` now defaults to an
    // irregular, uncapped crown (commit dc4406ef), which is not the wall these
    // masonry fixtures describe.
    top: { style: 'flat', base: height, profile: [] },
    ...overrides,
  });
}

export function setup(path, overrides = {}) {
  const built = record(path, overrides);
  const style = constructionStyle(built.style.key);
  const arcTable = createCurveArcTable(sampleCubicBezierPath(built.path));
  const profile = createWallTopProfile(built, arcTable, { style });
  return { record: built, arcTable, profile, style };
}

export function pack(context, {
  arcRange, seedOffset = 0, budget, wallRange, courseHeight, style,
} = {}) {
  return packCurvedWall({
    arcTable: context.arcTable,
    arcRange: arcRange ?? [0, context.arcTable.totalLength],
    style: style ?? context.style ?? STYLE,
    thickness: context.record.dimensions.thickness,
    seed: context.record.seed,
    seedOffset,
    topHeightAt: context.profile.heightAt,
    ruinFactorAt: context.profile.ruinFactorAt,
    ruinStateAt: context.profile.ruinStateAt,
    topStyle: context.record.top.style,
    deferRuinRemoval: context.record.top.style === 'ruined',
    ...(wallRange ? { wallRange } : {}),
    ...(courseHeight ? { courseHeight } : {}),
    ...(budget === undefined ? {} : { budget }),
  });
}

/**
 * Field masonry grouped course by course, and within a course cell by cell.
 *
 * `CourseLattice` can cut a base cell into up to four stones, so the exact-fill
 * contract now sits one level up: the *cells* tile the course, and the leaves
 * partition their own cell. Grouping on `courseIndex` rather than on
 * `heightRatio` is what makes that visible — a bed joint ramps along the wall, so
 * two stones in one course legitimately sit at different heights.
 *
 * @returns courses bottom-up, each an array of cells ordered along the wall,
 *   each cell `{ from, to, leaves }`.
 */
export function fieldCells(result) {
  const courses = new Map();
  for (const stone of result.stones) {
    if (stone.category !== 'field' || stone.courseIndex == null) continue;
    if (!courses.has(stone.courseIndex)) courses.set(stone.courseIndex, new Map());
    const cells = courses.get(stone.courseIndex);
    const leaves = cells.get(stone.cellIndex);
    if (leaves) leaves.push(stone);
    else cells.set(stone.cellIndex, [stone]);
  }
  return [...courses.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, cells]) => [...cells.values()]
      .map((leaves) => ({
        from: Math.min(...leaves.map((leaf) => leaf.s - leaf.packedWidth / 2)),
        to: Math.max(...leaves.map((leaf) => leaf.s + leaf.packedWidth / 2)),
        leaves,
      }))
      .sort((a, b) => a.from - b.from));
}

export function fieldCellGroups(result) {
  const groups = new Map();
  for (const stone of result.stones) {
    if (stone.category !== 'field' || stone.cellIndex == null) continue;
    if (!groups.has(stone.cellIndex)) groups.set(stone.cellIndex, []);
    groups.get(stone.cellIndex).push(stone);
  }
  return groups;
}

export function softContext(path = straightPath(24), overrides = {}) {
  return setup(path, {
    style: { key: 'soft-limestone-rubble', version: 1 },
    ...overrides,
  });
}

export function cornerBounds(corners) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of corners) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return {
    width: maxX - minX,
    height: maxY - minY,
  };
}

