import { color, float, max, mix, smoothstep } from 'three/tsl';
import { perturbByHeight } from '../../render/materials/surfaceLayers/PbrCoatBlend.js';

// Reuse the terrain atlas and the painted litter channel before wetness and prints.
export function woodlandSubstrate({ settings, tile, floor, litter, soil, path, water, snow,
  distance, meso, micro, albedo, roughness }) {
  const [near, far] = settings.fade;
  const free = max(max(path, water), snow).clamp(0, 1).oneMinus();
  const weight = floor.b.mul(floor.r).mul(free).mul(smoothstep(near, far, distance).oneMinus())
    .mul(settings.strength).toVar();
  let needles = float(0);
  for (const id of settings.needleTiles) needles = max(needles, tile.sub(id).abs().oneMinus().max(0));
  const duff = mix(litter, color(settings.needleColor), needles);
  const bare = mix(soil, color(settings.soilColor), 0.65);
  const fragments = smoothstep(0.35, 0.72, meso.mul(0.65).add(micro.mul(0.35)));
  const stone = smoothstep(0.72, 0.84, micro).mul(fragments.oneMinus());
  const layer = mix(mix(bare, duff, fragments), color(settings.pebbleColor), stone);
  const height = fragments.mul(micro).add(stone).mul(weight).mul(settings.relief);
  return {
    color: mix(albedo, layer, weight),
    roughness: mix(roughness, float(settings.roughness).sub(stone.mul(0.17)), weight),
    normal: normal => perturbByHeight(normal, height),
  };
}
