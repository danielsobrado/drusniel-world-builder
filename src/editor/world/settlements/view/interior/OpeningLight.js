import { Color } from 'three/webgpu';
import { attribute, cos, dot, float, max, normalLocal, sin, varying, vec2, vec3 } from 'three/tsl';
import { frameUniform } from '../../../../../render/FrameUniforms.js';
import { getSettlementVisualQualityConfig } from '../../../../../config/SettlementVisualQualityConfig.js';
import { settlementSunlight } from '../SettlementWindowLight.js';
import { FULL_TURN, OPENING_RANGE } from './OpeningBake.js';

export const openingFill = frameUniform(new Color(0.65, 0.72, 0.84));
export const openingKey = frameUniform(new Color(0, 0, 0));
export const openingNight = frameUniform(0);
export const roomFireGain = frameUniform(1);

export function updateOpeningLight(hemisphere, nightness = 0) {
  const { roomSkyGain, roomSunGain, roomNightGain } = getSettlementVisualQualityConfig().lighting;
  openingNight.value = nightness;
  const day = 1 - nightness;
  roomFireGain.value = day + nightness * roomNightGain;
  if (hemisphere) {
    const fill = openingFill.value.copy(hemisphere.color).multiplyScalar(hemisphere.intensity * roomSkyGain);
    // Keep cloud and lightning peaks from bleaching every window at once.
    fill.multiplyScalar(1 / (1 + fill.g * 0.55));
  } else {
    openingFill.value.setRGB(0.65, 0.72, 0.84).multiplyScalar(day);
  }
  openingKey.value.copy(settlementSunlight.radiance.value).multiplyScalar(roomSunGain * day);
}

/** Project the key onto the three outward normals before interpolating over the face. */
export function openingLight() {
  const packed = attribute('sky', 'vec4');
  const weights = packed.rgb.mul(OPENING_RANGE);
  const angle = packed.w.mul(FULL_TURN);
  const right = vec2(cos(angle), sin(angle));
  const front = vec2(right.y, right.x.negate());
  const sun = settlementSunlight.direction.xz;
  const side = dot(right, sun);
  const facing = max(vec3(dot(front, sun), side.negate(), side), vec3(0));
  return varying(openingFill.mul(dot(weights, vec3(1))).add(openingKey.mul(dot(weights, facing))));
}

/** Interior panes face into the room, opposite the outside light. */
export function paneLight() {
  const facing = max(dot(normalLocal, settlementSunlight.direction).negate(), float(0));
  return varying(openingFill.add(openingKey.mul(facing)));
}
