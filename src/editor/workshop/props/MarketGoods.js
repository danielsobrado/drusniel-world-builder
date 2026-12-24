import * as THREE from 'three/webgpu';
import { beveledBox, transformGeometry } from '../ProceduralWorkshopGeometry.js';
import { bloomColor } from './PropParts.js';

/** What a trader heaps on the counter: linear colour, size in metres, and how long and flat each piece is. */
const GOODS = Object.freeze([
  { color: [0.27, 0.065, 0.04], radius: 0.042, stretch: [1, 0.92, 1] }, // apples
  { color: [0.14, 0.19, 0.075], radius: 0.085, stretch: [1, 0.85, 1] }, // cabbages
  { color: [0.36, 0.19, 0.07], radius: 0.075, stretch: [1.6, 0.65, 0.9] }, // loaves
  { color: [0.5, 0.42, 0.3], radius: 0.05, stretch: [1, 0.9, 1] }, // turnips
  { color: [0.34, 0.21, 0.1], radius: 0.045, stretch: [1.25, 0.85, 1] }, // onions
  { color: [0.36, 0.15, 0.045], radius: 0.055, stretch: [1.9, 0.5, 0.5] }, // carrots
]);
const TRAY = Object.freeze({ depth: 0.46, wall: 0.018, height: 0.1 });

/** One piece of produce: a lumpy ball in its own shade, no two alike. */
function piece(kit, { color, radius, stretch }, position) {
  const ball = new THREE.IcosahedronGeometry(radius * (0.85 + kit.random() * 0.3), 1);
  ball.scale(...stretch);
  const tone = 0.72 + kit.random() * 0.5;
  const shade = bloomColor(color.map((channel) => channel * tone));
  const count = ball.getAttribute('position').count;
  ball.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => shade).flat(), 3));
  kit.add('foliage', transformGeometry(ball, { position, rotation: [kit.random() * 0.5, kit.random() * Math.PI * 2, kit.random() * 0.4] }));
}

/** An open tray, tipped a little toward the buyer by its heap, with one kind of goods in it. */
function tray(kit, goods, { x, y, z, width }) {
  const { depth, wall, height } = TRAY;
  const board = (w, h, d, position) => kit.add('wood', beveledBox({ width: w, height: h, depth: d, position, detail: 1, bevelRatio: 0.12 }));
  board(width, wall, depth, [x, y + wall / 2, z]);
  for (const side of [-1, 1]) {
    board(width, height, wall, [x, y + height / 2, z + side * (depth - wall) / 2]);
    board(wall, height, depth, [x + side * (width - wall) / 2, y + height / 2, z]);
  }
  const { radius, stretch } = goods;
  const [stepX, stepZ] = [radius * 2.05 * stretch[0], radius * 2.05 * stretch[2]];
  // Two layers: the tray full, then a smaller heap on it.
  for (const [layer, share] of [[0, 1], [1, 0.62]]) {
    const columns = Math.max(1, Math.floor((width - 0.06) * share / stepX));
    const rows = Math.max(1, Math.floor((depth - 0.06) * share / stepZ));
    for (let column = 0; column < columns; column += 1) for (let row = 0; row < rows; row += 1) {
      if (layer > 0 && kit.random() < 0.18) continue;
      piece(kit, goods, [
        x + (column - (columns - 1) / 2) * stepX + (kit.random() - 0.5) * radius * 0.4,
        y + height * 0.7 + layer * radius * 1.45 * stretch[1] + kit.random() * radius * 0.2,
        z + (row - (rows - 1) / 2) * stepZ + (kit.random() - 0.5) * radius * 0.4,
      ]);
    }
  }
}

/** Trays of goods along a stall's counter, no two neighbours of a kind. */
export function layMarketGoods(kit, { width, y, z }) {
  const count = Math.max(3, Math.round(width / 0.62));
  const first = Math.floor(kit.random() * GOODS.length);
  for (let index = 0; index < count; index += 1) {
    const slot = width / count;
    tray(kit, GOODS[(first + index) % GOODS.length], { x: -width / 2 + slot * (index + 0.5), y, z, width: slot - 0.05 });
  }
}
