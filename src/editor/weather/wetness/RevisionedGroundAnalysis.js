/** Owns a static analysis target and refreshes it only for a new ground publication. */
export class RevisionedGroundAnalysis {
  constructor(target, quad) {
    this.target = target;
    this.quad = quad;
    this.revision = null;
    this.disposed = false;
  }

  ensure(renderer, revision) {
    if (this.disposed) throw new Error('Ground analysis is disposed.');
    if (!Number.isSafeInteger(revision) || revision < 1) throw new RangeError('Invalid ground publication revision.');
    if (this.revision === revision) return false;
    const previousTarget = renderer.getRenderTarget();
    const previousMrt = renderer.getMRT?.() ?? null;
    this.revision = null;
    try {
      renderer.setMRT?.(null);
      renderer.setRenderTarget(this.target);
      this.quad.render(renderer);
    } finally {
      renderer.setRenderTarget(previousTarget);
      renderer.setMRT?.(previousMrt);
    }
    this.revision = revision;
    return true;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.revision = null;
    try { this.quad.material.dispose(); } finally { this.target.dispose(); }
  }
}
