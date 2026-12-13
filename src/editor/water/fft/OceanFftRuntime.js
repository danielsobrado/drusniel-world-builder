import { createOceanFftKernels, OCEAN_FFT_FIELD } from './OceanFftGpuKernels.js';
import { packCascadeSpectra, resolveFftTopology, tickTimeSeconds, waterTimeTick } from './OceanFftGpuLayout.js';
import { OceanFftGpuResources } from './OceanFftGpuResources.js';
import { resolveOceanBreakers, oceanBreakerStep } from './OceanBreakerConfig.js';
import { resolveOceanGeometrySpacing } from './OceanGeometrySpectrum.js';
import { precompileOceanFft } from './OceanFftPrecompile.js';

/**
 * The one GPU FFT of a renderer (PR I phase I.2). Not wired into the scene yet:
 * I.3/I.4 bind `output.texture`; until then only the QA fixture drives it.
 *
 * States: disabled → (configure) initializing → ready → (first clean dispatch) active;
 * unsupported without a WebGPU device; failed on any GPU error, device loss or
 * renderer change; disposed. `output` is non-null only while active, and always
 * names a completed transform of the spectrum revision and time it reports.
 */

export const OCEAN_FFT_STATE = Object.freeze({
  DISABLED: 'disabled', UNSUPPORTED: 'unsupported', INITIALIZING: 'initializing', READY: 'ready',
  ACTIVE: 'active', SUSPENDED: 'suspended', FAILED: 'failed', DISPOSED: 'disposed',
});
const S = OCEAN_FFT_STATE;
const LOG_PREFIX = '[ocean-fft]';
const DEFAULT_GPU = Object.freeze({
  createResources: (topology, options) => new OceanFftGpuResources(topology, options),
  createKernels: createOceanFftKernels,
});
const owners = new WeakMap();

/** Why a renderer cannot run the FFT, or null. The WebGL fallback has no compute. */
export function oceanFftUnsupportedReason(renderer) {
  const backend = renderer?.backend;
  if (!backend?.isWebGPUBackend) return 'requires the WebGPU backend';
  if (!backend.device) return 'renderer is not initialised';
  if (typeof renderer.compute !== 'function') return 'renderer has no compute';
  return null;
}

export class OceanFftRuntime {
  constructor(renderer, { enabled = true, gpu = DEFAULT_GPU, log = console, breakers, geometrySpacingMeters = null, geometryGradient = false, fuseButterflies = false, shareEvolution = false, precomputeTwiddles = false, workgroupLocal = false, packRealFields = false } = {}) {
    const breakerSettings = resolveOceanBreakers(breakers);
    this.geometrySpacingMeters = resolveOceanGeometrySpacing(geometrySpacingMeters);
    this.geometryGradient = geometryGradient;
    this.fuseButterflies = fuseButterflies;
    this.shareEvolution = shareEvolution;
    this.precomputeTwiddles = precomputeTwiddles;
    this.workgroupLocal = workgroupLocal;
    this.packRealFields = packRealFields;
    this.geometryDemand = true;
    const owner = owners.get(renderer);
    if (owner && (owner.state !== S.DISPOSED || owner.compiling)) throw new Error(`${LOG_PREFIX} this renderer already owns an FFT runtime.`);
    owners.set(renderer, this);
    this.renderer = renderer;
    this.gpu = gpu;
    this.breakerSettings = breakerSettings;
    this.foamWind = { windSpeed: 0, windDirection: 0 };
    this.log = log;
    const unsupported = enabled ? oceanFftUnsupportedReason(renderer) : null;
    this.state = !enabled ? S.DISABLED : unsupported ? S.UNSUPPORTED : S.INITIALIZING;
    this.reason = !enabled ? 'disabled' : unsupported;
    this.resources = null;
    this.kernels = null;
    this.renderedTargets = new WeakSet();
    this.device = null;
    this.published = null;
    this.configGeneration = 0;
    this.observedDevices = new WeakSet();
    this.spectrumRevision = 0;
    this.field = OCEAN_FFT_FIELD.SLOPE;
    this.geometryUpload = null;
    this.geometrySnapshot = null;
    this.applied = null; // { tick, spectrumRevision, field } of the last dispatched transform
    this.warming = null;
    this.compiling = null;
    this.computePrecompiled = false;
    this.retiredGpu = null;
    this.counters = { transforms: 0, skipped: 0, outputs: 0 };
  }

  /**
   * Build buffers and kernels for { size, tileSizes } and upload `spectra`
   * (OceanFftGpuLayout.buildCascadeSpectra or synthetic tables). Reconfiguring
   * (new size or cascade count) releases the previous allocation first.
   */
  configure({ size, tileSizes, spectra }) {
    if (this.compiling || ![S.INITIALIZING, S.READY, S.ACTIVE, S.SUSPENDED, S.FAILED].includes(this.state)) return false;
    this.releaseGpu();
    const unsupported = oceanFftUnsupportedReason(this.renderer);
    if (unsupported) {
      this.state = S.UNSUPPORTED;
      this.reason = unsupported;
      return false;
    }
    this.state = S.INITIALIZING;
    this.reason = null;
    try {
      const topology = resolveFftTopology({ size, tileSizes });
      const upload = packCascadeSpectra(spectra, topology);
      this.resources = this.gpu.createResources(topology, { breakers: this.breakerSettings, geometrySpacingMeters: this.geometrySpacingMeters, geometryGradient: this.geometryGradient, shareEvolution: this.shareEvolution, precomputeTwiddles: this.precomputeTwiddles });
      this.resources.upload(upload);
      if (this.geometrySpacingMeters !== null) this.geometryUpload = upload;
      this.kernels = this.gpu.createKernels(this.resources, { fuseButterflies: this.fuseButterflies,
        workgroupLocal: this.workgroupLocal, deviceLimits: this.renderer.backend.device.limits,
        packRealFields: this.packRealFields });
      this.kernels.fieldMode.value = this.field;
      this.device = this.renderer.backend.device;
      const device = this.device;
      if (!this.observedDevices.has(device)) {
        this.observedDevices.add(device);
        device.lost?.then(info => { if (this.device === device) this.handleDeviceLost(info); });
      }
      this.configGeneration++;
      this.spectrumRevision++;
      this.state = S.READY;
      return true;
    } catch (error) {
      this.fail(`configure failed: ${error.message}`, error);
      return false;
    }
  }

  /** Optional compile-only warmup. No dispatch or publication until prepare(). */
  precompileCompute() {
    if (this.compiling) return this.compiling;
    if (this.state !== S.READY || this.warming || !this.validateDevice()) return Promise.resolve(false);
    if (this.computePrecompiled) return Promise.resolve(true);
    if (typeof this.renderer.compileComputeAsync !== 'function') return Promise.resolve(false);
    const kernels = this.kernels;
    const generation = this.configGeneration;
    this.compiling = Promise.resolve().then(() => {
      if (this.state !== S.READY || this.kernels !== kernels) return false;
      return precompileOceanFft(this.renderer, kernels).then(() => true);
    }).then(compiled => {
      if (!compiled || this.state !== S.READY || generation !== this.configGeneration || !this.validateDevice()) return false;
      this.computePrecompiled = true;
      return true;
    }).catch(error => {
      if (this.state === S.READY && this.kernels === kernels) this.fail(`compute precompile failed: ${error.message}`, error);
      return false;
    }).finally(() => {
      this.compiling = null;
      const retired = this.retiredGpu;
      this.retiredGpu = null;
      retired?.kernels?.dispose();
      retired?.resources?.dispose();
      if (this.state === S.DISPOSED && owners.get(this.renderer) === this) owners.delete(this.renderer);
    });
    return this.compiling;
  }

  /** Upload a new spectrum without recompiling. Invalid tables throw and leave the old one live. */
  setSpectrum(spectra) {
    if (!this.resources) throw new Error(`${LOG_PREFIX} setSpectrum before configure.`);
    const upload = packCascadeSpectra(spectra, this.resources.topology);
    this.resources.upload(upload);
    if (this.geometrySpacingMeters !== null) this.geometryUpload = upload;
    this.spectrumRevision++;
  }

  /** QA only: transform alternate fields instead of the production packed slopes. */
  setField(field) {
    if (!Object.values(OCEAN_FFT_FIELD).includes(field)) throw new RangeError(`${LOG_PREFIX} unknown field ${field}.`);
    if (this.field !== field) this.resources?.breakers?.invalidate();
    this.field = field;
    if (this.kernels) this.kernels.fieldMode.value = field;
  }

  setFoamWind(wind) {
    if (Number.isFinite(wind?.windSpeed) && wind.windSpeed >= 0 && Number.isFinite(wind.windDirection)) this.foamWind = wind;
  }

  setGeometryDemand(wanted) { this.geometryDemand = Boolean(wanted); }

  get geometryDispatchRequired() {
    return Boolean(this.resources?.geometryFields && this.field === OCEAN_FFT_FIELD.SLOPE
      && (this.geometryDemand || this.state === S.READY));
  }

  get dispatchUnits() {
    if (!this.kernels) return 1;
    const base = this.kernels.dispatchCount + this.kernels.outputQuads.length;
    const evolution = this.kernels.sharedEvolution ? 1 : 0;
    if (this.field !== OCEAN_FFT_FIELD.SLOPE) return base + evolution;
    const extras = Object.keys(this.kernels.supplemental ?? {}).length
      + (this.geometryDispatchRequired ? Object.keys(this.kernels.geometry ?? {}).length : 0);
    const foamPasses = this.resources?.breakers ? this.resources.breakers.warmed ? 1 : 3 : 0;
    const packedSavings = this.geometryDispatchRequired && this.kernels.packedFields ? this.kernels.dispatchCount : 0;
    return evolution + base * (1 + extras) + this.kernels.outputQuads.length * foamPasses - packedSavings;
  }

  validateDevice() {
    if (this.renderer.backend.device === this.device) return true;
    this.fail('renderer device changed since configure');
    return false;
  }

  /**
   * Run the transform for absolute water time `timeSeconds` (any order; seeks are exact).
   * Returns true when GPU work was issued. Unchanged time, spectrum and field issue nothing.
   */
  prepare(timeSeconds) {
    if (this.state !== S.READY && this.state !== S.ACTIVE) return false;
    if (!this.validateDevice() || this.warming || this.compiling) return false;
    const tick = waterTimeTick(timeSeconds);
    const key = { tick, spectrumRevision: this.spectrumRevision, field: this.field, timeSeconds,
      geometryUpload: this.geometryUpload, geometry: this.geometryDispatchRequired };
    const applied = this.applied;
    const historySeek = this.resources?.breakers && oceanBreakerStep(applied?.timeSeconds, timeSeconds,
      this.breakerSettings.maxHistoryGapSeconds).reset;
    if (!historySeek && applied && applied.tick === tick && applied.spectrumRevision === key.spectrumRevision && applied.field === key.field && applied.geometry === key.geometry) {
      this.counters.skipped++;
      return false;
    }
    const firstRun = this.state === S.READY;
    let scopePushed = false;
    try {
      if (firstRun && typeof this.device.pushErrorScope === 'function'
          && typeof this.device.popErrorScope === 'function') {
        this.device.pushErrorScope('validation');
        scopePushed = true;
      }
      this.dispatch(tick, timeSeconds, key.geometry);
      this.applied = key;
      if (!firstRun) {
        this.publish(key);
        return true;
      }
      const generation = this.configGeneration;
      const validation = scopePushed ? this.device.popErrorScope() : undefined;
      scopePushed = false;
      this.warming = Promise.resolve(validation).then((error) => {
        if (generation !== this.configGeneration || this.state !== S.READY || !this.validateDevice()) return;
        this.warming = null;
        if (error) this.fail(`GPU validation error: ${error.message}`);
        else { this.state = S.ACTIVE; this.publish(key); }
      }, (error) => {
        if (generation !== this.configGeneration || this.state !== S.READY) return;
        this.warming = null;
        this.fail(`GPU error scope failed: ${error.message}`, error);
      });
      return true;
    } catch (error) {
      if (scopePushed) Promise.resolve(this.device?.popErrorScope?.()).catch(() => {});
      this.fail(`dispatch failed: ${error.message}`, error);
      return false;
    }
  }

  /** Resolves once a pending first-dispatch validation has settled (QA and tests). */
  async settled() {
    await this.compiling;
    await this.warming;
    return this.state;
  }

  dispatch(tick, timeSeconds, geometry) {
    const { renderer, kernels, resources } = this;
    kernels.tick.value = tick;
    const previous = renderer.getRenderTarget();
    const last = kernels.outputQuads.length - 1;
    const runTransform = transform => {
      if (kernels.localPlan) {
        renderer.compute(transform[0]);
        renderer.compute(kernels.axes, kernels.localPlan.dispatch);
      } else renderer.compute(transform);
    };
    const writeField = (target, mipmaps = true, quads = kernels.outputQuads) => {
      quads.forEach((quad, layer) => {
        target.texture.generateMipmaps = mipmaps && (layer === last || !this.renderedTargets.has(target));
        renderer.setRenderTarget(target, layer);
        quad.render(renderer);
      });
      this.renderedTargets.add(target);
    };
    const renderField = (transform, target, mipmaps = true) => {
      runTransform(transform);
      writeField(target, mipmaps);
    };
    const packed = kernels.packedFields;
    const packGeometry = Boolean(packed && geometry && this.field === OCEAN_FFT_FIELD.SLOPE);
    if (packed) packed.enabled.value = packGeometry ? 1 : 0;
    try {
      if (kernels.sharedEvolution) renderer.compute(kernels.sharedEvolution);
      if (resources.breakers && this.field === OCEAN_FFT_FIELD.SLOPE) {
        for (const [name, transform] of Object.entries(kernels.supplemental)) {
          if (packed && name === 'gradientCross') {
            runTransform(transform);
            writeField(resources.breakers.fields[name], true, packed.crossQuads);
            if (packGeometry) writeField(resources.geometryFields.geometryHeight, false, packed.heightQuads);
          } else renderField(transform, resources.breakers.fields[name]);
        }
        resources.breakers.update(renderer, timeSeconds, this.foamWind);
      }
      if (geometry) {
        for (const [name, transform] of Object.entries(kernels.geometry)) {
          if (packGeometry && name === 'geometryHeight') continue;
          renderField(transform, resources.geometryFields[name], false);
        }
      }
      // Preserve the primary field in ping for existing readback diagnostics.
      renderField(kernels.transform, resources.output);
    } finally {
      renderer.setRenderTarget(previous);
    }
    this.counters.transforms++;
    this.counters.outputs++;
  }

  publish({ tick, spectrumRevision, timeSeconds, field, geometryUpload, geometry }) {
    this.published = Object.freeze({
      texture: this.resources.output.texture, size: this.resources.topology.size,
      breakers: field === OCEAN_FFT_FIELD.SLOPE ? this.resources.breakers?.textures ?? null : null,
      geometry: geometry ? Object.freeze({
        spacingMeters: this.geometrySpacingMeters,
        ...Object.fromEntries(Object.entries(this.resources.geometryFields).map(([name, target]) => [name, target.texture])),
      }) : null,
      tileSizes: this.resources.topology.tileSizes, configGeneration: this.configGeneration,
      spectrumRevision, tick, tickTimeSeconds: tickTimeSeconds(tick), timeSeconds, field, generation: this.counters.transforms,
    });
    this.geometrySnapshot = this.published.geometry && geometryUpload ? Object.freeze({
      upload: geometryUpload, topology: this.resources.topology, spacingMeters: this.geometrySpacingMeters,
      tick, generation: this.published.generation, configGeneration: this.configGeneration, spectrumRevision,
    }) : null;
  }

  /** The last completed output, or null when nothing valid is published. */
  get output() {
    return this.state === S.ACTIVE ? this.published : null;
  }

  handleDeviceLost(info) {
    if (this.state === S.DISPOSED || this.device === null) return;
    this.fail(`device lost: ${info?.reason ?? 'unknown'} ${info?.message ?? ''}`.trim());
  }

  fail(reason, error) {
    if (this.state === S.DISPOSED) return;
    this.state = S.FAILED;
    this.reason = reason;
    this.log.error?.(`${LOG_PREFIX} ${reason}; the authored sea detail stays in use.`, error ?? '');
    this.releaseGpu();
  }

  suspend() {
    if (this.state !== S.ACTIVE || this.warming || !this.resources) return false;
    this.state = S.SUSPENDED;
    this.reason = 'surface suspended';
    this.releaseGpu();
    return true;
  }

  releaseGpu() {
    // Three can still be building node bindings after the asynchronous call yields.
    if (this.compiling && (this.kernels || this.resources)) {
      this.retiredGpu = { kernels: this.kernels, resources: this.resources };
    } else {
      this.kernels?.dispose();
      this.resources?.dispose();
    }
    this.computePrecompiled = false;
    this.kernels = null;
    this.resources = null;
    this.renderedTargets = new WeakSet();
    this.device = null;
    this.published = null;
    this.geometryUpload = null;
    this.geometrySnapshot = null;
    this.applied = null;
    this.warming = null;
    this.counters.outputs = 0;
  }

  diagnostics() {
    const topology = this.resources?.topology;
    return {
      state: this.state, reason: this.reason, size: topology?.size ?? 0, cascades: topology?.cascades ?? 0,
      computeCompiling: Boolean(this.compiling), computePrecompiled: this.computePrecompiled,
      bytes: this.resources?.bytes ?? null, dispatchesPerTransform: this.kernels?.dispatchCount ?? 0,
      dispatchUnits: this.kernels ? this.dispatchUnits : 0,
      sharedEvolution: Boolean(this.kernels?.sharedEvolution),
      precomputedTwiddles: Boolean(this.resources?.twiddles),
      packedRealFields: Boolean(this.kernels?.packedFields),
      workgroupLocal: Boolean(this.kernels?.localPlan),
      workgroupSharedBytes: this.kernels?.localPlan?.sharedBytes ?? 0,
      outputPasses: this.kernels?.outputQuads.length ?? 0, spectrumRevision: this.spectrumRevision,
      configGeneration: this.configGeneration, ...this.counters,
    };
  }

  dispose() {
    if (this.state === S.DISPOSED) return;
    this.releaseGpu();
    this.state = S.DISPOSED;
    this.reason = 'disposed';
    if (!this.compiling && owners.get(this.renderer) === this) owners.delete(this.renderer);
  }
}
