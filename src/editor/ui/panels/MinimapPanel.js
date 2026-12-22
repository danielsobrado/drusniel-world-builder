import { MINIMAP_SIZE } from '../../constants.js';
import { selectMinimapBurgs } from '../../map/minimapBurgs.js';
import { createMinimapBurgElements } from '../../map/minimapBurgMarkers.js';
import { MinimapRaster, WAIT_FOR_MINIMAP } from '../../map/MinimapRaster.js';
import { elementByRole } from './panelElements.js';

// About a quarter degree — below this a re-styled transform is wasted work.
const HEADING_EPSILON = 0.004;
/** How far the view may drift, as a share of the window, before the map follows. */
const FOLLOW_DISTANCE = 0.2;

export function minimapCellsFor(config) {
  return config.world?.minimapCells ?? MINIMAP_SIZE;
}

/**
 * The local overview map: which window of cells it shows, the bitmap being
 * built for it, and its heading.
 *
 * A request replaces the one before it, but the bitmap on screen keeps its own
 * window until its replacement publishes, so markers and clicks always match
 * what is drawn.
 */
export class MinimapPanel {
  constructor({ root, cells, tileMap, heightField, objectMap, getObjectByKey }) {
    this.canvas = elementByRole(root, 'minimap');
    this.frame = root.querySelector('.minimap-frame');
    this.burgs = elementByRole(root, 'minimap-burgs');
    this.cells = cells;
    this.tileMap = tileMap;
    this.createRaster = () => new MinimapRaster({
      tileMap,
      heightField,
      objectMap,
      objectByKey: getObjectByKey(),
    });
    this.controller = null;
    this.raster = null;
    this.center = { x: 0, z: 0 };
    this.heading = 0;
    /** Scheduler that advances the bitmap; without one it takes animation frames. */
    this.budget = null;
    /** The window still waiting to be drawn, or null when the map is current. */
    this.request = null;
    this.requestKey = null;
    this.job = null;
    this.publishedWindow = null;
    this.frameQueued = false;
    this.disposed = false;
  }

  bind(controller) {
    this.controller = controller;
    this.canvas.addEventListener('click', (event) => this.onClick(event));
    controller.subscribeMap(({ final }) => {
      if (final) this.redraw();
    });
    this.update();
  }

  onClick(event) {
    const bounds = this.canvas.getBoundingClientRect();
    const normalizedX = (event.clientX - bounds.left) / bounds.width - 0.5;
    const normalizedZ = (event.clientY - bounds.top) / bounds.height - 0.5;
    const { center, cells } = this.getWindow();
    this.controller.focusCell(
      Math.floor(center.x + normalizedX * cells),
      Math.floor(center.z - normalizedZ * cells),
    );
    this.center = this.controller.getFocusCell?.() ?? this.center;
    this.redraw();
  }

  /** The window on screen, or the one asked for while nothing is drawn yet. */
  getWindow() {
    return this.publishedWindow ?? { center: this.center, cells: this.cells };
  }

  /** Centre on `cell`; without one, only check whether the world has changed. */
  recenter(cell) {
    this.center = cell ?? this.center;
    this.update();
  }

  /** Recentre once the view has drifted a good part of the window away. */
  follow(cell) {
    if (!cell) return;
    const limit = this.cells * FOLLOW_DISTANCE;
    if (Math.abs(cell.x - this.center.x) <= limit && Math.abs(cell.z - this.center.z) <= limit) return;
    this.center = cell;
    this.redraw();
  }

  /**
   * Points the minimap at the camera's heading. The canvas is always drawn
   * north-up; turning it is a CSS rotation of that same bitmap, so this can run
   * every frame. A square covers its own inscribed circle at any angle, so the
   * round player-mode frame never shows a gap.
   *
   * Three's `YXZ` camera yaw sends the view direction to `(-sin yaw, -cos yaw)`
   * in world XZ, which is `yaw` counter-clockwise from canvas up — so rotating
   * the bitmap clockwise by the same yaw puts the player's front at the top.
   */
  setHeading(heading) {
    if (!Number.isFinite(heading)) return;
    if (Math.abs(heading - this.heading) < HEADING_EPSILON) return;
    this.heading = heading;
    // Set on the frame, not the canvas: the burg markers ride the same rotation
    // and counter-rotate their labels from this one inherited value.
    this.frame.style.setProperty('--minimap-heading', `${heading}rad`);
  }

  /** Draw again even if the window and the world revision are unchanged. */
  redraw() {
    this.requestKey = null;
    this.update();
  }

  /** Request a bitmap unless the current request already covers this window. */
  update() {
    if (this.disposed) return;
    this.raster ??= this.createRaster();
    const { x, z } = this.center;
    const revision = this.raster.revision();
    const key = `${x}:${z}:${this.cells}:${revision}`;
    if (key === this.requestKey) return;
    this.requestKey = key;
    this.request = { center: { ...this.center }, cells: this.cells };
    this.schedule();
  }

  schedule() {
    if (this.budget || this.frameQueued || this.disposed) return;
    this.frameQueued = true;
    requestAnimationFrame(() => {
      this.frameQueued = false;
      if (!this.budget) this.advance();
    });
  }

  /** Carry the requested bitmap forward, as far as `budget` allows. */
  advance(budget = null) {
    if (this.disposed || !this.request) return;
    const context = this.canvas.getContext('2d', { alpha: false });
    this.prepareJob(context, budget);
    const runner = budget?.runner ?? ((run) => run());
    runner(() => this.stepJob(context, budget));
    if (this.request) this.schedule();
  }

  /** Keep the running job unless the world changed under it. */
  prepareJob(context, budget) {
    const revision = this.raster.revision();
    if (this.job && this.job.revision !== revision) {
      this.job.steps.return();
      this.job = null;
    }
    const { request } = this;
    this.job ??= {
      request,
      revision,
      steps: this.raster.build(request.center, request.cells, context, budget?.shouldYield),
    };
  }

  stepJob(context, budget) {
    while (!budget?.shouldYield()) {
      const step = this.job.steps.next();
      if (step.done) {
        this.publish(step.value, context);
        return;
      }
      if (!budget || step.value === WAIT_FOR_MINIMAP) return;
    }
  }

  publish(result, context) {
    this.raster.publish(result, context);
    this.publishedWindow = { center: result.center, cells: result.cells };
    this.renderBurgs();
    if (this.request === this.job.request) this.request = null;
    this.job = null;
  }

  /**
   * Names the Azgaar settlements around the view. Markers are DOM, not canvas
   * pixels, so the labels can counter-rotate and stay upright while the map
   * turns; worlds without an Azgaar campaign simply get none.
   */
  renderBurgs() {
    const markers = selectMinimapBurgs({
      campaign: this.controller?.campaign ?? null,
      ...this.getWindow(),
    });
    this.burgs.replaceChildren(...createMinimapBurgElements(markers, this.tileMap?.tileSize ?? 1));
  }

  dispose() {
    this.disposed = true;
    this.job?.steps.return();
    this.raster?.dispose();
  }
}
