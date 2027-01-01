/** Looks at one scene, already on the page, for every kind of fault, and writes the pictures of what it finds. */
import path from 'node:path';
import { crawling, depthFights, PopWatch, standingFlicker } from './flicker-detectors.mjs';
import { FlickerProbe } from './flicker-probes.mjs';
import { mostChanged, writeFaultPictures, writeScenePicture } from './flicker-report.mjs';

const touch = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** @returns {Promise<{ faults: object[], notes: string[], metres: number, picture: string }>} */
export async function inspectScene(page, scene, { config: { capture, detect, report }, out }) {
  const probe = new FlickerProbe(page, capture), faults = [], notes = [];
  const folder = path.join(out, scene.replaceAll(/[^\w.-]/g, '_'));
  const keep = async (kind, patches, picturesOf, where) => {
    for (const [index, patch] of patches.slice(0, report.patches).entries()) {
      const files = await writeFaultPictures(folder, `${kind}-${where.frame ?? 'still'}-${index + 1}`, { ...picturesOf(patch), patch }, report);
      for (const key of Object.keys(files)) files[key] = `${path.basename(folder)}/${files[key]}`;
      faults.push({ kind, scene, patch, ...where, files });
    }
    if (patches.length > report.patches) notes.push(`${patches.length - report.patches} more of ${kind}, smaller`);
  };

  await probe.hold();
  try {
    const { camera } = await probe.draw(), { held, nudged, stirred, slid } = await probe.standing();
    const view = `${path.basename(folder)}/${await writeScenePicture(folder, held[0])}`;
    const pair = (candidates) => (patch) => ({ before: held[0], after: mostChanged(held[0], candidates, patch) });
    const restless = standingFlicker(held, detect.flicker), fights = depthFights({ held, nudged, stirred }, detect.zFighting);
    // Planes that fight also crawl under a slid picture: one fault is told once.
    const crawls = crawling({ held, slid }, detect.shimmer).filter((patch) => !fights.some((fight) => touch(patch, fight)));
    await keep('flicker', restless, pair(held), { camera });
    await keep('zFighting', fights, pair([...stirred, ...nudged.map(([, picture]) => picture)]), { camera });
    await keep('shimmer', crawls, pair(slid), { camera });

    const watch = new PopWatch(detect.popping), pops = [];
    let jumps = 0;
    const metres = await probe.moving((picture, note) => {
      if (note.skip) jumps += 1;
      const pop = watch.push(picture, note);
      if (pop) pops.push(pop);
    });
    for (const { patches, before, after, note: { camera: at, leg, frame }, whole } of pops) await keep('popping', patches.slice(0, 1), () => ({ before, after }), { camera: at, leg, frame, whole });
    const planned = capture.walk.frames / capture.walk.framesPerSecond * capture.walk.metresPerSecond;
    if (metres < planned / 2) notes.push(`walked only ${metres.toFixed(1)} of ${planned} m`);
    if (jumps) notes.push(`${jumps} frames skipped where the camera jumped`);
    return { faults, notes, metres, picture: view };
  } finally { await probe.release(); }
}
