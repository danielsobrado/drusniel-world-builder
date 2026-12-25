import { MinHeightPyramid } from '../render/visibility/TerrainHorizonOcclusion.js';
import { PerfCounters } from '../editor/performance/qa/PerfCounters.js';
import { drawnBackdropHeight } from '../editor/world/BackdropSurface.js';

/**
 * Names the backdrop mesh on screen. Only a new base terrain or a republished mesh spoils a map made
 * from it: edits of the ground change the near chunks and never move the backdrop.
 */
export function backdropRevision(view, baseTerrainRevision = 0) {
  return `${baseTerrainRevision}:${view?.mesh?.visible ? view.geometry.attributes.position.version : -1}`;
}

/**
 * Whether the eye stands above the drawn backdrop, or over its central hole. A line of sight that starts
 * above the mesh and passes below it has crossed it. One that starts below, in a ravine that the coarse
 * far triangles bridge, may have crossed nothing, so the map proves nothing for it.
 */
export function eyeClearsBackdrop(view, eye) {
  const drawn = drawnBackdropHeight(view, eye.x, eye.z, eye);
  if (drawn !== null) return eye.y > drawn;
  return Math.hypot(eye.x - view.builtOriginX, eye.z - view.builtOriginZ) <= view.radii[0];
}

/** Rasterizes the published backdrop into the horizon culler's height map, in a worker. */
export class BackdropHorizon {
  constructor() {
    this.worker = null;
    this.pending = false;
    this.failed = typeof Worker === 'undefined';
  }

  /**
   * One map at a time: a request made while one is in flight waits for it, so a revision that moves faster
   * than the worker starts cannot keep restarting it. The caller asks again until its map is current.
   * @returns {boolean} whether a map is on its way
   */
  request(view, culler, center, revision) {
    if (this.pending) return true;
    if (this.failed || !view?.mesh?.visible) return false;
    const start = performance.now();
    try {
      const { x, z } = center;
      const { spacingMeters: spacing, radiusMeters, reliefMarginMeters: margin } = culler;
      const half = Math.ceil(radiusMeters / spacing);
      const size = half * 2 + 1;
      const { builtOriginX, builtOriginZ, angularResolution: spokes, radii } = view;
      const extent = Math.hypot(x - builtOriginX, z - builtOriginZ) + Math.SQRT2 * (half + 1) * spacing;
      // Past the split a vista's rows carry extra vertices that a regular quad does not have.
      const rows = view.vista?.split ?? radii.length - 1;
      const last = radii.findIndex(r => r * Math.cos(Math.PI / spokes) >= extent);
      const end = last < 0 ? rows : Math.min(rows, Math.max(1, last));
      const vertices = (end + 1) * spokes;
      const positions = view.positions.slice(0, vertices * 3);
      const lifts = view.vista ? view.geometry.getAttribute('vistaLift').array.slice(0, vertices) : null;
      this.worker ??= new Worker(new URL('./backdropPyramid.worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => {
        this.pending = false;
        if (culler.getRevision() !== revision || !culler.enabled) return;
        const pyramid = Object.assign(Object.create(MinHeightPyramid.prototype), data.pyramid);
        culler.publish(pyramid, center, revision, eye => eyeClearsBackdrop(view, eye));
        PerfCounters.inc('hlodHorizonWorkerMs', data.ms);
      };
      this.worker.onerror = this.worker.onmessageerror = () => this.fail();
      this.worker.postMessage({ positions, lifts, spokes, x: builtOriginX, z: builtOriginZ,
        inner: radii[0], outer: radii[end], originX: x - half * spacing, originZ: z - half * spacing,
        size, spacing, margin }, lifts ? [positions.buffer, lifts.buffer] : [positions.buffer]);
      this.pending = true;
      PerfCounters.inc('hlodHorizonCpuMs', performance.now() - start);
      return true;
    } catch {
      this.fail();
      return false;
    }
  }

  fail() {
    this.dispose();
    this.failed = true;
    PerfCounters.inc('hlodHorizonWorkerErrors');
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
    this.pending = false;
  }
}
