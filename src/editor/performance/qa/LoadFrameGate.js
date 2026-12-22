/** While nobody watches a load, one frame in this many is drawn. */
const DRAWN_EVERY = 4;

/**
 * Decides which frames of a QA load are drawn. Drawing the dense forest takes about 9 ms of CPU
 * and 27 ms of GPU a frame (2026-12-22), which during a load only competes with it. Some are still
 * drawn, so work that needs a finished frame keeps moving; every frame is drawn once the load is ready,
 * and always in play.
 */
export class LoadFrameGate {
  constructor({ drawnEvery = DRAWN_EVERY } = {}) {
    this.drawnEvery = drawnEvery;
    this.skipped = 0;
  }

  /** @param {boolean} unattended a QA run is waiting for the world and looks at nothing yet */
  draws(unattended) {
    if (unattended && this.skipped + 1 < this.drawnEvery) {
      this.skipped += 1;
      return false;
    }
    this.skipped = 0;
    return true;
  }
}

/** `?qaLoadRender=1` draws every frame of a load, the control arm for this gate. */
export function createLoadFrameGate(search = '') {
  return new LoadFrameGate(new URLSearchParams(search).get('qaLoadRender') === '1' ? { drawnEvery: 1 } : {});
}
