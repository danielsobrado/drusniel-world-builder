import { buildingEntry } from '../SettlementBuildingCatalog.js';
import { gatehouseTowerDimensions, roundTowerDimensions } from '../../../workshop/ProceduralWorkshopTowerDimensions.js';

const INSET = 0.92;
const MERLON_HEIGHT = 0.5;
const ROUND_SIDES = 8;
const WALL_SINK = 0.5;

export function emitSkylineFortification(building, colors, vertex, indices) {
  if (!['wall', 'tower', 'keep', 'gatehouse'].includes(building.kind)) return false;
  const recipe = buildingEntry(building.kind, building.variant);
  const sin = Math.sin(building.yaw), cos = Math.cos(building.yaw);
  const put = ([x, y, z], shade) => vertex(building.x - cos * x + sin * z, building.pad + y,
    building.z + sin * x + cos * z, colors.stone, shade);
  const face = (points, shade) => {
    const ids = points.map(p => put(p, shade));
    for (let i = 1; i < ids.length - 1; i++) indices.push(ids[0], ids[i], ids[i + 1]);
  };
  const prism = (ring, bottom, top) => {
    for (let i = 0; i < ring.length; i++) {
      const [x, z] = ring[i], [xx, zz] = ring[(i + 1) % ring.length];
      face([[x, bottom, z], [x, top, z], [xx, top, zz], [xx, bottom, zz]], 0.94);
    }
    face([...ring].reverse().map(([x, z]) => [x, top, z]), 1.02);
    if (bottom > 0) face(ring.map(([x, z]) => [x, bottom, z]), 0.82);
  };
  const box = (x, z, w, d, bottom, top) => prism([
    [x-w/2,z-d/2], [x+w/2,z-d/2], [x+w/2,z+d/2], [x-w/2,z+d/2],
  ], bottom, top);
  const battlements = (x, z, width, depth, y, count = 5) => {
    const step = width / count;
    for (let i = 0; i < count; i++) box(x - width / 2 + step * (i + 0.5), z, step * 0.48, depth, y, y + MERLON_HEIGHT);
  };
  const tower = (x, z, radius, y) => {
    const ring = Array.from({ length: ROUND_SIDES }, (_, i) => {
      const a = i * Math.PI * 2 / ROUND_SIDES;
      return [x + radius * Math.cos(a), z + radius * Math.sin(a)];
    });
    prism(ring, -WALL_SINK, y);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2, reach = radius * 0.73;
      box(x + Math.cos(a) * reach, z + Math.sin(a) * reach, radius * 0.36, radius * 0.36, y, y + MERLON_HEIGHT);
    }
  };
  const h = recipe.height;
  if (building.kind === 'tower') {
    const { radius, depth } = roundTowerDimensions(recipe);
    tower(0, 0, (radius + depth * 0.4) * INSET, h);
  } else if (building.kind === 'gatehouse') {
    const { radius, depth, height } = gatehouseTowerDimensions(recipe);
    const w = recipe.width * INSET, d = recipe.depth * INSET;
    const opening = Math.min(recipe.width * 0.32, 2.8);
    const head = Math.min(2.15, h * 0.46) + opening / 2;
    const pier = (w - opening) / 2;
    for (const side of [-1, 1]) {
      box(side * (opening + pier) / 2, 0, pier, d, -WALL_SINK, h);
      tower(side * recipe.width * 0.39, 0, (radius + depth * 0.4) * INSET, height);
    }
    box(0, 0, opening, d, head, h);
    battlements(0, 0, w, d, h);
  } else if (building.kind === 'keep') {
    const w = recipe.width * INSET, d = Math.max(2.8, Math.min(recipe.width * 0.82, recipe.depth * 2.3)) * INSET;
    box(0, 0, w, d, -WALL_SINK, h);
    for (const side of [-1, 1]) battlements(0, side * d * 0.43, w, d * 0.14, h, 4);
  } else {
    const w = recipe.width * INSET, d = recipe.depth * INSET;
    box(0, 0, w, d, -WALL_SINK, h);
    battlements(0, 0, w, d, h);
  }
  return true;
}
