import { finish as visualFinish, town } from '../../../../../config/VisualFinish.js';
import { Color } from 'three/webgpu';
import { abs, attribute, positionWorld, step, cos, dot, float, floor, max, mix, normalLocal, sin, varying, vec2, vec3, vec4 } from 'three/tsl';
import { frameUniform } from '../../../../../render/FrameUniforms.js';
import { getSettlementVisualQualityConfig } from '../../../../../config/SettlementVisualQualityConfig.js';
import { settlementSunlight } from '../SettlementWindowLight.js';
import { windowShaft } from './WindowShaft.js';
import { roomReflection } from './RoomReflection.js';
import { FRAME_SPAN } from './WindowFrame.js';
import { reliefGain } from './RoomShellMap.js';
import { paneAfterglow, patchCore, patchGlow } from './PatchGlow.js';
import { windowProjection } from './WindowProjection.js';
import { ANGLE_STEP, OPENING_RANGE } from './OpeningBake.js';

export const openingFill = frameUniform(new Color(0.65, 0.72, 0.84));
export const openingKey = frameUniform(new Color(0, 0, 0));
export const openingNight = frameUniform(0);
/** Light with no direction that a room has of its own: moonlit by night, off its floor and walls by day. */
export const nightBounce = frameUniform(new Color(0, 0, 0));
/** Share of the day's sky light that reaches every corner of a room off its floor and walls; live for tuning. */
export const roomDayBounce = { value: getSettlementVisualQualityConfig().lighting.roomDayBounce };
/** A wall lies on the edge of its own room, where rounding would put it in and out by turns. */
const WALL_TOLERANCE = 0.02;
/** Metres to the doorway, as far as the lean of its light is concerned. */
const DOOR_LEAN = 2;
const EVEN = Object.freeze({ openings: 1, ambient: 1 });
/** What boards and daub do to the sky light they throw back round a room. */
const ROOM_WARMTH = Object.freeze({ r: 1.22, b: 0.74 });
export const windowGain = frameUniform(0);
export const roomFireGain = frameUniform(1);

export function updateOpeningLight(hemisphere, nightness = 0, directShare = 1) {
  const { roomSkyGain, roomSunGain, roomNightGain, roomWindowGain, roomNightBounce } = getSettlementVisualQualityConfig().lighting;
  openingNight.value = nightness;
  windowGain.value = roomWindowGain * directShare;
  const day = 1 - nightness;
  roomFireGain.value = day + nightness * roomNightGain;
  if (hemisphere) {
    const fill = openingFill.value.copy(hemisphere.color).multiplyScalar(hemisphere.intensity * roomSkyGain);
    // Keep cloud and lightning peaks from bleaching every window at once.
    fill.multiplyScalar(1 / (1 + fill.g * 0.55));
  } else {
    openingFill.value.setRGB(0.65, 0.72, 0.84).multiplyScalar(day);
  }
  const sky = openingFill.value;
  const moonlit = roomNightBounce * nightness ** 2 / (1 + 4 * sky.g), daylit = roomDayBounce.value * day;
  nightBounce.value.setRGB(sky.r * (moonlit + daylit * ROOM_WARMTH.r), sky.g * (moonlit + daylit), sky.b * (moonlit + daylit * ROOM_WARMTH.b));
  openingKey.value.copy(settlementSunlight.radiance.value).multiplyScalar(roomSunGain * day);
}

/**
 * Project the key onto the three outward normals before interpolating over the face.
 * @param {?object} glow the town's enchanted sun patches (PatchGlow), or null
 */
export function openingLight(glow = null, surface = null, shade = light => light, sample = null) {
  const packed = sample?.sky ?? attribute('sky', 'vec4');
  const weights = packed.rgb.mul(OPENING_RANGE);
  const detail = attribute('color', 'vec4').a.mul(255).round();
  const angle = attribute('sky', 'vec4').w.mul(255 * 64).add(floor(detail.mul(0.25))).mul(ANGLE_STEP);
  const right = vec2(cos(angle), sin(angle));
  const front = vec2(right.y, right.x.negate());
  const sun = settlementSunlight.direction.xz;
  const side = dot(right, sun);
  const forward = dot(front, sun);
  const facing = max(vec3(forward, side.negate(), side), vec3(0));
  // Every opening's share at once: the dome through it, the sun when it looks that way, and what the room throws back.
  const gathered = (weights, facing, open = float(1), { openings, ambient } = EVEN) => {
    const direct = openingKey.mul(dot(weights, facing)).mul(openings);
    const bounced = (visualFinish.rooms ? nightBounce.mul(ambient).add(direct.mul(town.bounce).mul(vec3(1, 0.82, 0.61))) : nightBounce.mul(ambient)).mul(open);
    const sky = openingFill.mul(dot(weights, vec3(1)).mul(openings));
    return (sample ? max(vec3(0), sky.add(openingFill.mul(sample.tint))) : sky).add(direct).add(bounced);
  };
  const shell = sample?.shell;
  const baked = varying(gathered(weights, facing, undefined, sample?.daylight));
  const mask = detail.mod(4);
  const env = surface?.environment;
  let active = float(1);
  if (env) {
    const offset = positionWorld.xz.sub(env.frame.xy);
    const p = vec2(dot(offset, env.frame.zw), dot(offset, vec2(env.frame.w, env.frame.z.negate())));
    const inside = step(abs(p), env.extent.add(WALL_TOLERANCE));
    active = inside.x.mul(inside.y);
  }
  let diffuse = baked;
  if (shell) {
    // Only the room this map belongs to is read below, so its own turn serves every fragment.
    const held = varying(weights), { covered } = shell;
    const across = shell.right, ahead = vec2(across.y, across.x.negate());
    const toward = dot(across, sun), sunward = max(vec3(dot(ahead, sun), toward.negate(), toward), vec3(0));
    diffuse = mix(baked, gathered(shell.sky, sunward, shell.open, shell.daylight), covered);
    if (surface?.normal && !surface.metal) {
      const gain = reliefGain(surface.normal, normalLocal.normalize(), openingLean(mix(held, shell.sky, covered), across), shell.relief);
      diffuse = diffuse.mul(mix(1, gain, active.mul(shell.weight)));
    }
  }
  const patch = windowProjection(settlementSunlight.direction, side, forward, mask, surface?.normal, surface?.shaft, active);
  const key = openingKey.mul(windowGain);
  if (!glow && !surface) return shade(diffuse.add(key.mul(patch)));
  const local = attribute('windowFrame', 'vec4').sub(0.5).mul(FRAME_SPAN);
  const finish = light => {
    if (!surface) return shade(light);
    const frame = varying(vec4(right, mask.mod(2), floor(mask.mul(0.5))));
    const lit = surface.gain ? shade(light).add(roomReflection(surface, local, frame, settlementSunlight.direction,
      openingFill, openingKey, diffuse, active)) : shade(light);
    if (!surface.shaft) return lit;
    const scatter = windowShaft(surface.shaft, local, frame, settlementSunlight.direction, active);
    return lit.add(key.mul(visualFinish.rooms ? scatter.mul(1 + town.shaft) : scatter));
  };
  if (!glow) return finish(diffuse.add(key.mul(patch)));
  const bounce = patchGlow(glow, settlementSunlight.direction, local, side, forward, right, front, mask);
  const core = glow.sunlight ? patch : patchCore(glow).mul(patch);
  // Both wells of light share one interpolator.
  const welling = key.mul(bounce);
  const wells = varying(glow.afterglow ? welling.add(paneAfterglow(glow, local, right, front, openingNight, mask)) : welling);
  return finish(diffuse.add(wells).add(key.mul(core)));
}

/** Where daylight leans in from: the three openings by their weights, short of 1 where they face each other. */
function openingLean(weights, right) {
  const local = attribute('windowFrame', 'vec4').sub(0.5).mul(FRAME_SPAN);
  const front = vec2(right.y, right.x.negate()), along = front.mul(local.z.negate()), rise = local.w.negate();
  const toward = (across, axis) => vec3(axis.x.mul(across).add(along.x), rise, axis.y.mul(across).add(along.y)).normalize();
  const door = vec3(front.x.mul(DOOR_LEAN), rise, front.y.mul(DOOR_LEAN)).normalize();
  const total = max(dot(weights, vec3(1)), 1e-3);
  return door.mul(weights.x).add(toward(local.x.negate(), right).mul(weights.y)).add(toward(local.y, right).mul(weights.z)).div(total);
}

/** Interior panes face into the room, opposite the outside light. */
export function paneLight() {
  const facing = max(dot(normalLocal, settlementSunlight.direction).negate(), float(0));
  return varying(openingFill.add(openingKey.mul(facing)));
}
