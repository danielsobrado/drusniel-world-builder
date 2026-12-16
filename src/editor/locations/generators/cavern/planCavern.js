import { createRng } from '../../gen/noise.js';
import { CAVERN_FORMS } from './cavernForms.js';
import { cavernFaults } from './cavernFaults.js';
import { furnishCavern } from './furnishCavern.js';

const ATTEMPTS = 400;
const PER_TERRACE = 6, PER_PERCH = 3, IN_COMPOUND = 3;

/** Splits the houses between the market's ring, the terraces a form can take and the perches nobody reaches. */
function share({ houses, stalls, compound, storeys, bedRows }, form, core) {
  const slots = core === 'pillar' ? 8 + Math.min(4, stalls) : core === 'square' ? 7 : 6 + Math.min(3, Math.ceil(stalls / 2));
  const ringStalls = Math.min(stalls, core === 'pillar' ? 7 : 4);
  const ringHouses = Math.min(core === 'pillar' ? 8 : slots - ringStalls, Math.ceil(houses * 0.4));
  let left = houses - ringHouses - (compound ? IN_COMPOUND : 0);
  const wantedTerraces = Math.max(1, Math.ceil(left * 0.62 / PER_TERRACE));
  const terraces = Math.min(wantedTerraces, form.homes(compound));
  const districts = [];
  for (let i = 0; i < terraces; i += 1) {
    const count = Math.max(3, Math.min(PER_TERRACE, Math.round(left * (wantedTerraces > terraces ? 1 : 0.8) / (terraces - i))));
    districts.push({ role: 'homes', houses: count, storeys });
    left -= count;
  }
  if (compound) districts.push({ role: 'compound' });
  districts.push({ role: 'beds', rows: bedRows });
  return { districts, ringHouses, ringStalls, perches: Math.max(0, Math.min(7, Math.round(left / PER_PERCH))) };
}

/**
 * Lays out a cavern city for a programme. The same seed always gives the same city; the seed picks
 * one of the forms that suit the programme and then how it is turned, spaced and levelled.
 *
 * @param {object} programme from `cityProgramme`
 * @param {number} seed
 * @returns {object} a plan in the shape of `authoredCavern`
 */
export function planCavern(programme, seed) {
  const roll = createRng(seed), r = (lo, hi) => lo + (hi - lo) * roll();
  const homeTerraces = Math.ceil((programme.houses * 0.6 - (programme.compound ? IN_COMPOUND : 0)) * 0.62 / PER_TERRACE);
  const keys = Object.keys(CAVERN_FORMS).filter(key => CAVERN_FORMS[key].suits({ ...programme, homeTerraces }));
  const first = Math.floor(r(0, keys.length));
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    // A form that cannot be fitted gives way to the next after its share of the tries.
    const key = keys[(first + Math.floor(attempt / (ATTEMPTS / keys.length))) % keys.length], form = CAVERN_FORMS[key];
    const core = { pillar: 'pillar', canyon: 'square' }[key] ?? 'citadel';
    const shared = share(programme, form, core);
    const layout = form.layOut(r, arrange(shared.districts, key, r));
    if (cavernFaults(layout).length === 0) return { form: key, attempt, ...furnishCavern(layout, shared, programme, r) };
  }
  throw new Error(`No cavern form fits the city with seed ${seed}.`);
}

/** Spokes may take their districts in any order round the market; the other forms place them by role. */
function arrange(districts, key, r) {
  if (key !== 'island' && key !== 'pillar') return districts;
  return districts.map(district => [r(0, 1), district]).sort((a, b) => a[0] - b[0]).map(([, district]) => district);
}
