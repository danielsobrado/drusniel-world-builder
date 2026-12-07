/**
 * Urgency of a queued draw. CRITICAL replaces something already on screen (an LOD
 * handoff, a visible terrain material), VISIBLE_SOON is ordinary streaming, and
 * SPECULATIVE is background warming that never blocks readiness.
 */
export const DRAW_PRIORITY = Object.freeze({ CRITICAL: 0, VISIBLE_SOON: 1, SPECULATIVE: 2 });
// A class outranks any distance inside the ranking window.
const CLASS_WEIGHT = 1e12;

const LOOKAHEAD_SECONDS = 0.75;
const MAX_LOOKAHEAD_METERS = 150;
const MAX_SAMPLE_GAP_MS = 500;
const PRIORITY_WINDOW = 64;
// Draws behind the camera rank as if this many times farther (squared distance).
const BEHIND_PENALTY = 16;

export class DrawPreparationPriority {
  constructor() {
    this.previous = null;
    this.predicted = null;
    this.origin = { x: 0, z: 0 };
    this.turn = 0;
    this.forward = null;
  }

  update(focus, origin, timestamp, forward = null) {
    this.forward = forward ? { x: forward.x, z: forward.z } : null;
    const previous = this.previous;
    const elapsed = previous ? timestamp - previous.timestamp : 0;
    let x = focus.x, z = focus.z;
    if (elapsed > 0 && elapsed <= MAX_SAMPLE_GAP_MS) {
      const dx = focus.x - previous.x, dz = focus.z - previous.z;
      const distance = Math.hypot(dx, dz);
      if (distance < MAX_LOOKAHEAD_METERS) {
        const factor = Math.min(LOOKAHEAD_SECONDS * 1000 / elapsed, MAX_LOOKAHEAD_METERS / Math.max(distance, 1));
        x += dx * factor; z += dz * factor;
      }
    }
    this.previous = { x: focus.x, z: focus.z, timestamp };
    this.predicted = { x, z };
    this.origin.x = origin.x; this.origin.z = origin.z;
  }

  resetVelocity() {
    this.previous = null;
    this.predicted = null;
  }

  *ordered(pending, pinned, classOf = () => DRAW_PRIORITY.VISIBLE_SOON) {
    // Finish partial uploads first and give FIFO a regular turn.
    const first = pending.values().next().value;
    if (!first || pinned(first) || ++this.turn % 4 === 0) { yield* pending; return; }
    const ranked = [];
    for (const mesh of pending) {
      if (pinned(mesh)) { yield mesh; yield* this.excluding(pending, mesh); return; }
      const elements = mesh.matrixWorld?.elements;
      const dx = elements && this.predicted ? elements[12] + this.origin.x - this.predicted.x : 0;
      const dz = elements && this.predicted ? elements[14] + this.origin.z - this.predicted.z : 0;
      const behind = this.forward && dx * this.forward.x + dz * this.forward.z < 0;
      const distance = !this.predicted ? 0 : elements ? (dx * dx + dz * dz) * (behind ? BEHIND_PENALTY : 1) : CLASS_WEIGHT - 1;
      ranked.push({ mesh, distance: classOf(mesh) * CLASS_WEIGHT + distance });
      if (ranked.length >= PRIORITY_WINDOW) break;
    }
    ranked.sort((a, b) => a.distance - b.distance);
    const visited = new Set(ranked.map(entry => entry.mesh));
    for (const { mesh } of ranked) yield mesh;
    for (const mesh of pending) if (!visited.has(mesh)) yield mesh;
  }

  *excluding(pending, excluded) { for (const mesh of pending) if (mesh !== excluded) yield mesh; }
}
