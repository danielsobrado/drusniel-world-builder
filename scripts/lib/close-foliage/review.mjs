import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { prepareVisualPose } from '../world-visual-prepare-pose.mjs';

/** Record frame intervals in the live loop. This is separate from the instrumented GPU routes. */
async function approach({ base, target, settings }) {
  const editor = window.__editor, view = editor.viewModeController;
  const camera = view.freeFly?.camera;
  if (!camera || view.mode !== 'fly') throw new Error('Free-flight camera required');
  const terrain = editor.terrainView, frames = [];
  const { outer, inner, seconds, hitchMs } = settings;
  const next = () => new Promise(resolve => requestAnimationFrame(resolve));
  let start = await next(), last = start, furthest = 0;
  let previousDistance = outer;
  for (;;) {
    const now = await next();
    if (document.hidden || !document.hasFocus()) throw new Error('Lost foreground during approach');
    const elapsed = (now - start) / 1000;
    const t = Math.min(1, elapsed / seconds);
    const stats = editor.stylizedSurface.foliageDetail?.stats;
    const count = stats?.published?.shrub ?? 0;
    const matches = editor.stylizedSurface.foliageDetail?.active;
    let selected = false;
    if (matches) for (const entry of matches.values()) {
      if (entry.row.tier === 'shrub' && entry.row.mesh.name === target.name && entry.seed === target.seed) {
        selected = true;
        break;
      }
    }
    frames.push({ elapsed, distance: previousDistance, ms: now - last, count, selected,
      triangles: stats?.triangles ?? 0, draws: stats?.draws ?? 0, uploads: stats?.uploads ?? 0 });
    last = now;
    const progress = 1 - Math.abs(2 * t - 1);
    furthest = Math.max(furthest, progress);
    const distance = outer + (inner - outer) * progress;
    const reach = target.radius + distance;
    const p = terrain.floatingOrigin.toRender(target.x + Math.sin(base.yaw) * reach, target.z + Math.cos(base.yaw) * reach);
    const y = terrain.getWorldHeight(p.x, p.z) + base.heightAboveGround;
    camera.position.set(p.x, y, p.z);
    camera.rotation.set(Math.atan2(target.y - y, reach), base.yaw, 0, 'YXZ');
    view.freeFly.euler?.copy(camera.rotation);
    camera.updateMatrixWorld();
    previousDistance = distance;
    if (t === 1) break;
  }
  if (furthest < 0.99) throw new Error('Incomplete approach');
  const sorted = frames.map(f => f.ms).sort((a,b) => a-b);
  return { frames, p95: sorted[Math.floor(0.95 * (sorted.length - 1))], hitches: sorted.filter(ms => ms > hitchMs).length,
    visible: frames.filter(f => f.selected).length, slowest: [...frames].sort((a,b) => b.ms - a.ms).slice(0,10) };
}

export async function collectApproach({ page, base, target, side, cfg, report, out }) {
  const settings = cfg.approach, reach = target.radius + settings.outer;
  await prepareVisualPose(page, { ...base, x: target.x + reach * Math.sin(base.yaw), z: target.z + reach * Math.cos(base.yaw) },
    { timeoutMs: 300000 });
  await page.evaluate(async frames => {
    const qa = window.__worldVisualQa;
    qa.setDiagnosticMode('D00');
    qa.setVegetationLabTime(null);
    await qa.waitVegetationLabFrames({ frames, timeoutMs: 120000 });
  }, settings.warmup);
  const { frames, ...metrics } = await page.evaluate(approach, { base, target, settings });
  const file = 'approach-' + side + '.json';
  await writeFile(path.join(out,file), JSON.stringify({ target, settings, metrics, frames }));
  report.approach ??= {};
  report.approach[side] = { file, ...metrics };
  if (side === 'B' && report.adapters.B.controls?.effects.shrubDetail && !metrics.visible) {
    report.errors.push('Pinned shrub never entered detail on approach');
  }
}

export async function contactSheet(out, report) {
  const cards = [];
  const candidates = new Map(report.shots.filter(s => s.side === 'B').map(s => [s.key, s]));
  for (const { key, side } of report.shots) {
    if (side !== 'A') continue;
    if (!candidates.delete(key)) { report.errors.push('Missing B ' + key); continue; }
    if (!/^[a-zA-Z0-9._-]+$/.test(key)) throw new Error('Invalid capture name');
    const images = ['A','B'].map(id => id + '/' + key + '-D00.png');
    const [a,b] = await Promise.all(images.map(file => sharp(path.join(out,file)).removeAlpha().raw().toBuffer({ resolveWithObject: true })));
    const { width, height, channels } = a.info;
    if (width !== b.info.width || height !== b.info.height || channels !== b.info.channels) throw new Error('Capture size mismatch');
    for (let i = 0; i < a.data.length; ++i) a.data[i] = Math.abs(a.data[i] - b.data[i]);
    const diff = key + '-diff.png';
    await sharp(a.data, { raw: { width,height,channels } }).png().toFile(path.join(out,diff));
    const links = [...images, diff].map(file => '<a href="' + file + '"><img loading="lazy" src="' + file + '"></a>');
    cards.push('<h2>' + key + '</h2><section>' + links.join('') + '</section>');
  }
  for (const key of candidates.keys()) report.errors.push('Missing A ' + key);
  await writeFile(path.join(out,'index.html'), '<!doctype html><meta charset="utf-8"><title>Close foliage</title>' +
    '<style>body{background:#181b1c;color:white;font:16px system-ui}section{display:grid;grid-template-columns:repeat(3,1fr);gap:4px}img{width:100%}</style>' +
    '<h1>Reference · Candidate · Absolute RGB difference</h1><p>Open any frame at full resolution.</p>' + cards.join(''));
}
