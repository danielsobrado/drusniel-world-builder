const DRAG_THRESHOLD_PX = 4;
/** Zoom per wheel unit, as an exponent. */
const WHEEL_ZOOM_RATE = 0.0015;

/**
 * Turns pointer and wheel events on the map surfaces into zooms, drags, clicks
 * and hovers. A press that never travels past the threshold is a click.
 *
 * @param {object} deps
 * @param {Element[]} deps.surfaces
 * @param {AbortSignal} deps.signal ends the listening
 * @param {() => boolean} deps.canPress whether there is a map to drag or click
 * @param {(event: WheelEvent, factor: number) => void} deps.onZoom
 * @param {(deltaX: number, deltaY: number) => void} deps.onDrag
 * @param {(event: PointerEvent) => void} deps.onClick
 * @param {(event: PointerEvent) => void} deps.onHover
 * @param {() => void} deps.onHoverEnd
 */
export class WorldMapPointer {
  constructor({ surfaces, signal, ...handlers }) {
    Object.assign(this, handlers);
    this.press = null;
    const listeners = {
      wheel: (event) => this.wheel(event),
      pointerdown: (event) => this.down(event),
      pointermove: (event) => this.move(event),
      pointerup: (event) => this.up(event),
      pointercancel: () => this.cancel(),
      pointerleave: () => {
        if (!this.press) this.onHoverEnd();
      },
    };
    for (const surface of surfaces) {
      for (const [type, listener] of Object.entries(listeners)) {
        surface.addEventListener(type, listener, { signal, passive: type !== 'wheel' });
      }
    }
  }

  wheel(event) {
    event.preventDefault();
    this.onZoom(event, Math.exp(-event.deltaY * WHEEL_ZOOM_RATE));
  }

  down(event) {
    if (!this.canPress()) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    this.press = {
      surface: event.currentTarget,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      dragged: false,
    };
  }

  move(event) {
    const { press } = this;
    if (!press) {
      this.onHover(event);
      return;
    }
    const travelled = Math.hypot(event.clientX - press.startX, event.clientY - press.startY);
    if (!press.dragged && travelled > DRAG_THRESHOLD_PX) {
      press.dragged = true;
      this.onHoverEnd();
    }
    if (press.dragged) this.onDrag(event.clientX - press.lastX, event.clientY - press.lastY);
    press.lastX = event.clientX;
    press.lastY = event.clientY;
  }

  /** Forget the press without clicking: the browser took it over, or the map went away under it. */
  cancel() {
    this.press = null;
  }

  up(event) {
    const { press } = this;
    if (!press) return;
    if (press.surface.hasPointerCapture(event.pointerId)) {
      press.surface.releasePointerCapture(event.pointerId);
    }
    this.press = null;
    if (!press.dragged) this.onClick(event);
  }
}
