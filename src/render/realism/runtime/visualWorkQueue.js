// P11 queue order and uploads (10-performance, "Queue order"): visual requests after the
// protected classes, ordered occupied room, visible, fewer frames to visibility, smaller
// upload, slot key; worker and single-GPU-preparation admission; byte reservations that
// never stall the queue behind an oversized head item; row-chunked uploads.

const PROTECTED = ['collision', 'terrainReadiness', 'playerEntry', 'drawPreparation', 'visibleGeometry'];

/** ceil(max(0, distance - readyRadius) / max(.1, speed) · 60), capped at 3600. */
export function predictedFrames(distanceM, readyRadiusM, approachSpeedMps) {
  return Math.min(3600, Math.ceil(Math.max(0, distanceM - readyRadiusM) / Math.max(0.1, approachSpeedMps) * 60));
}

const encoder = new TextEncoder();

/** Byte-wise UTF-8 order (differs from UTF-16 code-unit order above U+FFFF). */
export function compareUtf8(a, b) {
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  for (let i = 0; i < Math.min(x.length, y.length); i += 1) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
}

export function compareVisualRequests(a, b) {
  const protectedRank = r => (PROTECTED.includes(r.kind) ? PROTECTED.indexOf(r.kind) : PROTECTED.length);
  return protectedRank(a) - protectedRank(b)
    || (b.occupiedRoom ? 1 : 0) - (a.occupiedRoom ? 1 : 0)
    || (b.visible ? 1 : 0) - (a.visible ? 1 : 0)
    || a.framesToVisible - b.framesToVisible
    || a.uploadBytes - b.uploadBytes
    || compareUtf8(a.slotKey, b.slotKey);
}

/**
 * Pick jobs to start this frame.
 * @param {object[]} pending requests with { slotKey, generation, reserveBytes, uploadBytes, needsGpu, ... }
 * @param {{ workerSlots: number, gpuPreparing: boolean, hostUploadBytes: number, profileUploadBytes: number,
 *   totalBudgetBytes: number, reservedBytes: number }} state
 */
export function admitWork(pending, state) {
  const coalesced = new Map();
  for (const request of pending) {
    const key = `${request.slotKey}#${request.generation}`;
    if (!coalesced.has(key)) coalesced.set(key, request);
  }
  const ordered = [...coalesced.values()].sort(compareVisualRequests);
  const upload = Math.min(state.hostUploadBytes, state.profileUploadBytes);
  let workers = state.workerSlots;
  let gpuFree = !state.gpuPreparing;
  let reserved = state.reservedBytes;
  const started = [];
  const rejected = [];
  for (const request of ordered) {
    if (request.reserveBytes > state.totalBudgetBytes) {
      rejected.push({ request, reason: 'larger than total budget' });
      continue;
    }
    if (reserved + request.reserveBytes > state.totalBudgetBytes) continue; // later, smaller jobs may still fit
    if (request.needsGpu ? !gpuFree : workers <= 0) continue;
    if (request.uploadBytes > upload) continue;
    reserved += request.reserveBytes;
    if (request.needsGpu) gpuFree = false;
    else workers -= 1;
    started.push(request);
  }
  return { started, rejected, reservedBytes: reserved };
}

/** Padded row stride: ceil(rowBytes/256)·256 where the binding requires it. */
export function paddedStride(rowBytes, alignment = 256) {
  return Math.ceil(rowBytes / alignment) * alignment;
}

/** Complete-row chunks within an allowance (bytes). */
export function uploadChunks(rows, rowBytes, allowanceBytes, aligned = true) {
  const stride = aligned ? paddedStride(rowBytes) : rowBytes;
  const perChunk = Math.floor(allowanceBytes / stride);
  if (perChunk < 1) return null;
  const chunks = [];
  for (let start = 0; start < rows; start += perChunk) chunks.push({ start, count: Math.min(perChunk, rows - start), stride });
  return chunks;
}
