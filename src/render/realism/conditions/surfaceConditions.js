// P3 state and masks (04-weathering, "State and masks"): moisture, rain, film, puddle,
// moss potential, dust, wear, oxidation and roof-drip stain, then the one-pass contact
// composition. Pure CPU reference; all inputs are normalized and clamped with sat.
import { mix, sat, smoothRamp } from '../realismMath.js';

const OXIDE = Object.freeze({ iron: [0.27, 0.085, 0.032], copper: [0.075, 0.27, 0.20] });
const AGE_YEARS = Object.freeze({ building: 80, ruin: 200, fresh: 0 });

/** age = 1 - exp(-max(0,Yrs)/90); a fresh edit wins over an ordinary building. Never wall-clock. */
export function structureAge({ years = null, kind = 'building', freshlyEdited = false } = {}) {
  const yrs = freshlyEdited ? AGE_YEARS.fresh : years ?? AGE_YEARS[kind] ?? AGE_YEARS.building;
  return 1 - Math.exp(-Math.max(0, yrs) / 90);
}

/** Traffic: the strongest of the path mask, threshold proximity and a known 24 h crossing count. */
export function trafficFrom({ pathMask = 0, distanceToOpenThresholdM = Infinity, crossings24h = null } = {}) {
  const threshold = Number.isFinite(distanceToOpenThresholdM) ? 1 - smoothRamp(0.2, 1.2, distanceToOpenThresholdM) : 0;
  const counted = crossings24h === null ? 0 : 1 - Math.exp(-crossings24h / 32);
  return sat(Math.max(pathMask, threshold, counted));
}

/** Long-term moisture M. */
export function moisture({ humidity = 0.5, canopy = 0, hollowM = 0, drip = 0, wind = 0.5 } = {}) {
  const low = smoothRamp(0.05, 0.5, hollowM);
  return sat(0.5 * sat(humidity) + 0.15 * sat(canopy) + 0.15 * low + 0.3 * sat(drip) - 0.18 * sat(wind));
}

/**
 * Every P3 mask for one receiver.
 * @param {object} r access, drip, ngY, familyWetness, porosity, groundWetClock, existingPuddle,
 *   age, M, shade, traffic, wind, existingWear, cavity
 */
export function surfaceMasks(r) {
  const access = sat(r.access);
  const drip = sat(r.drip ?? 0);
  const sheltered = 1 - access;
  const orient = smoothRamp(-0.3, 0.1, r.ngY) * mix(0.45, 1, Math.max(0, r.ngY));
  const rain = sat((r.familyWetness ?? 0) * (access * orient + 0.65 * drip));
  const film = sat(rain * (1 - 0.35 * sat(r.porosity ?? 0)) + 0.25 * drip * sat(r.groundWetClock ?? 0));
  const puddle = sat(r.existingPuddle ?? 0) * sat(access + 0.8 * drip);
  const age = sat(r.age ?? 0);
  const M = sat(r.M ?? 0);
  const traffic = sat(r.traffic ?? 0);
  const wind = sat(r.wind ?? 0.5);
  const mossPotential = sat(age * M * (0.35 + 0.65 * sat(r.shade ?? 0)) * (1 - 0.9 * traffic));
  const dust = sat(age * (1 - M) * (0.35 + 0.65 * sheltered) * (1 - 0.8 * traffic));
  const wear = sat(0.7 * sat(r.existingWear ?? 0) + 0.65 * traffic * age + 0.2 * wind * age);
  const oxidation = sat(age * M * (0.4 + 0.6 * sat(r.cavity ?? 0)) * (1 - 0.85 * wear));
  return { orient, rain, film, puddle, mossPotential, dust, wear, oxidation, snowAccess: access * (1 - 0.8 * traffic) };
}

/** Wall stain below a roof outlet, at horizontal face distance x and drop below the source. */
export function dripStain({ drip, age, x, dropM, streak = 0.5 }) {
  if (dropM < 0) return 0;
  return sat(drip) * sat(age) * Math.exp(-Math.abs(x) / 0.1) * (1 - smoothRamp(1, 2, dropM)) * (0.6 + 0.4 * sat(streak));
}

/**
 * The one contact pass: WSC soil by .20 dust, wear polish and dust roughness, oxide on
 * iron and copper only. Moss, wetness and snow follow, once, in that order, elsewhere.
 * @param {{ baseColor: number[], roughness: number, metalness: number, family: string }} surface
 */
export function composeContact(surface, masks, soil, stain = 0) {
  const t = 0.2 * masks.dust;
  let color = surface.baseColor.map((c, i) => mix(c, soil[i], t) * (1 - 0.16 * stain));
  let roughness = surface.roughness - 0.16 * masks.wear + 0.1 * masks.dust;
  let { metalness } = surface;
  const oxide = OXIDE[surface.family];
  if (oxide) {
    color = color.map((c, i) => mix(c, oxide[i], masks.oxidation));
    metalness *= 1 - masks.oxidation;
    roughness = mix(roughness, 0.83, masks.oxidation);
  }
  return { baseColor: color, roughness: Math.min(1, Math.max(0.045, roughness)), metalness };
}
