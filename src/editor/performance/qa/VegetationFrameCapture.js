import { encodeVisualBytes } from './ExactVisualCache.js';

export class VegetationFrameCapture {
  constructor() { this.pending = null; }

  arm({ serial, frames, timeoutMs, read }) {
    if (this.pending) throw new Error('A vegetation frame capture is already pending.');
    if (!Number.isSafeInteger(serial) || !Number.isInteger(frames) || frames < 1 || frames > 120 ||
        !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 120000) {
      throw new Error('Invalid vegetation capture frame budget.');
    }
    const start = performance.now();
    return new Promise((resolve, reject) => {
      const request = { target: serial + frames, read, resolve, reject, start, frames, started: false };
      request.timer = setTimeout(() => this.finish(request, new Error('Vegetation frame capture timed out.')), timeoutMs);
      this.pending = request;
    });
  }

  finish(request, error, result) {
    if (this.pending !== request) return;
    clearTimeout(request.timer);
    this.pending = null;
    if (error) request.reject(error);
    else request.resolve(result);
  }

  cancel(reason = 'Vegetation frame capture cancelled.') {
    if (this.pending) this.finish(this.pending, new Error(reason));
  }

  afterFrame(serial, timestamp) {
    const request = this.pending;
    if (!request || request.started || serial < request.target) return;
    if (serial !== request.target) {
      this.finish(request, new Error('Requested vegetation frame was missed.'));
      return;
    }
    request.started = true;
    try {
      const { canvas, queue, state } = request.read();
      if (!canvas?.width || !canvas.height || !queue?.onSubmittedWorkDone) {
        throw new Error('Active renderer or GPU queue unavailable.');
      }
      const width = canvas.width, height = canvas.height;
      // Call toBlob during the render task, before the canvas is presented again.
      const snapshot = new Promise((resolve, reject) => {
        canvas.toBlob(blob => blob && blob.type === 'image/png' && blob.size > 0
          ? resolve(blob) : reject(new Error('Renderer frame PNG unavailable.')), 'image/png');
      });
      Promise.all([snapshot, queue.onSubmittedWorkDone()]).then(async ([blob]) => {
        if (this.pending !== request) return;
        const png = encodeVisualBytes(new Uint8Array(await blob.arrayBuffer()));
        this.finish(request, null, { png, state, serial, timestamp, width, height,
          frames: request.frames, wallMs: performance.now() - request.start });
      }).catch(error => this.finish(request, error));
    } catch (error) { this.finish(request, error); }
  }
}
