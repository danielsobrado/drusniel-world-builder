import sharp from 'sharp';

const CHANGE_THRESHOLD = 8;
const AMPLIFICATION = 4;

async function decode(file) {
  return sharp(file).flatten({ background: '#000000' }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
}

export async function compareLabImages(before, after, output) {
  const [a, b] = await Promise.all([decode(before), decode(after)]);
  const { width, height, channels } = a.info;
  if (channels !== 3 || b.info.channels !== 3 || width !== b.info.width || height !== b.info.height) throw new Error('Incompatible capture image sizes.');
  const diff = Buffer.alloc(a.data.length);
  let sum = 0, changed = 0;
  for (let i = 0; i < diff.length; i += 3) {
    let peak = 0;
    for (let c = 0; c < 3; c++) {
      const delta = Math.abs(a.data[i + c] - b.data[i + c]);
      sum += delta;
      peak = Math.max(peak, delta);
      diff[i + c] = Math.min(255, delta * AMPLIFICATION);
    }
    if (peak > CHANGE_THRESHOLD) changed++;
  }
  await sharp(diff, { raw: { width, height, channels } }).png().toFile(output);
  return { width, height, meanAbsoluteRgb: sum / diff.length, changedPixelFraction: changed / (width * height) };
}
