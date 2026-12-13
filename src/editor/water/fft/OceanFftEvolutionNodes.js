import { cos, float, sin, uint, vec2 } from 'three/tsl';
import { TAU } from './OceanFftConstants.js';
import { OCEAN_FFT_TIME_TICKS } from './OceanFftGpuLayout.js';

/** Absolute-time complex spectrum, shared by every spectral field. */
export function oceanEvolvedMode(h0, cycles, tick, index) {
  const mode = h0.element(index).toVar();
  const turns = uint(cycles.element(index)).mul(tick).bitAnd(OCEAN_FFT_TIME_TICKS - 1);
  const phase = float(turns).mul(TAU / OCEAN_FFT_TIME_TICKS);
  const c = cos(phase).toVar(), s = sin(phase).toVar();
  return vec2(
    mode.x.mul(c).add(mode.y.mul(s)).add(mode.z.mul(c)).sub(mode.w.mul(s)),
    mode.y.mul(c).sub(mode.x.mul(s)).add(mode.w.mul(c)).add(mode.z.mul(s)),
  );
}
