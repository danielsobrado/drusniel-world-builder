import { cameraPosition, clamp, dot, length, max, mix, normalize, positionWorld, vec3 } from 'three/tsl';
import { locationLight } from '../materials/LocationShading.js';

/** Cloth and skin beside the stone round them, whose maps are darker than its tint; and how soon bright light levels off. */
const DEPTH = 0.5, KNEE = 0.3, WRAP = 0.3;
/** How bright the lamps leave the side turned from them, and what they add to the side turned to them. */
const LAMP_AWAY = 0.16, LAMP_TOWARD = 0.95;

/**
 * What is seen of a person's own colour in the light baked where they stand, for no lamp of the scene reaches them.
 * @param {{ albedo: object, normal: object, lamps: object, sun: object, sky: object, toward: object }} person nodes: their colour, the
 *   way they face in the world, the lamps' colour, how much of the sun and of the sky is seen, and the way to the lamps along x and z
 */
export function residentLight({ albedo, normal, lamps, sun, sky, toward }) {
  const { day } = locationLight, up = normal.y.mul(0.5).add(0.5), toCarried = locationLight.carriedPosition.sub(positionWorld), away = length(toCarried);
  const carried = locationLight.carriedColor.mul(clamp(away.div(max(locationLight.carriedRange, 1e-3)).oneMinus(), 0, 1).pow(2));
  const toLamps = vec3(toward.x, toward.x.mul(toward.x).add(toward.y.mul(toward.y)).oneMinus().max(0).sqrt(), toward.y);
  const light = mix(locationLight.ambientDown, locationLight.ambientUp, up)
    .add(lamps.mul(dot(normal, toLamps).mul(0.5).add(0.5).pow(2).mul(LAMP_TOWARD).add(LAMP_AWAY)))
    .add(day.sky.mul(sky).mul(up.mul(0.75).add(0.35)))
    .add(day.sun.mul(sun).mul(clamp(dot(normal, day.sunDirection).add(WRAP).div(1 + WRAP), 0, 1)))
    .add(carried.mul(clamp(dot(normal, toCarried.div(max(away, 1e-3))).add(WRAP), 0, 1)));
  const level = light.div(dot(light, vec3(0.2126, 0.7152, 0.0722)).mul(KNEE).add(1));
  const edge = clamp(dot(normal, normalize(cameraPosition.sub(positionWorld))), 0, 1).mul(0.25).add(0.75);
  return albedo.mul(level).mul(edge).mul(DEPTH);
}
