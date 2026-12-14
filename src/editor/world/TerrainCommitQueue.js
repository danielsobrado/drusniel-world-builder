import { WorkPriorityHeap } from '../performance/WorkPriorityHeap.js';

/**
 * Frame-budgeted terrain page commits.
 * Worker results only enqueue; memcpy + needsUpdate runs here (no getTile / mask gen).
 */

export const TERRAIN_MAX_COMMITS_PER_FRAME = 1;
export const TERRAIN_MAX_COMMITS_PER_FRAME_IDLE = 4;
export const TERRAIN_COMMIT_BUDGET_MS = 2;
export const TERRAIN_MOVING_SPEED_EPSILON = 0.5;

function assertMaxCommits(value, { allowInfinity = false } = {}) {
  if (allowInfinity && value === Number.POSITIVE_INFINITY) return;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error('Terrain commit limit must be a non-negative safe integer.');
  }
}

function assertBudgetMs(value, { allowInfinity = false } = {}) {
  if (allowInfinity && value === Number.POSITIVE_INFINITY) return;
  if (!Number.isFinite(value) || value < 0) {
    throw new Error('Terrain commit budget must be a non-negative finite number.');
  }
}

/** Logical upload bytes of the actual slot textures, including the mask halo. */
export function terrainPageUploadBytes(slot, page) {
  if (!page) return 0;
  return (slot?.texturePixels?.byteLength ?? page.tilePixels?.byteLength ?? 0)
    + (slot?.surfaceMaskTexturePixels?.byteLength ?? page.surfaceMaskTexturePixels?.byteLength
      ?? page.surfaceMaskPixels?.byteLength ?? 0)
    + (slot?.heightPixels?.byteLength ?? page.heights?.byteLength ?? 0);
}

function terrainJobUploadBytes(job) {
  return terrainPageUploadBytes(job?.slot, job?.page);
}

export function createTerrainCommitJob({
  slot,
  page,
  token,
  priority = 0,
  enqueuedAt = performance.now(),
}) {
  return { slot, page, token, priority, enqueuedAt };
}

export function commitPriority({
  descriptor,
  focusChunk,
  velocity = { x: 0, z: 0 },
}) {
  const dx = descriptor.chunkX - focusChunk.chunkX;
  const dz = descriptor.chunkZ - focusChunk.chunkZ;
  const distance = Math.max(Math.abs(dx), Math.abs(dz));
  const speed = Math.hypot(velocity.x, velocity.z);
  let aheadPenalty = 0;
  if (speed > 1e-6 && distance > 0) {
    const dirX = velocity.x / speed;
    const dirZ = -velocity.z / speed;
    const len = Math.hypot(dx, dz) || 1;
    const facing = (dx / len) * dirX + (dz / len) * dirZ;
    aheadPenalty = facing > 0.15 ? -1 : facing < -0.15 ? 1 : 0;
  }
  return distance * 10 + aheadPenalty;
}

export class TerrainCommitQueue {
  constructor({
    maxCommitsPerFrame = TERRAIN_MAX_COMMITS_PER_FRAME,
    commitBudgetMs = TERRAIN_COMMIT_BUDGET_MS,
    now = () => performance.now(),
  } = {}) {
    assertMaxCommits(maxCommitsPerFrame);
    assertBudgetMs(commitBudgetMs);
    if (typeof now !== 'function') throw new Error('Terrain commit clock must be a function.');
    this.maxCommitsPerFrame = maxCommitsPerFrame;
    this.commitBudgetMs = commitBudgetMs;
    this.now = now;
    this.heap = new WorkPriorityHeap();
    this.queue = this.heap.items;
    this.entriesBySlot = new Map();
    this.nextSequence = 0;
  }

  get size() {
    return this.queue.length;
  }

  clear() {
    this.heap.clear();
    this.entriesBySlot.clear();
    this.nextSequence = 0;
  }

  /** Age of the longest-waiting queued page; 0 when nothing waits. */
  oldestQueuedAgeMs() {
    const now = this.now();
    let oldest = 0;
    for (const job of this.queue) oldest = Math.max(oldest, now - job.enqueuedAt);
    return oldest;
  }

  enqueue(job) {
    const slotIndex = job.slot.slotIndex;
    const priority = Number.isFinite(job.priority) ? job.priority : Number.POSITIVE_INFINITY;
    const uploadBytes = terrainJobUploadBytes(job);
    const existing = this.entriesBySlot.get(slotIndex);
    if (existing) {
      Object.assign(existing, job);
      existing.uploadBytes = uploadBytes;
      existing.queuePriority = priority;
      existing.queueSequence = this.nextSequence++;
      this.heap.changed(existing);
      return;
    }
    const queued = { ...job, uploadBytes, queuePriority: priority, queueSequence: this.nextSequence++ };
    this.heap.push(queued);
    this.entriesBySlot.set(slotIndex, queued);
  }

  peekUploadBytes(isCurrent = null) {
    while (this.queue.length > 0) {
      const job = this.heap.peek();
      if (isCurrent && !isCurrent(job)) {
        this.heap.pop();
        this.entriesBySlot.delete(job.slot.slotIndex);
        continue;
      }
      return job.uploadBytes ?? terrainJobUploadBytes(job);
    }
    return 0;
  }

  /** Re-score queued jobs when focus chunk or movement heading changes. */
  reprioritize(scoreJob) {
    if (typeof scoreJob !== 'function' || this.queue.length === 0) return 0;
    let updated = 0;
    let lastChanged = null;
    try {
      for (const entry of this.entriesBySlot.values()) {
        const next = scoreJob(entry);
        const priority = Number.isFinite(next) ? next : Number.POSITIVE_INFINITY;
        if (priority === entry.queuePriority) continue;
        entry.priority = priority;
        entry.queuePriority = priority;
        lastChanged = entry;
        updated += 1;
      }
    } finally {
      if (updated === 1) this.heap.changed(lastChanged);
      else if (updated > 1) this.heap.rebuild();
    }
    return updated;
  }

  flush(commit, isCurrent = null, {
    maxCommits = this.maxCommitsPerFrame,
    budgetMs = this.commitBudgetMs,
    maxUploadBytes = Number.POSITIVE_INFINITY,
    canPublishUpload = null,
    shouldYield = null,
  } = {}) {
    assertMaxCommits(maxCommits, { allowInfinity: true });
    assertBudgetMs(budgetMs, { allowInfinity: true });
    const startedAt = this.now();
    assertBudgetMs(maxUploadBytes, { allowInfinity: true });
    let committed = 0;
    let uploadBytes = 0;
    let attempts = 0;
    // Per flush, never cumulative: a lifetime max kept reporting the world-load backlog.
    let maxQueuedAgeMs = 0;
    const maxAttempts = maxCommits === Infinity ? Infinity : 64;
    while (
      this.queue.length > 0
      && committed < maxCommits
      && attempts < maxAttempts
      && this.now() - startedAt < budgetMs
      && (!shouldYield || committed === 0 || !shouldYield())
    ) {
      attempts++;
      const job = this.heap.peek();
      if (isCurrent && !isCurrent(job)) {
        this.heap.pop();
        this.entriesBySlot.delete(job.slot.slotIndex);
        continue;
      }
      const bytes = job.uploadBytes ?? terrainJobUploadBytes(job);
      // Allow one indivisible oversized page so the queue cannot deadlock.
      if (canPublishUpload && !canPublishUpload(bytes)) break;
      if (bytes > 0 && maxUploadBytes === 0) break;
      if (committed > 0 && uploadBytes + bytes > maxUploadBytes) break;
      this.heap.pop();
      this.entriesBySlot.delete(job.slot.slotIndex);
      uploadBytes += bytes;
      maxQueuedAgeMs = Math.max(maxQueuedAgeMs, this.now() - job.enqueuedAt);
      commit(job);
      committed += 1;
    }
    return { committed, remaining: this.queue.length, maxQueuedAgeMs, uploadBytes };
  }

  drain(commit, isCurrent = null) {
    return this.flush(commit, isCurrent, {
      maxCommits: Number.POSITIVE_INFINITY,
      budgetMs: Number.POSITIVE_INFINITY,
    });
  }
}
