import * as THREE from 'three/webgpu';
import {
  Fn, If, dot, float, mix, perspectiveDepthToViewZ, rtt, screenUV, smoothstep, uniform, vec2, vec3, vec4,
} from 'three/tsl';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const LUMA = vec3(0.2126, 0.7152, 0.0722);
/** The view height the configured radius is written for, pixels. */
const REFERENCE_HEIGHT = 1080;
/** Keeps a point with nothing blurred round it on its own colour. */
const OWN_WEIGHT = 1e-3;
/** The share of the band by which the blur has fully replaced the sharp picture. */
const REPLACED_AT = 0.6;
/** The brightest a tap may count, so that the sun's glint does not swallow its neighbours. */
const BRIGHTEST = 2;
/** The share of the reach past which the blur gives way. */
const OPEN_FROM = 0.6;

/** How far out of focus a depth is, 0..1. */
export function backgroundBlurReference(depth, focus, fullAt) {
  return THREE.MathUtils.smoothstep(depth, focus, focus * fullAt);
}

/** Even points in a unit disc. */
export function discPoints(count) {
  return Array.from({ length: count }, (_, index) => {
    const radius = Math.sqrt((index + 0.5) / count), angle = index * GOLDEN_ANGLE;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });
}

/**
 * The walking frame's depth of field: the land behind what the eye rests on softens, all before it stays sharp.
 *
 * One reduced pass gathers the picture's own depth and colour. A tap counts by how far it is out of focus itself,
 * so whoever stands before the soft land keeps a clean outline and lends it no colour. It counts for no more than the
 * point itself is out of focus: else the sky behind a thin twig outweighs the twig, and far trees break into specks.
 *
 * @param {object} options
 * @param {object} options.beauty the scene pass's colour texture node
 * @param {object} options.depth its depth texture node
 * @param {object} options.focus createFocusUniforms()
 * @param {object} options.settings `softBackground` of config/walking-view.yaml
 */
export function createSoftBackground({ beauty, depth, focus, settings }) {
  const blurAt = (uv) => {
    const metres = perspectiveDepthToViewZ(depth.sample(uv).level(0).r, focus.near, focus.far).negate();
    return smoothstep(focus.distance, focus.distance.mul(settings.fullAt), metres).mul(focus.strength);
  };
  const gathered = rtt(Fn(() => {
    const sum = vec3(0).toVar(), weights = float(OWN_WEIGHT).toVar();
    If(focus.strength.greaterThan(0), () => {
      const own = blurAt(screenUV).toVar();
      sum.assign(beauty.sample(screenUV).level(0).rgb.mul(OWN_WEIGHT));
      const reach = vec2(focus.aspect.reciprocal(), 1).mul(settings.radiusPixels / REFERENCE_HEIGHT);
      for (const [x, y] of discPoints(settings.taps)) {
        const uv = screenUV.add(vec2(x, y).mul(reach)).toVar();
        const colour = beauty.sample(uv).level(0).rgb.toVar();
        const weight = blurAt(uv).min(own).mul(dot(colour, LUMA).min(BRIGHTEST).mul(settings.highlights).add(1)).toVar();
        sum.addAssign(colour.mul(weight));
        weights.addAssign(weight);
      }
    });
    return vec4(sum.div(weights), 1);
  })()).setResolutionScale(settings.resolutionScale);
  gathered.renderTarget.texture.name = 'Soft Background';
  const share = smoothstep(0, REPLACED_AT, blurAt(screenUV));
  return {
    target: gathered.renderTarget,
    colour: mix(beauty.rgb, gathered.sample(screenUV).rgb, share),
    dispose() {
      gathered.renderTarget.dispose();
      gathered._quadMesh?.material?.dispose();
      gathered.dispose();
    },
  };
}

export const createFocusUniforms = () => ({
  distance: uniform(1), strength: uniform(0), near: uniform(0.1), far: uniform(1000), aspect: uniform(1),
});

/** Where the eye rests: found now and then on the ground before it, and settled on smoothly. */
export class RestingEye {
  /**
   * @param {object} settings `softBackground` of config/walking-view.yaml
   * @param {(camera: object, reach: number) => number | null} groundAhead metres to the ground in the middle of the view
   */
  constructor(settings, groundAhead) {
    this.settings = settings;
    this.groundAhead = groundAhead;
    this.uniforms = createFocusUniforms();
    this.lookAt = -Infinity;
    this.target = null;
  }

  /** @param {boolean} walking the only view with a player in it to keep sharp; elsewhere nothing softens */
  update(camera, timestamp, walking) {
    const { distance, strength, near, far, aspect } = this.uniforms;
    if (!walking || !camera?.isPerspectiveCamera) {
      strength.value = 0;
      this.target = null;
      return;
    }
    const { nearestMeters, reachMeters, settle, lookMs } = this.settings;
    const fresh = this.target === null;
    if (fresh || timestamp - this.lookAt >= lookMs) {
      this.target = Math.max(nearestMeters, this.groundAhead(camera, reachMeters) ?? reachMeters);
      this.lookAt = timestamp;
    }
    const seconds = Math.max(0, (timestamp - this.time) / 1000);
    this.time = timestamp;
    // Settled in proportion, not in metres: a step from 30 m to 60 m looks like one from 100 m to 200 m.
    distance.value = fresh ? this.target
      : distance.value * (this.target / distance.value) ** (1 - Math.exp(-settle * seconds));
    // A view that meets no ground has no background: all of it is what the eye looks at.
    const open = THREE.MathUtils.smoothstep(distance.value, reachMeters * OPEN_FROM, reachMeters);
    strength.value = 1 - open;
    near.value = camera.near;
    far.value = camera.far;
    aspect.value = camera.aspect;
  }
}
