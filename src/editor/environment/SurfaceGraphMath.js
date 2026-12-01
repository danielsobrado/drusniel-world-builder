import { mix, select, vec3 } from 'three/tsl';

export const surfaceGraphMath = Object.freeze({
  add: (a, b) => a.add(b),
  multiply: (a, b) => a.mul(b),
  tint: (color, tint) => color.mul(tint),
  ramp: (sample, start, end) => {
    const span = end.x.sub(start.x);
    const divisor = select(span.lessThan(0), span.min(-1e-6), span.max(1e-6));
    return vec3(sample.x.sub(start.x).div(divisor).smoothstep(0, 1));
  },
  mixNumber: (a, b, amount) => mix(a, b, amount.x.clamp(0, 1)),
  mixColor: (a, b, amount) => mix(a, b, amount.x.clamp(0, 1)),
});
