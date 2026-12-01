import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { performance } from 'node:perf_hooks';
import { captureWorldCanvas } from './world-visual-canvas.mjs';
import { prepareVisualPose } from './world-visual-prepare-pose.mjs';
import { fileHash } from './world-visual-report.mjs';

import { assertLabRenderState, assertLabShadows } from './vegetation-lab-render-state.mjs';
import { assertCaptureParameters, assertCaptureIdentity } from './vegetation-lab-identity.mjs';

const POSITION_TOLERANCE = 0.05;
const ROTATION_TOLERANCE = 0.0001;
const FRAME_TIMEOUT = 180000;

export async function labState(page) {
  return page.evaluate(() => window.__worldVisualQa.vegetationLabCaptureState());
}

export function assertLabState(reference, state) {
  if (!state.ready || !state.assetsReady || !state.clock?.paused || state.backend !== 'webgpu') throw new Error('Scene or assets not ready.');
  assertCaptureIdentity(reference, state);
  if (!reference) return;
  if (state.animationSeconds !== reference.animationSeconds || state.biome !== reference.biome || state.clock.hour !== reference.clock.hour ||
      Math.abs(state.fov - reference.fov) > ROTATION_TOLERANCE ||
      Math.hypot(...state.position.map((v, i) => v - reference.position[i])) > POSITION_TOLERANCE ||
      state.quaternion.some((v, i) => Math.abs(v - reference.quaternion[i]) > ROTATION_TOLERANCE) ||
      JSON.stringify(state.placements) !== JSON.stringify(reference.placements)) throw new Error('Warm scene identity changed; prepare the pose again.');
}

function assertGraphState(applied, state) {
  const graph = state.graph;
  if (!graph || graph.mode !== applied.graph.mode || graph.generation !== applied.graph.generation ||
      graph.affectedMaterials !== applied.graph.affectedMaterials) {
    throw new Error('Resident foliage graph changed during capture.');
  }
}

export class VegetationLabSession {
  constructor(page, config) {
    this.page = page;
    this.config = config;
    this.reference = null;
  }

  async prepare(pose, target) {
    const start = performance.now();
    await this.page.evaluate(light => window.__worldVisualQa.setLighting(light), this.config.lighting);
    await this.page.evaluate(seconds => window.__worldVisualQa.setVegetationLabTime(seconds), this.config.animationSeconds);
    await prepareVisualPose(this.page, pose, { minimumMs: 0, timeoutMs: FRAME_TIMEOUT });
    await this.page.evaluate(() => window.__worldVisualQa.settleLighting());
    await this.page.evaluate(() => {
      window.__worldVisualQa.setVegetationGraphMode('baseline');
      window.__worldVisualQa.setVegetationLabParameters(null);
    });
    const shadowCount = await this.page.evaluate(() => window.__worldVisualQa.refreshVegetationLabShadows());
    await this.page.evaluate(options => window.__worldVisualQa.waitVegetationLabFrames(options), {
      frames: this.config.framesPerVariant, timeoutMs: this.config.timeoutMs,
    });
    const state = await labState(this.page);
    assertLabState(null, state);
    assertLabShadows(state.renderState, shadowCount);
    if (state.animationSeconds !== this.config.animationSeconds) throw new Error('Animation override missing.');
    if (Math.hypot(state.position[0] - pose.x, state.position[2] - pose.z) > POSITION_TOLERANCE) throw new Error('Prepared pose position mismatch.');
    if (target?.stableId && pose.targetDistance !== undefined && !state.placements.tree.includes(target.stableId)) throw new Error('Target placement missing.');
    this.reference = state;
    if (!await this.page.evaluate(() => window.__worldVisualQa.setCaptureUi(true))) throw new Error('Clean capture mode was blocked.');
    return { wallMs: performance.now() - start, state };
  }

  async capture(variant, file) {
    if (!this.reference) throw new Error('Prepare a scene first.');
    if (this.config.captureMode === 'render-frame') return this.captureRenderFrame(variant, file);
    const start = performance.now();
    const applied = await this.page.evaluate(({parameters,graphMode}) => window.__worldVisualQa.applyVegetationLabVariant(parameters,graphMode),
      {parameters:variant.parameters,graphMode:variant.graphMode ?? 'baseline'});
    const appliedMs = performance.now() - start;
    const fence = await this.page.evaluate(options => window.__worldVisualQa.waitVegetationLabFrames(options), {
      frames: this.config.framesPerVariant, timeoutMs: this.config.timeoutMs,
    });
    const before = await labState(this.page);
    assertLabState(this.reference, before);
    assertCaptureParameters(variant.parameters, before.parameters);
    assertGraphState(applied, before);
    assertLabRenderState(this.reference.renderState, before.renderState, applied.resetCount);
    const captureStart = performance.now();
    await captureWorldCanvas(this.page, file);
    const captureMs = performance.now() - captureStart;
    const after = await labState(this.page);
    assertLabState(this.reference, after);
    assertCaptureParameters(variant.parameters, after.parameters);
    assertGraphState(applied, after);
    assertLabRenderState(this.reference.renderState, after.renderState, applied.resetCount);
    if (JSON.stringify(before.parameters.override) !== JSON.stringify(after.parameters.override)) throw new Error('Visual parameters changed during capture.');
    return { id: variant.id, requested: variant.parameters, graphMode:variant.graphMode ?? 'baseline', state: after, renderEvidence: { applied, before: before.renderState, after: after.renderState, fence }, timings: { appliedMs, fenceMs: fence.wallMs, captureMs, totalMs: performance.now() - start }, sha256: await fileHash(file) };
  }

  async captureRenderFrame(variant, file) {
    const start = performance.now();
    const before = await labState(this.page);
    assertLabState(this.reference, before);
    const { png, state, applied, ...frame } = await this.page.evaluate(({ parameters, options }) =>
      window.__worldVisualQa.captureVegetationLabFrame(parameters, options),
    { parameters: variant.parameters, options: { frames: this.config.framesPerVariant, timeoutMs: this.config.timeoutMs, graphMode:variant.graphMode ?? 'baseline' } });
    assertLabState(this.reference, state);
    assertCaptureParameters(variant.parameters, state.parameters);
    assertGraphState(applied, state);
    assertLabRenderState(this.reference.renderState, state.renderState, applied.resetCount);
    if (frame.serial !== applied.frameSerial + this.config.framesPerVariant) throw new Error('Capture frame mismatch.');
    const bytes = Buffer.from(png, 'base64');
    const { info, data } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (info.width !== frame.width || info.height !== frame.height ||
        frame.width !== this.config.viewport.width || frame.height !== this.config.viewport.height) {
      throw new Error('Capture dimensions mismatch.');
    }
    let visible = false;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) { visible = true; break; }
    if (!visible) throw new Error('Renderer frame is fully transparent.');
    const after = await labState(this.page);
    assertLabState(this.reference, after);
    assertCaptureParameters(variant.parameters, after.parameters);
    assertGraphState(applied, after);
    assertLabRenderState(this.reference.renderState, after.renderState, applied.resetCount);
    await writeFile(file, bytes, { flag: 'wx' });
    return { id: variant.id, requested: variant.parameters, graphMode:variant.graphMode ?? 'baseline', state,
      renderEvidence: { applied, frame, captured: state.renderState, after: after.renderState },
      timings: { frameCaptureMs: frame.wallMs, totalMs: performance.now() - start }, sha256: await fileHash(file) };
  }

  async close() {
    this.reference = null;
    await this.page.evaluate(() => {
      const qa = window.__worldVisualQa;
      qa.setVegetationGraphMode('baseline');
      qa.setVegetationLabTime(null);
      qa.setVegetationLabParameters(null);
      qa.setCaptureUi(false);
      qa.setAvatarVisible(true);
    });
  }
}
