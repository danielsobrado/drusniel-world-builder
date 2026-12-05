import { color, float, max, mix, positionWorld, smoothstep } from 'three/tsl';

import { stormSnowCoverAt } from '../weather/storm/snowField/snowFieldState.js';
import { SNOW_GROUND_COLOR } from '../stylized/snowDeposition.js';

/**
 * A storm's snow on the medium and far terrain rings, from the same cover field the near
 * terrain (`withStormSnow`) and the macro backdrop read, so the distance does not stay
 * green between two white bands. Only snow beyond the baked cover is laid, in the bake's
 * snow colour; no cover passes the colour through exactly.
 * shortcut: no slope or canopy hold (the rings carry no gradient sample), so a mid-distance
 * cliff whitens with its hill; add the bake's terrainShape if a capture shows it.
 */
export function withRingStormSnow(baseColor, bakedSnow = float(0), stormCover = stormSnowCoverAt(positionWorld.xz)) {
  const cover = smoothstep(0.05, 0.55, stormCover);
  const added = cover.sub(bakedSnow).max(0);
  return { color: mix(baseColor, color(SNOW_GROUND_COLOR), added), snow: max(bakedSnow, cover) };
}
