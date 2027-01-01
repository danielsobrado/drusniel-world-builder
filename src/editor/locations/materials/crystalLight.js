import { clamp, dot, float, length, max, mix, positionWorld, pow, smoothstep, vec3 } from 'three/tsl';
import { bakedDirection, bakedLight, bakedShade, carriedAir, localLampResponse, locationLight, practicalLight } from './LocationShading.js';

/** How far light wraps round a crystal, which passes it on. */
const WRAP = 0.6;
/** Share of the light on a place that its walls give back, and how much brighter they are than the bare ambient. */
const WALL_SHARE = 0.55, WALL_GAIN = 1.6;

const wrapped = (normal, way) => clamp(dot(normal, way).add(WRAP).div(1 + WRAP), 0, 1);

/** The light of a location as the Stone Lab's crystals ask for it; the geometry carries a light bake for each crystal. */
export function crystalLight() {
  const occlusion = mix(float(0.5), float(1), clamp(bakedShade.x, 0, 1));
  const toLight = bakedDirection.div(length(bakedDirection).max(1e-5));
  const response = localLampResponse(occlusion);

  const toCarried = locationLight.carriedPosition.sub(positionWorld), distance = length(toCarried).max(1e-3);
  const fade = clamp(float(1).sub(pow(distance.div(max(locationLight.carriedRange, 1e-3)), 2)), 0, 1);
  const carried = {
    direction: toCarried.div(distance),
    light: locationLight.carriedColor.mul(fade.mul(fade)).div(distance.mul(distance).mul(0.18).add(1)).mul(response.carried),
  };
  const lamps = [carried, ...locationLight.dynamicLights.map((slot) => {
    const { direction, radiance } = practicalLight(slot, response.practical);
    return { direction, light: radiance };
  })];
  const ambient = (way) => mix(locationLight.ambientDown, locationLight.ambientUp, smoothstep(-0.6, 0.6, way.y));

  return {
    fall: (normal) => lamps.reduce((sum, { direction, light }) => sum.add(light.mul(wrapped(normal, direction))),
      ambient(normal).add(bakedLight.mul(mix(float(0.75), wrapped(normal, toLight).mul(1.3), length(bakedDirection).min(1)))).mul(occlusion)),
    around: (way) => ambient(way).mul(WALL_GAIN)
      .add(bakedLight.mul(WALL_SHARE).mul(clamp(dot(way, toLight), -0.6, 1).mul(0.9).add(1))).mul(vec3(0.82, 0.95, 1)),
    glints: [...lamps, { direction: toLight, light: bakedLight.mul(length(bakedDirection).min(1)) }],
    air: carriedAir,
  };
}
