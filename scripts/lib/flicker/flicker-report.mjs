/** The findings as a page: for every fault its scene, place and severity, with two cuts of the picture that differ. */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { difference } from './pixel-masks.mjs';

const KINDS = { zFighting: 'Z-fighting', shimmer: 'Shimmer', flicker: 'Flicker while standing still', popping: 'Popping' };
const escape = (text) => String(text).replace(/[&<>"]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign]);

/** The picture of `candidates` that differs most from `picture` inside a patch. */
export function mostChanged(picture, candidates, patch) {
  const changeIn = (candidate) => {
    const change = difference(picture, candidate);
    let sum = 0;
    for (let y = patch.y; y < patch.y + patch.height; y += 1) for (let x = patch.x; x < patch.x + patch.width; x += 1) sum += change[y * picture.width + x];
    return sum;
  };
  return candidates.map((candidate) => ({ candidate, change: changeIn(candidate) })).reduce((best, next) => (next.change > best.change ? next : best)).candidate;
}

/** A cut of `picture` round a patch, and the whole with the patch framed. */
function cutRound({ width, height }, patch, { cropMargin, cropLeast }) {
  const side = (from, length, whole) => {
    const size = Math.min(whole, Math.max(cropLeast, length + cropMargin * 2)), start = Math.round(from + length / 2 - size / 2);
    return [Math.max(0, Math.min(whole - size, start)), size];
  };
  const [left, cutWidth] = side(patch.x, patch.width, width), [top, cutHeight] = side(patch.y, patch.height, height);
  return { left, top, width: cutWidth, height: cutHeight };
}

const open = ({ width, height, data }) => sharp(data, { raw: { width, height, channels: 4 } }).removeAlpha();

/** Writes the whole view of a scene, so that a clean result can be seen to be of the right place. */
export async function writeScenePicture(folder, picture) {
  await mkdir(folder, { recursive: true });
  await open(picture).webp({ quality: 82 }).toFile(path.join(folder, 'scene.webp'));
  return 'scene.webp';
}

/** Writes a fault's pictures and returns their names: where it is in the view, then the same cut of both pictures. */
export async function writeFaultPictures(folder, name, { before, after, patch }, settings) {
  await mkdir(folder, { recursive: true });
  const frame = Buffer.from(`<svg width="${before.width}" height="${before.height}"><rect x="${patch.x}" y="${patch.y}" width="${patch.width}" height="${patch.height}" fill="none" stroke="#ff2fd0" stroke-width="3"/></svg>`);
  const cut = cutRound(before, patch, settings), files = { view: `${name}-view.webp`, before: `${name}-a.webp`, after: `${name}-b.webp` };
  await open(after).composite([{ input: frame }]).webp({ quality: 82 }).toFile(path.join(folder, files.view));
  await open(before).extract(cut).webp({ lossless: true }).toFile(path.join(folder, files.before));
  await open(after).extract(cut).webp({ lossless: true }).toFile(path.join(folder, files.after));
  return files;
}

const faultRow = ({ kind, scene, patch, camera, leg, frame, whole, files }) => `<article><h3>${escape(KINDS[kind])} · ${escape(scene)}</h3>
<p>${patch.pixels} pixels, changing by ${patch.strength} of 255, at ${patch.x}, ${patch.y} (${patch.width} by ${patch.height})${leg ? `; ${leg}, frame ${frame}` : ''}${whole ? '; the whole view changed' : ''}.
Camera at ${[camera.x, camera.y, camera.z].map((value) => value.toFixed(2)).join(', ')}.</p>
<div><img src="${files.view}" class="view" loading="lazy"><img src="${files.before}" loading="lazy"><img src="${files.after}" loading="lazy"></div></article>`;

/** @param {{ commit: string, adapter: string, finishedAt: string, scenes: object[] }} report */
export async function writeReport(folder, report) {
  await writeFile(path.join(folder, 'report.json'), `${JSON.stringify(report, null, 1)}\n`);
  const faults = report.scenes.flatMap((scene) => scene.faults ?? []).sort((a, b) => b.patch.pixels * b.patch.strength - a.patch.pixels * a.patch.strength);
  const count = (scene, kind) => (scene.error ? '' : scene.faults.filter((fault) => fault.kind === kind).length || '·');
  const rows = report.scenes.map((scene) => `<tr><td>${scene.picture ? `<a href="${scene.picture}">${escape(scene.id)}</a>` : escape(scene.id)}</td>${Object.keys(KINDS).map((kind) => `<td>${count(scene, kind)}</td>`).join('')}<td>${escape(scene.error ?? scene.notes?.join('; ') ?? '')}</td></tr>`);
  await writeFile(path.join(folder, 'index.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><title>Flicker check</title>
<style>body{font:15px system-ui;margin:2rem;color:#222;background:#fafafa}table{border-collapse:collapse}td,th{padding:.25rem .7rem;border-bottom:1px solid #ddd;text-align:left}
article{margin:2rem 0}img{max-height:260px;margin-right:6px;image-rendering:pixelated}img.view{image-rendering:auto}</style>
<h1>Flicker check</h1><p>Commit ${escape(report.commit)}, ${escape(report.adapter)}, ${escape(report.finishedAt)}.</p>
<table><tr><th>Scene</th>${Object.values(KINDS).map((name) => `<th>${name}</th>`).join('')}<th>Notes</th></tr>${rows.join('')}</table>
${Object.keys(KINDS).map((kind) => faults.filter((fault) => fault.kind === kind)).filter((list) => list.length).map((list) => `<h2>${KINDS[list[0].kind]}</h2>${list.map(faultRow).join('')}`).join('')}</html>\n`);
}
