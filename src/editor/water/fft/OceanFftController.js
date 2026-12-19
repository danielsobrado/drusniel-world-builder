import { PerfCounters } from '../../performance/qa/PerfCounters.js';
import { OFFSHORE_FFT_SEED, OFFSHORE_FFT_WIND } from './OceanFftConstants.js';
import { OFFSHORE_FFT_DEFAULTS } from './OceanFftConfig.js';
import { resolveOceanFftProfile } from './OceanFftQuality.js';
import { OceanFftRuntime, OCEAN_FFT_STATE, oceanFftUnsupportedReason } from './OceanFftRuntime.js';
import { admitCompute, cancelComputeWait } from '../../performance/gpu/GpuComputeBudget.js';
import { OceanFftBinding } from './OceanFftSampling.js';
import { OceanFftSpectrumState } from './OceanFftSpectrumState.js';
import { resolveFftWind } from './OceanFftWeather.js';
import { resolveOceanFftAdaptive } from './OceanFftAdaptiveConfig.js';
import { OceanFftAdaptiveCadence } from './OceanFftAdaptiveCadence.js';

/** Longest real-time step a transition takes from one frame (a stall must not skip it). */
const MAX_STEP_SECONDS = 0.25;

/**
 * The surface view's FFT (PR I phases I.3–I.5, I.0 Decision C): one runtime and one
 * shared binding per view, built once for the view's water tier. A tier change
 * rebuilds the whole surface view, so this is disposed and recreated with it:
 * one clean target rebuild, no per-slot instances, no material recompiles.
 *
 * Weather (I.5): `setWeather` takes the world's resolved wind each frame (cheap);
 * `prepare` moves the spectrum toward it through OceanFftSpectrumState and uploads
 * with `setSpectrum` (never `configure`), keeping the roughness table on the same
 * spectrum. Evolution stays on absolute water time, once per frame, never per capture.
 */
export class OceanFftController {
  /** The controller for this view, or null when the profile is off (reason logged once). */
  static create({ renderer, qualityTier, requested, log = console, gpu, weather, breakers, reconstruction, adaptive, geometrySpacingMeters = null }) {
    const profile = resolveOceanFftProfile({
      qualityTier, requested, unsupportedReason: requested ? oceanFftUnsupportedReason(renderer) : null,
    });
    if (!profile.enabled) {
      if (requested) log.warn?.(`[ocean-fft] off: ${profile.reason}.`);
      return null;
    }
    return new OceanFftController(renderer, profile, { log, gpu, weather, breakers, reconstruction, adaptive, geometrySpacingMeters });
  }

  /**
   * @param {object} [options.gpu] the runtime's resource factory, injectable for tests
   * @param {object} [options.weather] resolved `offshoreFft.weather`
   */
  constructor(renderer, profile, { log = console, gpu = undefined, weather = OFFSHORE_FFT_DEFAULTS.weather, breakers = OFFSHORE_FFT_DEFAULTS.breakers,
    reconstruction = OFFSHORE_FFT_DEFAULTS.reconstruction, adaptive = OFFSHORE_FFT_DEFAULTS.adaptive,
    geometrySpacingMeters = null } = {}) {
    this.profile = profile;
    this.log = log;
    this.weatherSettings = weather;
    const adaptiveSettings = resolveOceanFftAdaptive(adaptive);
    this.adaptive = adaptiveSettings.enabled ? new OceanFftAdaptiveCadence(adaptiveSettings) : null;
    this.runtime = new OceanFftRuntime(renderer, { log, gpu, breakers, geometrySpacingMeters });
    this.binding = new OceanFftBinding({ ...profile, breakers: breakers.enabled, reconstruction, geometrySpacingMeters });
    this.wind = resolveFftWind(null, weather);
    this.runtime.setFoamWind(this.wind);
    this.spectrum = new OceanFftSpectrumState({
      size: profile.size, cascades: profile.cascades, seed: OFFSHORE_FFT_SEED,
      fetchMeters: OFFSHORE_FFT_WIND.fetchMeters, transitionSeconds: weather.transitionSeconds, wind: this.wind,
    });
    this.weatherSeen = false;
    this.lastMs = null;
    this.lastPreparedTime = null;
    this.forceNextPrepare = true;
    this.runtime.configure({ size: profile.size, tileSizes: profile.tileSizes, spectra: this.spectrum.current });
    this.binding.setSpectra(this.spectrum.current);
  }

  get tileSizes() {
    return this.profile.tileSizes;
  }

  /**
   * This frame's resolved weather: `{ enabled, directionDegrees, intensity }` (WorldWindPass).
   * The first sample snaps (no fade-in from the reference at startup); later ones transition.
   */
  setWeather(weather) {
    this.wind = resolveFftWind(weather, this.weatherSettings);
    this.runtime.setFoamWind(this.wind);
    if (!this.weatherSeen) {
      this.weatherSeen = true;
      this.settleWeather();
    }
  }

  /** Finish any transition now (startup, QA captures): the spectrum is exactly the current wind's. */
  /** Reseed the breaker foam history at the next prepare (QA, before a capture replays its last seconds). */
  restartVisualHistory() { this.runtime.resources?.breakers?.invalidate(); }

  settleWeather() {
    const spectra = this.spectrum.settle(this.wind);
    if (spectra) { this.upload(spectra); this.forceNextPrepare = true; }
  }

  surfaceReclaimableBytes() {
    const runtime = this.runtime;
    return runtime.state === OCEAN_FFT_STATE.ACTIVE && !runtime.warming
      ? runtime.resources?.bytes?.total ?? 0 : 0;
  }

  suspendSurfaceResources() {
    if (!this.surfaceReclaimableBytes()) return false;
    this.binding.update(null);
    if (!this.runtime.suspend()) return false;
    cancelComputeWait(this.runtime.renderer, this);
    this.lastMs = null;
    this.lastPreparedTime = null;
    this.forceNextPrepare = true;
    this.adaptive?.reset();
    PerfCounters.set('oceanFftAdaptiveReduced', 0);
    PerfCounters.set('oceanFftActive', 0);
    PerfCounters.set('oceanFftBytes', 0);
    return true;
  }

  prepareSurfaceResources() {
    const runtime = this.runtime;
    if (runtime.state !== OCEAN_FFT_STATE.SUSPENDED) return false;
    if (!runtime.configure({ size: this.profile.size, tileSizes: this.profile.tileSizes, spectra: this.spectrum.current })) return false;
    this.binding.setSpectra(this.spectrum.current);
    PerfCounters.inc('locationSurface.fftRegenerations');
    return true;
  }

  warmSurfaceTransform(timeSeconds) {
    const runtime = this.runtime;
    if (runtime.state !== OCEAN_FFT_STATE.READY || !runtime.validateDevice()
        || runtime.warming || !Number.isFinite(timeSeconds)) return false;
    if (!admitCompute(runtime.renderer, this, 'fft', runtime.dispatchUnits, false)) return false;
    // The normal surface prepare owns publication to water materials.
    return runtime.prepare(timeSeconds);
  }

  setGeometryDemand(wanted) { this.runtime.setGeometryDemand(wanted); }

  cancelWarmupWait() { cancelComputeWait(this.runtime.renderer, this); }

  get geometryWarmupNeeded() {
    const { state, warming } = this.runtime;
    return Boolean(this.binding.geometryFields && (state === OCEAN_FFT_STATE.SUSPENDED
      || (state === OCEAN_FFT_STATE.READY && !warming)));
  }

  /** Optional candidate first use, admitted in the existing deferred work phase. */
  prewarmGeometry(timeSeconds) {
    if (!this.geometryWarmupNeeded) return false;
    const renderer = this.runtime.renderer;
    if (renderer._isDeviceLost || renderer.getRenderTarget?.() != null || renderer.getMRT?.() != null
      || renderer.xr?.isPresenting === true) return false;
    if (this.runtime.state === OCEAN_FFT_STATE.SUSPENDED) {
      const started = performance.now();
      if (this.prepareSurfaceResources()) PerfCounters.inc('oceanGeometryWarmupPreparations');
      PerfCounters.inc('oceanGeometryWarmupPreparationCpuMs', performance.now() - started);
      return false;
    }
    const started = performance.now();
    const issued = this.warmSurfaceTransform(timeSeconds);
    if (issued) {
      PerfCounters.inc('oceanGeometryWarmupTransforms');
      PerfCounters.inc('oceanGeometryWarmupDispatchCpuMs', performance.now() - started);
    }
    return issued;
  }

  oceanHidden() {
    if (this.adaptive?.lastMs !== null && this.adaptive) {
      this.adaptive.reset();
      PerfCounters.set('oceanFftAdaptiveReduced', 0);
    }
    cancelComputeWait(this.runtime.renderer, this);
  }

  /** Once per frame before the main draw, with the shared water clock. */
  prepare(timeSeconds, nowMs = performance.now(), cameraAltitudeMeters = null) {
    const runtime = this.runtime;
    if (runtime.state === OCEAN_FFT_STATE.READY || runtime.state === OCEAN_FFT_STATE.ACTIVE) {
      runtime.validateDevice();
    }
    // The experimental cold transform waits for deferred admission.
    if (this.binding.geometryFields && (runtime.state === OCEAN_FFT_STATE.READY || runtime.state === OCEAN_FFT_STATE.SUSPENDED)) {
      this.binding.update(null);
      return;
    }
    if (runtime.state === OCEAN_FFT_STATE.SUSPENDED && !this.prepareSurfaceResources()) return;
    const ready = runtime.state === OCEAN_FFT_STATE.READY || runtime.state === OCEAN_FFT_STATE.ACTIVE;
    if (!ready) {
      cancelComputeWait(runtime.renderer, this);
      this.binding.update(null);
      PerfCounters.set('oceanFftActive', 0);
      PerfCounters.set('oceanFftBytes', 0);
      return;
    }
    const seek = this.lastPreparedTime === null || timeSeconds < this.lastPreparedTime || timeSeconds - this.lastPreparedTime > MAX_STEP_SECONDS;
    const output = runtime.output;
    const geometryChanged = Boolean(this.binding.geometryFields && output
      && Boolean(output.geometry) !== runtime.geometryDispatchRequired);
    const mandatory = !output || this.forceNextPrepare || seek || geometryChanged;
    if (this.adaptive) {
      const protectedView = Boolean(this.binding.geometryFields && runtime.geometryDemand)
        || this.wind.windSpeed >= this.adaptive.settings.protectedWindSpeed
        || runtime.state !== OCEAN_FFT_STATE.ACTIVE || Boolean(runtime.warming || runtime.compiling);
      const reduced = this.adaptive.observe(nowMs, cameraAltitudeMeters, protectedView);
      PerfCounters.set('oceanFftAdaptiveReduced', Number(reduced));
      if (this.adaptive.shouldDefer({ nowMs, timeSeconds, lastMs: this.lastMs,
        lastTimeSeconds: output?.timeSeconds, mandatory,
        maxWaterGapSeconds: runtime.resources?.breakers ? runtime.breakerSettings.maxHistoryGapSeconds : Infinity })) {
        cancelComputeWait(runtime.renderer, this);
        this.binding.update(output);
        PerfCounters.inc('oceanFftAdaptiveDeferred');
        return;
      }
    }
    if (!runtime.warming && !admitCompute(runtime.renderer, this, 'fft', runtime.dispatchUnits, mandatory)) {
      this.binding.update(runtime.output);
      return;
    }
    if (runtime.warming) cancelComputeWait(runtime.renderer, this);
    const dt = this.lastMs === null ? 0 : Math.min(MAX_STEP_SECONDS, Math.max(0, (nowMs - this.lastMs) / 1000));
    this.lastMs = nowMs;
    const spectra = this.spectrum.update(dt, this.wind);
    if (spectra) this.upload(spectra);
    this.runtime.prepare(timeSeconds);
    this.lastPreparedTime = timeSeconds;
    this.forceNextPrepare = false;
    this.binding.update(this.runtime.output);
    // Read the fields directly: diagnostics() builds an object, and this runs every frame.
    PerfCounters.set('oceanFftActive', this.binding.available.value);
    PerfCounters.set('oceanFftBytes', this.runtime.resources?.bytes?.total ?? 0);
    PerfCounters.set('oceanFftTransforms', this.runtime.counters.transforms);
    PerfCounters.set('oceanFftWindSpeed', this.spectrum.wind.windSpeed);
  }

  /** GPU coefficients and the roughness table move together, or not at all. */
  upload(spectra) {
    if (!this.runtime.resources) return; // failed or lost: the authored detail is showing
    try {
      this.runtime.setSpectrum(spectra);
      this.binding.setSpectra(spectra);
    } catch (error) {
      // setSpectrum validates before uploading: the previous spectrum stays live.
      this.log.error?.(`[ocean-fft] weather spectrum rejected: ${error.message}`);
    }
  }

  dispose() {
    cancelComputeWait(this.runtime.renderer, this);
    this.binding.dispose();
    this.runtime.dispose();
    this.adaptive?.reset();
    PerfCounters.set('oceanFftAdaptiveReduced', 0);
    PerfCounters.set('oceanFftActive', 0);
    PerfCounters.set('oceanFftBytes', 0);
  }
}
