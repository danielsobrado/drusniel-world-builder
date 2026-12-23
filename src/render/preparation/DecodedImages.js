/** Whether each partial copy of `image` would make the browser decode all of it again. */
function decodesPerCopy(image) {
  return typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement
    && typeof createImageBitmap === 'function';
}

/**
 * Image elements decoded once, off the main thread, for uploads that copy them in slices.
 * Copying 512 KB out of a 1024 px element cost 10 ms a slice, a bitmap 0.2 ms, with equal pixels.
 */
export class DecodedImages {
  constructor() { this.entries = new Map(); }

  /** Starts decoding ahead of need. */
  prefetch(image) {
    if (!decodesPerCopy(image) || this.entries.has(image)) return;
    const entry = { source: null, released: false };
    this.entries.set(image, entry);
    createImageBitmap(image, { premultiplyAlpha: 'none' }).then((bitmap) => {
      if (entry.released) bitmap.close();
      else entry.source = bitmap;
    }, () => { entry.source = image; });
  }

  /** What to copy from, or null while it decodes. An image that cannot be decoded is its own source. */
  sourceOf(image) {
    if (!decodesPerCopy(image)) return image;
    this.prefetch(image);
    return this.entries.get(image).source;
  }

  release(image) {
    const entry = this.entries.get(image);
    if (!entry) return;
    this.entries.delete(image);
    entry.released = true;
    if (entry.source !== image) entry.source?.close();
  }

  dispose() { for (const image of [...this.entries.keys()]) this.release(image); }
}
