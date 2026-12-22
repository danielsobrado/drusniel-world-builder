import { FIXTURE_LAYOUT } from './fixtureLayout.js';

/**
 * Where the fixture stands, and the pure pieces that place it in the production owners:
 * a flat authored world, the V02 caster feed and the WSC canopy patch. Canonical metres;
 * fixture-local (x, y, z) is canonical (anchor.x + x, anchor.y + y, anchor.z + z).
 */
export const FIXTURE_ANCHOR = Object.freeze({ x: 6144, z: -6144, y: 24, sideMeters: 320 });
/** Grassland: a standard vegetated biome with meadow cards (V08) and few trees. */
export const FIXTURE_TILE_ID = 4;

/** The loaded world with a flat square of grassland at the anchor height, and nothing placed. */
export function createVegetationFixtureDocument(document, anchor = FIXTURE_ANCHOR) {
  const { chunkSize, tileSize } = document.world;
  const half = anchor.sideMeters / 2;
  const minCellX = Math.floor((anchor.x - half) / tileSize), maxCellX = Math.floor((anchor.x + half) / tileSize);
  const minCellZ = Math.floor(-(anchor.z + half) / tileSize), maxCellZ = Math.floor(-(anchor.z - half) / tileSize);
  const chunks = new Map();
  for (let cz = minCellZ; cz <= maxCellZ; cz += 1) for (let cx = minCellX; cx <= maxCellX; cx += 1) {
    const x = Math.floor(cx / chunkSize), z = Math.floor(cz / chunkSize), key = `${x}:${z}`;
    if (!chunks.has(key)) chunks.set(key, { x, z, tiles: [], heights: [] });
    const chunk = chunks.get(key), lx = cx - x * chunkSize, lz = cz - z * chunkSize;
    chunk.heights.push([lz * (chunkSize + 1) + lx, anchor.y]);
    if (cx < maxCellX && cz < maxCellZ) chunk.tiles.push([lz * chunkSize + lx, FIXTURE_TILE_ID]);
  }
  return {
    ...document,
    world: { ...document.world, baseTerrain: null },
    chunks: [...chunks.values()],
    objects: [],
    forestEdits: { version: 1, felled: [], planted: [], patches: [] },
  };
}

/** Fixture-local boxes as the caster feed's canonical AABBs. */
export function canonicalBoxes(boxes, anchor = FIXTURE_ANCHOR) {
  return boxes.map(({ min, max }) => Object.freeze({
    minX: anchor.x + min[0], minY: anchor.y + min[1], minZ: anchor.z + min[2],
    maxX: anchor.x + max[0], maxY: anchor.y + max[1], maxZ: anchor.z + max[2],
  }));
}

const overlaps = (a, b) => a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY
  && a.minZ <= b.maxZ && a.maxZ >= b.minZ;

/**
 * The world's caster feed plus the fixture's solids. It vouches for nothing the inner feed
 * cannot: without one, or before it is ready, permission stays zero.
 *
 * With `ownsSolids` the fixture's boxes are the whole answer. The collision world holds chunks
 * around a walking player only, so under the fixture's fly camera it never becomes ready and V02
 * would go untested. Only the scored soil may rely on this: its scene hides the near scatter, and
 * the trees left in the distance are too far away to shade it.
 */
export function fixtureCasterSource(inner, boxes, { ownsSolids = false } = {}) {
  if (ownsSolids) return Object.freeze({
    id: 'vegetation-fixture',
    familiesComplete: true,
    revision: () => 'fixture-only',
    casters: aabb => ({ ready: true, boxes: boxes.filter(box => overlaps(box, aabb)) }),
  });
  return Object.freeze({
    id: 'vegetation-fixture',
    familiesComplete: inner ? inner.familiesComplete !== false : false,
    revision: () => `${inner ? inner.revision() : 'none'}|fixture`,
    casters(aabb) {
      if (!inner) return { ready: false, boxes: [] };
      const base = inner.casters(aabb);
      if (!base.ready) return base;
      return { ready: true, boxes: [...base.boxes, ...boxes.filter(box => overlaps(box, aabb))] };
    },
  });
}

/**
 * The canopy patch as a WSC overlay (wscCanopyOverlay.js): coverage 0.9 inside the 12 m patch,
 * 0 over the rest of the soil square, untouched beyond it; one linear canopy colour.
 */
export function fixtureCanopyOverlay(anchor = FIXTURE_ANCHOR, layout = FIXTURE_LAYOUT) {
  const { canopy, soil } = layout;
  const colour = canopy.colourLinear.map(value => Math.round(Math.min(1, Math.max(0, value)) * 255));
  const paletteBytes = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) paletteBytes.set(colour, i * 3);
  const inside = (x, z, { centre, size }) => Math.abs(x - centre[0]) <= size[0] / 2 && Math.abs(z - centre[2]) <= size[2] / 2;
  return Object.freeze({
    paletteBytes,
    coverageAt(x, z) {
      const lx = x - anchor.x, lz = z - anchor.z;
      if (!inside(lx, lz, soil)) return Number.NaN;
      return inside(lx, lz, canopy) ? canopy.coverage : 0;
    },
  });
}

/** A cut pose (canonical, yaw/pitch as PlayerController's 'YXZ' rotation) for a fixture camera. */
export function fixtureCameraPose({ position, lookAt, fovDegrees }, anchor = FIXTURE_ANCHOR) {
  const d = [0, 1, 2].map(a => lookAt[a] - position[a]);
  return {
    id: 'vegetation-fixture', mode: 'fly', heightAboveGround: position[1],
    x: anchor.x + position[0], z: anchor.z + position[2],
    yaw: Math.atan2(-d[0], -d[2]), pitch: Math.atan2(d[1], Math.hypot(d[0], d[2])), fov: fovDegrees,
  };
}
