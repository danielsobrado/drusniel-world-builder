import { CoastalImpactSpray } from './CoastalImpactSpray.js';
import { staticWaterAt } from '../water/StaticWaterSample.js';
import { WATER_KIND_OCEAN } from '../water/WaterConstants.js';
import { sampleSeaSwellCpu } from '../water/SeaSwell.js';
import { seaSharpness, seaStateUniforms, seaSurfaceOffset } from '../water/seaState.js';
import { sampleWorldStoreSeaExposure } from '../water/TerrainWaterQueries.js';
import { waterVisualClock } from '../water/WaterVisualClock.js';
import { resolveOffshoreFft } from '../water/fft/OceanFftConfig.js';
import { resolveFftWind } from '../water/fft/OceanFftWeather.js';
import { oceanSprayEnabled, resolveOceanSpray } from '../water/OceanSprayConfig.js';
import { oceanSprayParticle, sprayCrestIntensity, sprayProbes, sprayTicks } from '../water/OceanSprayMath.js';
import { PerfCounters } from '../performance/qa/PerfCounters.js';

/** Near-camera, crest-driven spray with canonical births and GPU-only particle motion. */
export class OffshoreSpray {
  static create(terrainView, config) {
    if (!config.water?.enabled || !config.water.sea?.enabled) return null;
    const settings = resolveOceanSpray(config.water.sea.oceanSpray);
    return oceanSprayEnabled(settings, config.water.qualityTier)
      ? new OffshoreSpray(terrainView, config, settings) : null;
  }

  constructor(terrainView, config, settings) {
    this.terrainView = terrainView;
    this.sea = config.water.sea;
    this.settings = settings;
    this.weatherSettings = resolveOffshoreFft(this.sea.offshoreFft).weather;
    this.wind = resolveFftWind(null, this.weatherSettings);
    this.lastTime = NaN;
    this.lastX = NaN;
    this.lastZ = NaN;
    this.active = false;
    this.pool = new CoastalImpactSpray({
      scene: terrainView.scene, floatingOrigin: terrainView.floatingOrigin, settings,
      qualityTier: config.water.qualityTier, offshore: true,
      alphaCutoff: config.enhancements?.environmentalFragmentAdmission
        ? config.enhancements.environmentalFragmentBudget.transparentAlphaCutoff : 0,
    });
  }

  setWeather(weather) {
    this.wind = resolveFftWind(weather, this.weatherSettings);
  }

  reset() {
    this.pool.reset();
    this.lastTime = NaN;
    this.lastX = NaN;
    this.lastZ = NaN;
    this.active = false;
    PerfCounters.set('oceanSpraySubmittedInstances', 0);
    PerfCounters.set('oceanSprayProbes', 0);
    PerfCounters.set('oceanSprayEvents', 0);
    PerfCounters.set('oceanSprayEmitted', 0);
  }

  update(camera, oceanVisible) {
    const time = waterVisualClock.value;
    const seaLevel = seaStateUniforms.seaLevel.value;
    const height = camera?.position.y - seaLevel;
    if (!oceanVisible || !camera || !Number.isFinite(time) || !Number.isFinite(height) || height > this.settings.cameraHeightLimitMeters
      || height < -1.5) {
      if (this.active) this.reset();
      return;
    }
    const storm = seaStateUniforms.storm.value;
    if (storm < this.settings.minimumStorm && !this.pool.live) {
      if (this.active) this.reset();
      return;
    }
    const position = this.terrainView.floatingOrigin.toCanonical(camera.position.x, camera.position.z);
    const jumped = Math.hypot(position.x - this.lastX, position.z - this.lastZ) > this.settings.radiusMeters;
    const step = sprayTicks(this.lastTime, time, this.settings);
    if (jumped || step.reset) this.reset();
    this.active = true;
    this.lastTime = time;
    this.lastX = position.x;
    this.lastZ = position.z;
    this.pool.beginFrame(time);
    let events = 0, probes = 0, emitted = 0;
    if (!jumped && !step.reset && storm >= this.settings.minimumStorm) {
      const sharpness = seaSharpness(this.sea, storm);
      for (const tick of step.ticks) {
        const result = this.emitStep(position, tick, time, storm, sharpness);
        events += result.events;
        probes += result.probes;
        emitted += result.emitted;
      }
    }
    this.pool.update(time);
    PerfCounters.set('oceanSprayProbes', probes);
    PerfCounters.set('oceanSprayEvents', events);
    PerfCounters.set('oceanSprayEmitted', emitted);
  }

  emitStep(position, tick, time, storm, sharpness) {
    const settings = this.settings;
    const points = sprayProbes(position.x, position.z, tick, settings);
    const dt = 1 / settings.updateHz;
    const sampleTime = tick * dt;
    let events = 0, probes = 0, emitted = 0;
    for (const point of points) {
      if (events >= settings.maxEventsPerStep || this.pool.live >= this.pool.capacity) break;
      probes++;
      const crest = sampleSeaSwellCpu(point.x, point.z, sampleTime, sharpness);
      if (crest < settings.minimumCrest) continue;
      const previous = sampleSeaSwellCpu(point.x, point.z, sampleTime - dt, sharpness);
      const next = sampleSeaSwellCpu(point.x, point.z, sampleTime + dt, sharpness);
      const intensity = sprayCrestIntensity(previous, crest, next, storm, settings);
      if (intensity <= 0) continue;
      const water = staticWaterAt(this.terrainView, point.x, point.z);
      if (water?.kind !== WATER_KIND_OCEAN || water.coverage < 0.95
        || water.depth < settings.minimumDepthMeters || water.shoreDistance < settings.minimumShoreMeters) continue;
      const exposure = sampleWorldStoreSeaExposure(this.terrainView.worldStore, point.x, point.z, water.shoreDistance);
      if (exposure < 0.75) continue;
      const y = water.surfaceHeight + seaSurfaceOffset(point.x, point.z, water.depth, water.shoreDistance, exposure);
      if (!Number.isFinite(y)) continue;
      const event = { ...point, y, time, intensity: intensity * exposure, ...this.wind };
      const count = Math.max(1, Math.round(settings.dropletsPerEvent * event.intensity));
      const mist = Math.round(settings.mistPerEvent * event.intensity);
      events++;
      for (let i = 0; i < count + mist; i++) {
        if (this.pool.appendParticle(oceanSprayParticle(event, i, i >= count, settings))) emitted++;
      }
    }
    return { events, probes, emitted };
  }

  dispose() {
    this.reset();
    this.pool.dispose();
  }
}
