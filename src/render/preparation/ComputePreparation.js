import { compileComputePipelines } from './AsyncComputePipelines.js';

/** Compile-only lifecycle for an owner that must retire resources after pending work. */
export class ComputePreparation {
  constructor({ renderer, nodes, retain, compile = compileComputePipelines, onError = console.warn }) {
    this.renderer = renderer;
    this.nodes = nodes;
    this.retain = retain;
    this.compile = compile;
    this.onError = onError;
    this.state = 'idle';
    this.pending = null;
    this.retire = null;
  }

  validDevice() {
    return this.renderer.backend === this.backend && this.backend?.device === this.device
      && Boolean(this.device) && !this.renderer._isDeviceLost;
  }

  ready() {
    if (this.state === 'ready' && !this.validDevice()) this.state = 'failed';
    return this.state === 'ready';
  }

  prepare() {
    if (this.pending) return this.pending;
    if (this.state !== 'idle') return Promise.resolve(this.ready());
    if (this.renderer.hasInitialized?.() === false || !this.renderer.backend?.device) return Promise.resolve(false);
    this.backend = this.renderer.backend;
    this.device = this.backend.device;
    this.state = 'compiling';
    let release;
    this.pending = Promise.resolve().then(() => {
      if (this.state === 'disposed') return false;
      if (!this.validDevice()) throw new Error('Compute device changed before preparation.');
      release = this.retain?.();
      return this.compile(this.renderer, this.nodes).then(() => true);
    }).then(compiled => {
      if (!compiled || this.state === 'disposed') return false;
      if (!this.validDevice()) throw new Error('Compute device changed during preparation.');
      this.state = 'ready';
      return true;
    }).catch(error => {
      if (this.state !== 'disposed') {
        this.state = 'failed';
        this.onError(error);
      }
      return false;
    }).finally(() => {
      this.pending = null;
      const retire = this.retire;
      this.retire = null;
      try { retire?.(); } finally { release?.(); }
    });
    return this.pending;
  }

  dispose(retire) {
    if (this.state === 'disposed') return this.pending;
    this.state = 'disposed';
    if (this.pending) this.retire = retire;
    else retire();
    return this.pending;
  }
}
