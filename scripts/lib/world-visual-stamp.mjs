import sharp from 'sharp';
import { readFile } from 'node:fs/promises';

const escapeXml = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** An SVG strip with the stamp's lines in white on a dark band, `width` wide. */
export function stampSvg(lines, width, fontSize = 13) {
  const lineHeight = Math.round(fontSize * 1.35), height = lines.length * lineHeight + 8;
  const text = lines.map((line, i) => `<text x="6" y="${4 + (i + 1) * lineHeight - 4}">${escapeXml(line)}</text>`).join('');
  return { height, svg: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`
    + `<rect width="100%" height="100%" fill="black" fill-opacity="0.55"/>`
    + `<g font-family="Consolas, monospace" font-size="${fontSize}" fill="#f2f2f2">${text}</g></svg>`) };
}

/** Burns the stamp into the bottom-left of `png` in place, and writes the 960×540 preview `jpg`. */
export async function stampShot(png, lines, jpg) {
  const source = await readFile(png);
  const { width, height } = await sharp(source).metadata();
  const image = lines?.length ? (() => {
    const strip = stampSvg(lines, width);
    return sharp(source).composite([{ input: strip.svg, left: 0, top: height - strip.height }]);
  })() : sharp(source);
  const stamped = await image.png().toBuffer();
  await sharp(stamped).toFile(png);
  await sharp(stamped).resize(960, 540).jpeg({ quality: 82 }).toFile(jpg);
}
