import { crystalParts, crystalSpecies, growCluster, SurfaceProbe } from '@drusniel/procedural-stone';
import { createCrystalGeometry, createCrystalNodeMaterial } from '@drusniel/procedural-stone/webgpu';

/**
 * Crystals of the Stone Lab: clusters grown out of any surface, and the material that follows a ray through them.
 *
 * @param {(x: number, y: number, z: number) => number} distance metres to the surface, negative in the solid
 */
export function crystalGrower(distance) {
  const probe = new SurfaceProbe(distance);
  return (site, options, blocks) => growCluster(probe, site, options, blocks);
}

/** One geometry and material for each form among the crystals: seven at most, however many crystals there are. */
export function crystalDraws(crystals, { species, ...options }) {
  return crystalParts(crystals, crystalSpecies(species).habit).map((part) => ({
    crystals: part.crystals,
    geometry: createCrystalGeometry(part),
    material: createCrystalNodeMaterial(part, { species, ...options }),
  }));
}
