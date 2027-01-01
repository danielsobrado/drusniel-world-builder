import { PlanGrid } from '../SettlementGeometry.js';

/** Metres the cut runs in under a room's walls, which are far thicker. */
const UNDER_WALL = 0.1;
const TRIANGLES_PER_STEP = 4000;
const LEAST_AREA = 1e-6;
/** What a vertex carries, and how many numbers of each. */
const ATTRIBUTES = Object.freeze([['positions', 3], ['uvs', 2], ['colors', 3], ['edges', 1]]);

/** The floors one building has of its own, in its footprint's frame: the room, and the doorway through the wall. */
function floorsOf({ door }) {
  if (!door?.room) return [];
  const [x0, x1, z0, z1] = door.room, half = door.width / 2;
  return [[x0 - UNDER_WALL, x1 + UNDER_WALL, z0 - UNDER_WALL, z1 + UNDER_WALL], [door.x - half, door.x + half, z1, door.face ?? door.z]]
    .filter(([a, b, c, d]) => b > a && d > c);
}

function roomGrid(buildings) {
  const grid = new PlanGrid(8);
  for (const building of buildings) {
    const sin = Math.sin(building.yaw), cos = Math.cos(building.yaw);
    for (const [x0, x1, z0, z1] of floorsOf(building)) {
      // How far a vertex lies inside each side, in metres.
      const sides = [[1, 0, -x0], [-1, 0, x1], [0, 1, -z0], [0, -1, z1]].map(([a, c, d]) => ([x, , minusZ]) => {
        const dx = x - building.x, dz = -minusZ - building.z;
        return a * (cos * dx - sin * dz) + c * (sin * dx + cos * dz) + d;
      });
      grid.insert(sides, building.x, building.z, Math.hypot(Math.max(-x0, x1), Math.max(-z0, z1)));
    }
  }
  return grid;
}

const areaOf = (polygon) => Math.abs(polygon.reduce((sum, [x, , z], i) => {
  const [nextX, , nextZ] = polygon[(i + 1) % polygon.length];
  return sum + x * nextZ - nextX * z;
}, 0)) / 2;

/** The parts of a convex polygon on either side of a line: `[inside, outside]`. */
function split(polygon, insideBy) {
  const inside = [], outside = [];
  for (const [i, a] of polygon.entries()) {
    const b = polygon[(i + 1) % polygon.length], da = insideBy(a), db = insideBy(b);
    (da >= 0 ? inside : outside).push(a);
    if (da >= 0 === db >= 0) continue;
    const t = da / (da - db), cut = a.map((value, k) => value + (b[k] - value) * t);
    inside.push(cut);
    outside.push(cut);
  }
  return [inside, outside];
}

/** A convex polygon less one floor; the same polygon when they do not meet. */
function outsideOf(polygon, sides) {
  const kept = [];
  let rest = polygon;
  for (const insideBy of sides) {
    const [inside, outside] = split(rest, insideBy);
    if (inside.length < 3 || areaOf(inside) < LEAST_AREA) return [polygon];
    if (outside.length >= 3 && areaOf(outside) >= LEAST_AREA) kept.push(outside);
    rest = inside;
  }
  return kept;
}

/**
 * Takes a ground layer out from under every room: squares, earth and wall shade all ride
 * higher than a room's floor, and would be drawn over its boards.
 */
export function* cutRooms(layers, buildings) {
  const rooms = roomGrid(buildings);
  let seen = 0;
  for (const layer of layers) {
    const kept = [];
    const corner = (index) => ATTRIBUTES.flatMap(([name, size]) => layer[name].slice(index * size, (index + 1) * size));
    for (let at = 0; at < layer.indices.length; at += 3) {
      if ((seen += 1) % TRIANGLES_PER_STEP === 0) yield;
      const triangle = layer.indices.slice(at, at + 3);
      const [x, z] = [0, 2].map((axis) => triangle.reduce((sum, index) => sum + layer.positions[index * 3 + axis], 0) / 3);
      const reach = Math.max(...triangle.map((index) => Math.hypot(layer.positions[index * 3] - x, layer.positions[index * 3 + 2] - z)));
      let whole = true, pieces = null;
      for (const sides of rooms.near(x, -z, reach)) {
        const before = pieces ?? [triangle.map(corner)];
        pieces = before.flatMap((piece) => outsideOf(piece, sides));
        if (pieces.length !== before.length || pieces.some((piece, i) => piece !== before[i])) whole = false;
      }
      if (whole) { kept.push(...triangle); continue; }
      for (const piece of pieces) {
        const from = layer.positions.length / 3;
        for (const vertex of piece) {
          let offset = 0;
          for (const [name, size] of ATTRIBUTES) { layer[name].push(...vertex.slice(offset, offset + size)); offset += size; }
        }
        for (let i = 2; i < piece.length; i += 1) kept.push(from, from + i - 1, from + i);
      }
    }
    layer.indices = kept;
  }
}
