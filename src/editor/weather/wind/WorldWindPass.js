import { vegetationVisualTimeOverride } from '../../stylized/VegetationVisualClock.js';
/**
 * Renders the world wind field into `worldWindTarget` at its scheduled cadence, and
 * answers CPU queries for the same field.
 *
 * The texture window follows the camera but is snapped to whole texels in
 * canonical coordinates, so it neither swims as the camera moves nor jumps when
 * the floating origin rebases. The prevailing wind comes from the weather: its
 * wind vector sets the direction and scales the intensity; with weather off the
 * configured default blows.
 *
 * Cost: one 128 × 128 full-screen pass (≈16k field evaluations) per frame,
 * instead of the same evaluation per grass vertex.
 */

import * as THREE from 'three/webgpu';
import { ForestWindWindow } from '../../stylized/forest/ForestWindWindow.js';
import { vegetationResponseEnabled } from '../../stylized/forest/vegetationResponse.js';
import { forestGusts, groundShelterNode } from './windExposure.js';
import { float, texture, uniform, uv, vec2, vec4 } from 'three/tsl';
import { createWindFieldNode, resolveWindFieldConfig, sampleWindFieldCpu } from './windFieldModel.js';
import {
  WIND_TEXTURE_SIZE,
  WIND_WINDOW_METRES,
  worldWindCamera,
  worldWindTarget,
  worldWindUniforms,
} from './worldWindState.js';
import { evaluateLevels, STORM_WIND } from '../storm/stormCurves.js';
import { windRefreshRequired } from './windRefreshPolicy.js';

const RAD_TO_DEG = 180 / Math.PI;
/** Weather wind magnitude → field intensity: calm air still moves a little. */
const INTENSITY_FLOOR = 0.45;
const INTENSITY_PER_UNIT = 0.35;
const INTENSITY_CEILING = 2.4;

/**
 * Prevailing wind from the weather settings.
 * @returns {{ directionDegrees: number, intensity: number }}
 */
export function prevailingWindFromWeather(weather, fallbackDirection) {
  const x = Number(weather?.windX);
  const z = Number(weather?.windZ);
  const magnitude = Math.hypot(x, z);
  if (!weather?.enabled || !(magnitude > 1e-4)) {
    return {
      directionDegrees: Math.atan2(fallbackDirection[1], fallbackDirection[0]) * RAD_TO_DEG,
      intensity: 1,
    };
  }
  const intensity = Math.min(
    INTENSITY_CEILING,
    INTENSITY_FLOOR + magnitude * INTENSITY_PER_UNIT * (0.5 + Number(weather.intensity ?? 1) * 0.5),
  );
  return { directionDegrees: Math.atan2(z, x) * RAD_TO_DEG, intensity };
}

/**
 * The storm's wind channel (0..1) on top of the settings' wind: the intensity
 * rises from the settings' value to the ceiling along the §5.3 table, and the
 * gusts come more often and harder. At 0 the settings' wind is untouched.
 */
export function stormWindShape(baseIntensity, wind, params) {
  const lift = (evaluateLevels(STORM_WIND.intensity, wind) - 1) / (INTENSITY_CEILING - 1);
  const s = Math.max(0, Math.min(1, Number(wind) || 0));
  return {
    intensity: baseIntensity + (INTENSITY_CEILING - baseIntensity) * lift,
    gustThreshold: s > 0 ? evaluateLevels(STORM_WIND.gustThreshold, s) : params.gust.threshold,
    gustPeak: s > 0 ? evaluateLevels(STORM_WIND.gustPeak, s) : params.gust.peak,
  };
}

export class WorldWindPass {
  /**
   * @param {object} options
   * @param {object} [options.config] field overrides (`weather.windField`)
   * @param {[number, number]} [options.defaultDirection] prevailing direction with weather off
   */
  constructor({ config = {}, forestSlots = null, defaultDirection = [1, 0] } = {}) {
    this.params = resolveWindFieldConfig(config);
    this.defaultDirection = defaultDirection;
    this.time = 0;
    this.fixedTime = false;
    this.directionDegrees = 0;
    this.intensity = 1;
    this.gustThreshold = this.params.gust.threshold;
    this.gustPeak = this.params.gust.peak;
    this.centerCanonical = { x: 0, z: 0 };
    this.renderedCenter = null;
    this.renderedWind = null;
    this.origin = { x: 0, z: 0 };
    worldWindUniforms.referenceStrength.value = this.params.baseStrength;

    this.uniforms = {
      time: uniform(0),
      directionDegrees: uniform(0),
      intensity: uniform(1),
      centerCanonical: uniform(new THREE.Vector2()),
      size: uniform(WIND_WINDOW_METRES),
      gustThreshold: uniform(this.gustThreshold),
      gustPeak: uniform(this.gustPeak),
    };
    const canonical = this.uniforms.centerCanonical.add(uv().sub(0.5).mul(this.uniforms.size));
    const field = createWindFieldNode({
      positionXZ: vec2(canonical),
      timeNode: this.uniforms.time,
      directionDegrees: this.uniforms.directionDegrees,
      intensity: this.uniforms.intensity,
      params: this.params,
      gustThreshold: this.uniforms.gustThreshold,
      gustPeak: this.uniforms.gustPeak,
    });
    this.material = new THREE.NodeMaterial();
    this.material.name = 'world-wind-field';
    let alpha = float(field.strength);
    if (forestSlots && forestGusts()) {
      this.forestSlots = forestSlots;
      this.shelter = new ForestWindWindow(WIND_WINDOW_METRES, WIND_TEXTURE_SIZE);
      this.shelterMap = new THREE.DataTexture(this.shelter.data, WIND_TEXTURE_SIZE, WIND_TEXTURE_SIZE, THREE.RedFormat);
      this.shelterMap.needsUpdate = true;
      alpha = texture(this.shelterMap, uv()).r;
    } else if (vegetationResponseEnabled('V06')) {
      alpha = groundShelterNode(vec2(canonical), field.direction);
    }
    this.material.fragmentNode = vec4(field.direction.mul(field.strength), field.gust, alpha);
    this.material.toneMapped = false;
    this.material.depthTest = false;
    this.material.depthWrite = false;
    this.quad = new THREE.QuadMesh(this.material);
  }

  /**
   * @param {number} dt seconds
   * @param {{ x: number, z: number }} cameraRender camera position, render space
   * @param {{ x: number, z: number }} origin floating-origin offset (canonical = render + origin)
   * @param {object} [weather] `{ enabled, windX, windZ, intensity, storm }`; `storm` is
   *   the storm's wind channel (StormState frame `wind`)
   */
  update(dt, cameraRender, origin, weather = null) {
    const fixedTime = vegetationVisualTimeOverride();
    this.fixedTime = fixedTime !== null;
    if (this.fixedTime) {
      this.liveTime ??= this.time;
      this.time = fixedTime;
    } else {
      this.time = (this.liveTime ?? this.time) + Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.25);
      this.liveTime = null;
    }
    const prevailing = prevailingWindFromWeather(weather, this.defaultDirection);
    const shape = stormWindShape(prevailing.intensity, weather?.storm ?? 0, this.params);
    this.directionDegrees = prevailing.directionDegrees;
    this.intensity = shape.intensity;
    this.gustThreshold = shape.gustThreshold;
    this.gustPeak = shape.gustPeak;
    this.origin.x = origin.x;
    this.origin.z = origin.z;

    const texel = WIND_WINDOW_METRES / WIND_TEXTURE_SIZE;
    const centerX = Math.round((cameraRender.x + origin.x) / texel) * texel;
    const centerZ = Math.round((cameraRender.z + origin.z) / texel) * texel;
    this.centerCanonical.x = centerX;
    this.centerCanonical.z = centerZ;

    this.uniforms.time.value = this.time;
    this.uniforms.directionDegrees.value = this.directionDegrees;
    this.uniforms.intensity.value = this.intensity;
    this.uniforms.gustThreshold.value = this.gustThreshold;
    this.uniforms.gustPeak.value = this.gustPeak;
    this.uniforms.centerCanonical.value.set(centerX, centerZ);
    this.publishWindow(this.renderedCenter ?? this.centerCanonical);
    const radians = this.directionDegrees / RAD_TO_DEG;
    worldWindUniforms.prevailing.value.set(Math.cos(radians), Math.sin(radians));
    worldWindUniforms.prevailingStrength.value = this.params.baseStrength * this.intensity;
    // One gust sample per frame that rain and snow share.
    const here = this.sample(cameraRender.x, cameraRender.z, false);
    worldWindCamera.directionX = here.directionX;
    worldWindCamera.directionZ = here.directionZ;
    worldWindCamera.envelope = here.strength / this.params.baseStrength;
    worldWindCamera.storm = Math.max(0, Math.min(1, Number(weather?.storm) || 0));
  }

  publishWindow(center) {
    worldWindUniforms.windowCenter.value.set(center.x - this.origin.x, center.z - this.origin.z);
    worldWindUniforms.windowCenterCanonical.value.set(center.x, center.z);
  }

  /** Draw the current field, publishing its coordinates only after the draw. */
  render(renderer, scheduler = null, budget = null) {
    const changed = !this.renderedCenter || this.centerCanonical.x !== this.renderedCenter.x
      || this.centerCanonical.z !== this.renderedCenter.z
      || windRefreshRequired(this, this.renderedWind);
    if (scheduler) return scheduler.run('wind', budget, () => this.draw(renderer), {
      urgent: changed, intervalMs: scheduler.settings.windIntervalMs,
      maxDeferralMs: scheduler.settings.windMaxDeferralMs,
    });
    this.draw(renderer);
    return true;
  }

  draw(renderer) {
    if (this.shelter?.update(this.centerCanonical, this.forestSlots)) this.shelterMap.needsUpdate = true;
    const previousTarget = renderer.getRenderTarget();
    const previousMrt = renderer.getMRT?.() ?? null;
    renderer.setMRT?.(null);
    renderer.setRenderTarget(worldWindTarget);
    try {
      this.quad.render(renderer);
    } finally {
      renderer.setRenderTarget(previousTarget);
      renderer.setMRT?.(previousMrt);
    }
    this.renderedCenter ??= { x: 0, z: 0 };
    Object.assign(this.renderedCenter, this.centerCanonical);
    this.renderedWind ??= {};
    this.renderedWind.directionDegrees = this.directionDegrees;
    this.renderedWind.intensity = this.intensity;
    this.renderedWind.gustThreshold = this.gustThreshold;
    this.renderedWind.gustPeak = this.gustPeak;
    this.renderedWind.time = this.time;
    this.renderedWind.fixedTime = this.fixedTime;
    this.publishWindow(this.renderedCenter);
  }

  /**
   * The field at a render-space point, for CPU consumers (cloth, particles, audio).
   * @returns {ReturnType<typeof sampleWindFieldCpu>}
   */
  sample(renderX, renderZ, includeFlutter = true) {
    return sampleWindFieldCpu({
      x: renderX + this.origin.x,
      z: renderZ + this.origin.z,
      time: this.time,
      directionDegrees: this.directionDegrees,
      intensity: this.intensity,
      params: this.params,
      gustThreshold: this.gustThreshold,
      gustPeak: this.gustPeak,
      includeFlutter,
    });
  }

  dispose() {
    this.shelterMap?.dispose();
    this.material.dispose();
  }
}
