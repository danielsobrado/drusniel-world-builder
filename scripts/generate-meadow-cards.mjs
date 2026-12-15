/** Regenerate the alpha cutouts for the eight grass forms and four stable variants. */
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { MEADOW_FORMS } from '../src/editor/stylized/meadow/meadowBotany.js';
import { evaluateBladeSilhouette } from '../src/editor/stylized/meadow/meadowGrassShapes.js';

const cell = 128;
const variants = 4;
const forms = Object.keys(MEADOW_FORMS);
const output = fileURLToPath(new URL('../public/assets/ground/meadow/meadow-grass-cards.webp', import.meta.url));
// Silhouette, blade count, half width, splay and curvature in cell pixels.
const brushes = {
  ribbon: [0, 62, 2.4, 17, 7], folded: [0, 52, 3.2, 24, 13],
  ridge: [2, 24, 7.5, 37, 32], strap: [4, 31, 6, 32, 27],
  reed: [1, 45, 3.2, 10, 4], rosette: [2, 28, 6.5, 43, 35],
  fern: [2, 16, 8, 41, 28], cushion: [0, 54, 4, 28, 20],
};
function clump(kind, variant) {
  let seed = 59 + 2369 * MEADOW_FORMS[kind] + 823 * variant;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const [shape, count, width, spread, droop] = brushes[kind];
  const paths = [];
  for (let n = 0; n < count; n++) {
    const fan = kind === 'rosette' || kind === 'fern';
    const center = fan ? 18 + (n % 4) * 30 + random() * 12 - 6 : 12 + random() * 104;
    const side = fan ? ((Math.floor(n / 4) % 2 ? 1 : -1) * (0.25 + 0.75 * random())) : random() * 2 - 1;
    const lean = side * spread + (variant - 1.5) * 4;
    const roll = random();
    const height = kind === 'cushion'
      ? (72 + 28 * random()) * (1 - ((center - 64) / 85) ** 2)
      : 120 * (0.57 + 0.43 * random()) * (1 - 0.23 * Math.abs(side));
    const left = [], right = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const x = center + lean * t * (fan ? 1 : t);
      const y = 124 - height * t + droop * Math.abs(side) * t ** 3;
      const rib = kind === 'fern' ? (i % 2 ? 1.45 : 0.21) : 1;
      const w = width * evaluateBladeSilhouette(shape, t, roll) * rib * (i === 0 && fan ? 1.65 : 1);
      left.push([x - w, y]);
      right.unshift([x + w, y]);
    }
    paths.push(`M${left.concat(right).join('L')}Z`);
    if (kind === 'reed' && n % 6 === 0) {
      const [x, y] = left.at(-1);
      paths.push(`M${x},${y}l-1.6,-7l1.6,-5l1.6,5Z`);
    }
  }
  return `<path fill="white" d="${paths.join('')}"/>`;
}
const layers = [];
for (const [column, kind] of forms.entries()) {
  for (let variant = 0; variant < variants; variant++) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><clipPath id="crop"><rect x="4" y="4" width="120" height="120"/></clipPath><g clip-path="url(#crop)">${clump(kind, variant)}</g></svg>`;
    layers.push({ input: Buffer.from(svg), left: cell * column, top: cell * (variants - 1 - variant) });
  }
}
await sharp({ create: { width: cell * forms.length, height: cell * variants, channels: 4, background: '#00000000' } })
  .composite(layers).webp({ lossless: true }).toFile(output);
