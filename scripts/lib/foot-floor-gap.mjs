import { WSC_MATERIAL_FAMILIES } from '../../src/editor/performance/qa/wscDiagnosticModes.js';

const PROPS = new Set(['shrub', 'shrubProxy', 'understory', 'rock', 'debris', 'treeBark']);
const FLOOR = new Set(['terrain', 'nearGrass']);
const PALETTE = Object.values(WSC_MATERIAL_FAMILIES);
const BAND = 4;

function classify(rgb, offset) {
  let best = null, distance = 30 * 30 * 3;
  for (const family of PALETTE) {
    const d = (rgb[offset] - family.rgb[0]) ** 2 + (rgb[offset + 1] - family.rgb[1]) ** 2 + (rgb[offset + 2] - family.rgb[2]) ** 2;
    if (d < distance) { distance = d; best = family.id; }
  }
  return best;
}

const luma = (rgb, offset) => 0.2126 * rgb[offset] + 0.7152 * rgb[offset + 1] + 0.0722 * rgb[offset + 2];

/**
 * Where a prop stands on the floor: every column where BAND prop pixels (D24 family mask) sit
 * directly on BAND floor pixels. Returns the final frame's mean luma just above (the foot) and
 * just below (the floor) those contact edges, and their ratio. Both images are RGB, same size.
 */
export function footFloorGap(finalRgb, familyRgb, width, height, { fromRow = 0 } = {}) {
  const family = new Array(width * height);
  for (let i = 0; i < width * height; i += 1) family[i] = classify(familyRgb, i * 3);
  let foot = 0, floor = 0, edges = 0;
  for (let x = 0; x < width; x += 1) {
    for (let y = Math.max(BAND, fromRow); y < height - BAND; y += 1) {
      if (!PROPS.has(family[y * width + x]) || !FLOOR.has(family[(y + 1) * width + x])) continue;
      let ok = true;
      for (let k = 0; k < BAND && ok; k += 1) {
        ok = PROPS.has(family[(y - k) * width + x]) && FLOOR.has(family[(y + 1 + k) * width + x]);
      }
      if (!ok) continue;
      for (let k = 0; k < BAND; k += 1) {
        foot += luma(finalRgb, ((y - k) * width + x) * 3);
        floor += luma(finalRgb, ((y + 1 + k) * width + x) * 3);
      }
      edges += 1;
    }
  }
  if (!edges) return { edges: 0, foot: null, floor: null, ratio: null };
  return { edges, foot: foot / edges / BAND, floor: floor / edges / BAND, ratio: foot / floor };
}
