import { frame } from '../../config/FrameArchitecture.js';

/** Local to one renderer. Material identity and version approximate pipeline reuse. */
export class DrawCostHistory {
  seen = new WeakMap();
  costs = new Map();

  classify(material, bytes) {
    const known = material && this.seen.has(material) && this.seen.get(material) === material.version;
    return (known ? 2 : 0) + Number(bytes >= frame.draw.largeBytes);
  }

  estimate(key, fallback) {
    return this.costs.get(key) ?? fallback ?? 0;
  }

  record(key, material, elapsed) {
    if (material) this.seen.set(material, material.version);
    const old = this.costs.get(key) ?? elapsed;
    this.costs.set(key, Math.max(elapsed, old * frame.draw.history + elapsed * (1 - frame.draw.history)));
  }
}
