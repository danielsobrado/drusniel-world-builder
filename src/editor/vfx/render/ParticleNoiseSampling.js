import { Fn, If, int, texture, vec4 } from 'three/tsl';

/** Compute derivatives before branching so mip selection remains valid. */
export function sampleParticleNoise(noise, coordinates, layer, billow, conditional = false) {
  if (!conditional) return texture(noise, coordinates).depth(int(layer));
  return Fn(() => {
    const coords = coordinates.toVar();
    const dx = coords.dFdx().toVar();
    const dy = coords.dFdy().toVar();
    const result = vec4(0).toVar();
    If(billow.greaterThan(0), () => {
      result.assign(texture(noise, coords).grad(dx, dy).depth(int(layer)));
    });
    return result;
  })();
}
