const PATCH_PAGE_ROWS = 64;
const MAX_RETAINED_BYTES = 1024 * 1024;

/** Free pages only; simultaneous publications always own different storage. */
export class InstancePatchPagePool {
  constructor(maxBytes = MAX_RETAINED_BYTES) {
    this.maxBytes = maxBytes;
    this.retainedBytes = 0;
    this.free = new Map();
  }

  acquire(itemSize) {
    const pages = this.free.get(itemSize);
    const page = pages?.pop();
    if (page) {
      this.retainedBytes -= page.rows.byteLength + page.values.byteLength;
      if (!pages.length) this.free.delete(itemSize);
      page.count = 0;
      return page;
    }
    return { count: 0, rows: new Uint32Array(PATCH_PAGE_ROWS),
      values: new Float32Array(PATCH_PAGE_ROWS * itemSize) };
  }

  release(itemSize, page) {
    const bytes = page.rows.byteLength + page.values.byteLength;
    if (this.retainedBytes + bytes > this.maxBytes) return;
    let pages = this.free.get(itemSize);
    if (!pages) this.free.set(itemSize, pages = []);
    pages.push(page);
    this.retainedBytes += bytes;
  }
}

export const instancePatchPagePool = new InstancePatchPagePool();
