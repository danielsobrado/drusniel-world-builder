import fs from 'node:fs';
import path from 'node:path';
import { blockMeans, summarizeCoverage } from './transition-coverage.mjs';

/** Hides the perf overlay in shots, so only the world is compared. */
const HIDE_OVERLAY = '.perf-qa-overlay { visibility: hidden !important; }';
const CANVAS = 'canvas[aria-label="Drusniel World infinite world editor viewport"]';

export const REVISIT_COVERAGE_DEFAULTS = Object.freeze({ intervalMs: 250, maxFrames: 40, referenceGapMs: 250 });

/** Which shots a phase sample asks for: two references late in `first-visit`, then the return. */
export function coverageStep(live, phaseSeconds, state) {
  const { phase, elapsedSeconds } = live ?? {};
  if (phase === 'first-visit' && state.references < 2 && elapsedSeconds >= Math.max(0, phaseSeconds - 1.5)) return 'reference';
  if ((phase === 'return' || phase === 'revisit-hold') && state.references >= 2) return 'frame';
  return null;
}

/**
 * Runs beside a `lod-revisit` perf QA recording and saves canvas shots into `dir`.
 * Screenshots stall the page, so a coverage run is diagnostic only, never a timing run.
 */
export async function captureRevisitCoverage(page, { dir, intervalMs, maxFrames, referenceGapMs } = {}) {
  const options = { ...REVISIT_COVERAGE_DEFAULTS, ...Object.fromEntries(Object.entries({ intervalMs, maxFrames, referenceGapMs })
    .filter(([, value]) => Number.isFinite(value))) };
  fs.mkdirSync(dir, { recursive: true });
  const phaseSeconds = await page.evaluate(() => window.__perfQa.config.durationSeconds / 4);
  const state = { references: 0, frames: 0, returnAt: null };
  const shots = [];
  const canvas = page.locator(CANVAS);
  while (state.frames < options.maxFrames) {
    const live = await page.evaluate(() => window.__perfQa?.status === 'done' ? null
      : { phase: window.__perfQa.live.phase, elapsedSeconds: window.__perfQa.live.elapsedSeconds });
    if (!live) break;
    const step = coverageStep(live, phaseSeconds, state);
    if (step) {
      const now = Date.now();
      if (step === 'frame') state.returnAt ??= now;
      const name = step === 'reference' ? `reference-${state.references++}.png` : `frame-${String(state.frames++).padStart(3, '0')}.png`;
      await canvas.screenshot({ path: path.join(dir, name), style: HIDE_OVERLAY, animations: 'allow' });
      shots.push({ kind: step, file: name, phase: live.phase, ms: step === 'frame' ? now - state.returnAt : null });
    }
    await new Promise(resolve => setTimeout(resolve, step === 'reference' ? options.referenceGapMs : options.intervalMs));
  }
  fs.writeFileSync(path.join(dir, 'shots.json'), JSON.stringify({ options, shots }, null, 2));
  return { dir, options, shots };
}

async function readBlocks(file) {
  const { default: sharp } = await import('sharp');
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return blockMeans({ data, width: info.width, height: info.height, channels: info.channels });
}

/** Coverage summary from a capture's saved shots (also usable offline on a kept folder). */
export async function analyzeRevisitCoverage({ dir, shots }, options = {}) {
  const references = [], frames = [];
  for (const shot of shots) {
    const blocks = await readBlocks(path.join(dir, shot.file));
    (shot.kind === 'reference' ? references : frames).push({ ms: shot.ms, phase: shot.phase, blocks });
  }
  if (references.length < 2) return { available: false, reason: 'fewer than two reference shots', shots: shots.length };
  if (!frames.length) return { available: false, reason: 'no shots after the return', shots: shots.length };
  return { available: true, dir, ...summarizeCoverage(references, frames, options) };
}
