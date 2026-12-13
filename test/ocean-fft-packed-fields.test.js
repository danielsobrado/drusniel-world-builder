import assert from 'node:assert/strict';
import test from 'node:test';
import { synthesize2d } from '../src/editor/water/fft/OceanFourierReference.js';
import { oceanDisplacementSpectrum } from '../src/editor/water/fft/OceanDisplacementReference.js';
import { oceanGeometrySpectrum } from '../src/editor/water/fft/OceanGeometrySpectrum.js';
import { mirrorIndex } from '../src/editor/water/fft/OceanSpectrum.js';

test('cross-gradient and filtered height occupy independent channels of one inverse DFT', () => {
  for (const size of [4, 8, 16, 32]) {
    const modes = size * size, spectrum = new Float64Array(2 * modes);
    for (let i = 0; i < modes; i++) {
      const mirror = mirrorIndex(i, size);
      if (i > mirror) continue;
      const re = Math.sin(i * 0.271), im = i === mirror ? 0 : Math.cos(i * 0.139);
      spectrum.set([re, im], 2 * i);
      spectrum.set([re, -im], 2 * mirror);
    }
    const cross = oceanDisplacementSpectrum(spectrum, size, 16, 'gradientCross');
    const height = oceanGeometrySpectrum(spectrum, size, 16, 0.75, 'geometryHeight');
    const packed = Float64Array.from(cross, (value, i) => i % 2 ? value + height[i - 1] : value - height[i + 1]);
    const a = synthesize2d(cross, size), b = synthesize2d(height, size), combined = synthesize2d(packed, size);
    for (let i = 0; i < modes; i++) {
      assert.ok(Math.abs(a[2 * i + 1]) < 1e-8);
      assert.ok(Math.abs(b[2 * i + 1]) < 1e-8);
      assert.ok(Math.abs(combined[2 * i] - a[2 * i]) < 1e-8);
      assert.ok(Math.abs(combined[2 * i + 1] - b[2 * i]) < 1e-8);
    }
  }
});
