import { DataTexture, LinearFilter } from 'three/webgpu';

const SIZE = 64;
const CELLS = 4;
const WALL = [98, 73, 51], OAK = [49, 30, 22], BRASS = [202, 139, 66];
let atlas;

/** Columns are back, side, floor and ceiling. Rows are uses of the room. */
export function roomAtlas() {
  if (atlas) return atlas;
  const span = SIZE * CELLS;
  const falloff = Array.from({ length: SIZE }, (_, x) => 0.74 + 0.22 * Math.sin(x * Math.PI / SIZE));
  const bytes = new Uint8Array(span * span * 4);
  for (let use = 0; use < CELLS; use++) {
    for (let face = 0; face < CELLS; face++) {
      const rect = (x, y, w, h, rgb) => {
        for (let j = y; j < y + h; j++) {
          for (let i = x; i < x + w; i++) {
            const at = ((use * SIZE + j) * span + face * SIZE + i) * 4;
            const shade = falloff[i] + ((i * 37 + j * 17) % 11) / 150;
            for (let c = 0; c < 3; c++) bytes[at + c] = Math.min(255, rgb[c] * shade);
            bytes[at + 3] = 255;
          }
        }
      };
      rect(0, 0, SIZE, SIZE, face < 2 ? WALL : [56, 36, 24]);
      if (face >= 2) {
        for (let x = 2; x < SIZE; x += 10) rect(x, 0, 1, SIZE, OAK);
        if (face === 2 && use !== 2) rect(12, 13, 40, 35, [95, 32, 19]);
        continue;
      }
      rect(0, 0, 64, 12, OAK);
      for (const x of [1, 56]) rect(x, 0, 6, 64, OAK);
      rect(0, 53, 64, 5, OAK);
      if (face === 1 || use === 1) {
        for (const y of [18, 31, 44]) {
          rect(8, y, 47, 2, OAK);
          for (let x = 10; x < 50; x += 7) rect(x, y + 2, 5, 3 + (x + use + y) % 6, x % 2 ? BRASS : [51, 68, 55]);
        }
      } else if (use === 0) {
        rect(19, 0, 26, 52, [69, 53, 42]);
        rect(16, 25, 32, 4, OAK);
        rect(23, 0, 18, 19, [24, 15, 11]);
        for (let x = 25; x < 39; x++) rect(x, 2, 1, 4 + x * 7 % 11, [255, 112, 20]);
      } else {
        rect(10, 14, 43, 4, OAK);
        for (const x of [13, 47]) rect(x, 0, 4, 15, OAK);
        rect(24, 18, 7, 8, BRASS);
        if (use === 2) {
          for (let x = 14; x < 52; x += 10) {
            rect(x, 28, 2, 14, OAK);
            rect(x - 2, 39, 7, 4, [45, 48, 51]);
          }
        } else rect(25, 30, 14, 22, [122, 29, 19]);
      }
    }
  }
  atlas = new DataTexture(bytes, span, span);
  atlas.magFilter = atlas.minFilter = LinearFilter;
  atlas.needsUpdate = true;
  return atlas;
}
