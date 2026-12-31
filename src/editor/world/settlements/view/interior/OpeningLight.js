import { finish as visualFinish, town } from '../../../../../config/VisualFinish.js';
import { Color } from 'three/webgpu';
import { abs, attribute, positionWorld, step, cos, dot, float, floor, max, normalLocal, sin, varying, vec2, vec3, vec4 } from 'three/tsl';
import { frameUniform } from '../../../../../render/FrameUniforms.js';
import { getSettlementVisualQualityConfig } from '../../../../../config/SettlementVisualQualityConfig.js';
import { settlementSunlight } from '../SettlementWindowLight.js';
import { windowShaft } from './WindowShaft.js';
import { roomReflection } from './RoomReflection.js';
import { FRAME_SPAN } from './WindowFrame.js';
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
  const direct = openingKey.mul(dot(weights, facing));
  const bounced = visualFinish.rooms ? nightBounce.add(direct.mul(town.bounce).mul(vec3(1, 0.82, 0.61))) : nightBounce;
  const sky = openingFill.mul(dot(weights, vec3(1)));
  const diffuse = varying((sample ? max(vec3(0), sky.add(openingFill.mul(sample.tint))) : sky).add(direct).add(bounced));
  const mask = detail.mod(4);
  const env = surface?.environment;
  let active = float(1);
  if (env) {
    const offset = positionWorld.xz.sub(env.frame.xy);
    const p = vec2(dot(offset, env.frame.zw), dot(offset, vec2(env.frame.w, env.frame.z.negate())));
    const inside = step(abs(p), env.extent);
    active = inside.x.mul(inside.y);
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
  const sunlit = diffuse.add(key.mul(bounce.add(core)));
  return finish(glow.afterglow ? sunlit.add(paneAfterglow(glow, local, right, front, openingNight, mask)) : sunlit);
}

/** Interior panes face into the room, opposite the outside light. */
export function paneLight() {
  const facing = max(dot(normalLocal, settlementSunlight.direction).negate(), float(0));
  return varying(openingFill.add(openingKey.mul(facing)));
}
