const RANGES = Object.freeze({
  groundRelief: {
    nearMeters: [0, 100], farMeters: [1, 200], steps: [4, 32], refinements: [0, 4],
    path: { depthMeters: [0, 0.2], shading: [0, 4], slopeMeters: [0.005, 0.5] },
    rock: { depthMeters: [0, 1], shading: [0, 4], slopeMeters: [0.005, 0.5] },
  },
  softBackground: {
    nearestMeters: [1, 500], reachMeters: [10, 2000], fullAt: [1.05, 20], settle: [0.1, 60], lookMs: [0, 2000],
    radiusPixels: [0.5, 16], taps: [6, 48], highlights: [0, 8], resolutionScale: [0.25, 1],
  },
  streetAir: {
    lamp: {
      rangeMeters: [5, 300], lookMs: [0, 2000], reachMeters: [1, 40], coreMeters: [0.1, 10], pool: [0, 100],
      haloCoreMeters: [0.05, 2], haloReachMeters: [0.1, 10], halo: [0, 2], colour: 'colour',
    },
    mist: {
      density: [0, 0.5], heightMeters: [0.2, 20], farMeters: [5, 1000], ringMeters: [5, 300], dropMeters: [0.5, 100], most: [0, 1], bankScale: [0.1, 10],
      driftMetersPerSecond: [0, 5], colour: 'colour', ownColour: [0, 1],
    },
  },
  treeHiding: { radiusHeights: [0.2, 4], edge: [0.05, 1] },
});
const WHOLE = new Set(['steps', 'refinements', 'taps']);

function numbers(source, ranges, path) {
  const value = {};
  for (const [key, range] of Object.entries(ranges)) {
    const given = source?.[key], name = `${path}.${key}`;
    if (range === 'colour') {
      if (!/^#[0-9a-f]{6}$/i.test(given)) throw new Error(`Invalid walking view: ${name} must be a colour such as '#ffa050'.`);
      value[key] = given;
      continue;
    }
    if (!Array.isArray(range)) { value[key] = numbers(given, range, name); continue; }
    const [least, most] = range;
    if (!Number.isFinite(given) || given < least || given > most || (WHOLE.has(key) && !Number.isInteger(given))) {
      throw new Error(`Invalid walking view: ${name} must be ${WHOLE.has(key) ? 'a whole number' : 'a number'} from ${least} to ${most}.`);
    }
    value[key] = given;
  }
  return Object.freeze(value);
}

/**
 * Validates and freezes `config/walking-view.yaml`. A part that is off resolves to null.
 *
 * @param {object} source
 * @param {string} [search] `?<part>=1|0` switches one part
 */
export function resolveWalkingView(source, search = '') {
  const params = new URLSearchParams(search), view = {};
  for (const [part, ranges] of Object.entries(RANGES)) {
    const row = source?.[part];
    const control = part === 'softBackground' && params.get('walkingFocus') === '0';
    const settings = numbers(control ? { ...row, ...row?.control } : row, ranges, part);
    const asked = params.get(part);
    const enabled = asked === '1' || asked === '0' ? asked === '1' : source[part].enabled === true;
    view[part] = enabled ? settings : null;
  }
  const relief = view.groundRelief;
  if (relief && relief.farMeters <= relief.nearMeters) throw new Error('Invalid walking view: groundRelief.farMeters must be beyond nearMeters.');
  return Object.freeze(view);
}
