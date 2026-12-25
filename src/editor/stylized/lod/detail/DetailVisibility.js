import { Sphere } from 'three/webgpu';
import { TurnEnvelopeFrustum } from '../../../../render/visibility/TurnEnvelopeFrustum.js';
import { PerfCounters } from '../../../performance/qa/PerfCounters.js';
import { geometryTriangles } from '../../../performance/RegionalRenderCost.js';
import { completeIterator, ITERATOR_PENDING } from '../../ResumableIterator.js';
import { writeInstances } from '../StylizedLodRuntime.js';
import { AuxiliaryDetailMeshes } from './AuxiliaryDetailMeshes.js';
import { DetailCameraPose } from './DetailCameraPose.js';
import { DetailPreparationLeases } from './DetailPreparationLeases.js';

/** Added to every plant's bounds: wind, placement padding and the camera's movement between selections. */
const PADDING_METERS = 2.75;
/** Select again after this much movement, and at once past the second: the padding still hides it. */
const RESELECT_METERS = 1.5, COVERED_METERS = 2.25;
/** The same as shares of the turn margin around the view. */
const RESELECT_TURN = 0.3, COVERED_TURN = 0.8;
const DEFAULT_TURN_MARGIN_DEGREES = 12;
const ROWS_PER_STEP = 64;

/**
 * Draws only the plants in and just around the player's view.
 *
 * Resident rows stay on the CPU (`ScatterInstanceRows`); the view's meshes hold the current
 * selection. The last complete selection keeps drawing while the next is made, also through a
 * rebuild, and a view that has turned out of it gets the next one before the frame is drawn.
 */
export class DetailVisibility {
  constructor(view) {
    this.view = view;
    this.instances = null;
    this.camera = null;
    /** The resident rows the drawn selection was made from, and the pose it was made for. */
    this.publishedRows = null;
    this.selectionPose = null;
    this.job = null;
    this.pose = new DetailCameraPose();
    this.turnEnvelope = new TurnEnvelopeFrustum();
    this.spheres = new WeakMap();
    this.localSphere = new Sphere();
    this.auxiliary = new AuxiliaryDetailMeshes(view);
    this.leases = new DetailPreparationLeases();
  }

  get marginDegrees() {
    return this.view.config?.enhancements?.detailTurnMarginDegrees ?? DEFAULT_TURN_MARGIN_DEGREES;
  }

  counter(name) { return `${this.view.layerName}Visibility${name}`; }

  /** Take over new resident rows, by prototype. The old selection draws until theirs is published. */
  adopt(instances) {
    this.cancelJob();
    this.instances = instances;
    this.leases.hold(this.view.meshes, instances);
    PerfCounters.set(this.counter('Eligible'), instances.reduce((sum, rows) => sum + rows.length, 0));
  }

  /** Drive the selection of the adopted rows to publication, as part of the view's rebuild. */
  *settle() {
    while (this.instances && this.publishedRows !== this.instances) {
      yield this.step() === ITERATOR_PENDING ? ITERATOR_PENDING : undefined;
    }
  }

  /**
   * @param {(work: () => void) => void} runDeferred runs work only if the frame can spare it
   */
  update(camera, shouldYield = () => false, runDeferred = work => work()) {
    if (!this.instances || !camera) return;
    this.camera = camera;
    this.leases.poll();
    camera.updateMatrixWorld();
    this.pose.read(camera, this.view.terrainView.floatingOrigin.getState());
    if (this.selectionPose && !this.covers(this.selectionPose)) {
      if (this.job && !this.covers(this.job.pose)) this.cancelJob();
      PerfCounters.inc(this.counter('Urgent'));
      this.advance(() => false);
      return;
    }
    const current = this.publishedRows === this.instances && this.selectionPose
      && this.pose.within(this.selectionPose, RESELECT_METERS, this.marginDegrees * RESELECT_TURN);
    if (this.job || !current) runDeferred(() => this.advance(shouldYield));
    else {
      const sync = this.auxiliary.pending(this.instances);
      if (sync) runDeferred(() => { while (!shouldYield() && !sync.next().done); });
    }
  }

  covers(pose) { return this.pose.within(pose, COVERED_METERS, this.marginDegrees * COVERED_TURN); }

  /** A running job is finished even if the camera has moved on, or a steady turn would starve it. */
  advance(shouldYield) {
    do {
      if (shouldYield()) return;
      if (this.step() === ITERATOR_PENDING) return;
    } while (this.job);
  }

  step() {
    this.job ??= this.createJob();
    const { job } = this, started = performance.now();
    const next = job.steps.next();
    PerfCounters.inc(this.counter('CpuMs'), performance.now() - started);
    if (next.done && this.job === job) this.job = null;
    return next.value;
  }

  createJob() {
    const { camera } = this;
    const origin = { ...this.view.terrainView.floatingOrigin.getState() };
    // Without a camera yet, everything resident is drawn, as a view without culling would.
    const pose = camera ? this.pose.read(camera, origin).clone() : null;
    const frustum = camera ? this.turnEnvelope.update(camera, this.marginDegrees) : null;
    return { pose, steps: this.select(this.instances, pose, frustum, origin) };
  }

  *select(instances, pose, frustum, origin) {
    const selected = instances.map(() => []);
    let visits = 0;
    for (const [prototype, rows] of instances.entries()) {
      for (const row of rows) {
        if (++visits % ROWS_PER_STEP === 0) yield;
        if (!frustum || this.inView(frustum, this.sphereFor(prototype, row), origin)) selected[prototype].push(row);
      }
    }
    const growth = this.view.poolGrowth();
    try {
      yield* growth.prepare(selected.map(rows => rows.length));
      this.publish(selected, growth);
    } finally {
      growth.cancel();
    }
    this.publishedRows = instances;
    this.selectionPose = pose;
  }

  /** One synchronous step: anchor, rows, counts and grown meshes change together. */
  publish(selected, growth) {
    const { view } = this;
    const uploadedBefore = PerfCounters.get('attributeBytesUploaded');
    const origin = view.terrainView.floatingOrigin.getState();
    view.instanceAnchor.follow(origin);
    const submitted = writeInstances(growth.renderers, selected, view.instanceAnchor);
    for (const prototype of growth.replacements.keys()) this.auxiliary.drop(prototype);
    growth.commit();
    view.instanceAnchor.place(view.root, origin);
    PerfCounters.inc(this.counter('UploadBytes'), PerfCounters.get('attributeBytesUploaded') - uploadedBefore);
    PerfCounters.set(this.counter('Submitted'), submitted);
    PerfCounters.set(this.counter('Triangles'), view.meshes.flat()
      .reduce((sum, mesh) => sum + mesh.count * (geometryTriangles(mesh.geometry) ?? 0), 0));
  }

  inView(frustum, sphere, origin) {
    const local = this.localSphere;
    local.center.set(sphere.center.x - origin.x, sphere.center.y, sphere.center.z - origin.z);
    local.radius = sphere.radius;
    return frustum.intersectsSphere(local);
  }

  /** Canonical bounds of one placed plant; its matrix is stable for as long as the placement is. */
  sphereFor(prototype, row) {
    let sphere = this.spheres.get(row.matrix);
    if (!sphere) {
      sphere = this.prototypeSphere(prototype).clone().applyMatrix4(row.matrix);
      sphere.radius += PADDING_METERS;
      this.spheres.set(row.matrix, sphere);
    }
    return sphere;
  }

  prototypeSphere(prototype) {
    const parts = this.view.prototypes[prototype];
    let sphere = this.spheres.get(parts);
    if (!sphere) {
      sphere = new Sphere().makeEmpty();
      for (const { geometry } of parts) {
        if (!geometry.boundingSphere) geometry.computeBoundingSphere();
        sphere.union(geometry.boundingSphere);
      }
      this.spheres.set(parts, sphere);
    }
    return sphere;
  }

  /** Another camera sees every resident plant, or this selection until those rows are ready. */
  withAuxiliaryCamera(_camera, operation) {
    this.auxiliary.request();
    return this.auxiliary.ready ? this.auxiliary.draw(operation) : operation();
  }

  /** Finish now, for tools and tests that cannot wait for frames. */
  complete() { completeIterator(this.settle()); }

  cancelJob() {
    const { job } = this;
    this.job = null;
    job?.steps.return();
  }

  /** Before the view's meshes are disposed or replaced as a whole. */
  reset() {
    this.cancelJob();
    this.auxiliary.dispose();
    this.leases.dispose();
    this.instances = null;
    this.publishedRows = null;
    this.selectionPose = null;
  }

  dispose() { this.reset(); }
}
