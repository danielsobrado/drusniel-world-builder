import { Fn, abs, float, floor, fract, ivec2, mix, smoothstep, step, textureLoad, vec2 } from 'three/tsl';
import { groundDeformationTexture, groundDeformationUniforms } from './groundDeformationState.js';
import { DEFORMATION_TEXELS, DEFORMATION_WINDOW_METRES, PRINT_FADE_START, TIME_PERIOD, WINDOW_ID_PERIOD } from './groundContactSampling.js';

const mod = (value, period) => value.sub(floor(value.div(period)).mul(period));

/** Keep categorical window tags and cyclic timestamps out of bilinear interpolation. */
export const sampleGroundContactNode = Fn(([origin, local]) => {
  const n = DEFORMATION_TEXELS;
  const window = DEFORMATION_WINDOW_METRES;
  const f = mod(origin, window).add(local).mul(n / window).sub(0.5).toVar();
  const base = floor(f).toVar();
  const w = fract(f).toVar();
  const originId = mod(floor(origin.div(window)), WINDOW_ID_PERIOD).toVar();
  const lifetime = groundDeformationUniforms.lifetime;
  const tap = (dx, dz) => {
    const index = base.add(vec2(dx, dz));
    const texel = textureLoad(groundDeformationTexture, ivec2(mod(index, n))).toVar();
    const id = mod(originId.add(floor(index.div(n))), WINDOW_ID_PERIOD);
    const valid = step(abs(texel.b.sub(id.x)), 0.5).mul(step(abs(texel.a.sub(id.y)), 0.5));
    const age = mod(groundDeformationUniforms.time.sub(texel.g), TIME_PERIOD);
    const fade = float(1).sub(smoothstep(lifetime.mul(PRINT_FADE_START), lifetime, age));
    return texel.r.mul(fade).mul(valid);
  };
  return mix(mix(tap(0, 0), tap(1, 0), w.x), mix(tap(0, 1), tap(1, 1), w.x), w.y);
});
