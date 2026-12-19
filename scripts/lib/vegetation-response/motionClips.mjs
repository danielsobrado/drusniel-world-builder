/**
 * The vegetation response motion clips and their scoring (plan V09/V10 "Motion" rules).
 * Pure: schedules say what each recorded frame does; the scorer works on linear-luminance
 * frames (Float32Array per frame, one value a pixel) and boolean masks.
 */
export const MOTION_CLIPS = Object.freeze(['calm', 'gust', 'pan', 'turn', 'rebase', 'lodTransition']);

/**
 * Per-frame camera and simulation instructions for one clip after settling, history reset and
 * `warmupFrames` fixed frames. Yaw in radians relative to the pose, `advance` metres along it.
 */
export function clipSchedule(clip, { recordFrames = 120, hz = 60, lodBandMetres = 0, reverse = false } = {}) {
  if (!MOTION_CLIPS.includes(clip)) throw new Error(`Unknown motion clip ${clip}.`);
  const frames = [];
  for (let f = 0; f < recordFrames; f++) {
    const s = recordFrames > 1 ? f / (recordFrames - 1) : 0;
    const frame = { frame: f, time: f / hz, yaw: 0, advance: 0, wind: clip === 'calm' ? 0 : 1, rebase: false };
    if (clip === 'pan') frame.yaw = (Math.PI / 6) * s;
    if (clip === 'turn') frame.yaw = Math.PI * Math.min(1, f / 29);
    if (clip === 'rebase') frame.rebase = f === Math.floor(recordFrames / 2);
    if (clip === 'lodTransition') frame.advance = (lodBandMetres - 5) + 10 * (reverse ? 1 - s : s);
    frames.push(frame);
  }
  return frames;
}

/** Linear-space average of jittered samples: the QA-only reference frame. */
export function jitterReference(samples) {
  if (!samples[0]?.length || samples.some(sample => sample.length !== samples[0].length)) {
    throw new Error('A reference needs nonempty jitter samples with matching dimensions.');
  }
  const out = new Float32Array(samples[0].length);
  for (const sample of samples) for (let i = 0; i < out.length; i++) out[i] += sample[i] / samples.length;
  return out;
}

export { temporalError } from './temporalError.mjs';

/** Mean absolute horizontal+vertical luminance gradient on reference edges above `min`. */
export function edgeContrast(frame, reference, width, { min = 0.08 } = {}) {
  let total = 0, count = 0;
  for (let i = 0; i < frame.length; i++) {
    const x = i % width;
    if (x + 1 >= width || i + width >= frame.length) continue;
    const refGrad = Math.abs(reference[i + 1] - reference[i]) + Math.abs(reference[i + width] - reference[i]);
    if (refGrad <= min) continue;
    total += Math.abs(frame[i + 1] - frame[i]) + Math.abs(frame[i + width] - frame[i]);
    count++;
  }
  return count ? total / count : Number.NaN;
}

/**
 * Verdict for one clip, candidate against control on the same pixels. A measured gain needs
 * the error to fall by `gain` and to exceed A/A noise; edge contrast may lose `edgeLoss` at most.
 */
export function scoreClip({ control, candidate, noise }, { gain = 0.10, regression = 0.02, edgeLoss = 0.05 } = {}) {
  const valid = [control?.error, candidate?.error, control?.edge, candidate?.edge, noise, gain, regression, edgeLoss]
    .every(value => Number.isFinite(value) && value >= 0);
  if (!valid || !control.error || !control.edge) return { verdict: 'INVALID', reason: 'missing or zero baseline' };
  const change = (candidate.error - control.error) / control.error;
  const edge = (control.edge - candidate.edge) / control.edge;
  if (edge > edgeLoss) return { verdict: 'FAILED', reason: `edge contrast lost ${(edge * 100).toFixed(1)} %`, change, edge };
  if (change > regression && candidate.error - control.error > noise) return { verdict: 'FAILED', reason: `error rose ${(change * 100).toFixed(1)} %`, change, edge };
  if (control.error <= noise) return { verdict: 'NO_GAIN', reason: 'baseline at the noise floor', change, edge };
  if (-change >= gain && control.error - candidate.error > noise) return { verdict: 'PASS', change, edge };
  return { verdict: 'NO_GAIN', change, edge };
}

/** Material families (D24 colours) that count as foliage for the temporal masks. */
export const FOLIAGE_FAMILY_RGB = Object.freeze([
  [118, 255, 3], [238, 255, 65], [0, 176, 255], [0, 229, 255], [255, 196, 0], [255, 145, 0], [174, 234, 0], [255, 64, 129],
]);

const toLinear = c => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => toLinear(i));

/** Linear luminance from 8-bit sRGB pixels (`channels` per pixel). */
export function linearLuminance(pixels, channels = 4) {
  const out = new Float32Array(pixels.length / channels);
  for (let i = 0, p = 0; i < out.length; i++, p += channels) {
    out[i] = 0.2126 * LINEAR[pixels[p]] + 0.7152 * LINEAR[pixels[p + 1]] + 0.0722 * LINEAR[pixels[p + 2]];
  }
  return out;
}

/** Foliage mask from a D24 material-family frame: nearest family colour within `tolerance`. */
export function foliageMask(pixels, channels = 4, { tolerance = 24, families = FOLIAGE_FAMILY_RGB } = {}) {
  const out = new Uint8Array(pixels.length / channels);
  for (let i = 0, p = 0; i < out.length; i++, p += channels) {
    for (const [r, g, b] of families) {
      if (Math.abs(pixels[p] - r) <= tolerance && Math.abs(pixels[p + 1] - g) <= tolerance && Math.abs(pixels[p + 2] - b) <= tolerance) { out[i] = 1; break; }
    }
  }
  return out;
}
