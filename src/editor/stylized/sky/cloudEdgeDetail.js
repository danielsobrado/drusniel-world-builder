import { int, mix, smoothstep, texture, vec2 } from 'three/tsl';
import { getSettlementVisualQualityConfig } from '../../../config/SettlementVisualQualityConfig.js';
import { acquireWorldNoise } from '../worldNoise.js';
import { WORLD_NOISE_LAYERS } from '../worldNoiseLayout.js';

const DETAIL_MEAN = 0.09375;

/**
 * The ragged half of the cloud field, from the world-noise sky layer: turbulent
 * erosion (B) for cumulus looks, stretched wisps (G) for broken ones, by the
 * look's `cloudDetail`. Parameters come dynamically from the registered YAML profile.
 */
export function cloudEdgeDetail(cloudUv, cloudDetail) {
  const { cloudDetailCells, cloudDetailSwing } = getSettlementVisualQualityConfig().atmosphere;
  const noise = acquireWorldNoise().texture;
  const sky = int(WORLD_NOISE_LAYERS.sky);
  const a = texture(noise, cloudUv.div(cloudDetailCells)).depth(sky);
  const b = texture(noise, vec2(cloudUv.y.negate(), cloudUv.x).div(cloudDetailCells * 4).add(vec2(0.37, 0.61))).depth(sky);
  const wisp = smoothstep(0.7, 1.4, cloudDetail);
  const eroder = mix(a.b, a.g, wisp).mul(0.6).add(mix(b.b, b.g, wisp).mul(0.4));
  return eroder.sub(0.5).mul(cloudDetailSwing).add(DETAIL_MEAN);
}
