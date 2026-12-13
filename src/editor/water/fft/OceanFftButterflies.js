import { Fn, cos, float, instanceIndex, sin, vec2 } from 'three/tsl';
import { TAU } from './OceanFftConstants.js';

/** Pair adjacent stages within each axis, never across an axis boundary. */
export function oceanButterflyPlan(log2Size, fused = false) {
  const plan = [];
  for (let first = 1; first <= log2Size;) {
    const count = fused && first < log2Size ? 2 : 1;
    plan.push({ first, count });
    first += count;
  }
  return plan;
}

const cmul = (a, b) => vec2(a.x.mul(b.x).sub(a.y.mul(b.y)), a.x.mul(b.y).add(a.y.mul(b.x)));
const twiddle = (i, sub) => {
  const angle = float(i.mod(sub)).mul(TAU / sub);
  return vec2(cos(angle), sin(angle));
};
const evenIndex = (i, sub) => i.div(sub).mul(sub / 2).add(i.mod(sub / 2));

/** Two Stockham stages in one invocation: four source reads, one final write.
 * Intermediate values stay local; no inter-invocation synchronization.
 */
export function createOceanFftFusedStage({ horizontal, first, size, modes, source, target, compute }) {
  const sub = 1 << first;
  return compute(Fn(() => {
    const g = instanceIndex;
    const local = g.mod(modes), base = g.sub(local);
    const x = local.mod(size), z = local.div(size);
    const i = horizontal ? x : z;
    const at = index => source.element(horizontal
      ? base.add(z.mul(size)).add(index)
      : base.add(index.mul(size)).add(x));
    const butterfly = index => {
      const even = evenIndex(index, sub).toVar();
      return at(even).add(cmul(at(even.add(size / 2)), twiddle(index, sub)));
    };
    const even = evenIndex(i, sub * 2).toVar();
    const a = butterfly(even).toVar();
    const b = butterfly(even.add(size / 2)).toVar();
    target.element(g).assign(a.add(cmul(b, twiddle(i, sub * 2))));
  }), `ocean-fft-${horizontal ? 'row' : 'column'}-fused-${first}`);
}
