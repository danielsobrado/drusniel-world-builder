import { Color, Vector3 } from 'three/webgpu';
import {
  cameraPosition, clamp, color, distance, exp, float, length, max, mix, modelWorldMatrix, normalize, oneMinus, positionView, positionWorld,
  smoothstep, uniform, vec3, vec4,
} from 'three/tsl';
import { skyLightUniforms } from './sky/skyLight.js';
import { waterHorizonColor, waterResidentHalfExtent } from './WaterHorizonRim.js';

/**
 * The sea from afar: the one colour the resident sheet runs out into and the far
 * ground lays over its water. While each had its own, every coast showed a pale
 * band where the sheet ended. It depends on the line of sight alone: the far
 * ground lies some metres under the sheet, so a colour read from the surface
 * position would still step where one takes over from the other.
 */
export const farSeaDeep = uniform(new Color('#1b5674'));
/** Where the air starts and ends covering the sea (metres), and how much of it. */
export const farSeaHaze = uniform(new Vector3(900, 42000, 0.9));
/** 1 while the far ground is drawn behind the sheet; without it there is only sky there. */
export const farSeaPresent = uniform(0);
/** Waves turn the grazing mirror of the sky away, so the sea never becomes a sheet of haze. */
export const FAR_SEA_MIRROR = 0.55;

const farSeaLevel = uniform(0);
/** How far under the sheet the far sea lies (metres), as the far ground does under the near one. */
const farSeaDepth = uniform(15);
const fogDensity = uniform(0);
/** The sky's aerial haze over distance: its share per metre, and its most (`sunHaze`). */
const airPerMetre = uniform(0);
const airMost = uniform(0);

export function configureFarSea({ aerial, seaLevel = 0, depth = 15 } = {}) {
  farSeaLevel.value = seaLevel;
  farSeaDepth.value = depth;
  if (aerial) farSeaHaze.value.set(aerial.startDistance ?? 900, aerial.endDistance ?? 42000, aerial.strength ?? 0);
}

/** Follows, each frame, whether the far ground is drawn and how thick the scene's fog is. */
export function updateFarSea({ present, fog = null }) {
  farSeaPresent.value = present ? 1 : 0;
  fogDensity.value = fog?.density ?? 0;
}

/** The sky writes its aerial haze here whenever it changes (`SunHazeFog`). */
export function setFarSeaAir({ distance, most }) {
  airPerMetre.value = distance > 0 ? 1 / distance : 0;
  airMost.value = most;
}

/** CPU mirror of the share of sky in the sea, for tests: `drop` is how steeply one looks down. */
export function farSeaSkyShare(drop, eyeHeight, haze = farSeaHaze.value) {
  const down = Math.min(1, Math.max(1e-4, drop));
  const mirror = (0.02 + 0.98 * (1 - down) ** 5) * FAR_SEA_MIRROR;
  const t = Math.min(1, Math.max(0, (Math.max(1, eyeHeight) / down - haze.x) / (haze.y - haze.x)));
  const air = t * t * (3 - 2 * t) * haze.z;
  return mirror + (1 - mirror) * air;
}

/**
 * The far ground follows the sea floor. Past the resident sheet it is raised to the
 * sea's own level (`water` is 1 over water): from the floor the line of sight ran on
 * through far more fog than the sheet beside it. Nearer, it stays under the real bed.
 */
export function raiseFarSea(position, water) {
  const away = distance(modelWorldMatrix.mul(vec4(position, 1)).xz, cameraPosition.xz);
  const beyond = smoothstep(waterResidentHalfExtent.mul(0.7), waterResidentHalfExtent, away);
  const lift = max(farSeaLevel.sub(farSeaDepth).sub(position.y), 0);
  return position.add(vec3(0, lift.mul(water).mul(beyond), 0));
}

export function farSeaColor() {
  const down = clamp(normalize(cameraPosition.sub(positionWorld)).y, 1e-4, 1);
  const mirror = float(1).sub(down).pow(5).mul(0.98).add(0.02).mul(FAR_SEA_MIRROR);
  const reach = max(cameraPosition.y.sub(farSeaLevel), 1).div(down);
  const air = smoothstep(farSeaHaze.x, farSeaHaze.y, reach).mul(farSeaHaze.z);
  const water = mix(color(farSeaDeep).mul(skyLightUniforms.brightness), waterHorizonColor, mirror);
  return mix(water, waterHorizonColor, air);
}

/**
 * The fog the far ground takes beyond what the sheet takes along the same line of
 * sight, which meets it `depth` metres lower and so farther out. The scene's fog
 * lets exp(-(density * distance)^2) through, so the missing part is that of the
 * difference of squares; the sky's aerial haze (`perMetre`, `most`) then takes its own share.
 */
export function farSeaExtraFog(distance, eyeHeight, density, depth, perMetre = 0, most = 0) {
  const stretch = Math.min(100, (Math.max(0.5, eyeHeight) + depth) / Math.max(0.5, eyeHeight));
  const air = (metres) => 1 - most * (1 - Math.exp(-metres * perMetre));
  return 1 - Math.exp(-((density * distance) ** 2) * (stretch ** 2 - 1)) * air(distance * stretch) / air(distance);
}

function extraFog() {
  const eye = max(cameraPosition.y.sub(positionWorld.y), 0.5);
  const stretch = eye.add(farSeaDepth).div(eye).min(100);
  const thickness = fogDensity.mul(positionView.z.negate());
  const distanceToSheet = length(positionView);
  const air = (metres) => oneMinus(airMost.mul(oneMinus(exp(metres.mul(airPerMetre).negate()))));
  return oneMinus(exp(thickness.mul(thickness).mul(stretch.mul(stretch).sub(1)).negate())
    .mul(air(distanceToSheet.mul(stretch))).div(air(distanceToSheet)));
}

/** What the resident sheet runs out into: the far sea, or the haze where nothing is drawn behind it. */
export const waterRimColor = () => mix(waterHorizonColor,
  mix(farSeaColor(), waterHorizonColor, extraFog()), farSeaPresent);
