import { cos, float, sin, storage, vec2 } from 'three/tsl';
import { TAU } from './OceanFftConstants.js';

export function createOceanFftTwiddleSampler(resources) {
  const size = resources.topology.size;
  if (resources.twiddles) {
    const roots = storage(resources.twiddles, 'vec2', size).toReadOnly();
    return (index, sub) => roots.element(index.mod(sub).mul(size / sub)).toVar();
  }
  return (index, sub) => {
    const angle = float(index.mod(sub)).mul(TAU / sub);
    return vec2(cos(angle), sin(angle));
  };
}
