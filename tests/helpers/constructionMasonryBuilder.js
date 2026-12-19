import {
  buildModuleMasonry,
  createMortarDescriptor,
  resolveStoneShape,
} from '../../src/editor/construction/compile/ConstructionMasonryBuilder.js';
import { createCurveArcTable } from '../../src/editor/construction/masonry/CurveArcTable.js';
import {
  packCurvedWall,
} from '../../src/editor/construction/masonry/CurvedCoursePacker.js';
import { createWallTopProfile } from '../../src/editor/construction/masonry/WallTopProfile.js';
import { constructionStyle } from '../../src/editor/construction/masonry/ConstructionStyleCatalog.js';
import { normalizeConstructionRecord } from '../../src/editor/construction/ConstructionSchema.js';
import {
  createCubicBezierPathFromStroke,
  sampleCubicBezierPath,
} from '../../src/editor/construction/curve/CubicBezierPath.js';
import { CONSTRUCTION_MATERIAL_SLOT } from '../../src/editor/construction/render/ConstructionMaterialSlots.js';
import {
  createConstructionMaterials,
  disposeConstructionMaterials,
} from '../../src/editor/construction/render/ConstructionMaterials.js';
import { coarsePlacements } from '../../src/editor/construction/render/ConstructionLod.js';
import { CONSTRUCTION_MORTAR_CONFIG } from '../../src/editor/construction/render/ConstructionMortarConfig.js';
import { buildMortarCoreGeometry } from '../../src/editor/construction/compile/ConstructionMortarCoreBuilder.js';
import { openingHalfWidthAt } from '../../src/editor/construction/masonry/OpeningLayout.js';

export const STYLE = constructionStyle('coursed-rubble');

export function wallRecord(length = 12) {
  return normalizeConstructionRecord({
    version: 1,
    id: 'construction-1',
    revision: 1,
    seed: 7,
    kind: 'wall',
    style: { key: 'coursed-rubble', version: 1 },
    dimensions: { height: 3.5, thickness: 0.8 },
    path: createCubicBezierPathFromStroke([
      [0, 0], [length / 3, 0], [(length * 2) / 3, 0], [length, 0],
    ], { simplifyTolerance: 0.01 }),
    features: [],
  });
}

export function packStraight(length = 12) {
  const record = wallRecord(length);
  const arcTable = createCurveArcTable(sampleCubicBezierPath(record.path));
  const profile = createWallTopProfile(record, arcTable, { style: STYLE });
  const packed = packCurvedWall({
    arcTable,
    arcRange: [0, arcTable.totalLength],
    style: STYLE,
    thickness: record.dimensions.thickness,
    seed: record.seed,
    seedOffset: 0,
    topHeightAt: profile.heightAt,
    ruinFactorAt: profile.ruinFactorAt,
  });
  return { record, arcTable, placements: packed.stones };
}

export function materialsFor(record) {
  return createConstructionMaterials(record);
}

export function faceHeight(corners) {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of corners) {
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return maxY - minY;
}

export function faceWidth(corners) {
  let minX = Infinity;
  let maxX = -Infinity;
  for (const [x] of corners) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
  }
  return maxX - minX;
}

export function shapeStub(corners, overrides = {}) {
  return {
    corners,
    depth: 0.7,
    position: [0, 1, 0],
    rotation: [0, 0, 0],
    category: 'field',
    ...overrides,
  };
}

export function packSoftLimestone(length = 12) {
  const soft = constructionStyle('soft-limestone-rubble');
  const record = normalizeConstructionRecord({
    version: 1,
    id: 'construction-soft',
    revision: 1,
    seed: 3141,
    kind: 'wall',
    style: { key: 'soft-limestone-rubble', version: 1 },
    dimensions: { height: 3.5, thickness: 0.8 },
    path: createCubicBezierPathFromStroke([
      [0, 0], [length / 3, 0], [(length * 2) / 3, 0], [length, 0],
    ], { simplifyTolerance: 0.01 }),
    features: [],
  });
  const arcTable = createCurveArcTable(sampleCubicBezierPath(record.path));
  const profile = createWallTopProfile(record, arcTable, { style: soft });
  const packed = packCurvedWall({
    arcTable,
    arcRange: [0, arcTable.totalLength],
    style: soft,
    thickness: record.dimensions.thickness,
    seed: record.seed,
    seedOffset: 0,
    topHeightAt: profile.heightAt,
    ruinFactorAt: profile.ruinFactorAt,
  });
  return { record, arcTable, placements: packed.stones, soft };
}

export function positionFingerprint(geometry) {
  return Array.from(geometry.getAttribute('position').array);
}

