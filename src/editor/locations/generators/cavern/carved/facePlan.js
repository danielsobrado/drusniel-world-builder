import { FaceLedger } from '../../../../architecture/FaceLedger.js';
import { OPENING_RULES } from '../../../../architecture/OpeningRules.generated.js';
import { ORNAMENTS, galleryOf, shapeOf } from './ornaments.js';

/** Plain rock left over the topmost storey, metres. */
const BROW = 0.7;
/** Least height of a storey, as a share of what its people are used to: lower ones have no room for a door. */
const LOWEST = 0.88;
/** Room between a door's outermost frame and the next bay: half a rib, and a little rock. */
const JAMB = 0.22;
/** At street level people look in: windows there are smaller, and high, but no higher than one can look out of. */
const LOW = Object.freeze({ height: 0.62, under: 0.3, sill: 1.4 });

const oddNear = (value) => Math.max(1, Math.round((value - 1) / 2) * 2 + 1);

/** The bays of a face as their edges along it: the door's in the middle, as wide as the door needs, the rest alike. */
function bayEdges(width, style) {
  const doorBay = Math.max(style.bay, style.door[0] + 2 * (style.frames * style.step + JAMB));
  const least = style.window[0] * Math.min(...OPENING_RULES.fit.sizes) + 2 * (windowFrames(style) * style.step + JAMB);
  let beside = (oddNear(width / style.bay) - 1) / 2;
  while (beside > 0 && (width - doorBay) / 2 / beside < least) beside -= 1;
  if (!beside) return [-width / 2, width / 2];
  const bay = (width - doorBay) / 2 / beside;
  return [...Array.from({ length: beside + 1 }, (_, i) => -width / 2 + bay * i), ...Array.from({ length: beside + 1 }, (_, i) => doorBay / 2 + bay * i)];
}

/** Storeys a height is divided into: the nearest number that leaves none of them too low. */
const storeysIn = (height, storey) => Math.max(1, Math.min(Math.round(height / storey), Math.floor(height / storey / LOWEST)));

/** Steps cut round a window: one fewer than round a door. */
const windowFrames = ({ frames }) => Math.max(1, frames - 1);

/**
 * Plans one carved face: its storeys and bays, its door, the marks of the people who live there, and then a window
 * wherever there is still room for one. Every place is asked of a FaceLedger, so no rib, leg or balcony crosses an
 * opening, and every balcony has a door.
 *
 * @param {{ width: number, height: number, closed?: boolean, gallery?: boolean }} face `closed`: it runs all the way round its host;
 *   `gallery`: a walk runs the width of it at the first floor
 * @param {object} style `carving` of a city's params (config/instanced-locations.yaml)
 * @param {() => number} random
 */
export function planFace({ width, height, closed = false, gallery = false }, style, random) {
  const edges = bayEdges(width, style), storeys = storeysIn(height - BROW, style.storey), storey = (height - BROW) / storeys;
  const ledger = new FaceLedger({ width, height, closed });
  const face = { width, height, closed, edges, storeys, storey, ledger, parts: [], beds: [], bays: [] };
  const rimOf = (frames) => frames * style.step, frames = windowFrames(style);

  const entrance = ledger.cut({ kind: 'door', u: 0, v: 0, width: style.door[0], height: Math.min(style.door[1], storey - rimOf(style.frames) - 0.2), rim: rimOf(style.frames) });
  face.door = [entrance.width, entrance.height, entrance.rim];
  const put = (part) => {
    const shape = shapeOf(part), fits = part.guards || (part.light ? ledger.clear(shape) : ledger.build(shape));
    if (fits) (part.form === 'bed' ? face.beds : face.parts).push(part);
    return fits;
  };
  if (gallery && storeys > 1) {
    face.gallery = galleryOf(face);
    put(face.gallery);
    ledger.walk({ from: -width / 2, to: width / 2, v: face.gallery.v });
  }
  for (const name of style.ornaments) {
    for (const part of ORNAMENTS[name].before?.(face, random) ?? []) {
      if (put(part) && part.walk) ledger.walk({ from: part.span[0], to: part.span[1], v: part.v });
    }
  }

  const middleOf = ({ from, to }) => (from[0] + to[0]) / 2, blank = [];
  const cutIn = ({ from: [left, floor], to: [right, top] }, opening) => ledger.cut({ rim: rimOf(frames), ...opening }, { floor, within: [left + 0.05, floor, right - 0.05, top] });
  const windowIn = (bay) => {
    const street = bay.from[1] === 0, tall = style.window[1] * (street ? LOW.height : 1), free = storey - tall;
    const foot = street ? Math.min(LOW.sill, free - rimOf(frames) - LOW.under) : Math.max(OPENING_RULES.window.sill + rimOf(frames), free * 0.5);
    return cutIn(bay, { kind: 'window', u: middleOf(bay), v: bay.from[1] + foot, width: style.window[0], height: tall });
  };
  for (let level = 0; level < storeys; level += 1) {
    const floor = storey * level, bays = edges.slice(1).map((to, index) => ({ from: [edges[index], floor], to: [to, floor + storey], frames }));
    const walk = ledger.walks.find(({ v }) => v >= floor && v < floor + storey), landing = walk && (walk.from + walk.to) / 2;
    // The way out onto it is the bay nearest its middle that has room for a door.
    let out = null;
    for (const bay of walk ? bays.toSorted((a, b) => Math.abs(middleOf(a) - landing) - Math.abs(middleOf(b) - landing)) : []) {
      bay.opening = cutIn(bay, { kind: 'door', u: middleOf(bay), v: walk.v, width: Math.max(style.window[0], OPENING_RULES.door.width), height: Math.max(style.window[1], 2) });
      if (bay.opening) { out = bay; break; }
    }
    for (const bay of bays) {
      face.bays.push(bay);
      if (level === 0 && Math.abs(middleOf(bay)) < 1e-6) Object.assign(bay, { opening: entrance, entrance: true, frames: style.frames });
      else if (bay === out) continue;
      else if (random() >= style.plain) bay.opening = windowIn(bay);
      else blank.push(bay);
    }
  }
  // Nobody lives in the dark: a home left without a window gets one wherever there is room.
  for (const bay of blank) if (!ledger.openings.some(({ kind }) => kind === 'window')) bay.opening = windowIn(bay);
  for (const name of style.ornaments) for (const part of ORNAMENTS[name].after?.(face, random) ?? []) put(part);
  return face;
}
