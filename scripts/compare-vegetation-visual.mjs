import sharp from 'sharp';
import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';

/**
 * Vegetation response visual evidence (plan V10 "Visual noise"): for every shot two capture
 * groups share, the mean absolute RGB difference (0-255) and the share of pixels whose largest
 * channel differs by more than 16. With `--repeat`, a same-server repeat of the control gives
 * the noise floor: a claimed change must exceed max(1, 3 x repeat noise) and an unchanged
 * control must stay within it.
 *
 *   node scripts/compare-vegetation-visual.mjs --a <dir> --b <dir> [--repeat <dir>] [--out file.json]
 */
const { values: args } = parseArgs({ options: { a: { type: 'string' }, b: { type: 'string' }, repeat: { type: 'string' }, out: { type: 'string' } } });
if (!args.a || !args.b) throw new Error('--a and --b are required.');

const pngs = async dir => new Set((await readdir(dir)).filter(name => name.endsWith('.png')));
const raw = file => sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });

async function difference(left, right) {
  const [a, b] = await Promise.all([raw(left), raw(right)]);
  if (a.info.width !== b.info.width || a.info.height !== b.info.height) throw new Error(`Size differs: ${left}`);
  let total = 0, over = 0;
  for (let i = 0; i < a.data.length; i += 3) {
    let largest = 0;
    for (let c = 0; c < 3; c++) { const d = Math.abs(a.data[i + c] - b.data[i + c]); total += d; if (d > largest) largest = d; }
    if (largest > 16) over++;
  }
  const pixels = a.data.length / 3;
  return { mean: total / (pixels * 3), over16: over / pixels };
}

const [left, right] = await Promise.all([pngs(args.a), pngs(args.b)]);
const repeat = args.repeat ? await pngs(args.repeat) : null;
const rows = [];
for (const name of [...left].filter(file => right.has(file)).sort()) {
  const row = { shot: name.replace(/\.png$/, ''), ...await difference(path.join(args.a, name), path.join(args.b, name)) };
  if (repeat?.has(name)) {
    row.noise = (await difference(path.join(args.a, name), path.join(args.repeat, name))).mean;
    row.threshold = Math.max(1, 3 * row.noise);
    row.changed = row.mean > row.threshold;
  }
  rows.push(row);
}
const missing = { onlyA: [...left].filter(file => !right.has(file)), onlyB: [...right].filter(file => !left.has(file)) };
const result = { a: args.a, b: args.b, repeat: args.repeat ?? null, rows, missing };
for (const row of rows) console.log(`${row.shot.padEnd(36)} ${row.mean.toFixed(2).padStart(6)} ${(row.over16 * 100).toFixed(1).padStart(5)} %${row.noise === undefined ? '' : `  noise ${row.noise.toFixed(2)}  ${row.changed ? 'CHANGED' : 'within noise'}`}`);
if (args.out) await writeFile(args.out, `${JSON.stringify(result, null, 2)}\n`);
