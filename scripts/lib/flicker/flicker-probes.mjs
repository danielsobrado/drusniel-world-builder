/** Takes the pictures the detectors compare, from a page with `__frameClock` and `__flickerView`. */
import sharp from 'sharp';
import { isBlank } from './pixel-masks.mjs';

/** In the page: changes the camera, draws `frames` frames `milliseconds` apart, and returns the last one with where it was seen from. */
async function drawInPage({ near, slide, turn, milliseconds, frames }) {
  const view = window.__flickerView, clock = window.__frameClock, { camera } = view;
  const { width, height } = view.canvas;
  if (near) camera.near = near;
  if (slide) camera.setViewOffset(width, height, slide[0], slide[1], width, height);
  else if (camera.view) camera.clearViewOffset();
  camera.updateProjectionMatrix();
  for (let frame = 1; frame < frames; frame += 1) await clock.step(milliseconds);
  if (turn) view.turn(turn);
  const blob = await clock.step(milliseconds, () => new Promise((resolve, reject) => {
    view.canvas.toBlob((png) => (png ? resolve(png) : reject(new Error('The canvas gave no picture.'))), 'image/png');
  }));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let at = 0; at < bytes.length; at += 32768) text += String.fromCharCode(...bytes.subarray(at, at + 32768));
  const { x, y, z } = view.camera.position;
  return { png: btoa(text), camera: { x, y, z } };
}

export class FlickerProbe {
  /** @param {import('playwright').Page} page @param {object} capture `capture` of config/qa/flicker.yaml */
  constructor(page, capture) {
    this.page = page;
    this.capture = capture;
  }

  async draw(options) {
    const { png, camera } = await this.page.evaluate(drawInPage, { milliseconds: 0, frames: 1, ...options });
    const { data, info } = await sharp(Buffer.from(png, 'base64')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const picture = { width: info.width, height: info.height, data };
    // A lost GPU goes on giving empty pictures, and nothing flickers in those.
    if (isBlank(picture)) throw new Error('The view is blank: nothing drawn, or the GPU was lost');
    return { picture, camera };
  }

  async hold() {
    await this.page.waitForTimeout(this.capture.arriveMs);
    await this.page.evaluate((seconds) => { window.__flickerView.rest(seconds); window.__frameClock.hold(); }, this.capture.clockSeconds);
    await this.draw({ frames: this.capture.calmFrames });
  }

  async release() {
    await this.page.evaluate(() => { window.__flickerView.walk(0); window.__flickerView.rest(null); window.__frameClock.release(); });
  }

  async pictures(changes) {
    const taken = [];
    for (const change of changes) taken.push((await this.draw(change)).picture);
    return taken;
  }

  /**
   * Pictures from one place. `held`: untouched; `stirred`: slid by far less than a pixel; `slid`: by parts of one; and
   * `nudged`: pairs that differ in the near plane alone.
   */
  async standing() {
    const { heldFrames, nearPlanes, stirs, slides, nudgeFrames: frames } = this.capture;
    const near = await this.page.evaluate(() => window.__flickerView.camera.near);
    const held = await this.pictures(Array.from({ length: heldFrames }, () => ({})));
    const nudged = (await this.pictures(nearPlanes.map((times) => ({ near: near * times, frames })))).map((picture) => [held[0], picture]);
    const stirred = await this.pictures(stirs.map((slide) => ({ near, slide, frames })));
    const both = await this.pictures(stirs.map((slide, index) => ({ near: near * nearPlanes[index % nearPlanes.length], slide, frames })));
    both.forEach((picture, index) => nudged.push([stirred[index], picture]));
    await this.draw({ near, frames });
    const slid = await this.pictures(slides.map((slide) => ({ slide, frames })));
    // The same picture again: what changed meanwhile by itself is noise too.
    held.push((await this.draw({ frames })).picture);
    return { held, nudged, stirred, slid };
  }

  /** Walks on, then turns, and hands every frame to `see(picture, note)`. @returns {Promise<number>} metres walked */
  async moving(see) {
    const { walk, turn } = this.capture, milliseconds = 1000 / walk.framesPerSecond;
    const longest = walk.metresPerSecond / walk.framesPerSecond * 2;
    let last = null, metres = 0;
    const take = async (leg, frame, options) => {
      const { picture, camera } = await this.draw({ milliseconds, ...options });
      const moved = last ? Math.hypot(camera.x - last.x, camera.y - last.y, camera.z - last.z) : 0;
      last = camera;
      // A stair, or the world's origin moving under the player, moves the whole picture at once.
      if (moved <= longest) metres += moved;
      see(picture, { leg, frame, camera, skip: moved > longest });
    };
    await this.page.evaluate((speed) => window.__flickerView.walk(speed), walk.metresPerSecond);
    for (let frame = 0; frame < walk.frames; frame += 1) await take('walk', frame, {});
    await this.page.evaluate(() => window.__flickerView.walk(0));
    for (let frame = 0; frame < turn.frames; frame += 1) await take('turn', frame, { turn: turn.degreesPerFrame * Math.PI / 180 });
    return metres;
  }
}
