import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
const [oldDir, newDir, outPng, outJson] = process.argv.slice(2);
const sharp = createRequire('F:/Development/drusniel-world-builder/package.json')('sharp');
const load = f => sharp(f).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const rows = [];
for (let i = 0; i < 40; i++) for (const kind of ['albedo', 'normal']) {
  const n = `prototype-${i}-${kind}.png`, a = await load(`${oldDir}/${n}`), b = await load(`${newDir}/${n}`);
  if (a.info.width !== b.info.width || a.info.height !== b.info.height) { rows.push({ n, size: 'DIFFERENT' }); continue; }
  let changed = 0, max = 0, sum = 0, alphaFlip = 0, covered = 0, over8 = 0, newCovered = 0;
  for (let p = 0; p < a.data.length; p += 4) {
    const oa = a.data[p + 3], na = b.data[p + 3];
    if (oa >= 128) covered++; if (na >= 128) newCovered++;
    if ((oa >= 128) !== (na >= 128)) alphaFlip++;
    let d = Math.abs(oa - na);
    if (oa || na) for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(a.data[p + c] - b.data[p + c]));
    if (d) { changed++; sum += d; if (d > 8) over8++; } if (d > max) max = d;
  }
  rows.push({ n, covered, newCovered, changedPct: +(changed / (a.data.length / 4) * 100).toFixed(3), over8Pct: +(over8 / (a.data.length / 4) * 100).toFixed(4), max, meanOfChanged: +(sum / Math.max(1, changed)).toFixed(2), alphaFlipPct: +(alphaFlip / Math.max(1, covered) * 100).toFixed(4) });
}
for (const kind of ['albedo', 'normal']) { const r = rows.filter(x => x.n.includes(kind)); const top = k => Math.max(...r.map(x => x[k]));
  console.log(kind, 'sizes differ', r.filter(x => x.size).length, 'identical', r.filter(x => x.changedPct === 0).length, 'worst changed%', top('changedPct'), 'worst >8%', top('over8Pct'), 'max diff', top('max'), 'worst alphaFlip%', top('alphaFlipPct')); }
const worst = rows.filter(r => r.n.includes('albedo')).sort((x, y) => y.over8Pct - x.over8Pct || y.max - x.max).slice(0, 4);
console.log(worst.map(r => JSON.stringify(r)).join('\n'));
console.log('median-ish', JSON.stringify(rows.filter(r => r.n.includes('albedo')).sort((x, y) => x.over8Pct - y.over8Pct)[20]));
const w = 480, layers = [];
for (const [row, r] of worst.entries()) for (const [col, dir] of [oldDir, newDir].entries())
  layers.push({ input: await sharp(`${dir}/${r.n}`).flatten({ background: '#6f8fae' }).resize(w, 240, { fit: 'contain' }).png().toBuffer(), left: col * w, top: row * 240 });
await sharp({ create: { width: w * 2, height: 960, channels: 3, background: '#000' } }).composite(layers).png().toFile(outPng);
const om = JSON.parse(readFileSync(`${oldDir}/manifest.json`)), nm = JSON.parse(readFileSync(`${newDir}/manifest.json`));
const flat = (o, p = '', out = {}) => { for (const [k, v] of Object.entries(o)) v && typeof v === 'object' ? flat(v, `${p}${k}.`, out) : out[`${p}${k}`] = v; return out; };
const fo = flat(om), fn = flat(nm), diff = [...new Set([...Object.keys(fo), ...Object.keys(fn)])].filter(k => fo[k] !== fn[k]);
const kinds = {}; for (const k of diff) { const g = k.replace(/\.\d+\./g, '.N.'); kinds[g] = (kinds[g] ?? 0) + 1; }
console.log('manifest fields changed', JSON.stringify(kinds, null, 1));
for (const k of diff.filter(k => /width|height|depth|centerY|radius/.test(k)).slice(0, 8)) console.log(k, fo[k], fn[k]);
writeFileSync(outJson, JSON.stringify({ rows, manifestFieldsChanged: kinds }, null, 1));
