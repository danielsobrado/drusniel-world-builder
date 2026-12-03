import * as THREE from 'three/webgpu';
import {
  Fn,
  abs,
  clamp,
  getViewPosition,
  length,
  max,
  oneMinus,
  pass,
  pow,
  screenUV,
  sin,
  smoothstep,
  step,
  time,
  uniform,
  vec2,
  vec4,
} from 'three/tsl';
import {
  PERF_COUNTER_WATER_PROJECTED_CAUSTIC_CPU_MS,
  PERF_COUNTER_WATER_PROJECTED_CAUSTIC_FRAMES,
  PerfCounters,
} from '../performance/qa/PerfCounters.js';
import { validateProjectedWaterCausticsConfig } from './ProjectedWaterCaustics.js';
import { UnderwaterOpticsState } from './UnderwaterOpticsState.js';
import { createUnderwaterOpticsNodes } from './UnderwaterOpticsNodes.js';
import { UnderwaterWaterScene } from './UnderwaterWaterScene.js';
import { resolveWaterlineBlend } from './UnderwaterTransition.js';
import { resolveOffshoreFft } from './fft/OceanFftConfig.js';
import { causticCameraWeight, causticLevels } from './fft/OceanFftCaustics.js';
import { writeCascadeUvOrigins } from './fft/OceanFftCoordinates.js';
import { OceanFftBinding } from './fft/OceanFftSampling.js';

const SKY_DEPTH_THRESHOLD = 0.9999;

function colorVector(value) {
  const color = new THREE.Color(value);
  return new THREE.Vector3(color.r, color.g, color.b);
}

function buildProjectedCaustics({
  beauty,
  depthTexture,
  cameraMatrixWorld,
  cameraProjectionMatrixInverse,
  cameraPosition,
  surfaceHeight,
  blend,
  color,
  originOffset = vec2(0, 0),
  config,
}) {
  return Fn(() => {
    const depth = depthTexture.sample(screenUV).r;
    const viewPosition = getViewPosition(
      screenUV,
      depth,
      cameraProjectionMatrixInverse,
    );
    const worldPosition = cameraMatrixWorld.mul(viewPosition).xyz;
    const belowSurfaceDepth = max(surfaceHeight.sub(worldPosition.y), 0);
    const belowSurface = step(worldPosition.y, surfaceHeight);
    const geometry = oneMinus(step(SKY_DEPTH_THRESHOLD, depth));
    const distance = length(worldPosition.sub(cameraPosition));
    const shallow = oneMinus(smoothstep(
      config.depthFadeStart,
      config.depthFadeEnd,
      belowSurfaceDepth,
    ));
    const distanceFade = oneMinus(smoothstep(
      config.maxDistance * 0.7,
      config.maxDistance,
      distance,
    ));
    const point = worldPosition.xz.add(originOffset).mul(config.scale);
    const phase = time.mul(config.speed);
    const waveA = sin(point.x.add(point.y.mul(0.73)).add(phase));
    const waveB = sin(point.x.mul(-0.62).add(point.y.mul(1.31)).sub(phase.mul(1.37)));
    const waveC = sin(point.x.mul(1.71).sub(point.y.mul(0.41)).add(phase.mul(0.63)));
    const interference = clamp(
      abs(waveA.add(waveB).mul(0.36).add(waveC.mul(0.28))),
      0,
      1,
    );
    const pattern = pow(interference, config.contrast);
    const amount = pattern
      .mul(shallow)
      .mul(distanceFade)
      .mul(belowSurface)
      .mul(geometry)
      .mul(blend)
      .mul(config.intensity);
    return vec4(beauty.rgb.add(color.mul(amount)), beauty.a);
  })();
}

export class UnderwaterCausticsPostProcess {
  constructor({ renderer, scene, config, qualityStrength = 1, optics = null, floatingOrigin = null, clock = undefined, waterSlots = [], waterlineRange = 0, seaOptics = {}, waterQuality = 'high',
    oceanFft = null, offshoreFft = null, offshoreGeography = null }) {
    this.renderer = renderer;
    this.scene = scene;
    this.clock = clock;
    this.config = validateProjectedWaterCausticsConfig(config);
    this.qualityStrength = Math.max(0, Number(qualityStrength) || 0);
    this.enabled = this.config.enabled && this.qualityStrength > 0;
    this.opticsState = this.enabled && optics?.enabled
      ? new UnderwaterOpticsState({ settings: optics, scene, floatingOrigin, seaOptics, waterQuality }) : null;
    this.waterScene = this.opticsState ? new UnderwaterWaterScene(waterSlots) : null;
    this.disposed = false;
    this.floatingOrigin = floatingOrigin;
    this.blend = uniform(0);
    this.waterline = uniform(0);
    this.waterlineEnabled = false;
    this.waterlineRange = Math.max(0, Number(waterlineRange) || 0);
    this.surfaceHeight = uniform(0);
    this.color = uniform(colorVector(this.config.color));
    this.cameraMatrixWorld = uniform(new THREE.Matrix4());
    this.cameraProjectionMatrixInverse = uniform(new THREE.Matrix4());
    this.cameraPosition = uniform(new THREE.Vector3());
    this.causticOriginOffset = uniform(new THREE.Vector2());
    this.scenePass = null;
    this.pipeline = null;
    this.sceneCpuMs = 0;
    // FFT caustics (PR I [P9] follow-on): `oceanFft()` is the surface view's live binding, or
    // null; `offshoreGeography(x, z)` the canonical sea at a point ({ shoreDistance, oceanMask,
    // waterCoverage }, or null). Built with the pipeline only where both are live.
    this.oceanFft = oceanFft;
    this.offshoreGeography = offshoreGeography;
    this.offshoreFft = offshoreFft ? resolveOffshoreFft(offshoreFft) : null;
    this.fftCaustics = null;
    this.fftOrigin = [0, 0, 0, 0];
    this.canonicalEye = { x: 0, z: 0 };
  }

  /** The FFT caustic inputs, or null (switch off, no FFT on this tier or backend, no optics). */
  createFftCaustics() {
    const settings = this.offshoreFft, live = this.oceanFft?.();
    if (!this.opticsState || !settings?.caustics.enabled || !live) return null;
    const binding = new OceanFftBinding({ size: live.size, tileSizes: live.tileSizes });
    return { binding, levels: causticLevels(binding), origin: uniform(new THREE.Vector4()), cameraWeight: uniform(0),
      refractiveIndex: this.opticsState.seaSettings.opticalDistance.refractiveIndex,
      slopeStrength: settings.slopeStrength, strength: settings.caustics.strength, band: settings.caustics };
  }

  /** Once per drawn frame: the live FFT output, the camera's cascade origins and its caustic weight. */
  updateFftCaustics() {
    const fft = this.fftCaustics;
    fft.binding.mirror(this.oceanFft?.() ?? null);
    const eye = this.cameraPosition.value;
    const canonical = this.floatingOrigin ? this.floatingOrigin.writeCanonical(eye.x, eye.z, this.canonicalEye) : { x: eye.x, z: eye.z };
    fft.origin.value.fromArray(writeCascadeUvOrigins(canonical.x, canonical.z, fft.binding.tileSizes, this.fftOrigin));
    const geography = fft.binding.available.value ? this.offshoreGeography?.(canonical.x, canonical.z) : null;
    fft.cameraWeight.value = geography ? causticCameraWeight({ ...geography, available: 1 }) : 0;
  }

  update({ blend = 0, surfaceHeight, waterKind, waterlineEnabled = false } = {}) {
    this.blend.value = THREE.MathUtils.clamp(Number(blend) || 0, 0, 1);
    this.waterlineEnabled = waterlineEnabled && Number.isFinite(surfaceHeight);
    if (!this.waterlineEnabled) this.waterline.value = 0;
    if (Number.isFinite(surfaceHeight)) this.surfaceHeight.value = surfaceHeight;
    this.opticsState?.update({ waterKind });
  }

  ensurePipeline(camera) {
    if (!this.scenePass) {
      this.scenePass = pass(this.scene, camera, { samples: this.renderer.samples });
      this.scenePass.name = 'Underwater Caustics Scene Pass';
      const renderScene = this.scenePass.updateBefore.bind(this.scenePass);
      this.scenePass.updateBefore = frame => {
        const started = performance.now();
        try {
          return this.waterScene ? this.waterScene.render(() => renderScene(frame)) : renderScene(frame);
        }
        finally { this.sceneCpuMs += performance.now() - started; }
      };
    }
    this.scenePass.camera = camera;
    if (!this.pipeline) {
      const beauty = this.scenePass.getTextureNode('output');
      const depthTexture = this.scenePass.getTextureNode('depth');
      this.pipeline = new THREE.RenderPipeline(this.renderer);
      const inputs = {
        beauty,
        clock: this.clock,
        depthTexture,
        cameraMatrixWorld: this.cameraMatrixWorld,
        cameraProjectionMatrixInverse: this.cameraProjectionMatrixInverse,
        cameraPosition: this.cameraPosition,
        surfaceHeight: this.surfaceHeight,
        blend: this.blend,
        waterline: this.waterline,
        color: this.color,
        originOffset: this.causticOriginOffset,
        config: {
          ...this.config,
          intensity: this.config.intensity * this.qualityStrength,
        },
      };
      this.fftCaustics = this.createFftCaustics();
      this.pipeline.outputNode = this.opticsState
        ? createUnderwaterOpticsNodes({ ...inputs, state: this.opticsState, qualityStrength: this.qualityStrength, fftCaustics: this.fftCaustics })
        : buildProjectedCaustics(inputs);
    }
  }

  updateCamera(camera) {
    camera.updateMatrixWorld();
    this.cameraMatrixWorld.value.copy(camera.matrixWorld);
    this.cameraProjectionMatrixInverse.value.copy(camera.projectionMatrixInverse);
    camera.getWorldPosition(this.cameraPosition.value);
    const origin = this.floatingOrigin?.getState?.();
    if (origin && this.config.scale > 0) {
      // Exact common period for wave coefficients (1, 0.73, -0.62, 1.31, 1.71, -0.41).
      const period = (100 * Math.PI * 2) / this.config.scale;
      this.causticOriginOffset.value.set(
        ((origin.x % period) + period) % period,
        ((origin.z % period) + period) % period,
      );
    } else {
      this.causticOriginOffset.value.set(0, 0);
    }
    this.opticsState?.updateCamera(camera, this.surfaceHeight.value);
    if (this.fftCaustics) this.updateFftCaustics();
  }

  get active() { return this.enabled && !this.disposed && (this.blend.value > 0 || this.waterline?.value > 0); }

  isActiveForCamera(camera) {
    if (this.opticsState && this.waterlineEnabled && this.enabled && !this.disposed) {
      camera.getWorldPosition(this.cameraPosition.value);
      this.waterline.value = resolveWaterlineBlend({ enabled: true,
        surfaceHeight: this.surfaceHeight.value, eyeY: this.cameraPosition.value.y,
        range: Math.max(camera.near, this.waterlineRange) });
    }
    return this.active;
  }

  render(camera) {
    if (!this.isActiveForCamera(camera)) return false;
    this.ensurePipeline(camera);
    this.updateCamera(camera);
    const startedAt = performance.now();
    this.sceneCpuMs = 0;
    this.pipeline.render();
    const pipelineCpuMs = performance.now() - startedAt;
    PerfCounters.inc(PERF_COUNTER_WATER_PROJECTED_CAUSTIC_FRAMES);
    PerfCounters.set(
      PERF_COUNTER_WATER_PROJECTED_CAUSTIC_CPU_MS,
      Math.max(0, pipelineCpuMs - this.sceneCpuMs),
    );
    PerfCounters.set('waterProjectedCausticSceneCpuMs', this.sceneCpuMs);
    PerfCounters.set('waterProjectedCausticPipelineCpuMs', pipelineCpuMs);
    return true;
  }

  prewarm(camera) {
    if (!this.enabled || this.disposed) return false;
    this.ensurePipeline(camera);
    this.updateCamera(camera);
    const previousBlend = this.blend.value;
    this.blend.value = 0;
    this.pipeline.render();
    this.blend.value = previousBlend;
    return true;
  }

  getStatus() {
    return Object.freeze({
      enabled: this.enabled,
      active: this.active,
      blend: this.blend.value,
      waterlineBlend: this.waterline.value,
      surfaceHeight: this.surfaceHeight.value,
      optics: Boolean(this.opticsState),
      fftCaustics: this.fftCaustics ? { available: this.fftCaustics.binding.available.value,
        cameraWeight: this.fftCaustics.cameraWeight.value, levels: this.fftCaustics.levels } : null,
    });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.pipeline?.dispose();
    this.scenePass?.dispose();
    this.fftCaustics?.binding.dispose();
    this.fftCaustics = null;
    this.pipeline = null;
    this.scenePass = null;
    this.renderer = null;
    this.scene = null;
  }
}
