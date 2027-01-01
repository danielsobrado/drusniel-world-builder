import { stepAmbientClock } from './ambientClock.js';
import { particlePrefix } from '../../performance/EnvironmentalParticleBudget.js';
import { offeredParticleInstances, particleTelemetryRequested, recordParticleWork } from '../../performance/qa/ParticleWorkTelemetry.js';
import { frameUniform } from '../../../render/FrameUniforms.js';
import * as THREE from 'three/webgpu';
import { vec3 } from 'three/tsl';

import { createSprayPuffTexture } from '../mist/sprayPuffTexture.js';
import { presetWeight, windFactor } from './ambientEffectsConfig.js';
import { AmbientParticleField, FIELD_VISIBILITY_THRESHOLD } from './AmbientParticleField.js';
import { ambientRegionWeights, regionWeight, sampleAmbientSurroundings } from './ambientRegions.js';
import { advanceBlownStreaks, blownStreakUniforms } from './BlownStreaks.js';
import { frostUniforms } from './FrostShading.js';
import { grassGustSheenUniforms } from './GrassGustSheen.js';
import { heatShimmerUniforms } from './HeatShimmer.js';
import { jungleMistUniforms } from './JungleMist.js';
import { LocalGroundHeight } from './LocalGroundHeight.js';

const TWO_PI = Math.PI * 2;
/** A focus jump longer than this is a teleport: weights snap instead of easing. */
const SNAP_DISTANCE = 60;
/** 1/s: how fast the jungle mist's ground level follows the ground under the view. */
const MIST_GROUND_RATE = 1.5;

function ease(current, target, rate, delta) {
  const eased = target + (current - target) * Math.exp(-rate * delta);
  return Math.abs(eased - target) < FIELD_VISIBILITY_THRESHOLD ? target : eased;
}

/**
 * The ambient layer (after grass-test's AmbientEffectsSystem): cheap GPU
 * particle fields that give each region its air — diamond dust and spindrift
 * in snow country, blowing sand and surf spray on the coast, pollen, seeds and
 * fireflies over meadows, spores and light shafts in jungle, midges and mist on
 * the water.
 *
 * Each field's strength is its region's weight at the focus × its preset
 * weight × the wind where it follows the wind, eased so nothing switches in a
 * single frame. `extras` (breath, plumes, surface uniforms) register on it and
 * are driven from the same weights.
 */
export class AmbientEffectsSystem {
  /**
   * @param {object} options
   * @param {THREE.Scene} options.scene
   * @param {object} options.settings resolved ambientEffects
   * @param {(cellX: number, cellZ: number) => number} options.getTile
   * @param {() => number} options.getTileSize
   * @param {(x: number, z: number) => object | null} options.getWater canonical metres → water sample
   * @param {(x: number, z: number) => number} options.getGroundHeight canonical metres
   * @param {object | null} [options.sunDirection] live sun direction node
   * @param {string} [options.quality]
   */
  constructor({ scene, settings, getTile, getTileSize, getWater, getGroundHeight, prepareGround, getGroundRevision, sunDirection = null, quality = 'high', patchCache = null, matrixFreeParticles = false, discBillboards = false, screenLod = null }) {
    this.settings = settings;
    this.enabled = settings.enabled;
    this.particleTelemetry = particleTelemetryRequested();
    this.fields = [];
    this.extras = [];
    this.weights = null;
    this.windiness = 1;
    if (!this.enabled) return;
    this.getTile = getTile;
    this.getTileSize = getTileSize;
    this.getWater = getWater;
    this.getGroundHeight = getGroundHeight;
    this.ground = new LocalGroundHeight({ getHeight: getGroundHeight, prepareBounds: prepareGround, getRevision: getGroundRevision, patchCache });
    this.levels = { sea: frameUniform(0), lake: frameUniform(-1e5), desert: frameUniform(0) };
    // The building round the viewer (collectLeafShelters); a negative half width is none.
    this.indoors = { placement: frameUniform(new THREE.Vector4(0, 0, 1, 0)), extent: frameUniform(new THREE.Vector4(-1, -1, 0, 0)) };
    this.light = { sun: frameUniform(new THREE.Color(1, 1, 1)), sky: frameUniform(new THREE.Color(0.5, 0.6, 0.7)) };
    this.sun = sunDirection ?? vec3(0.35, 0.85, 0.25).normalize();
    this.puffTexture = createSprayPuffTexture();
    this.regionTimer = Infinity;
    this.lastFocus = null;
    this.elapsed = 0;
    this.clock = { elapsed: 0, lastVisual: null };
    this.wind = { x: 0, z: 0 };
    this.focusGround = Number.NaN;
    this.root = new THREE.Group();
    this.root.name = 'ambient-effects';
    this.root.renderOrder = 3;
    for (const fieldSettings of settings.fields) {
      const field = new AmbientParticleField({
        name: fieldSettings.name,
        settings: fieldSettings,
        ground: this.ground,
        levels: this.levels,
        light: this.light,
        sun: this.sun,
        puffTexture: this.puffTexture,
        matrixFree: matrixFreeParticles,
        discBillboards,
        screenLod,
        indoors: this.indoors,
      });
      this.fields.push(field);
      this.root.add(field.mesh);
    }
    this.setQuality(quality);
    scene.add(this.root);
  }

  /** Something else driven by the ambient weights: `update(delta, state)`, `dispose()`. */
  /**
   * Forget the motion so far, as if the effects started at `startSeconds` (QA, before a capture
   * replays its last seconds on a fixed step): drift, streak travel and fades start afresh, and
   * extras with a simulation of their own restart it.
   */
  restartVisualHistory(startSeconds) {
    this.clock.elapsed = startSeconds;
    this.clock.lastVisual = startSeconds;
    this.elapsed = startSeconds;
    this.lastFocus = null;
    for (const field of this.fields) { field.drift.x = 0; field.drift.z = 0; }
    blownStreakUniforms.snowTravel.value = 0;
    blownStreakUniforms.sandTravel.value = 0;
    for (const extra of this.extras) extra.restartVisualHistory?.(startSeconds);
  }

  addExtra(extra) {
    this.extras.push(extra);
    if (extra.mesh) this.root.add(extra.mesh);
    return extra;
  }

  setQuality(name) {
    if (!this.enabled) return;
    const share = this.settings.quality[name] ?? 1;
    for (const field of this.fields) {
      field.setCount(field.settings.count * share);
      field.requestedCount = field.drawCount;
    }
  }

  applyParticleBudget(particles) {
    for (const extra of this.extras) extra.applyParticleBudget?.(particles);
    if (!particles && !this.particleTelemetry) return;
    for (const field of this.fields) {
      if (particles && field.current > 0) {
        const count = field.requestedCount;
        field.setDrawCount(particlePrefix(count, particles.request('ambient', count)));
        field.mesh.visible = field.drawCount > 0;
      }
      if (this.particleTelemetry) recordParticleWork(`ambient.${field.name}`, {
        updates: 1, offeredInstances: offeredParticleInstances(field.mesh, this.root.visible),
        requestedInstances: field.current > 0 ? field.requestedCount : 0,
      });
    }
  }

  /** Follow the scene's lights: sun colour × intensity and the sky's fill. */
  setLight({ sunColor, sunIntensity, skyColor, skyIntensity }) {
    if (!this.enabled) return;
    this.light.sun.value.copy(sunColor).multiplyScalar(sunIntensity / Math.PI);
    this.light.sky.value.copy(skyColor).multiplyScalar(skyIntensity / Math.PI);
    jungleMistUniforms.sun.value.copy(this.light.sun.value);
    jungleMistUniforms.fill.value.copy(this.light.sky.value);
  }

  /** Canonical building the viewer is inside, or null out of doors. */
  setIndoors(shelter, origin) {
    if (!shelter) { this.indoors.extent.value.set(-1, -1, 0, 0); return; }
    this.indoors.placement.value.set(shelter.x - origin.x, shelter.z - origin.z, shelter.cos, shelter.sin);
    this.indoors.extent.value.set(shelter.halfWidth, shelter.halfDepth, shelter.top, 0);
  }

  sampleRegions(focus, origin, snowCountry, seaLevel) {
    const x = focus.x + origin.x;
    const z = focus.z + origin.z;
    const surroundings = sampleAmbientSurroundings({
      x,
      z,
      getTile: this.getTile,
      tileSize: this.getTileSize(),
      getWater: this.getWater,
    });
    const ground = this.getGroundHeight(x, z);
    if (Number.isFinite(ground)) this.focusGround = ground;
    this.weights = ambientRegionWeights({
      ...surroundings,
      heightAboveSea: Number.isFinite(ground) ? ground - seaLevel : 0,
      snow: snowCountry,
    });
    this.levels.lake.value = Number.isFinite(surroundings.lakeLevel) ? surroundings.lakeLevel : -1e5;
    this.levels.desert.value = this.weights.desert ?? 0;
  }

  /**
   * One surface term's weight: its region's weight at the focus × its preset ×
   * the wind's response, the same three factors the particle fields read, clamped
   * to the 0..1 the materials consume. Zero whenever the layer or the term is off,
   * which is what lets a term compile towards nothing at runtime.
   */
  surfaceEffectWeight(effect, region, presetName) {
    if (!this.enabled || !effect || effect.enabled === false) return 0;
    const value = regionWeight(this.weights, Array.isArray(region) ? region : [region])
      * presetWeight(effect, presetName)
      * windFactor(this.windiness, effect.windResponse);
    return Math.max(0, Math.min(1, value));
  }

  /** `surfaceEffectWeight` × the effect's own strength, for nodes that do not apply it. */
  strengthWeight(effect, region, presetName) {
    return Math.min(1, this.surfaceEffectWeight(effect, region, presetName) * (effect?.strength ?? 1));
  }

  /**
   * @param {number} deltaSeconds
   * @param {object} state
   * @param {{ x: number, y: number, z: number }} state.focus render space (the player or camera)
   * @param {{ x: number, z: number }} state.origin floating origin
   * @param {string} state.presetName grass-test preset (ambientPresets.js)
   * @param {{ x: number, z: number, strength: number }} state.wind direction and strength
   * @param {number} state.snowCountry 0..1
   * @param {number} state.seaLevel metres
   */
  update(deltaSeconds, state) {
    if (!this.enabled || !state.focus) return;
    const { focus, origin, presetName, wind, snowCountry = 0, seaLevel = 0 } = state;
    // A held vegetation-lab clock (QA only) steps the particles by its own advance: none when
    // frozen, fixed steps while a capture replays its last seconds (ambientClock.js).
    const delta = stepAmbientClock(this.clock, deltaSeconds);
    this.elapsed = this.clock.elapsed;
    this.levels.sea.value = seaLevel;
    if (!state.groundPrepared) {
      const prepare = (gate = state.budget?.shouldYield) => this.ground.update(focus, origin, gate, state.budget);
      (state.budget?.runner ?? (run => run()))(prepare);
    }
    if (!this.ground.ready) return;

    const jumped = !this.lastFocus
      || Math.hypot(focus.x + origin.x - this.lastFocus.x, focus.z + origin.z - this.lastFocus.z) > SNAP_DISTANCE;
    this.lastFocus = { x: focus.x + origin.x, z: focus.z + origin.z };
    this.regionTimer += delta;
    if (jumped || !this.weights || this.regionTimer >= this.settings.regionInterval) {
      this.regionTimer = 0;
      this.sampleRegions(focus, origin, snowCountry, seaLevel);
    }
    this.weights.snow = Math.max(0, Math.min(1, snowCountry));

    const windLength = Math.hypot(wind.x, wind.z);
    const axis = windLength > 1e-6 ? { x: wind.x / windLength, z: wind.z / windLength } : { x: 1, z: 0 };
    this.windiness = Math.max(0, wind.strength) / this.settings.windReference;
    const gustSettings = this.settings.gust;
    const gust = 1 + gustSettings.strength * Math.sin(this.elapsed * TWO_PI / gustSettings.period)
      * (0.7 + 0.3 * Math.sin(this.elapsed * TWO_PI / (gustSettings.period * 0.37) + 1.3));
    const rate = jumped ? Infinity : this.settings.fadeRate;
    this.step = (current, target) => (rate === Infinity ? target : ease(current, target, rate, delta));

    for (const field of this.fields) {
      const s = field.settings;
      let region = regionWeight(this.weights, s.regions);
      if (field.name === 'pollen' && state.forestAir) {
        region = Math.max(region * state.forestAir.pollenScale, state.forestAir.pollen);
      }
      field.target = region * presetWeight(s, presetName)
        * windFactor(this.windiness, s.windResponse);
      field.setIntensity(this.step(field.current, Math.min(field.target, 1)));
      if (!field.mesh.visible && field.target <= 0) continue;
      const speed = s.wind.speed * (1 + (Math.min(this.windiness, 2) - 1) * s.wind.follow) * gust;
      this.wind.x = axis.x * Math.max(speed, 0);
      this.wind.z = axis.z * Math.max(speed, 0);
      field.update(delta, focus, this.wind);
    }
    // The surface terms live inside other materials and read module uniforms, so
    // they are driven from the same three factors as the particles — region, preset
    // and wind — through the same `step`, and only when the effect's strength is
    // steady does the uniform stop changing. The streaks also slide downwind by the
    // wind that blew this frame, integrated on the CPU so a change of wind speed
    // cannot make them jump.
    // Streak materials apply hardness/packing; this driver owns strength once.
    blownStreakUniforms.snow.value = this.step(
      blownStreakUniforms.snow.value,
      this.strengthWeight(this.settings.snowStreaks, 'snow', presetName),
    );
    blownStreakUniforms.sand.value = this.step(
      blownStreakUniforms.sand.value,
      this.strengthWeight(this.settings.sandStreaks, 'sand', presetName),
    );
    frostUniforms.cold.value = this.step(
      frostUniforms.cold.value,
      this.surfaceEffectWeight(this.settings.frost, 'snow', presetName),
    );
    // Heat shimmer rides the hot, open ground (inland desert, not a cool beach);
    // the jungle mist lies on the ground under the view, eased so a step up or
    // down a bank does not lift the whole sheet at once.
    // Their nodes take the weight as given, so the configured strength folds in here.
    heatShimmerUniforms.hot.value = this.step(
      heatShimmerUniforms.hot.value,
      this.strengthWeight(this.settings.heatShimmer, 'desert', presetName),
    );
    grassGustSheenUniforms.weight.value = this.step(
      grassGustSheenUniforms.weight.value,
      this.strengthWeight(this.settings.grassGustSheen, 'meadow', presetName),
    );
    jungleMistUniforms.weight.value = this.step(
      jungleMistUniforms.weight.value,
      // The same humid ground mist hangs between the trunks of a bog.
      this.strengthWeight(this.settings.jungleMist, ['jungle', 'wetland'], presetName),
    );
    if (Number.isFinite(this.focusGround)) {
      jungleMistUniforms.ground.value = jumped
        ? this.focusGround
        : ease(jungleMistUniforms.ground.value, this.focusGround, MIST_GROUND_RATE, delta);
    }
    advanceBlownStreaks({ delta, envelope: this.windiness, gust });
    const shared = {
      weights: this.weights, presetName, windiness: this.windiness, gust, axis, focus, origin, step: this.step,
    };
    for (const extra of this.extras) extra.update(delta, { ...state, ...shared });
  }

  shiftWorld(shiftX, shiftZ) {
    for (const field of this.fields) field.shiftWorld(shiftX, shiftZ);
    for (const extra of this.extras) extra.shiftWorld?.(shiftX, shiftZ);
  }

  /** Snapshot for the dev console and capture scripts. */
  getState() {
    if (!this.enabled) return { enabled: false };
    return {
      weights: { ...this.weights },
      windiness: Number(this.windiness.toFixed(3)),
      groundRebuilds: this.ground.rebuilds,
      fields: Object.fromEntries(this.fields.map((field) => [field.name, {
        intensity: Number(field.current.toFixed(3)),
        target: Number(field.target.toFixed(3)),
        count: field.drawCount,
        capacity: field.settings.count,
        matrixFree: field.geometry.isInstancedBufferGeometry === true,
        matrixBytes: field.mesh.instanceMatrix?.array.byteLength ?? 0,
        discBillboard: field.discBillboard,
        screenLod: field.screenLod,
        trianglesPerInstance: field.geometry.index.count / 3,
      }])),
      extras: Object.fromEntries(this.extras.map((extra) => [extra.name, extra.getState?.() ?? null])),
      surface: {
        snowStreaks: Number(blownStreakUniforms.snow.value.toFixed(3)),
        sandStreaks: Number(blownStreakUniforms.sand.value.toFixed(3)),
        frost: Number(frostUniforms.cold.value.toFixed(3)),
        heatShimmer: Number(heatShimmerUniforms.hot.value.toFixed(3)),
        jungleMist: Number(jungleMistUniforms.weight.value.toFixed(3)),
        grassGustSheen: Number(grassGustSheenUniforms.weight.value.toFixed(3)),
        mistGround: Number(jungleMistUniforms.ground.value.toFixed(1)),
      },
    };
  }

  dispose() {
    for (const field of this.fields) field.dispose();
    for (const extra of this.extras) extra.dispose?.();
    this.ground?.dispose();
    this.puffTexture?.dispose();
    this.root?.removeFromParent();
    // The surface uniforms are module state the materials keep reading, so a
    // disposed world leaves them at zero rather than frozen on its last frame.
    blownStreakUniforms.snow.value = 0;
    blownStreakUniforms.sand.value = 0;
    frostUniforms.cold.value = 0;
    heatShimmerUniforms.hot.value = 0;
    jungleMistUniforms.weight.value = 0;
    grassGustSheenUniforms.weight.value = 0;
  }
}
