import { setFarSeaAir } from '../FarSeaColor.js';
import * as THREE from 'three/webgpu';
import {
  abs,
  cameraPosition,
  cameraProjectionMatrix,
  clamp,
  densityFogFactor,
  dot,
  exp,
  float,
  fog,
  length,
  max,
  mix,
  oneMinus,
  positionWorld,
  pow,
  select,
  smoothstep,
} from 'three/tsl';
import { outdoorShareNode } from '../ambient/indoorShelter.js';
import { frameUniform as uniform } from '../../../render/FrameUniforms.js';

/**
 * Sun-facing aerial perspective. Air scatters sunlight forward, so haze looking
 * toward the sun is warm and bright, and looking away it is a cooler, slightly
 * deeper blue. A single fog colour flattens every heading into the same pale
 * band; this restores the backlit glow and the layered blue ranges of a real
 * landscape. The same term lights the sky dome's horizon, so terrain still
 * fades into the sky without a seam.
 *
 * `tightStrength`/`tightFalloff` shape the bright halo around the sun,
 * `broadStrength`/`broadFalloff` the wide warm side of the sky, and `awayShade`
 * how much the far side darkens. All of it fades out as the sun sets.
 *
 * Aerial perspective: the view-distance fog is exp², tuned for the 90 km
 * far-terrain horizon, so it leaves everything within a few kilometres
 * untouched and ridges at 2–15 km read as crisp as the foreground. An
 * exponential haze reaches 63 % at `aerialDistance` metres, never more than
 * `aerialMax`, and thins with altitude over `aerialHeightScale` metres: a ray
 * climbing to a peak crosses less air than one sinking into a valley, so ranges
 * layer front to back. The weather's fog scale thickens it with the rest.
 */
export const SUN_HAZE_DEFAULTS = Object.freeze({
  enabled: true,
  tightStrength: 0.55,
  tightFalloff: 10,
  broadStrength: 0.22,
  broadFalloff: 2,
  awayShade: 0.12,
  aerialDistance: 14000,
  aerialMax: 0.8,
  aerialHeightScale: 1500,
});

export function resolveSunHazeConfig(sky = {}) {
  const source = sky.sunHaze ?? {};
  if (typeof source !== 'object' || Array.isArray(source)) throw new TypeError('sky.sunHaze must be an object.');
  const value = { ...SUN_HAZE_DEFAULTS, ...source };
  if (typeof value.enabled !== 'boolean') throw new TypeError('sky.sunHaze.enabled must be a boolean.');
  for (const key of ['tightStrength', 'broadStrength', 'awayShade']) {
    if (!Number.isFinite(value[key]) || value[key] < 0 || value[key] > 2) throw new RangeError(`sky.sunHaze.${key} must be in [0, 2].`);
  }
  for (const key of ['tightFalloff', 'broadFalloff']) {
    if (!Number.isFinite(value[key]) || value[key] < 0.5 || value[key] > 256) throw new RangeError(`sky.sunHaze.${key} must be in [0.5, 256].`);
  }
  if (value.awayShade >= 1) throw new RangeError('sky.sunHaze.awayShade must be below 1.');
  for (const [key, min, max] of [['aerialDistance', 100, 1e6], ['aerialMax', 0, 1], ['aerialHeightScale', 10, 1e5]]) {
    if (!Number.isFinite(value[key]) || value[key] < min || value[key] > max) throw new RangeError(`sky.sunHaze.${key} must be in [${min}, ${max}].`);
  }
  return Object.freeze(value);
}

/**
 * How much sunlit haze a view direction sees: `glow` is the warm light added in
 * the sun colour, `shade` the share the far side loses. Both are 0 at night.
 */
export function sunHazeTerms({ direction, sunDirection, settings, presence }) {
  const alignment = dot(direction, sunDirection);
  const toward = clamp(alignment, 0, 1);
  const daylight = smoothstep(-0.1, 0.06, sunDirection.y).mul(presence);
  const glow = pow(toward, settings.tightFalloff).mul(settings.tightStrength)
    .add(pow(toward, settings.broadFalloff).mul(settings.broadStrength))
    .mul(daylight);
  const shade = clamp(alignment.negate(), 0, 1).mul(settings.awayShade).mul(daylight);
  return { glow, shade };
}

/** Haze colour for a view direction: the base colour shaded away from the sun, plus the glow. */
export function sunHazeColor({ baseColor, glowColor, direction, sunDirection, settings, presence }) {
  const { glow, shade } = sunHazeTerms({ direction, sunDirection, settings, presence });
  return baseColor.mul(oneMinus(shade)).add(glowColor.mul(glow));
}

/**
 * The air's colour along a ray: the fog's own at the horizon, the sky's above it. One colour for every
 * height drew far mountains paler than the sky behind them, as flat cut-outs. `high` is the sky look's
 * `highColor` and `skyFog` how far the dome itself has sunk into the fog, where no blue is left to take. `line` and `spread`
 * are the dome's own horizon band, measured here from its level at the horizon, where the fog takes over.
 */
export function airAlongRay({ fogColor, high, skyFog, line, spread, direction }) {
  const band = (y) => smoothstep(line - spread, line + spread, y);
  const level = band(float(0));
  const climb = clamp(band(direction.y).sub(level).div(max(oneMinus(level), 1e-3)), 0, 1);
  return mix(fogColor, high, climb.mul(oneMinus(skyFog)));
}

/** Mean air density along a ray rising `rise` metres, 1 on the level: what a peak's own height spares it. */
export function airColumnNode({ rise, settings }) {
  const x = clamp(rise.div(settings.aerialHeightScale), -3, 20);
  const safeX = select(abs(x).lessThan(1e-3), 1e-3, x);
  return oneMinus(exp(safeX.negate())).div(safeX);
}

/**
 * Share of the view hidden by aerial haze over `distance`, along a ray rising
 * `rise` metres. Optical depth through air thinning as exp(-h/H) is
 * distance · (1 − e^−x)/x with x = rise/H; x is clamped so a ray diving far
 * into a valley cannot blow up.
 */
export function aerialFactorNode({ distance, rise, settings, densityScale }) {
  const depth = distance.mul(airColumnNode({ rise, settings })).mul(densityScale).div(settings.aerialDistance);
  return oneMinus(exp(depth.negate())).mul(settings.aerialMax);
}

/**
 * The scene's fog as a node (`scene.fogNode`), replacing the plain FogExp2
 * colour with the sun-facing one. Colour and density are still owned by
 * `scene.fog`: `sync` copies them every frame, so time of day, weather and the
 * underwater swap keep working unchanged. While anything other than the sky's
 * own fog is active (diving), the sun term and the aerial haze are switched off.
 */
export class SunHazeFog {
  constructor({ scene, skyFog, sunDirection, glowColor, settings, sky }) {
    this.scene = scene;
    this.skyFog = skyFog;
    this.glowColor = glowColor;
    this.exterior = uniform(1);
    this.settings = settings;
    this.color = uniform(new THREE.Color().copy(skyFog.color));
    this.density = uniform(skyFog.density);
    /** The sky's upper colour, how far the dome is fogged, and its horizon band (`line`, `spread`). */
    this.sky = sky;
    /** 1 under a full cloud lid: the blue is above it, and misty trees stood blue before a grey sky. */
    this.lid = uniform(0);
    this.sunDirection = sunDirection;
    this.presence = uniform(1);
    /** 1 while the sky's own fog is active, scaled by the weather; 0 underwater. */
    this.aerialScale = uniform(1);
    this.middleGain = uniform(0);
    const toFragment = positionWorld.sub(cameraPosition);
    const distance = length(toFragment);
    const direction = toFragment.div(max(distance, 1e-3));
    const color = this.airAt(direction);
    // Storm air closes in within tens of metres, and none of it is in the room the viewer stands in.
    const outdoors = outdoorShareNode(toFragment);
    const aerial = aerialFactorNode({ distance: distance.mul(outdoors), rise: toFragment.y.mul(outdoors), settings, densityScale: this.aerialScale });
    // Distance to an orthographic camera (the editor's map view, ~250 m up) is not view depth;
    // fogging by it turned the whole editor view grey. projection[3][3] is 1 there, 0 in perspective.
    const perspective = oneMinus(cameraProjectionMatrix.element(3).w);
    // A summit stands in thin air: fogged as if it lay on the plain, every far range was one flat shape.
    const thin = airColumnNode({ rise: max(toFragment.y, 0), settings });
    // Aerial haze attenuates the light that already made it through the distance fog.
    const extinction = mix(densityFogFactor(this.density.mul(thin)), 1, aerial);
    let amount = extinction;
    if (settings.middle) {
      const band = smoothstep(settings.middle.start, settings.middle.end, distance.mul(outdoors));
      const roomLeft = max(float(settings.aerialMax).sub(extinction), 0);
      amount = extinction.add(roomLeft.mul(band).mul(this.middleGain).mul(thin));
    }
    this.node = fog(color, amount.mul(perspective));
    scene.fogNode = this.node;
  }

  /** The colour haze takes along a view direction. Underwater (`exterior` 0) it is the water's alone. */
  airAt(direction) {
    const { color, sky, glowColor, sunDirection, settings, presence } = this;
    const baseColor = airAlongRay({ fogColor: color, high: sky.high, line: sky.line, spread: sky.spread, direction,
      skyFog: max(sky.fogged, this.lid, oneMinus(this.exterior)) });
    return sunHazeColor({ baseColor, glowColor, direction, sunDirection, settings, presence });
  }

  horizonInputs(sky) {
    const { color, density, glowColor, settings, presence, aerialScale, exterior } = this;
    return Object.freeze({ sky, airAt: (direction) => this.airAt(direction), baseColor: color, density, glowColor, settings, presence, aerialScale, exterior });
  }

  /** Follow `scene.fog` (colour, density, and which fog is active). */
  sync({ sunPresence = 1, densityScale = 1, overcast = 0, middleAir = 0, forestShare = 0 } = {}) {
    this.lid.value = Math.max(0, Math.min(1, overcast));
    const active = this.scene.fog;
    const gain = middleAir + forestShare * (this.settings.middle?.canopyBoost ?? 0);
    this.middleGain.value = active === this.skyFog ? gain * (1 - this.lid.value) : 0;
    this.exterior.value = active === this.skyFog ? 1 : 0;
    if (!active) {
      this.density.value = 0;
      this.aerialScale.value = 0;
      return;
    }
    const sky = active === this.skyFog;
    this.color.value.copy(active.color);
    this.density.value = active.density ?? 0;
    this.presence.value = sky ? sunPresence : 0;
    this.aerialScale.value = sky ? densityScale : 0;
    setFarSeaAir({ distance: this.settings.aerialDistance / Math.max(1e-6, this.aerialScale.value), most: this.settings.aerialMax });
  }

  dispose() {
    if (this.scene.fogNode === this.node) this.scene.fogNode = null;
  }
}
