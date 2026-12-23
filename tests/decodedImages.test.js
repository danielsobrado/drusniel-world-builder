import test from 'node:test';
import assert from 'node:assert/strict';
import { DecodedImages } from '../src/render/preparation/DecodedImages.js';

class FakeImage {}

function withBrowser(t, decode) {
  const before = { HTMLImageElement: globalThis.HTMLImageElement, createImageBitmap: globalThis.createImageBitmap };
  Object.assign(globalThis, { HTMLImageElement: FakeImage, createImageBitmap: decode });
  t.after(() => Object.assign(globalThis, before));
}

test('an image element is decoded once and copied from its bitmap', async (t) => {
  let decodes = 0, closed = 0;
  withBrowser(t, async () => { decodes += 1; return { close: () => { closed += 1; } }; });
  const images = new DecodedImages(), image = new FakeImage();
  assert.equal(images.sourceOf(image), null, 'nothing to copy while it decodes');
  await Promise.resolve();
  const bitmap = images.sourceOf(image);
  assert.ok(bitmap && bitmap !== image);
  assert.equal(images.sourceOf(image), bitmap);
  assert.equal(decodes, 1);
  images.release(image);
  assert.equal(closed, 1);
});

test('a bitmap that arrives after its upload was cancelled is closed', async (t) => {
  let closed = 0;
  withBrowser(t, async () => ({ close: () => { closed += 1; } }));
  const images = new DecodedImages(), image = new FakeImage();
  images.prefetch(image);
  images.release(image);
  await Promise.resolve();
  assert.equal(closed, 1);
  assert.equal(images.entries.size, 0);
});

test('an image that cannot be decoded, or is none, is copied as it is', async (t) => {
  withBrowser(t, async () => { throw new Error('no'); });
  const images = new DecodedImages(), image = new FakeImage(), canvas = {};
  images.prefetch(image);
  await new Promise((resolve) => { setImmediate(resolve); });
  assert.equal(images.sourceOf(image), image);
  assert.equal(images.sourceOf(canvas), canvas);
  images.dispose();
});
