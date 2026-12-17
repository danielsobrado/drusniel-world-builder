import { MinHeightPyramid } from '../render/visibility/TerrainHorizonOcclusion.js';
import { PerfCounters } from '../editor/performance/qa/PerfCounters.js';

export class BackdropHorizon {
  constructor() {
    this.worker = null;
    this.pending = null;
    this.failed = typeof Worker === 'undefined';
  }

  request(view, culler, center, revision) {
    if (this.failed || !view?.mesh.visible || view.vista) return false;
    const { x, z } = center;
    const key = `${revision}:${x}:${z}`;
    if (key === this.pending) return true;
    if (this.pending) this.dispose();
    const start = performance.now();
    try {
      const { spacingMeters: spacing, radiusMeters, reliefMarginMeters: margin } = culler;
      const half = Math.ceil(radiusMeters / spacing);
      const size = half * 2 + 1;
      const { builtOriginX, builtOriginZ, angularResolution: spokes, radii } = view;
      const extent = Math.hypot(x - builtOriginX, z - builtOriginZ) + Math.SQRT2 * (half + 1) * spacing;
      const last = radii.findIndex(r => r * Math.cos(Math.PI / spokes) >= extent);
      const end = last < 0 ? radii.length - 1 : Math.max(1, last);
      const positions = view.positions.slice(0, (end + 1) * spokes * 3);
      this.worker ??= new Worker(new URL('./backdropPyramid.worker.js', import.meta.url), { type: 'module' });
      this.pending = key;
      this.worker.onmessage = ({ data }) => {
        if (this.pending !== key) return;
        this.pending = null;
        if (culler.getRevision() !== revision || !culler.enabled) return;
        const pyramid = Object.assign(Object.create(MinHeightPyramid.prototype), data.pyramid);
        culler.publish(pyramid, center, revision);
        PerfCounters.inc('hlodHorizonWorkerMs', data.ms);
      };
      this.worker.onerror = this.worker.onmessageerror = () => this.fail();
      this.worker.postMessage({ positions, spokes, x: builtOriginX, z: builtOriginZ,
        inner: radii[0], outer: radii[end], originX: x - half * spacing, originZ: z - half * spacing,
        size, spacing, margin }, [positions.buffer]);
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
    this.pending = null;
  }
}
