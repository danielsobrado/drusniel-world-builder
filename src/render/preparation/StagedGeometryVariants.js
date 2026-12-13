/** Tracks alternate geometry independently of ordinary material readiness. */
export class StagedGeometryVariants {
  constructor() {
    this.pending = new Map();
    this.results = new WeakMap();
  }

  status(mesh, material, geometry) {
    const job = this.pending.get(mesh);
    if (job?.material === material && job.geometry === geometry) return 'pending';
    return this.results.get(mesh)?.get(material)?.get(geometry) ?? 'idle';
  }

  request(mesh, material, geometry) {
    this.pending.set(mesh, { material, geometry });
  }

  withGeometry(mesh, operation) {
    const job = this.pending.get(mesh);
    if (!job) return operation();
    const previous = mesh.geometry;
    mesh.geometry = job.geometry;
    try { return operation(); }
    finally { mesh.geometry = previous; }
  }

  finish(mesh, success) {
    const job = this.pending.get(mesh);
    if (!job) return;
    let materials = this.results.get(mesh);
    if (!materials) this.results.set(mesh, materials = new WeakMap());
    let geometries = materials.get(job.material);
    if (!geometries) materials.set(job.material, geometries = new WeakMap());
    geometries.set(job.geometry, success ? 'ready' : 'failed');
    this.pending.delete(mesh);
  }

  cancel(mesh) { this.pending.delete(mesh); }

  clear() {
    this.pending.clear();
    this.results = new WeakMap();
  }
}
