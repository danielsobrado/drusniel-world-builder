// node scripts/pack-material-lab-noise.mjs
// Packs tileable CC0 greyscale noise textures from assets/source-library/noise/
// into RGB channel-packed PNGs under public/assets/textures/noise/ for on-demand
// use in the Material Lab.
import { mkdir } from 'node:fs/promises';
import sharp from 'sharp';

const SOURCE = 'assets/source-library/noise';
const OUT_DIR = 'public/assets/textures/noise';
const SIZE = 512;

const PACKS = {
  'material-lab-fracture-rgb.png': [
    'cracks/cracks-01',
    'vein/vein-04',
    'voronoi/voronoi-02',
  ],
  'material-lab-organic-rgb.png': [
    'perlin/perlin-05',
    'turbulence/turbulence-03',
    'marble/marble-02',
  ],
};

async function loadChannel(name) {
  const file = `${SOURCE}/${name}.png`;
  return sharp(file).resize(SIZE, SIZE).greyscale().raw().toBuffer();
}

await mkdir(OUT_DIR, { recursive: true });

for (const [filename, sources] of Object.entries(PACKS)) {
  const channels = await Promise.all(sources.map(loadChannel));
  const rgb = Buffer.alloc(SIZE * SIZE * 3);
  for (let i = 0; i < SIZE * SIZE; i += 1) {
    rgb[i * 3] = channels[0][i];
    rgb[i * 3 + 1] = channels[1][i];
    rgb[i * 3 + 2] = channels[2][i];
  }
  const outPath = `${OUT_DIR}/${filename}`;
  await sharp(rgb, { raw: { width: SIZE, height: SIZE, channels: 3 } })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
  console.log('wrote', outPath, '<-', sources.join(' | '));
}
