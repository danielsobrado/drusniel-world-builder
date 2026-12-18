import { CENTER, SCALE } from './FireTransfer.js';
import * as THREE from 'three/webgpu';
import { abs, attribute, clamp, cos, dot, float, fract, mix, normalView, positionLocal, positionViewDirection, sin, smoothstep, time, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { WORLD_NOISE_LAYERS } from '../../../../stylized/worldNoiseLayout.js';
import { worldNoiseField } from '../../../../stylized/worldNoise.js';

/**
 * The fire of a room: flames, sparks and glowing embers, drawn into the room's
 * batches (RoomFurnitureMesh) and lit by nothing but themselves.
 *
 * Every shape moves through the shared world noise (its `sky` layer: R billow,
 * G wisp; `micro` B cracks), which the game has already loaded for other
 * effects; before it arrives the neutral field leaves flames whole and still.
 * No scene light: the room's firelight is baked (RoomPlan), and only flickers.
 */

/**
 * Firelight is never still: two slow, unrelated beats, a little out of step
 * from one room to the next.
 */
export const FIRE_MEAN = 0.93;
export function flicker(spread = 0, point = positionLocal, clock = time) {
  // Smooth, not floored: a floored phase stepped mid-room and drew a hard line across its firelight.
  // Settlement-local, not world: the town's root moves on every floating-origin rebase.
  const phase = point.x.mul(0.06).add(point.z.mul(0.09));
  const slow = spread ? phase.add(point.x.mul(spread)) : phase;
  const fast = spread ? phase.mul(1.7).add(point.z.mul(spread)) : phase.mul(1.7);
  return sin(clock.mul(7.3).add(slow)).mul(sin(clock.mul(11.9).add(fast))).mul(0.09).add(FIRE_MEAN);
}

/** Evaluate both clocks in the vertex stage. Each pair is the sum of the incident source vectors. */
export function sourceFlicker(settings, packed = attribute('firePhase', 'vec4'), clock = time) {
  const { hearth, candle, drift, amplitude } = settings;
  const h = clock.mul(hearth).add(sin(clock.mul(drift)));
  const c = clock.mul(candle).sub(sin(clock.mul(drift)));
  const waves = vec4(sin(h), cos(h), sin(c), cos(c));
  const weights = packed.mul(255).sub(CENTER).div(SCALE);
  return varying(clamp(dot(waves, weights), -1, 1).mul(amplitude).add(FIRE_MEAN));
}

const additive = () => new THREE.MeshBasicNodeMaterial({
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
});

/**
 * Flame cards (`InteriorBuilder.card`, UV 0..1 up the flame, a seed in `sky`):
 * a tongue that narrows to its tip, swayed by a slow billow and torn into
 * licks by a faster wisp rising through it, white-hot at its heart and red at
 * its ragged edge. The vertex colour scales its brightness.
 */
export function flameMaterial(spread = 0, emitters = null) {
  const motion = emitters ? sourceFlicker(emitters) : flicker(spread);
  const noise = worldNoiseField(WORLD_NOISE_LAYERS.sky);
  const material = additive();
  // Wider candle cards carry the warm fringe around the wick in the same draw.
  const glow = attribute('fire', 'vec3').x;
  const scale = glow.greaterThan(0).select(3, 1);
  const p = vec2(uv().x.sub(0.5).mul(scale).add(0.5), uv().y);
  const seed = attribute('sky', 'float');
  const slow = noise(vec2(p.x.mul(0.3).add(seed), p.y.mul(0.25).sub(time.mul(0.45)))).r;
  const fast = noise(vec2(p.x.mul(0.55).sub(seed), p.y.mul(0.5).sub(time.mul(1.15)))).g;
  const across = abs(p.x.add(slow.sub(0.5).mul(p.y).mul(0.7)).sub(0.5)).mul(2);
  const half = float(1).sub(p.y).max(0).pow(0.55).mul(0.7).max(1e-4);
  const body = float(1).sub(smoothstep(half.mul(0.1), half, across));
  // A card seen edge-on would be a bright line: it fades as it turns away.
  const facing = smoothstep(0.15, 0.55, abs(normalView.dot(positionViewDirection)));
  const licks = smoothstep(0.35, 0.75, fast.add(float(1).sub(p.y).mul(0.6)));
  // Gone before the card's sides and top, wherever the sway carries it: no straight cut-off.
  const inside = smoothstep(0, 0.2, p.x).mul(smoothstep(0.8, 1, p.x).oneMinus()).mul(smoothstep(0.85, 1, p.y).oneMinus());
  const heat = body.mul(licks).mul(smoothstep(0, 0.12, p.y)).mul(motion).mul(facing).mul(inside);
  const red = vec3(0.6, 0.07, 0.01);
  const orange = vec3(1.0, 0.42, 0.08);
  const white = vec3(1.0, 0.86, 0.55);
  const ramp = mix(mix(red, orange, smoothstep(0.1, 0.5, heat)), white, smoothstep(0.6, 0.95, heat));
  material.colorNode = mix(ramp, orange, glow).mul(attribute('color', 'vec3'));
  const radius = uv().sub(vec2(0.5, 0.45)).length();
  const halo = smoothstep(0, 0.45, radius).oneMinus().pow(2).mul(glow).mul(facing).mul(motion);
  material.opacityNode = heat.add(halo);
  return material;
}

/**
 * Spark cards, each a few millimetres across with its seed in `sky`: one
 * rises from the fire, drifting and twinkling, cools from yellow to red and is
 * gone, then rises again. The lintel hides those that climb the flue.
 */
export function sparkMaterial(live = false) {
  const material = additive();
  const seed = attribute('sky', 'float');
  const life = fract(time.mul(float(0.3).add(seed.mul(0.35))).add(seed.mul(7.13)));
  const drift = life.mul(0.07);
  material.positionNode = positionLocal.add(vec3(
    sin(time.mul(2.1).add(seed.mul(40))).mul(drift),
    life.mul(life.mul(-0.3).add(1.25)),
    cos(time.mul(1.7).add(seed.mul(30))).mul(drift),
  ));
  const dot = float(1).sub(smoothstep(0.2, 1, uv().sub(0.5).length().mul(2)));
  const twinkle = sin(time.mul(23).add(seed.mul(90))).mul(0.3).add(0.7);
  const fade = float(1).sub(life).pow(1.5).mul(smoothstep(0, 0.04, life));
  material.colorNode = mix(vec3(1, 0.78, 0.35), vec3(1, 0.22, 0.03), life).mul(2);
  const opacity = dot.mul(twinkle).mul(fade);
  material.opacityNode = live ? opacity.mul(attribute('hearthLevel', 'float')) : opacity;
  return material;
}

/**
 * Burning logs and the bed of coals under them: charred wood lit by the room
 * like any surface (`lit`, InteriorMeshes), with heat glowing out of its
 * cracks and breathing slowly across it.
 */
export function emberMaterial(lit, live = false, spread = 0) {
  const cracks = worldNoiseField(WORLD_NOISE_LAYERS.micro);
  const billow = worldNoiseField(WORLD_NOISE_LAYERS.sky);
  const p = uv();
  const lines = float(1).sub(smoothstep(0.2, 0.4, cracks(p.mul(1.3)).b));
  const breath = smoothstep(0.45, 0.8, billow(p.mul(0.3).add(vec2(time.mul(0.05), time.mul(-0.035)))).r);
  const glow = vec3(1.0, 0.28, 0.04).mul(lines.mul(breath.mul(1.4).add(0.08))).mul(flicker(spread));
  const material = new THREE.MeshBasicNodeMaterial();
  material.colorNode = lit(attribute('color', 'vec4').rgb).add(live ? glow.mul(attribute('hearthLevel', 'float')) : glow);
  return material;
}
