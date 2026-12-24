import { rect } from './SettlementGeometry.js';

/**
 * A market square on a hillside, laid out as level terraces: retaining walls
 * across the slope, broad flights between them, stalls backed against the walls.
 *
 * `planTerrace` returns plain data in plan space, kept on the square itself
 * (`square.terrace`), so the ground (`terraceHeight`), the paving, the masonry
 * and the solids all come from one record. Walls and flights run along the
 * terrain's own vertices: the ground can only drop over a whole cell, and the
 * masonry has to hide the whole of that drop.
 *
 * `u` runs uphill along the plan axis nearest the slope, `v` across it; both
 * are measured from the square's centre.
 */
export const TERRACE = Object.freeze({
  /** Least fall across a square worth walls, metres. */
  leastFall: 5,
  /** From one wall to the next, and the fall a terrace keeps so that rain runs off it. */
  pitch: 10,
  tilt: 0.05,
  /** Terraces reach this far past the rim, and the hillside is itself again after `blend` more. */
  margin: 1,
  blend: 6,
  flightWidth: 8,
  /** How far off the middle a flight stands, to one side and the other in turn, clear of the well or fountain. */
  flightOffset: 8,
  rise: 0.18,
  /** The ground lies this far under a flight's treads, its paving deeper: neither may show through a worn edge. */
  underTread: 0.06,
  underPaving: 0.3,
  /** Dressed stone laid on past the head of a flight, over the paving's return to the terrace. */
  landing: 0.9,
  /** Dressed tops stand this far over the ground behind them: a low kerb above the paving, which itself lies 0.1 m up. */
  lip: 0.16,
  footing: 0.9,
  capHeight: 0.14,
  overhang: 0.08,
  pier: Object.freeze({ every: 5.5, width: 0.7, height: 0.72 }),
  parapet: Object.freeze({ width: 0.36, height: 0.46 }),
});

const clamp01 = (value) => Math.max(0, Math.min(1, value));

/** Uphill axis of a square as `{ axis, sign, slope }`, from a fit to the ground under it. */
function uphill({ x: cx, z: cz, radius }, sampleHeight) {
  let sumX = 0, sumZ = 0, weight = 0;
  for (let x = -radius; x <= radius; x += 3) {
    for (let z = -radius; z <= radius; z += 3) {
      if (Math.hypot(x, z) > radius) continue;
      const height = sampleHeight(cx + x, cz + z);
      sumX += x * height; sumZ += z * height; weight += x * x;
    }
  }
  const axis = Math.abs(sumX) >= Math.abs(sumZ) ? 'x' : 'z';
  const slope = (axis === 'x' ? sumX : sumZ) / weight;
  return { axis, sign: Math.sign(slope) || 1, slope: Math.abs(slope) };
}

/** Plan position of `(u, v)` in a terrace. */
export const terracePoint = ({ x, z, axis, sign }, u, v) => (axis === 'x' ? [x + sign * u, z + v] : [x + v, z + sign * u]);

/** Terrace coordinates of a plan position. */
const local = ({ x, z, axis, sign }, px, pz) => (axis === 'x' ? [(px - x) * sign, pz - z] : [(pz - z) * sign, px - x]);

/** Half the length a terrace has at `u`. */
const chord = (reach, u) => Math.sqrt(Math.max(0, reach * reach - u * u));

/** Mean height of the hillside under a band, which its terrace is laid at. */
function bandLevel(frame, from, to, sampleHeight) {
  let sum = 0, count = 0;
  for (let u = from; u <= to + 1e-6; u += (to - from) / 4) {
    const half = chord(frame.reach, u) * 0.85;
    for (let step = -4; step <= 4; step += 1) {
      sum += sampleHeight(...terracePoint(frame, u, half * step / 4));
      count += 1;
    }
  }
  return sum / count;
}

/**
 * The terraces of one square, or null where it is level enough without.
 * `vertexAt(axis)` gives a plan coordinate of any terrain vertex on that axis.
 */
export function planTerrace({ square, sampleHeight, tileSize, vertexAt }) {
  const { axis, sign, slope } = uphill(square, sampleHeight);
  if (!(tileSize > 0) || !(slope * square.radius * 2 >= TERRACE.leastFall)) return null;
  const reach = square.radius + TERRACE.margin;
  const frame = { x: square.x, z: square.z, axis, sign, reach };
  const onVertex = (value, along) => {
    // `value` is measured from the square's centre, along +/- the axis.
    const centre = square[along], direction = along === axis ? sign : 1;
    const plan = centre + direction * value, origin = vertexAt(along);
    return (origin + Math.round((plan - origin) / tileSize) * tileSize - centre) * direction;
  };
  const walls = [];
  const count = Math.floor((reach - TERRACE.pitch * 0.5) / TERRACE.pitch);
  for (let k = -count; k < count; k += 1) {
    const from = onVertex((k + 0.5) * TERRACE.pitch - tileSize / 2, axis);
    walls.push({ from, to: from + tileSize });
  }
  if (!walls.length) return null;
  const edges = [-reach, ...walls.flatMap(({ from, to }) => [from, to]), reach];
  const bands = [];
  for (let i = 0; i < edges.length; i += 2) {
    const [from, to] = [edges[i], edges[i + 1]];
    if (!(to > from)) return null;
    bands.push({ from, to, middle: (from + to) / 2, level: bandLevel(frame, from, to, sampleHeight) });
  }
  const across = axis === 'x' ? 'z' : 'x';
  const flights = walls.map(({ from, to }, index) => {
    const foot = from - tileSize * 2;
    const room = chord(reach, Math.max(Math.abs(foot), Math.abs(to))) - TERRACE.flightWidth / 2 - 1;
    const side = index % 2 ? 1 : -1;
    const v = onVertex(side * Math.max(0, Math.min(TERRACE.flightOffset, room)), across);
    return { from: foot, to, v, half: TERRACE.flightWidth / 2, low: bandHeight(bands[index], foot), high: bandHeight(bands[index + 1], to) };
  });
  if (flights.some(({ low, high }) => !(high - low > 0.5))) return null;
  return Object.freeze({ ...frame, blend: TERRACE.blend, tileSize, bands, walls, flights });
}

function bandHeight({ level, middle }, u) { return level + (u - middle) * TERRACE.tilt; }

/** Height of the terraces themselves at `(u, v)`: level bands, the drop inside a wall, a ramp under each flight. */
function surface(terrace, u, v) {
  const { bands, walls, flights, tileSize } = terrace;
  for (const flight of flights) {
    // The vertices at a flight's sides already lie at the terrace, inside its masonry.
    if (u > flight.from && u < flight.to && Math.abs(v - flight.v) < flight.half - tileSize / 2) {
      return flight.low + (flight.high - flight.low) * (u - flight.from) / (flight.to - flight.from) - TERRACE.underTread;
    }
  }
  let index = 0;
  while (index < walls.length && u >= walls[index].to - 1e-6) index += 1;
  const wall = walls[index];
  if (!wall || u <= wall.from + 1e-6) return bandHeight(bands[index], u);
  const low = bandHeight(bands[index], wall.from), high = bandHeight(bands[index + 1], wall.to);
  return low + (high - low) * (u - wall.from) / (wall.to - wall.from);
}

/** The ground at a plan position once a square is terraced, `height` being the hillside's own. */
export function terraceHeight(terrace, x, z, height) {
  const [u, v] = local(terrace, x, z);
  const share = clamp01(1 - (Math.hypot(u, v) - terrace.reach) / terrace.blend);
  if (share === 0) return height;
  return height + (surface(terrace, u, v) - height) * share * share * (3 - 2 * share);
}

/**
 * Ground height for paving a terraced square: inside a wall's masonry it steps
 * instead of sloping, so no slab leans out against the wall's face.
 */
export function terracePavingHeight(terrace, heightAt) {
  return (x, z) => {
    const [u, v] = local(terrace, x, z);
    if (Math.hypot(u, v) > terrace.reach) return heightAt(x, z);
    const flight = terrace.flights.find((each) => u > each.from && u < each.to && Math.abs(v - each.v) < each.half);
    if (flight) return Math.max(flight.low, flight.low + (flight.high - flight.low) * (u - flight.from) / (flight.to - flight.from) - TERRACE.underPaving);
    const index = terrace.walls.findIndex(({ from, to }) => u > from && u < to);
    if (index < 0) return heightAt(x, z);
    const { from, to } = terrace.walls[index];
    return u < (from + to) / 2 ? bandHeight(terrace.bands[index], from) : bandHeight(terrace.bands[index + 1], to);
  };
}

/** Faces of a box in the order the masonry cuts them (craft/Masonry.js `plinthSkin`): +z, -x, -z, +x. */
const FACE = Object.freeze({ z: { 1: 0, '-1': 2 }, x: { '-1': 1, 1: 3 } });

const box = (terrace, u0, u1, v0, v1, y0, y1, role) => {
  const [ax, az] = terracePoint(terrace, u0, v0), [bx, bz] = terracePoint(terrace, u1, v1);
  return { x: (ax + bx) / 2, z: (az + bz) / 2, width: Math.abs(bx - ax), depth: Math.abs(bz - az), bottomY: y0, topY: y1, role };
};

/** Stretches of a wall either side of its flight, `[v0, v1]`, outside in. */
function stretches({ reach, walls, flights }, index) {
  const { from, to } = walls[index], { v, half } = flights[index];
  const end = chord(reach, Math.max(Math.abs(from), Math.abs(to)));
  return [[-end, v - half], [v + half, end]].filter(([a, b]) => b - a > 1);
}

/**
 * The masonry as axis-aligned boxes `{ x, z, width, depth, bottomY, topY, role }`
 * for both the view and the solids. Roles: `wall`, `ledge` (the dressed walk on
 * top of it), `pier`, `parapet`, `step`.
 *
 * `solid`: each tread runs on under those above it. A walker stands only on a
 * box wider than itself, which one tread is not.
 */
export function terraceMasonry(terrace, { solid = false } = {}) {
  const boxes = [], { pier, parapet, capHeight, overhang } = TERRACE;
  const across = terrace.axis === 'x' ? 'z' : 'x', downhill = FACE[terrace.axis][-terrace.sign];
  // In two lifts: a face is cut into only so many courses, and a tall one would get giant's stones.
  const lifts = (u0, u1, v0, v1, y0, y1, role, faces) => {
    const middle = y0 + (y1 - y0) * 0.56;
    boxes.push({ ...box(terrace, u0, u1, v0, v1, y0, middle, role), faces }, { ...box(terrace, u0, u1, v0, v1, middle, y1, role), faces });
  };
  terrace.walls.forEach(({ from, to }, index) => {
    const low = bandHeight(terrace.bands[index], from), high = bandHeight(terrace.bands[index + 1], to) + TERRACE.lip;
    for (const [v0, v1] of stretches(terrace, index)) {
      const bays = Math.max(1, Math.round((v1 - v0) / pier.every)), bay = (v1 - v0) / bays;
      for (let i = 0; i <= bays; i += 1) {
        const at = Math.max(v0 + pier.width / 2, Math.min(v1 - pier.width / 2, v0 + bay * i));
        lifts(from - 0.16, from + 0.52, at - pier.width / 2, at + pier.width / 2, low - TERRACE.footing, high + pier.height, 'pier');
        if (i === bays) continue;
        // Short lengths, since a face is cut into only so many stones; each second one stands a little proud, as rebuilt walls do.
        for (let part = 0; part < 2; part += 1) {
          const proud = ((i * 2 + part + index) % 3) * 0.025;
          // Only what is seen is cut into stones: the face downhill, and the two ends.
          const faces = [downhill, ...(i + part === 0 ? [FACE[across][-1]] : []), ...(i === bays - 1 && part === 1 ? [FACE[across][1]] : [])];
          lifts(from - proud, to, v0 + bay * (i + part / 2), v0 + bay * (i + (part + 1) / 2), low - TERRACE.footing, high - capHeight, 'wall', faces);
        }
        boxes.push(box(terrace, from - overhang, to + 0.25, v0 + bay * i, v0 + bay * (i + 1), high - capHeight, high, 'ledge'));
        boxes.push(box(terrace, from, from + parapet.width, v0 + bay * i + pier.width / 2, v0 + bay * (i + 1) - pier.width / 2, high, high + parapet.height, 'parapet'));
      }
    }
    const flight = terrace.flights[index];
    const steps = Math.ceil((flight.high + TERRACE.lip - flight.low) / TERRACE.rise), run = (flight.to - flight.from) / steps;
    for (let i = 0; i < steps; i += 1) {
      boxes.push(box(terrace, flight.from + run * i, solid || i === steps - 1 ? flight.to + TERRACE.landing : flight.from + run * (i + 1), flight.v - flight.half, flight.v + flight.half,
        flight.low - TERRACE.footing, flight.low + (flight.high + TERRACE.lip - flight.low) * (i + 1) / steps, 'step'));
    }
  });
  return boxes;
}

/** Ground the masonry takes up, for the town's occupancy: whole walls, and the flights with room to step off them. */
export function terraceFootprints(terrace) {
  const flat = ({ x, z, width, depth }) => rect(x, z, width, depth, 0);
  return terrace.walls.flatMap(({ from, to }, index) => {
    const { from: foot, to: head, v, half } = terrace.flights[index];
    return [...stretches(terrace, index).map(([v0, v1]) => flat(box(terrace, from - 0.2, to + 0.3, v0, v1, 0, 0))),
      flat(box(terrace, foot - 1.2, head + 1.2, v - half, v + half, 0, 0))];
  });
}

/**
 * What somebody on a terraced square stands on, over the ground there: the top
 * of a flight's tread or of the walk along a wall as a height, `false` on a
 * parapet or a wall's brink, null where they stand on the ground itself.
 */
export function terraceFooting(terrace, x, z) {
  const [u, v] = local(terrace, x, z);
  if (Math.hypot(u, v) > terrace.reach) return null;
  for (const [index, { from, to, v: middle, half, low, high }] of terrace.flights.entries()) {
    if (Math.abs(v - middle) < half && u > from && u < to + TERRACE.landing) {
      const steps = Math.ceil((high + TERRACE.lip - low) / TERRACE.rise);
      return low + (high + TERRACE.lip - low) * Math.min(1, Math.ceil((u - from) / (to - from) * steps) / steps);
    }
    const wall = terrace.walls[index];
    if (u > wall.from - 0.5 && u < wall.from + TERRACE.pier.width + 0.2) return false;
    if (u > wall.from && u < wall.to + 0.25) return bandHeight(terrace.bands[index + 1], wall.to) + TERRACE.lip;
  }
  return null;
}

/** Spots along the feet of the walls where nobody treads and weeds take hold; `random` spreads them. */
export function wallFeet(terrace, random) {
  return terrace.walls.flatMap(({ from }, index) => stretches(terrace, index).flatMap(([v0, v1]) => {
    const spots = [];
    for (let v = v0 + random() * 1.5; v < v1; v += 0.5 + random() ** 2 * 5) {
      const [x, z] = terracePoint(terrace, from - 0.22 - random() * 0.2, v);
      spots.push({ x, z });
    }
    return spots;
  }));
}

/** The middle of the terrace a square's well or fountain stands on, between its walls. */
export function terraceHeart(terrace) {
  const { middle } = terrace.bands[(terrace.bands.length - 1) / 2];
  const [x, z] = terracePoint(terrace, middle, 0);
  return { x, z };
}

/**
 * Where a terraced market's things stand: stalls with their backs to the wall
 * above and facing down the square, benches at the parapet, lanterns at the
 * foot of each flight. `{ kind, x, z, yaw }`, best first within a kind.
 */
export function terraceSpots(terrace) {
  const downhill = terrace.axis === 'x' ? Math.atan2(-terrace.sign, 0) : Math.atan2(0, -terrace.sign);
  const spots = [], add = (kind, u, v, yaw = downhill) => {
    const [x, z] = terracePoint(terrace, u, v);
    spots.push({ kind, x, z, yaw });
  };
  terrace.bands.forEach(({ from, to }, index) => {
    const last = index === terrace.bands.length - 1;
    const back = last ? to - 5 : to - 1.95, half = chord(terrace.reach, Math.max(Math.abs(from), Math.abs(back))) - 3;
    // Alternate bands start a little further out, so the rows do not line up down the hill.
    for (let v = 3.4 + (index % 2) * 2.2; v < half; v += 5.4) { add('stall', back, v); add('stall', back, -v); }
    if (index > 0) for (const v of [-half * 0.55, half * 0.55]) add('bench', from + 1.0, v);
  });
  for (const { from, v, half } of terrace.flights) for (const side of [-1, 1]) add('lantern', from + 0.4, v + side * (half + 0.95));
  return spots;
}
