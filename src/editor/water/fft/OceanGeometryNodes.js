import { Fn, If, float, int, min, select, smoothstep, vec2, vec3 } from 'three/tsl';
import { OCEAN_GEOMETRY_EDGE_CELLS } from '../OceanMeshPolicy.js';

/** Vertex-only height: no implicit derivatives, and no sampling on coarse slots. */
export function createOceanGeometryHeight({ binding, origin, localXZ, terrainUv, segments, refinementWeight, envelope, maxHeightMeters }) {
  const edge = min(min(terrainUv.x, terrainUv.y), min(float(1).sub(terrainUv.x), float(1).sub(terrainUv.y)));
  const weight = smoothstep(1, OCEAN_GEOMETRY_EDGE_CELLS, edge.mul(segments)).mul(refinementWeight).mul(envelope);
  return Fn(() => {
    const result = float(0).toVar();
    If(weight.greaterThan(0), () => {
      let height = float(0);
      binding.tileSizes.forEach((tile, c) => {
        const uv = (c === 0 ? origin.xy : origin.zw).add(localXZ.div(tile));
        height = height.add(binding.geometryFields.geometryHeight.sample(uv).depth(int(c)).level(0).x);
      });
      result.assign(height.clamp(-maxHeightMeters, maxHeightMeters).mul(weight));
    });
    return result;
  })();
}

/** Fragment-only carrier slope. Remove the exact interpolated short height from
 * world derivatives, not a separately sampled analytic gradient: clamps, masks,
 * horizontal chop and mesh interpolation are then included automatically.
 * The existing filtered FFT normal supplies the short-wave contribution once.
 */
export function oceanCarrierSurfaceSlope(worldPosition, shortWaveHeight = null) {
  let dx = worldPosition.dFdx(), dy = worldPosition.dFdy();
  if (shortWaveHeight) {
    dx = dx.sub(vec3(0, shortWaveHeight.dFdx(), 0));
    dy = dy.sub(vec3(0, shortWaveHeight.dFdy(), 0));
  }
  const normal = dx.cross(dy).toVar();
  const vertical = normal.y.abs().max(1e-8).mul(select(normal.y.lessThan(0), -1, 1));
  return vec2(normal.x, normal.z).negate().div(vertical);
}
