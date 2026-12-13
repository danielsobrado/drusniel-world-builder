import { Fn, If, float, int, min, smoothstep } from 'three/tsl';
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
