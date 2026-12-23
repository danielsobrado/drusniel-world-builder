import { BufferAttribute, BufferGeometry } from 'three/webgpu';
import { PLASTER_PALETTES, ROOF_PALETTES, STONE_PALETTES } from '../../../workshop/WorkshopPalettes.js';
import { FRAME_INFILL_FINISH } from './SettlementWallFinish.js';
import { finishIndexFor } from '../SettlementBuildingCatalog.js';
import { settlementSkylineArrays } from './SettlementSkylineGeometry.js';

const linear = ([red, green, blue]) => [red / 255, green / 255, blue / 255];

export function skylineColors(style) {
  // Each town's own stone and roof, seen from afar: a skyline is how two towns are told apart.
  const stone = linear((STONE_PALETTES[style.style] ?? STONE_PALETTES.granite).base);
  const roof = linear((ROOF_PALETTES[style.topStyle] ?? ROOF_PALETTES.slate).ramp[0]).map((channel) => channel * 0.76);
  return {
    stone,
    roof,
    wood: [0.27, 0.19, 0.13],
    walls: (building) => {
      const finish = style.finishes[finishIndexFor(building.kind, building.variant) % style.finishes.length];
      return linear(PLASTER_PALETTES[finish === 'masonry' ? FRAME_INFILL_FINISH : finish].base).map((channel) => channel * 0.84);
    },
  };
}

/**
 * Zero-allocation bounding AABB + bounding sphere over a contiguous vertex slice,
 * matching `THREE.BufferGeometry.computeBoundingSphere()` bit-for-bit without
 * allocating per-district `BufferGeometry` objects on the worker.
 */
export function computeVertexRangeBounds(positions, vertexStart = 0, vertexCount = positions.length / 3) {
  if (vertexCount <= 0) {
    return {
      sphere: { center: [0, 0, 0], radius: 0 },
      aabb: { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 },
    };
  }
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  const start = vertexStart * 3;
  const end = (vertexStart + vertexCount) * 3;
  for (let i = start; i < end; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let maxRadiusSq = 0;
  for (let i = start; i < end; i += 3) {
    const dx = positions[i] - cx;
    const dy = positions[i + 1] - cy;
    const dz = positions[i + 2] - cz;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq > maxRadiusSq) maxRadiusSq = distSq;
  }
  return {
    sphere: { center: [cx, cy, cz], radius: Math.sqrt(maxRadiusSq) },
    aabb: { minX, maxX, minY, maxY, minZ, maxZ },
  };
}

/** Complete massing, normals and bounds are derived off the render thread. */
export function prepareSettlementSkyline(plan) {
  const arrays = settlementSkylineArrays(plan, skylineColors(plan.profile.style));
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(arrays.positions, 3));
  geometry.setIndex(new BufferAttribute(arrays.indices, 1));
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal').array;
  geometry.dispose();

  const townBounds = computeVertexRangeBounds(arrays.positions, 0, arrays.positions.length / 3);
  const districts = arrays.districts.map((district) => {
    const bounds = computeVertexRangeBounds(arrays.positions, district.vertexStart, district.vertexCount);
    return { ...district, sphere: bounds.sphere, aabb: bounds.aabb };
  });

  return {
    ...arrays,
    districts,
    normals,
    sphere: townBounds.sphere,
    aabb: townBounds.aabb,
    geometricError: arrays.geometricError ?? 2.2,
  };
}
