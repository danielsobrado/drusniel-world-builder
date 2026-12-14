import { Fn, If, mix, vec3 } from 'three/tsl';
import { shadeParticleBlend, shadeVfx, shadeVolume } from './VfxLightingUniforms.js';

/** Only reflected light is optional; emission and opacity keep their original paths. */
export function particleLightContribution({
  lighting, worldPosition, normal, density, billow, litWeight, alpha,
  sharedLighting = false, conditional = false,
}) {
  const shade = (n, d) => sharedLighting
    ? shadeParticleBlend(lighting, worldPosition, n, d, billow)
    : mix(shadeVfx(lighting, worldPosition, n, 0.62),
      shadeVolume(lighting, worldPosition, n, d), billow);

  if (!conditional) return shade(normal, density);
  return Fn(() => {
    // Materialize texture-dependent inputs before nonuniform fragment control flow.
    const n = normal.toVar();
    const d = density.toVar();
    const coverageAlpha = alpha.toVar();
    const result = vec3(0).toVar();
    If(litWeight.notEqual(0).and(coverageAlpha.notEqual(0)), () => {
      result.assign(shade(n, d));
    });
    return result;
  })();
}
