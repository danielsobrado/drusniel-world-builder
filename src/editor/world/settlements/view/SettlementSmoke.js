import * as THREE from 'three/webgpu';
import { dot, float, fract, instancedBufferAttribute, int, mix, sin, smoothstep, texture, time, uv, vec2, vec3 } from 'three/tsl';
import { acquireWorldNoise } from '../../../stylized/worldNoise.js';
import { WORLD_NOISE_LAYERS } from '../../../stylized/worldNoiseLayout.js';
import { worldWindUniforms } from '../../../weather/wind/worldWindState.js';
import { buildingEntry } from '../SettlementBuildingCatalog.js';
import { getSettlementVisualQualityConfig } from '../../../../config/SettlementVisualQualityConfig.js';
import { settlementDusk } from './SettlementDusk.js';

/** Kinds with a fire that is always lit; a share of ordinary houses join them. */
const HEARTH_KINDS = new Set(['tavern', 'smithy', 'bakery']);
const HOUSE_KINDS = new Set(['house', 'townhouse', 'farmhouse', 'shop']);
const HOUSE_SHARE = 0.4;
/** Puffs in the air at once over one chimney. */
// Enough that neighbours overlap into one column: five read as a string of beads.
const PUFFS = 9;
const RISE_METRES = 9;

/**
 * A town's plumes: a soft disc that rises, swells, drifts down wind and thins
 * out over its life. The whole motion is in the shader, from a per-puff phase,
 * so a town's smoke costs one draw and no per-frame work. One material a town:
 * it reads that town's own puff buffer.
 */
function smokeMaterial(puffs) {
  const material = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
  // One seed a chimney, from where it stands: its own pace, lean, girth and noise. Hashed
  // per vertex and handed down: hashed per fragment from interpolated metres it flickered.
  const seed = fract(sin(dot(puffs.xz, vec2(12.9898, 78.233))).mul(43758.5453)).toVarying('smokeChimneySeed');
  const life = fract(time.mul(mix(0.07, 0.1, seed)).add(puffs.w));
  const rise = life.mul(RISE_METRES * 0.85).mul(mix(0.85, 1.2, seed));
  // The prevailing wind bends the plume over as it climbs (quadratic in its life) and
  // leans harder in a stronger wind; a slow sway across the wind keeps it alive.
  const windDir = vec3(worldWindUniforms.prevailing.x, 0, worldWindUniforms.prevailing.y);
  const windPush = worldWindUniforms.prevailingStrength.div(worldWindUniforms.referenceStrength).clamp(0.4, 3);
  const lean = windDir.mul(life.mul(life).mul(mix(3.5, 6, seed)).mul(windPush));
  const across = vec3(windDir.z.negate(), 0, windDir.x);
  const sway = across.mul(sin(time.mul(0.45).add(seed.mul(40)).add(life.mul(4))).mul(0.5).mul(life));
  material.positionNode = puffs.xyz.add(vec3(0, rise, 0)).add(lean).add(sway);
  const girth = mix(0.8, 1.2, fract(seed.mul(7.31)));
  const size = mix(float(0.6), float(3.8), life).mul(girth);
  material.scaleNode = size;
  // One noise field a plume, carried up with the smoke: each puff samples it where it
  // sits in the column, so neighbours tear alike and the plume reads as one body,
  // not separate discs (2026-12-03). The field turns over slowly as it climbs.
  const plume = uv().sub(0.5).mul(size).add(vec2(0, puffs.w.mul(RISE_METRES))).mul(0.12)
    .add(vec2(seed.mul(7.13), time.mul(0.012)));
  const tear = texture(acquireWorldNoise().texture, plume).depth(int(WORLD_NOISE_LAYERS.sky)).b;
  const radius = uv().sub(0.5).length().mul(2);
  const body = smoothstep(1, 0.3, radius.add(tear.sub(0.5).mul(1.1)));
  material.opacityNode = body.mul(smoothstep(0, 0.12, life)).mul(smoothstep(1, 0.35, life)).mul(0.18);
  // Wood smoke: darker at the chimney, thinning paler as it rises, never steam-white.
  // Sprites are unlit: at night daylight-grey puffs glowed as white discs over the roofs.
  material.colorNode = mix(vec3(0.42, 0.41, 0.4), vec3(0.74, 0.75, 0.77), life).mul(mix(float(1), float(0.16), settlementDusk));
  material.name = 'settlement-smoke';
  return material;
}

/** Whether a building keeps a fire, decided once and for good from its place in the plan. */
function hasHearth(building, index) {
  if (HEARTH_KINDS.has(building.kind) || buildingEntry(building.kind, building.variant).flue) return true;
  if (!HOUSE_KINDS.has(building.kind)) return false;
  return ((Math.imul(index + 1, 0x9e3779b1) >>> 8) / 16777216) < HOUSE_SHARE;
}

/**
 * Chimney smoke for one settlement, in settlement-local space (x is plan x, z
 * is minus plan z, y absolute). Returns null for a plan with no hearths.
 */
export function createSettlementSmoke(plan) {
  const hearths = plan.buildings.filter(hasHearth);
  if (hearths.length === 0) return null;
  const puffs = new Float32Array(hearths.length * PUFFS * 4);
  hearths.forEach((building, index) => {
    const { height, flue } = buildingEntry(building.kind, building.variant);
    // At its flue, or over the ridge: wall height plus a 40° roof on the shorter side.
    const { x, y, z } = flue ?? { x: 0, y: height + Math.min(building.width, building.depth) * 0.42, z: 0 };
    const sin = Math.sin(building.yaw), cos = Math.cos(building.yaw);
    for (let puff = 0; puff < PUFFS; puff += 1) {
      const offset = (index * PUFFS + puff) * 4;
      puffs[offset] = building.x + cos * x + sin * z;
      puffs[offset + 1] = building.pad + y;
      puffs[offset + 2] = -(building.z - sin * x + cos * z);
      // Evenly spaced through a plume's life, and out of step with the next chimney's.
      puffs[offset + 3] = puff / PUFFS + ((index * 0.618) % 1);
    }
  });
  const sprite = new THREE.Sprite(smokeMaterial(instancedBufferAttribute(new THREE.InstancedBufferAttribute(puffs, 4))));
  sprite.count = hearths.length * PUFFS;
  sprite.frustumCulled = false;
  sprite.userData.skipWarmup = true;
  sprite.name = 'settlement-smoke';
  return sprite;
}

/** Metres between haze banks along a street, and how high they hang. */
const HAZE_DEFAULTS = Object.freeze({ height: 2.2, size: 13 });

/**
 * Haze down the streets and over the square: big, faint, slow discs of dust
 * and woodsmoke that put air between the near houses and the far ones. Thicker
 * toward evening, when the fires are lit. One draw a town, like the smoke.
 */
export function createSettlementHaze(plan, heightAt) {
  const { streetHazeSpacingMeters: spacing, dayStreetHazeOpacity: dayHaze, duskStreetHazeOpacity: duskHaze } = getSettlementVisualQualityConfig().atmosphere;
  const banks = [];
  for (const square of plan.squares ?? []) banks.push([square.x, square.z]);
  for (const street of plan.streets) {
    if (street.kind !== 'main' && street.kind !== 'ring') continue;
    let travelled = spacing / 2;
    for (let index = 1; index < street.points.length; index += 1) {
      const [ax, az] = street.points[index - 1];
      const [bx, bz] = street.points[index];
      const length = Math.hypot(bx - ax, bz - az);
      for (; travelled < length; travelled += spacing) {
        const x = ax + (bx - ax) * travelled / length;
        const z = az + (bz - az) * travelled / length;
        if (Math.hypot(x, z) < plan.profile.radius) banks.push([x, z]);
      }
      travelled -= length;
    }
  }
  if (banks.length === 0) return null;
  const data = new Float32Array(banks.length * 4);
  banks.forEach(([x, z], index) => {
    data[index * 4] = x;
    data[index * 4 + 1] = heightAt(x, z) + HAZE_DEFAULTS.height;
    data[index * 4 + 2] = -z;
    data[index * 4 + 3] = (index * 0.618) % 1;
  });
  const bank = instancedBufferAttribute(new THREE.InstancedBufferAttribute(data, 4));
  const material = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
  const drift = sin(time.mul(0.11).add(bank.w.mul(6.28)));
  material.positionNode = bank.xyz.add(vec3(drift.mul(1.6), drift.mul(0.25), drift.mul(0.9)));
  material.scaleNode = float(HAZE_DEFAULTS.size).mul(bank.w.mul(0.5).add(0.75));
  const disc = smoothstep(0.5, 0.05, uv().sub(0.5).length());
  material.opacityNode = disc.mul(settlementDusk.mul(duskHaze).add(dayHaze));
  // Fire-lit at dusk, then only as bright as the lamps: banks stacked down a street summed to a white wall.
  material.colorNode = mix(vec3(0.86, 0.84, 0.78), vec3(0.95, 0.72, 0.5), settlementDusk).mul(mix(float(1), float(0.35), settlementDusk.mul(settlementDusk)));
  material.name = 'settlement-haze';
  const sprite = new THREE.Sprite(material);
  sprite.count = banks.length;
  sprite.frustumCulled = false;
  sprite.userData.skipWarmup = true;
  sprite.name = 'settlement-haze';
  return sprite;
}
