import { Fn, If, float, min, mix, texture } from 'three/tsl';
import { atlasTileUv } from './atlasNodes.js';

/** The second tile is unnecessary only at an exact zero blend weight. */
export function sampleParticleAtlas(atlas, tile, fraction, localUv, conditional = false) {
  const firstUv = atlasTileUv(tile, localUv);
  const secondUv = atlasTileUv(min(tile.add(1), float(63)), localUv);
  if (!conditional) return mix(texture(atlas, firstUv), texture(atlas, secondUv), fraction);
  return Fn(() => {
    const coords = secondUv.toVar();
    const dx = coords.dFdx().toVar();
    const dy = coords.dFdy().toVar();
    const result = texture(atlas, firstUv).toVar();
    If(fraction.notEqual(0), () => {
      result.assign(mix(result, texture(atlas, coords).grad(dx, dy), fraction));
    });
    return result;
  })();
}
