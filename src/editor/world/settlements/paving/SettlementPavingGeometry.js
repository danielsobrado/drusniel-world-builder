import { clearGround, followGround } from './pavingClearance.js';
import { terracePavingHeight } from '../SettlementTerraces.js';
import { DOOR_GLOW_LAYER, addDoorGlow } from './DoorGlow.js';
import { PavingLift, keepPavingLift } from './PavingLift.js';
import { cutRooms } from './PavingRooms.js';
import { typedArrayJob } from '../SettlementArrayJobs.js';
import { getSettlementVisualQualityConfig } from '../../../../config/SettlementVisualQualityConfig.js';
/**
 * Paving draped over a settlement's ground: a ribbon along every street and
 * walk, and a disc for the market square.
 *
 * The terrain itself can only say "road tile here" on a 2 m grid, which gives a
 * town blobby dirt. These meshes carry the real surface — setts on the streets,
 * flags on the square and the door walks, packed earth on country lanes — with
 * an `edge` attribute the material uses to break the border up stone by stone.
 *
 * Pure geometry in settlement-local space: x is plan x, z is *minus* plan z
 * (canonical world orientation), y is the absolute ground height. No three.
 */

/** Metres between cross-sections along a ribbon, and between rings of a disc. */
const STEP = 1.6;
/** Metres a slab of earth may float over a dip before it is cut to follow it: more, and it shows through the pavement over it. */
const FLOAT = 0.03;
/** Extra half-width, in metres, that the ragged border is allowed to occupy. */
const BORDER = 0.55;
/** Metres of earth ribbon, edge to edge, per metre of a gate approach's cleared half-width: the sightline stays far wider than the worn ground. */
const APPROACH_RIBBON_WIDTH = 1.15;
/** Metres of trodden earth past a paved street's or square's border, to meet the houses' own (APRON). */
const VERGE = 2.6;
/** Metres a square lies above the streets and door walks that run onto it, so their frayed ends stay under its flags. */
const SQUARE_SEAT = 0.02;
/** Cross-section stations, as a fraction of the half-width, and their `edge`. */
const STATIONS = Object.freeze([[-1, 1], [-0.62, 0.18], [0, 0], [0.62, 0.18], [1, 1]]);
/** Radius around an interior street junction or square rim over which road crown fades to flat. */
const JUNCTION_INNER_RADIUS = 1.6;
const JUNCTION_FADE_SPAN = 4.0;

function segmentIntersection(a, b, c, d) {
  const rX = b[0] - a[0];
  const rZ = b[1] - a[1];
  const sX = d[0] - c[0];
  const sZ = d[1] - c[1];
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-6) return null;
  const qpX = c[0] - a[0];
  const qpZ = c[1] - a[1];
  const t = (qpX * sZ - qpZ * sX) / denom;
  const u = (qpX * rZ - qpZ * rX) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return [a[0] + t * rX, a[1] + t * rZ];
  }
  return null;
}

/**
 * Derives interior street intersections (crossroads, T-junctions, ring-spoke
 * crossings) from the street graph so crowns flatten smoothly across junctions.
 */
export function findStreetJunctions(streets) {
  const paved = (streets ?? []).filter((s) => s.kind !== 'walk' && (s.points?.length ?? 0) >= 2);
  const junctions = [];
  for (let i = 0; i < paved.length; i += 1) {
    const ptsA = paved[i].points;
    for (let j = i + 1; j < paved.length; j += 1) {
      const ptsB = paved[j].points;
      for (let sa = 1; sa < ptsA.length; sa += 1) {
        for (let sb = 1; sb < ptsB.length; sb += 1) {
          const hit = segmentIntersection(ptsA[sa - 1], ptsA[sa], ptsB[sb - 1], ptsB[sb]);
          if (hit) junctions.push(hit);
        }
      }
      // Also catch T-junctions where a vertex ends near another street's vertex.
      for (const pa of [ptsA[0], ptsA.at(-1)]) {
        for (const pb of ptsB) {
          if (Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) < 2.2) junctions.push(pa);
        }
      }
    }
  }
  return junctions;
}

function junctionCrownScale(x, z, junctions, squares) {
  let minGap = Infinity;
  for (const [jx, jz] of junctions) {
    const d = Math.hypot(x - jx, z - jz);
    if (d < minGap) minGap = d;
  }
  for (const sq of squares) {
    const dCenter = Math.hypot(x - sq.x, z - sq.z);
    const rimGap = Math.max(0, dCenter - sq.radius);
    if (rimGap < minGap) minGap = rimGap;
  }
  if (!Number.isFinite(minGap)) return 1;
  return Math.max(0, Math.min(1, (minGap - JUNCTION_INNER_RADIUS) / JUNCTION_FADE_SPAN));
}
/** Wheel tracks on a country road: metres from the crown, half a track's width, and how deep and dark. */
const RUT = Object.freeze({ gauge: 0.8, half: 0.28, depth: 0.012, shade: 0.72 });
/**
 * Height above the ground, per surface. Surfaces overlap at every junction, so
 * each rides its own level: the higher one wins cleanly instead of z-fighting.
 */
const LIFT = Object.freeze({ earth: 0.045, cobble: 0.06, flagstone: 0.075, shade: 0.09, [DOOR_GLOW_LAYER]: 0.095 });
export const PAVING_LAYERS = Object.freeze(['earth', 'cobble', 'flagstone']);
/** The occlusion layer: not a surface, a darkening laid over all of them. */
export const SHADE_LAYER = 'shade';

/** Which surface each street kind is laid in, by settlement rank. */
function surfaceFor(streetKind, rank, avenue = false) {
  if (rank === 0) return 'earth';
  // An avenue is laid in flags, so the town's spine reads from its setts.
  if (avenue) return 'flagstone';
  if (streetKind === 'walk') return rank >= 2 ? 'flagstone' : 'earth';
  if (streetKind === 'lane' || streetKind === 'alley') return rank >= 2 ? 'cobble' : 'earth';
  return 'cobble';
}

function hash2(x, z) {
  let hash = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(z | 0, 0x165667b1);
  hash = Math.imul(hash ^ (hash >>> 15), 0x85ebca6b);
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
}

/** Smooth value noise in plan space, for wear and width that drift over metres. */
function drift(x, z, scale) {
  const fx = x / scale;
  const fz = z / scale;
  const ix = Math.floor(fx);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const tz = fz - iz;
  const sx = tx * tx * (3 - 2 * tx);
  const sz = tz * tz * (3 - 2 * tz);
  const top = hash2(ix, iz) + (hash2(ix + 1, iz) - hash2(ix, iz)) * sx;
  const bottom = hash2(ix, iz + 1) + (hash2(ix + 1, iz + 1) - hash2(ix, iz + 1)) * sx;
  return top + (bottom - top) * sz;
}

/**
 * A polyline resampled along a Catmull-Rom curve at roughly `STEP` metres.
 *
 * Each tangent is scaled by the segment's share of the chords either side of
 * it, so evenly spaced points keep the uniform curve, but a short segment next
 * to a long one (a door walk's 1.5 m stub before its turn) no longer overshoots
 * into a loop tighter than the ribbon's half-width, which folded the paving.
 */
export function smoothPath(points, closed = false) {
  if (points.length < 3) {
    const [[ax, az], [bx, bz]] = points;
    const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / STEP));
    return Array.from({ length: count + 1 }, (_, index) => [ax + (bx - ax) * index / count, az + (bz - az) * index / count]);
  }
  const at = (index) => (closed
    ? points[((index % (points.length - 1)) + points.length - 1) % (points.length - 1)]
    : points[Math.max(0, Math.min(points.length - 1, index))]);
  const span = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  // Uniform Catmull-Rom's (next - previous) / 2, rescaled for uneven chords; unchanged at a clamped end.
  const tangentScale = (before, here, after) => (before > 0 && after > 0 ? 2 * here / (before + after) : 1);
  const result = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const [p0, p1, p2, p3] = [at(index - 1), at(index), at(index + 1), at(index + 2)];
    const length = span(p1, p2);
    const s1 = tangentScale(span(p0, p1), length, length);
    const s2 = tangentScale(length, length, span(p2, p3));
    const count = Math.max(1, Math.ceil(length / STEP));
    for (let step = 0; step < count; step += 1) {
      const t = step / count;
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = 3 * t2 - 2 * t3;
      const h11 = t3 - t2;
      result.push([0, 1].map((axis) => h00 * p1[axis] + h01 * p2[axis]
        + h10 * s1 * (p2[axis] - p0[axis]) / 2 + h11 * s2 * (p3[axis] - p1[axis]) / 2));
    }
  }
  result.push([...points.at(-1)]);
  return result;
}

class SurfaceBuffer {
  constructor(kind, tileMetres) {
    this.kind = kind;
    this.tile = tileMetres;
    this.positions = [];
    this.uvs = [];
    this.colors = [];
    this.edges = [];
    this.indices = [];
  }

  /** Adds a vertex at plan (x, z) and returns its index. */
  vertex(x, z, edge, heightAt, tone) {
    const wear = 1.04 - edge * 0.2 + (drift(x, z, 9) - 0.5) * 0.22 + (drift(x, z, 2.3) - 0.5) * 0.08;
    const shade = wear * tone;
    this.positions.push(x, heightAt(x, z) + LIFT[this.kind], -z);
    this.uvs.push(x / this.tile, z / this.tile);
    // Edges run a touch warmer and darker, where soil washes over the stone.
    this.colors.push(shade, shade * (1 - edge * 0.03), shade * (1 - edge * 0.08));
    this.edges.push(edge);
    return this.positions.length / 3 - 1;
  }

  /** Two triangles over a quad given in plan-space counter-clockwise order, facing up. */
  quad(a, b, c, d) {
    this.indices.push(a, b, c, a, c, d);
  }

  *arraysJob() {
    const arrays = { kind: this.kind };
    for (const name of ['positions', 'uvs', 'colors', 'edges', 'indices']) {
      arrays[name] = yield* typedArrayJob(this[name], name === 'indices' ? Uint32Array : Float32Array);
    }
    return arrays;
  }
}

function* addRibbon(buffer, path, width, { closed, fadeStart, fadeEnd, tone, rutted = false, junctions = [], squares = [] }, heightAt, lift) {
  const crownConfig = getSettlementVisualQualityConfig().roads;
  const crownAt = (absOff) => (absOff < 0.01 ? crownConfig.crownCenterLift : (absOff < 0.9 ? crownConfig.crownGutterDip : 0));
  const stations = STATIONS.slice(2).map(([offset, edge]) => [offset, edge, crownAt(offset)]);
  let previous = null;
  let section = null;
  const last = path.length - 1;
  for (let index = 0; index <= last; index += 1) {
    const half = (typeof width === 'function' ? width(index / last) : width) / 2 + BORDER;
    const [x, z] = path[index];
    const [bx, bz] = path[Math.max(0, index - 1)];
    const [ax, az] = path[Math.min(last, index + 1)];
    const length = Math.hypot(ax - bx, az - bz) || 1;
    // Left of travel in plan space.
    const nx = -(az - bz) / length;
    const nz = (ax - bx) / length;
    const swell = half * (1 + (drift(x, z, 14) - 0.5) * 0.16);
    const cap = !closed && ((index === 0 && fadeStart) || (index === last && fadeEnd));
    // Smoothly taper road crown to zero at street endpoints, interior street
    // junctions (crossroads / T-junctions / ring-spoke crossings), and square rims.
    const endDist = closed ? crownConfig.junctionFadeStations : Math.min(index, last - index);
    const endpointFactor = Math.max(0, Math.min(1, endDist / crownConfig.junctionFadeStations));
    const juncFactor = junctionCrownScale(x, z, junctions, squares);
    const crownFactor = !rutted && !cap && (buffer.kind === 'cobble' || buffer.kind === 'flagstone')
      ? Math.min(endpointFactor, juncFactor)
      : 0;
    const station = ([offset, edge]) => {
      const absOff = Math.abs(offset);
      const crownLift = crownFactor * crownAt(absOff);
      const stationTone = crownFactor > 0 && absOff > 0.01 && absOff < 0.9
        ? tone * (1 - (1 - crownConfig.crownGutterShade) * crownFactor)
        : tone;
      const sample = crownLift !== 0 ? (px, pz) => heightAt(px, pz) + crownLift : heightAt;
      return buffer.vertex(x + nx * offset * swell, z + nz * offset * swell, cap ? 1 : edge, sample, stationTone);
    };
    const flank = (at) => buffer.vertex(x + nx * at, z + nz * at, 0, heightAt, tone);
    // Tracks come and go along the road, and run out where it ends.
    const worn = rutted && !cap ? Math.max(0, Math.min(1, (drift(x, z, 17) - 0.25) * 3)) * Math.min(1, 2 - 2 * index / last) : 0;
    const rut = (at) => buffer.vertex(x + nx * at, z + nz * at, 0, (px, pz) => heightAt(px, pz) - RUT.depth * worn, tone * (1 - (1 - RUT.shade) * worn));
    const row = rutted
      ? [station(STATIONS[0]), station(STATIONS[1]),
        flank(-RUT.gauge - RUT.half), rut(-RUT.gauge), flank(-RUT.gauge + RUT.half),
        station(STATIONS[2]),
        flank(RUT.gauge - RUT.half), rut(RUT.gauge), flank(RUT.gauge + RUT.half),
        station(STATIONS[3]), station(STATIONS[4])]
      : STATIONS.map(station);
    if (previous) {
      for (let station = 0; station < row.length - 1; station += 1) {
        buffer.quad(previous[station], row[station], row[station + 1], previous[station + 1]);
      }
    }
    previous = row;
    const laid = { x, z, half: swell, cap, crown: crownFactor };
    if (section) lift.ribbon(LIFT[buffer.kind], section, laid, stations);
    section = laid;
    yield;
  }
}

/** Rise across one slab that only the drop inside a terrace's wall has, metres. */
const WALLED_RISE = 0.6;

/**
 * Leaves out the triangles that climb a terrace's drop, from index `from` on.
 * They lie inside the masonry, but the paving's depth bias grows with slope and
 * pulled them out through the stone as thin dark spikes.
 */
function dropWalled(buffer, from) {
  const { indices, positions } = buffer;
  let kept = from;
  for (let at = from; at < indices.length; at += 3) {
    const heights = [0, 1, 2].map((corner) => positions[indices[at + corner] * 3 + 1]);
    if (Math.max(...heights) - Math.min(...heights) > WALLED_RISE) continue;
    for (let corner = 0; corner < 3; corner += 1) indices[kept + corner] = indices[at + corner];
    kept += 3;
  }
  indices.length = kept;
}

function* addDisc(buffer, radius, heightAt, tone, lift, { x: cx, z: cz, step = STEP, seat = 0 }) {
  const outer = radius + BORDER * 1.6;
  const edgeAt = (r) => Math.max(0, Math.min(1, (r - (radius - 0.4)) / (outer - radius + 0.4)));
  lift.patch(LIFT[buffer.kind] + seat, cx, cz, outer, (x, z) => edgeAt(Math.hypot(x - cx, z - cz)));
  const rings = Math.max(2, Math.ceil(outer / step));
  const centre = buffer.vertex(cx, cz, 0, heightAt, tone);
  let previous = null;
  for (let ring = 1; ring <= rings; ring += 1) {
    const r = outer * ring / rings;
    const segments = Math.max(12, Math.ceil(Math.PI * 2 * r / step));
    const edge = edgeAt(r);
    const row = Array.from({ length: segments }, (_, index) => {
      const angle = Math.PI * 2 * index / segments;
      return buffer.vertex(cx + Math.sin(angle) * r, cz + Math.cos(angle) * r, edge, heightAt, tone);
    });
    if (!previous) {
      for (let index = 0; index < segments; index += 1) buffer.indices.push(centre, row[(index + 1) % segments], row[index]);
    } else {
      // Rings hold different vertex counts; walk both and stitch the nearer step.
      let inner = 0;
      let out = 0;
      while (inner < previous.length || out < segments) {
        const innerNext = (inner + 1) / previous.length;
        const outNext = (out + 1) / segments;
        if (out < segments && (inner >= previous.length || outNext <= innerNext)) {
          buffer.indices.push(previous[inner % previous.length], row[(out + 1) % segments], row[out]);
          out += 1;
        } else {
          buffer.indices.push(previous[inner % previous.length], previous[(inner + 1) % previous.length], row[out % segments]);
          inner += 1;
        }
      }
    }
    previous = row;
    yield;
  }
}

/**
 * How far the ground layers reach in under a building, from its plot edge. A plan
 * building's width and depth are its reserved plot (walls, eaves, wings and a hand's
 * breadth, `SettlementBuildingCatalog`), so its walls stand 0.6–1.4 m inside that edge
 * and further on a porch side. Tucked only 0.3 m, the apron and shade stopped short of
 * the wall and laid a straight dark band a metre out from it, with lit ground between.
 */
const UNDER_WALL_TUCK = 1.6;
/** Metres of trodden ground round a footprint: to the next house or the street, or raw ground shows between them. */
const APRON = Object.freeze({ reach: 3.4, tuck: UNDER_WALL_TUCK });
/** Rings of an apron, from under the wall outward: `[offset, edge, tone]`. */
// Fraying from the wall outward, with no darkening of its own: the shade layer does that.
// No two rings stand further apart than APRON_STEP, or the slope between them pokes through as pale shards.
const APRON_STEP = 0.8;
const APRON_OUTER_RINGS = Math.ceil((APRON.reach - 0.2) / APRON_STEP);
const APRON_RINGS = Object.freeze([[-APRON.tuck, 0, 1], [0.2, 0.15, 1],
  ...Array.from({ length: APRON_OUTER_RINGS }, (_, index) => {
    const share = (index + 1) / APRON_OUTER_RINGS;
    return [0.2 + (APRON.reach - 0.2) * share, 0.15 + 0.85 * share, 1];
  })]);

/** Walls and towers wear a wider strip: patrols, carts and rain-off keep their foot bare. */
const DEFENCE_KINDS = new Set(['wall', 'tower']);
const DEFENCE_APRON_SPREAD = 1.7;
/**
 * How far an apron's rim swells and draws in, as a share of its reach, over
 * noise a few metres across (WSC PR 7): trodden ground spreads where feet and
 * rain-off go, so the rim is not the footprint grown by a ruled margin.
 */
const APRON_WOBBLE = Object.freeze({ share: 0.8, scale: 3.3 });

/** The perimeter of a footprint grown by `offset`, `perSide` points to a side. */
function footprintRing(building, offset, perSide) {
  const sin = Math.sin(building.yaw);
  const cos = Math.cos(building.yaw);
  const halfWidth = building.width / 2 + offset;
  const halfDepth = building.depth / 2 + offset;
  const corners = [[-halfWidth, -halfDepth], [halfWidth, -halfDepth], [halfWidth, halfDepth], [-halfWidth, halfDepth]];
  const ring = [];
  for (let side = 0; side < 4; side += 1) {
    const [ax, az] = corners[side];
    const [bx, bz] = corners[(side + 1) % 4];
    for (let step = 0; step < perSide; step += 1) {
      const localX = ax + (bx - ax) * step / perSide;
      const localZ = az + (bz - az) * step / perSide;
      // Local +x is (cos, −sin) and local +z is (sin, cos) in plan space.
      ring.push([building.x + cos * localX + sin * localZ, building.z - sin * localX + cos * localZ]);
    }
  }
  return ring;
}

/** Notes an apron's height: its rings are the footprint grown square, so how far out a point lies is its larger overhang. */
function liftApron(lift, { x, z, width, depth, yaw }, spread, swellAt) {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const reach = APRON.reach * spread;
  const edgeAt = (px, pz) => {
    const localX = cos * (px - x) - sin * (pz - z);
    const localZ = sin * (px - x) + cos * (pz - z);
    const wallX = Math.max(-width / 2, Math.min(width / 2, localX));
    const wallZ = Math.max(-depth / 2, Math.min(depth / 2, localZ));
    const out = Math.max(Math.abs(localX - wallX), Math.abs(localZ - wallZ));
    return 0.15 + 0.85 * out / (reach * swellAt(x + cos * wallX + sin * wallZ, z - sin * wallX + cos * wallZ));
  };
  lift.patch(LIFT.earth, x, z, Math.hypot(width / 2, depth / 2) + reach * (1 + APRON_WOBBLE.share / 2) * Math.SQRT2, edgeAt);
}

/**
 * The worn ground a building stands in: bare earth from under its walls out to
 * a ragged rim, darkest against the wall where damp and shadow gather. Without
 * it a house meets the meadow in a ruled line and reads as set down on the
 * grass rather than built into the town.
 */
function addApron(buffer, building, heightAt, lift) {
  const perSide = Math.max(2, Math.ceil(Math.max(building.width, building.depth) / STEP));
  const spread = DEFENCE_KINDS.has(building.kind) ? DEFENCE_APRON_SPREAD : 1;
  let previous = null;
  // Every ring of one side swells with the same noise, read at the wall, so rings never cross.
  const swellAt = (wx, wz) => 1 + (drift(wx, wz, APRON_WOBBLE.scale) - 0.5) * APRON_WOBBLE.share;
  liftApron(lift, building, spread, swellAt);
  const wall = footprintRing(building, 0, perSide);
  for (const [offset, edge, tone] of APRON_RINGS) {
    const reach = offset > 0 ? offset * spread : offset;
    const row = footprintRing(building, reach, perSide).map(([x, z], index) => {
      if (offset <= 0) return buffer.vertex(x, z, edge, heightAt, tone);
      const [wx, wz] = wall[index];
      const swell = swellAt(wx, wz);
      return buffer.vertex(wx + (x - wx) * swell, wz + (z - wz) * swell, edge, heightAt, tone);
    });
    if (previous) {
      for (let index = 0; index < row.length; index += 1) {
        const next = (index + 1) % row.length;
        buffer.quad(previous[index], row[index], row[next], previous[next]);
      }
    }
    previous = row;
  }
}

/** How far the sky is shut out round a building, in metres, and by how much at the wall. */
const SHADE = Object.freeze({ reach: 2.6, tuck: UNDER_WALL_TUCK });
// Dark from under the wall out to the plot edge (0.12 there, as a flush wall had), then opening.
const SHADE_RINGS = Object.freeze([[-SHADE.tuck, 0], [0, 0.12], [0.5, 0.35], [SHADE.reach * 0.55, 0.8], [SHADE.reach, 1]]);

/**
 * The ambient occlusion a building casts on the ground it stands on: darkest
 * against the wall, gone a couple of metres out. Where two houses stand close
 * their rings overlap, so alleys and yards are the darker for it — the cue a
 * screen-space pass would give, baked into geometry that costs one draw a town.
 * `edge` here is how much sky is left: 0 at the wall, 1 at the rim.
 */
function addShade(buffer, building, heightAt) {
  const perSide = Math.max(2, Math.ceil(Math.max(building.width, building.depth) / (STEP * 1.5)));
  let previous = null;
  for (const [offset, open] of SHADE_RINGS) {
    const row = footprintRing(building, offset, perSide).map(([x, z]) => buffer.vertex(x, z, open, heightAt, 1));
    if (previous) {
      for (let index = 0; index < row.length; index += 1) {
        const next = (index + 1) % row.length;
        buffer.quad(previous[index], row[index], row[next], previous[next]);
      }
    }
    previous = row;
  }
}

/** Split a main street where it leaves the town: setts inside, earth beyond. */
function splitAtRadius(points, radius) {
  const index = points.findIndex(([x, z]) => Math.hypot(x, z) > radius);
  if (index <= 0) return index === 0 ? [null, points] : [points, null];
  return [points.slice(0, index + 1), points.slice(index)];
}

/**
 * Builds the paving of one settlement plan. A generator: it yields between
 * streets, because every vertex costs a terrain height sample. Returns one
 * buffer set per surface that has any geometry, and keeps how high it all lies
 * for those who walk on it (`pavingLiftAt`).
 *
 * @param {object} plan a settlement plan
 * @param {(x: number, z: number) => number} heightAt ground height at plan (x, z)
 * @param {Record<string, number>} tileMetres metres one texture repeat spans, per layer
 */
export function* settlementPavingJob(plan, heightAt, tileMetres) {
  const { rank, radius } = plan.profile;
  const junctions = findStreetJunctions(plan.streets);
  const squares = [...(plan.squares ?? []), ...(plan.courtyards ?? [])];
  const buffers = new Map(PAVING_LAYERS.map((kind) => [kind, new SurfaceBuffer(kind, tileMetres[kind])]));
  const lift = new PavingLift();
  for (const street of plan.streets) {
    const closed = street.points.length > 3
      && street.points[0][0] === street.points.at(-1)[0] && street.points[0][1] === street.points.at(-1)[1];
    const surface = surfaceFor(street.kind, rank, street.avenue);
    const pieces = street.kind === 'main' && surface !== 'earth'
      ? splitAtRadius(street.points, radius * 1.06)
      : [street.points, null];
    for (const [piece, points] of pieces.entries()) {
      if (!points || points.length < 2) continue;
      const kind = piece === 0 ? surface : 'earth';
      yield* addRibbon(buffers.get(kind), smoothPath(points, closed), street.width, {
        closed,
        // Both ends fray: a start under another street is hidden by it, and one that springs from open ground is not cut straight.
        fadeStart: piece === 0,
        fadeEnd: !(piece === 0 && pieces[1]),
        tone: street.kind === 'walk' ? 0.94 : 1,
        rutted: street.kind === 'main' && kind === 'earth' && rank > 0,
        junctions,
        squares,
      }, heightAt, lift);
    }
    yield;
  }
  for (const street of plan.streets) {
    if (street.kind === 'walk' || street.points.length < 2 || surfaceFor(street.kind, rank, street.avenue) === 'earth') continue;
    const inTown = street.kind === 'main' ? splitAtRadius(street.points, radius * 1.06)[0] : street.points;
    if (inTown?.length > 1) yield* addRibbon(buffers.get('earth'), smoothPath(inTown), street.width + VERGE * 2, { closed: false, fadeStart: true, fadeEnd: true, tone: 1 }, heightAt, lift);
    yield;
  }
  for (const { points, halfWidths } of plan.approaches ?? []) {
    // Flares at the gate and is the road again by the far end, so the road stays what leads the eye.
    const widthAt = (t) => {
      const at = t * (halfWidths.length - 1);
      const index = Math.min(halfWidths.length - 2, Math.floor(at));
      return (halfWidths[index] + (halfWidths[index + 1] - halfWidths[index]) * (at - index)) * APPROACH_RIBBON_WIDTH;
    };
    yield* addRibbon(buffers.get('earth'), smoothPath(points), widthAt, { closed: false, fadeStart: false, fadeEnd: true, tone: 0.97, rutted: true }, heightAt, lift);
    yield;
  }
  for (const square of squares) {
    // A terrace's drop is hidden in a wall one terrain cell thick: finer slabs keep the whole step inside it.
    const ground = square.terrace ? terracePavingHeight(square.terrace, heightAt) : heightAt, step = square.terrace ? STEP / 2 : STEP;
    // Out to the house fronts that wall the square (see `squareFrontage`).
    const starts = square.terrace ? ['flagstone', 'earth'].map((kind) => [buffers.get(kind), buffers.get(kind).indices.length]) : [];
    yield* addDisc(buffers.get(rank >= 1 ? 'flagstone' : 'earth'), square.radius + 2.2, (x, z) => ground(x, z) + SQUARE_SEAT, 1.03, lift, { x: square.x, z: square.z, step, seat: SQUARE_SEAT });
    if (rank >= 1) yield* addDisc(buffers.get('earth'), square.radius + 2.2 + VERGE, ground, 1, lift, { x: square.x, z: square.z, step });
    for (const [buffer, from] of starts) dropWalled(buffer, from);
    yield;
  }
  const shade = new SurfaceBuffer(SHADE_LAYER, 1);
  buffers.set(SHADE_LAYER, shade);
  const doorGlow = new SurfaceBuffer(DOOR_GLOW_LAYER, 1);
  buffers.set(DOOR_GLOW_LAYER, doorGlow);
  for (const [index, building] of plan.buildings.entries()) {
    addApron(buffers.get('earth'), building, heightAt, lift);
    addShade(shade, building, heightAt);
    addDoorGlow(doorGlow, building, heightAt);
    if (index % 12 === 11) yield;
  }
  yield* cutRooms([...PAVING_LAYERS, SHADE_LAYER].map((kind) => buffers.get(kind)), plan.buildings);
  for (const kind of PAVING_LAYERS) yield* followGround(buffers.get(kind), heightAt, { low: LIFT[kind] / 2, high: kind === 'earth' ? LIFT.earth + FLOAT : Infinity });
  for (const kind of ['cobble', 'flagstone']) yield* clearGround(buffers.get(kind), heightAt, LIFT[kind] / 2);
  const arrays = [];
  for (const buffer of buffers.values()) if (buffer.indices.length > 0) arrays.push(yield* buffer.arraysJob());
  keepPavingLift(plan, lift);
  return arrays;
}
