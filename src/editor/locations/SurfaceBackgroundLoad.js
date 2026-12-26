import { Quaternion, Vector3 } from 'three/webgpu';

/** Let the place just entered settle before sharing its frames. */
const START_DELAY_MS = 1000;
/** Quiet frames in a row that count as loaded: a layer may ask for more just after another ends. */
const READY_FRAMES = 30;
/** Give up after this long; the way out then loads what is left, as it always could. */
const MAX_MS = 240000;
/** Rest after a slice, as a share of what it cost: a long one is not followed at once by another. */
const REST = 4;
const LONG_SLICE_MS = 6;
const EYE_HEIGHT = 1.7;

/**
 * Loads the surface round the way out while the player is still inside.
 *
 * The world stands still behind a location. That is right when the player walked in,
 * for the world is loaded; a session resumed inside has none, and the way out used to
 * wait for all of it. Each frame here runs one budgeted slice of the world's own
 * loading as seen from the saved anchor, and draws nothing: the camera and the
 * renderer's tone mapping are lent to the slice and handed back before the location
 * is drawn.
 */
export class SurfaceBackgroundLoad {
  /**
   * @param {object} deps
   * @param {(slice: { timestamp: number, camera: object, canonical: { x: number, z: number } }) => void} deps.step
   * @param {() => boolean} deps.isReady the surface round the anchor is loaded
   * @param {object} deps.floatingOrigin
   * @param {(x: number, z: number) => number} deps.groundHeight render space
   * @param {object} deps.renderer
   */
  constructor(deps) {
    Object.assign(this, { clock: () => performance.now() }, deps);
    this.position = new Vector3();
    this.quaternion = new Quaternion();
    this.stop();
  }

  get active() {
    return this.anchor !== null;
  }

  begin(anchor, now = performance.now()) {
    if (!Number.isFinite(anchor?.x) || !Number.isFinite(anchor?.z)) return;
    this.anchor = anchor;
    this.startAt = now + START_DELAY_MS;
    this.endAt = this.startAt + MAX_MS;
    this.readyFrames = 0;
    this.restUntil = 0;
  }

  stop() {
    this.anchor = null;
    this.readyFrames = 0;
  }

  /** @param {{ toneMapping: number, exposure: number } | null} surfaceTone the world's own, while a location holds the renderer */
  update(timestamp, camera, surfaceTone, now = performance.now()) {
    if (!this.active || now < this.startAt || now < this.restUntil) return;
    if (now > this.endAt) { this.stop(); return; }
    this.readyFrames = this.isReady() ? this.readyFrames + 1 : 0;
    if (this.readyFrames >= READY_FRAMES) { this.stop(); return; }
    const { renderer, anchor } = this, tone = { mapping: renderer.toneMapping, exposure: renderer.toneMappingExposure };
    this.position.copy(camera.position);
    this.quaternion.copy(camera.quaternion);
    const started = this.clock();
    try {
      if (surfaceTone) { renderer.toneMapping = surfaceTone.toneMapping; renderer.toneMappingExposure = surfaceTone.exposure; }
      const render = this.floatingOrigin.toRender(anchor.x, anchor.z);
      camera.position.set(render.x, this.groundHeight(render.x, render.z) + EYE_HEIGHT, render.z);
      camera.rotation.set(anchor.pitch ?? 0, anchor.yaw ?? 0, 0, 'YXZ');
      camera.updateMatrixWorld(true);
      this.step({ timestamp, camera, canonical: anchor });
    } catch (error) {
      console.warn('Loading the surface in the background stopped; the way out will load the rest.', error);
      this.stop();
    } finally {
      camera.position.copy(this.position);
      camera.quaternion.copy(this.quaternion);
      camera.updateMatrixWorld(true);
      renderer.toneMapping = tone.mapping;
      renderer.toneMappingExposure = tone.exposure;
      const ended = this.clock(), cost = ended - started;
      if (cost > LONG_SLICE_MS) this.restUntil = ended + cost * REST;
    }
  }
}
