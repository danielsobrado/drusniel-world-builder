import { cameraPosition, clamp, dot, float, length, max, mix, normalize, positionWorld, vec3 } from 'three/tsl';
import { carriedReach, levelledLuma, localLampResponse, locationLight, practicalLight } from '../materials/LocationShading.js';

/** Cloth and skin beside the stone round them, whose maps are darker than its tint; and how far light wraps round a body. */
const DEPTH = 0.36, WRAP = 0.3;
/** Of the lamps' light in the bake, what comes from where they are; the rest comes from all over, least from below. */
const LAMP_LEAN = 0.7, BELOW = 0.1;
const LUMA = vec3(0.2126, 0.7152, 0.0722);

/**
 * What is seen of a person's own colour in the light baked where they stand, for no lamp of the scene reaches them. It is
 * the light of `shadeSurface`, so that they are no brighter than a wall would be that stood in their place.
 * @param {{ albedo: object, normal: object, lamps: object, sun: object, sky: object, toward: object }} person nodes: their colour, the
 *   way they face in the world, the lamps' colour, how much of the sun and of the sky is seen, and the way to the lamps along x and z
 */
export function residentLight({ albedo, normal, lamps, sun, sky, toward }) {
  const { day } = locationLight, up = normal.y.mul(0.5).add(0.5), open = mix(BELOW, 1, up.mul(up));
  const facing = (way) => clamp(dot(normal, way).add(WRAP).div(1 + WRAP), 0, 1);
  const toCarried = locationLight.carriedPosition.sub(positionWorld), away = length(toCarried);
  const toLamps = vec3(toward.x, dot(toward, toward).oneMinus().max(0).sqrt(), toward.y);
  const daylight = day.sky.mul(sky).mul(open).add(day.sun.mul(sun).mul(facing(day.sunDirection)));
  const { practical, carried } = localLampResponse(float(1), daylight, lamps);
  let light = lamps.mul(mix(open, facing(toLamps), LAMP_LEAN)).add(daylight).add(carriedReach(away).mul(carried).mul(facing(toCarried.div(max(away, 1e-3)))));
  // The flames near the walker, as on the stone.
  for (const slot of locationLight.dynamicLights) {
    const { direction, radiance } = practicalLight(slot, practical);
    light = light.add(radiance.mul(facing(direction)));
  }
  const luma = dot(light, LUMA), level = light.mul(levelledLuma(luma).div(max(luma, 1e-4))).add(mix(locationLight.ambientDown, locationLight.ambientUp, up));
  const edge = clamp(dot(normal, normalize(cameraPosition.sub(positionWorld))), 0, 1).mul(0.25).add(0.75);
  return albedo.mul(level).mul(edge).mul(DEPTH);
}
