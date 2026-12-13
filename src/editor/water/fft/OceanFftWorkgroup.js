import { Fn, localId, vec2, workgroupArray, workgroupBarrier, workgroupId } from 'three/tsl';

const cmul = (a, b) => vec2(a.x.mul(b.x).sub(a.y.mul(b.y)), a.x.mul(b.y).add(a.y.mul(b.x)));

/** One complete axis per workgroup, with uniform barriers and no partial groups. */
export function createOceanFftWorkgroupAxis({ horizontal, size, modes, log2Size, source, target, twiddle }) {
  const scratch = [workgroupArray('vec2', size), workgroupArray('vec2', size)];
  return Fn(() => {
    const lane = localId.x;
    const group = workgroupId.x;
    const offset = (horizontal ? group.mul(size).add(lane)
      : group.div(size).mul(modes).add(lane.mul(size)).add(group.mod(size))).toVar();
    scratch[0].element(lane).assign(source.element(offset));
    workgroupBarrier();
    for (let stage = 1; stage <= log2Size; stage++) {
      const sub = 1 << stage, half = sub >> 1;
      const even = lane.div(sub).mul(half).add(lane.mod(half)).toVar();
      const input = scratch[(stage - 1) % 2];
      const value = input.element(even).add(cmul(input.element(even.add(size / 2)), twiddle(lane, sub)));
      if (stage === log2Size) {
        target.element(offset).assign(value);
      } else {
        scratch[stage % 2].element(lane).assign(value);
        workgroupBarrier();
      }
    }
  })().computeKernel([size]).setName(`ocean-fft-${horizontal ? 'rows' : 'columns'}-workgroup`);
}
