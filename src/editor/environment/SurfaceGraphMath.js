import { dot, float, mix, pow, select, vec3 } from 'three/tsl';

const LUMA = vec3(0.2126, 0.7152, 0.0722);

export const surfaceGraphMath = Object.freeze({
  add: (a, b) => a.add(b),
  subtract: (a, b) => a.sub(b),
  multiply: (a, b) => a.mul(b),
  divide: (a, b) => {
    const denom = select(b.x.lessThan(0), b.x.min(-1e-6), b.x.max(1e-6));
    return vec3(a.x.div(denom));
  },
  power: (base, exp) => vec3(pow(base.x.max(0), exp.x.clamp(-16, 16))),
  clamp: (val, lo, hi) => vec3(val.x.clamp(lo.x, hi.x)),
  invert: val => vec3(float(1).sub(val.x)),
  tint: (color, tint) => color.mul(tint),
  saturation: (color, amount) => {
    const grey = vec3(dot(color, LUMA));
    return mix(grey, color, amount.x.clamp(0, 4)).max(0);
  },
  contrast: (color, amount) => color.sub(0.5).mul(amount.x.clamp(0, 4)).add(0.5).max(0),
  ramp: (sample, start, end) => {
    const span = end.x.sub(start.x);
    const divisor = select(span.lessThan(0), span.min(-1e-6), span.max(1e-6));
    return vec3(sample.x.sub(start.x).div(divisor).smoothstep(0, 1));
  },
  mixNumber: (a, b, amount) => mix(a, b, amount.x.clamp(0, 1)),
  mixColor: (a, b, amount) => mix(a, b, amount.x.clamp(0, 1)),
});
