import { valueNoise } from './valueNoise2d.js';

/**
 * The dunes of a hot desert, tall enough to stand on the skyline at eye height: a long windward ramp, a sharp
 * winding crest and a slip face at sand's own angle of rest. Trains of them gather into fields with open flats
 * between. In canonical cells (2 m), deterministic and free of any place, so chunk borders stay continuous.
 * The small dunes and ripples lie over them (`climateSurfaceRelief`, biome look `dunes`).
 */
const SEED = 0x2f6ad1e3;
const WAVELENGTH_CELLS = 115;
const HEIGHT_METERS = 20;
/** Where along a wavelength the crest sits: the slip face takes the rest, 64 m for 20 m of height. */
const CREST = 0.72;
const WIND_X = 0.84;
const WIND_Z = 0.54;
const WINDING_CELLS = 170;
/** How far a crest line wanders, in wavelengths. */
const WINDING = 0.6;
const CREST_CELLS = 105;
const FIELD_CELLS = 620;
/** The level of the profile that keeps the ground's mean height. */
const MEAN_LEVEL = 0.4;

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const smoothstep = (from, to, value) => {
  const t = clamp01((value - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** 0 in the trough, 1 on the crest: the ramp still climbs where the slip face breaks off, which keeps the edge. */
function profile(along) {
  if (along < CREST) {
    const t = along / CREST;
    return t * t * (1.7 - 0.7 * t);
  }
  const t = (1 - along) / (1 - CREST);
  return t * (0.8 + 0.2 * t);
}

/** Metres of dune at a canonical vertex; `amount` 0..1 is how far the ground is open, flat desert. */
export function desertDunes(x, z, seed = 0, amount = 1) {
  if (amount <= 0) return 0;
  const s = seed ^ SEED;
  const field = smoothstep(-0.6, -0.1, valueNoise(x / FIELD_CELLS, z / FIELD_CELLS, s + 1));
  if (field <= 0) return 0;
  const phase = (x * WIND_X + z * WIND_Z) / WAVELENGTH_CELLS
    + valueNoise(x / WINDING_CELLS, z / WINDING_CELLS, s + 2) * WINDING;
  const crest = 0.76 + 0.34 * valueNoise(x / CREST_CELLS, z / CREST_CELLS, s + 3);
  return (profile(phase - Math.floor(phase)) * crest - MEAN_LEVEL * 0.76) * HEIGHT_METERS * field * clamp01(amount);
}

/** Cells round a town's middle that stay level, and where the dunes stand at full height again. */
const TOWN_LEVEL_CELLS = 170;
const TOWN_OPEN_CELLS = 420;

/** How far a place is from every town, 0 (in one) to 1 (open desert): nobody builds on a wandering dune. */
export class DuneCalm {
  /** @param {Array<[number, number]>} towns their middles, in canonical cells */
  constructor(towns) {
    this.buckets = new Map();
    for (const town of towns) {
      const key = `${Math.floor(town[0] / TOWN_OPEN_CELLS)},${Math.floor(town[1] / TOWN_OPEN_CELLS)}`;
      if (!this.buckets.has(key)) this.buckets.set(key, []);
      this.buckets.get(key).push(town);
    }
  }

  openness(x, z) {
    if (!this.buckets.size) return 1;
    let nearest = Infinity;
    const cx = Math.floor(x / TOWN_OPEN_CELLS), cz = Math.floor(z / TOWN_OPEN_CELLS);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const town of this.buckets.get(`${cx + dx},${cz + dz}`) ?? []) {
        nearest = Math.min(nearest, Math.hypot(x - town[0], z - town[1]));
      }
    }
    return smoothstep(TOWN_LEVEL_CELLS, TOWN_OPEN_CELLS, nearest);
  }
}
