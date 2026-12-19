import { PerfCounters } from '../editor/performance/qa/PerfCounters.js';
import { classifyFadeRow, FADE_ROW } from './lodFadeRows.js';

export const LOD_DIRECT_SUBMISSION_COUNTERS = Object.freeze([
  'lodDirectDraws', 'lodDirectDrawsWithFade', 'lodDirectInstances', 'lodDirectFadingInstances',
  'lodDirectZeroFadeInstances', 'lodDirectTriangles', 'lodDirectFadingTriangles', 'lodIndirectDrawsUnmeasured',
  // What would not be submitted if every transition finished at once: rows fading out, rows at zero
  // fade, and whole draws holding nothing else. Pinned bytes count each object once a frame.
  'lodDirectZeroFadeTriangles', 'lodTransitionOutgoingInstances', 'lodTransitionOutgoingTriangles',
  'lodTransitionExtraDraws', 'lodTransitionExtraTriangles', 'lodTransitionPinnedBytes',
]);

const byteSize = attribute => attribute?.array?.byteLength ?? 0;

/** Bytes one instance row occupies across the geometry's instanced attributes. */
export function instanceRowBytes(geometry) {
  let bytes = 0;
  for (const attribute of Object.values(geometry?.attributes ?? {})) {
    if (!attribute?.isInstancedBufferAttribute || !attribute.array) continue;
    bytes += attribute.itemSize * attribute.array.BYTES_PER_ELEMENT;
  }
  return bytes;
}

/** Bytes of the shared (non-instanced) vertex data and index a draw keeps bound. */
export function sharedGeometryBytes(geometry) {
  let bytes = byteSize(geometry?.index);
  for (const attribute of Object.values(geometry?.attributes ?? {})) {
    if (!attribute?.isInstancedBufferAttribute) bytes += byteSize(attribute);
  }
  return bytes;
}

/** Diagnostic-only logical geometry submissions, not rasterized pixels or GPU time. */
export class LodDirectSubmissionDiagnostics {
  /** @param {() => number|null} [frameId] the renderer frame, so pinned bytes count an object once a frame */
  constructor(frameId = () => null) {
    this.frameId = frameId;
    this.pinnedFrame = new WeakMap();
  }

  observe(renderObject) {
    const { object, geometry, group, material } = renderObject;
    const dither = geometry?.getAttribute?.('instanceDither');
    if (!dither || !object?.isInstancedMesh || !(object.count > 0)) return;
    if (geometry.indirect || renderObject.getIndirect?.() || object.isBatchedMesh) {
      PerfCounters.inc('lodIndirectDrawsUnmeasured');
      return;
    }
    if (material?.wireframe || object.isLine || object.isPoints) return;
    const count = object.count;
    if (!Number.isSafeInteger(count) || count > dither.count || !dither.array || dither.itemSize < 1) return;
    const available = geometry.index?.count ?? geometry.getAttribute('position')?.count ?? 0;
    const range = geometry.drawRange ?? { start: 0, count: Infinity };
    const start = Math.max(0, range.start, group?.start ?? 0);
    const end = Math.min(available, range.start + range.count, group ? group.start + group.count : Infinity);
    const triangles = Math.floor(Math.max(0, end - start) / 3);
    if (!triangles) return;
    // Sliced publication can change CPU rows without incrementing the attribute version.
    let fading = 0, zero = 0, outgoing = 0;
    for (let i = 0; i < count; i++) {
      const kind = classifyFadeRow(dither.array[i * dither.itemSize]);
      if (kind === FADE_ROW.zero) zero++;
      else if (kind !== FADE_ROW.full) {
        fading++;
        if (kind === FADE_ROW.outgoing) outgoing++;
      }
    }
    PerfCounters.inc('lodDirectDraws');
    PerfCounters.inc('lodDirectInstances', count);
    PerfCounters.inc('lodDirectTriangles', triangles * count);
    if (fading || zero) PerfCounters.inc('lodDirectDrawsWithFade');
    if (fading) {
      PerfCounters.inc('lodDirectFadingInstances', fading);
      PerfCounters.inc('lodDirectFadingTriangles', triangles * fading);
    }
    if (zero) {
      PerfCounters.inc('lodDirectZeroFadeInstances', zero);
      PerfCounters.inc('lodDirectZeroFadeTriangles', triangles * zero);
    }
    if (outgoing) {
      PerfCounters.inc('lodTransitionOutgoingInstances', outgoing);
      PerfCounters.inc('lodTransitionOutgoingTriangles', triangles * outgoing);
    }
    const extraRows = outgoing + zero;
    if (!extraRows) return;
    const transitionOnly = extraRows === count;
    if (transitionOnly) PerfCounters.inc('lodTransitionExtraDraws');
    PerfCounters.inc('lodTransitionExtraTriangles', triangles * extraRows);
    const frame = this.frameId();
    if (frame !== null && this.pinnedFrame.get(object) === frame) return;
    if (frame !== null) this.pinnedFrame.set(object, frame);
    PerfCounters.inc('lodTransitionPinnedBytes', extraRows * instanceRowBytes(geometry)
      + (transitionOnly ? sharedGeometryBytes(geometry) : 0));
  }
}
