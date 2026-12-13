import { Vector4 } from 'three/webgpu';
import { int, uint, uniform, uniformArray } from 'three/tsl';
import { buildSnowBrushBins, SNOW_BRUSH_BIN_TEXELS } from './SnowBrushBins.js';

export function createSnowBrushBinState(size, window, limits) {
  const axis = size / SNOW_BRUSH_BIN_TEXELS;
  const entries = axis * axis;
  if (!Number.isInteger(axis) || axis < 1 || !(entries * 16 <= limits?.maxUniformBufferBindingSize)) return null;
  const packed = new Uint32Array(entries * 4);
  const bins = uniformArray(Array.from({ length: entries }, () => new Vector4()), 'uvec4');
  const enabled = uniform(0, 'int');
  return {
    enabled,
    prepare(brushes, x, z) {
      enabled.value = 0;
      if (!brushes.length || !buildSnowBrushBins(brushes, x, z, size, window, packed)) return null;
      for (let i = 0; i < entries; i++) {
        const base = i * 4;
        bins.array[i].set(packed[base], packed[base + 1], packed[base + 2], 0);
      }
      enabled.value = 1;
      return packed;
    },
    selection(ix, iz, fullCount) {
      const bin = bins.element(iz.div(SNOW_BRUSH_BIN_TEXELS).mul(axis).add(ix.div(SNOW_BRUSH_BIN_TEXELS))).toVar();
      const useBins = enabled.equal(1);
      return {
        count: useBins.select(int(bin.z), fullCount),
        index(i) {
          const slot = uint(i);
          const word = slot.lessThan(8).select(bin.x, bin.y);
          const id = word.shiftRight(slot.mod(8).mul(4)).bitAnd(uint(15));
          return useBins.select(int(id), int(i));
        },
      };
    },
  };
}
