import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, atan, cross, dFdx, dFdy, dot, exp, float, getViewPosition, max, min, mix, normalize, screenUV, select, smoothstep, sqrt, uniform,
  uniformArray, vec3,
} from 'three/tsl';
import { worldNoiseField } from '../worldNoise.js';
import { WORLD_NOISE_LAYERS, WORLD_NOISE_METERS } from '../worldNoiseLayout.js';

/** Lamps one frame can show in the air; farther ones keep only their glowing glass. */
export const AIR_LAMPS = 12;

const LUMA = vec3(0.2126, 0.7152, 0.0722);
/** A line of sight this near to level stays at one height, where the sum along it would divide nothing by nothing. */
const LEVEL = 0.004;

/** One set for the whole world: the walking frame reads it, and so does paving that gives the lamplight back. */
export const streetAirUniforms = Object.freeze({
  /** Where each lamp burns, in render space, and how strongly. */
  lamps: uniformArray(Array.from({ length: AIR_LAMPS }, () => new THREE.Vector4()), 'vec4'),
  lampCount: uniform(0, 'int'),
  lampColour: uniform(new THREE.Color('#ffae68')),
  mistColour: uniform(new THREE.Color('#6b7088')),
  /** Thickness of the mist at its foot by the metre, and the render-space height of that foot. */
  mistDensity: uniform(0),
  mistLevel: uniform(0),
  /** From render space to the world, for banks that stay where they lie. */
  origin: uniform(new THREE.Vector2()),
  drift: uniform(new THREE.Vector2()),
  cameraWorld: uniform(new THREE.Matrix4()),
  projectionInverse: uniform(new THREE.Matrix4()),
  eye: uniform(new THREE.Vector3()),
});

/**
 * Evening air of the walking frame after the Texture Lab's scenes (`atmosphere.ts`): lamps light what stands round them
 * and the haze between, and mist lies on the ground in banks. Each is summed along the line of sight in closed form, so
 * the pass takes one depth and one noise sample a pixel. No scene light: every lit material would pay for it.
 *
 * @param {object} options
 * @param {object} options.colour the frame so far, scene-referred
 * @param {object} options.depth its depth texture node
 * @param {typeof streetAirUniforms} options.air
 * @param {object} options.settings `streetAir` of config/walking-view.yaml
 */
export function streetAirNode({ colour, depth, air, settings }) {
  const { lamp, mist } = settings;
  return Fn(() => {
    const seen = vec3(colour).toVar();
    If(air.lampCount.greaterThan(0).or(air.mistDensity.greaterThan(0)), () => {
      const view = getViewPosition(screenUV, depth.sample(screenUV).level(0).r, air.projectionInverse);
      const point = air.cameraWorld.mul(view).xyz.toVar();
      const toward = point.sub(air.eye).toVar();
      const away = toward.length().toVar();
      const sight = toward.div(away).toVar();
      const facing = normalize(cross(dFdx(point), dFdy(point))).toVar();
      facing.assign(select(dot(facing, sight).greaterThan(0), facing.negate(), facing));
      const halo = float(0).toVar(), pool = float(0).toVar();
      Loop(air.lampCount, ({ i }) => {
        const source = air.lamps.element(i);
        const to = source.xyz.sub(point).toVar();
        const square = dot(to, to).toVar();
        const window = square.div(lamp.reachMeters * lamp.reachMeters).oneMinus().max(0);
        const turned = dot(facing, to).div(sqrt(square).max(0.01)).mul(0.75).add(0.25).max(0);
        pool.addAssign(window.mul(window).div(square.add(lamp.coreMeters)).mul(turned).mul(source.w));
        const from = source.xyz.sub(air.eye).toVar();
        const nearest = dot(from, sight).toVar();
        const aside = sqrt(max(dot(from, from).sub(nearest.mul(nearest)), 0).add(lamp.haloCoreMeters ** 2)).toVar();
        halo.addAssign(atan(away.sub(nearest).div(aside)).add(atan(nearest.div(aside))).max(0).div(aside)
          .mul(exp(aside.div(-lamp.haloReachMeters))).mul(source.w));
      });
      // The surface's own colour is not known here; what light it already sends stands in for it, and never quite black.
      const tint = seen.add(dot(seen, LUMA).mul(0.9)).mul(0.75).add(0.002);
      seen.addAssign(tint.mul(air.lampColour).mul(pool).mul(lamp.pool));
      If(air.mistDensity.greaterThan(0), () => {
        const start = air.eye.y.sub(air.mistLevel).max(0), end = point.y.sub(air.mistLevel).max(0);
        const isLevel = sight.y.abs().lessThan(LEVEL);
        const slanted = exp(start.div(-mist.heightMeters)).sub(exp(end.div(-mist.heightMeters)))
          .div(select(isLevel, float(1), sight.y)).mul(mist.heightMeters).abs();
        const along = min(away, mist.farMeters);
        const thickness = select(isLevel, exp(start.add(end).mul(-0.5 / mist.heightMeters)).mul(along), slanted.min(along));
        const reach = min(away, air.eye.y.sub(air.mistLevel).sub(mist.heightMeters * 0.6).div(max(sight.y.negate(), 0.02)).max(0));
        const at = air.eye.xz.add(sight.xz.mul(reach)).add(air.origin).add(air.drift);
        const noise = worldNoiseField(WORLD_NOISE_LAYERS.meso)(at.div(WORLD_NOISE_METERS.meso * mist.bankScale)).r;
        const bank = smoothstep(0.25, 0.75, noise).mul(1.5).add(0.25);
        const veil = exp(thickness.mul(bank).mul(air.mistDensity).negate()).oneMinus().mul(mist.most);
        // Mist round a lamp is lit by it.
        seen.assign(mix(seen, air.mistColour.add(air.lampColour.mul(pool).mul(lamp.pool * 0.02)), veil));
      });
      seen.addAssign(air.lampColour.mul(halo).mul(lamp.halo));
    });
    return seen;
  })();
}

/**
 * The strongest lamps round the eye, nearest first, each fading out before the one past the last would take its place.
 *
 * @param {Iterable<{ x: number, y: number, z: number }>} lamps in any one frame of reference with `eye`
 * @returns {Array<{ lamp: object, strength: number }>}
 */
export function lampsInAir(lamps, eye, range, most = AIR_LAMPS) {
  const near = [];
  for (const lamp of lamps) {
    const distance = Math.hypot(lamp.x - eye.x, lamp.y - eye.y, lamp.z - eye.z);
    if (distance < range) near.push({ lamp, distance });
  }
  near.sort((a, b) => a.distance - b.distance);
  const end = near[most]?.distance ?? range;
  return near.slice(0, most).map(({ lamp, distance }) => ({
    lamp, strength: 1 - THREE.MathUtils.smoothstep(distance, end * 0.75, end),
  }));
}

/** Brings the air's uniforms up to date once a frame. */
export class StreetAir {
  /** @param {object} settings `streetAir` of config/walking-view.yaml */
  constructor(settings) {
    this.settings = settings;
    this.uniforms = streetAirUniforms;
    this.uniforms.lampColour.value.set(settings.lamp.colour);
    this.lookAt = -Infinity;
    this.chosen = [];
    this.level = null;
    this.gust = new THREE.Vector2();
    this.hue = new THREE.Color();
  }

  /**
   * @param {object} state
   * @param {THREE.Camera} state.camera
   * @param {number} state.timestamp milliseconds
   * @param {{ x: number, z: number }} state.origin of render space in the world
   * @param {boolean} state.walking
   * @param {number} state.dusk 0 by day … 1 at night
   * @param {?number} state.ground height of the ground under the eye, or null while it is not known
   * @param {THREE.Color} state.fog the colour of the distance
   * @param {number} state.stillness 1 in calm air … 0 in a storm
   * @param {() => Iterable<{ x: number, y: number, z: number }>} state.lamps in world metres
   */
  update({ camera, timestamp, origin, walking, dusk, ground, fog, stillness = 1, lamps }) {
    const { uniforms: air, settings: { lamp, mist } } = this;
    if (!walking || !(dusk > 0.01)) {
      air.lampCount.value = 0;
      air.mistDensity.value = 0;
      this.level = null;
      return;
    }
    const eye = camera.getWorldPosition(air.eye.value);
    if (timestamp - this.lookAt >= lamp.lookMs || timestamp < this.lookAt) {
      this.lookAt = timestamp;
      this.chosen = lampsInAir(lamps(), { x: eye.x + origin.x, y: eye.y, z: eye.z + origin.z }, lamp.rangeMeters);
    }
    for (const [index, { lamp: { x, y, z }, strength }] of this.chosen.entries()) {
      air.lamps.array[index].set(x - origin.x, y, z - origin.z, strength * dusk);
    }
    air.lampCount.value = this.chosen.length;
    const seconds = THREE.MathUtils.clamp((timestamp - (this.time ?? timestamp)) / 1000, 0, 0.1);
    this.time = timestamp;
    // The mist finds its level slowly, so that a step up a stair does not lift it.
    if (ground !== null) this.level = this.level === null ? ground : this.level + (ground - this.level) * (1 - Math.exp(-seconds * 0.5));
    air.mistLevel.value = this.level ?? 0;
    air.mistDensity.value = this.level === null ? 0 : mist.density * dusk * stillness;
    air.mistColour.value.copy(fog).lerp(this.hue.set(mist.colour), mist.ownColour).multiplyScalar(1 - 0.75 * Math.max(0, dusk - 0.5) * 2);
    this.gust.x += seconds * mist.driftMetersPerSecond;
    air.drift.value.copy(this.gust);
    air.origin.value.set(origin.x, origin.z);
    air.cameraWorld.value.copy(camera.matrixWorld);
    air.projectionInverse.value.copy(camera.projectionMatrixInverse);
  }
}
