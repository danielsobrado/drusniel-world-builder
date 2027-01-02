import { GpuDetailRows } from './GpuDetailRows.js';
import { Sphere } from 'three/webgpu';
import { TurnEnvelopeFrustum } from '../../../../render/visibility/TurnEnvelopeFrustum.js';
import { PerfCounters } from '../../../performance/qa/PerfCounters.js';
import { completeIterator, ITERATOR_PENDING } from '../../ResumableIterator.js';
import { writeInstances } from '../StylizedLodRuntime.js';
import { AuxiliaryDetailMeshes } from './AuxiliaryDetailMeshes.js';
import { DetailCameraPose } from './DetailCameraPose.js';
import { DetailLevelSelector, drawingBufferHeight, levelTriangles, pixelsPerMeter } from './DetailLevelSelector.js';
import { DetailPreparationLeases } from './DetailPreparationLeases.js';

/** Added to every plant's bounds: wind, placement padding and the camera's movement between selections. */
const PADDING_METERS = 2.75;
/** Select again after this much movement, and at once past the second: the padding still hides it. */
const RESELECT_METERS = 1.5, COVERED_METERS = 2.25;
/** The same as shares of the turn margin around the view. */
const RESELECT_TURN = 0.3, COVERED_TURN = 0.8;
const DEFAULT_TURN_MARGIN_DEGREES = 12;
const ROWS_PER_STEP = 64;
const FULL_ONLY = Object.freeze([0]);

/**
 * Draws only the plants in and just around the player's view.
 *
 * With `detailLevels`, each is drawn in the simplest version that looks the same from there.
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
    const enhancements = view.config?.enhancements;
    this.levels = enhancements?.detailLevels
      ? new DetailLevelSelector(view.terrainView.renderer, enhancements.detailMaxErrorPixels) : null;
    this.gpu = enhancements?.gpuDetailRows && this.levels ? new GpuDetailRows(this) : null;
    this.viewportHeight = 0;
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
    this.auxiliaryRows = this.view.colonies
      ? instances.map(rows => rows.filter(row => !row.detailRange)) : instances;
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
    if (this.gpu?.device && this.gpu.device !== this.view.terrainView.renderer.backend.device) {
      this.cancelJob();
      this.gpu.clear();
      this.publishedRows = this.selectionPose = null;
      this.advance(() => false);
      return;
    }
    camera.updateMatrixWorld();
    this.pose.read(camera, this.view.terrainView.floatingOrigin.getState());
    if (this.selectionPose && !this.covers(this.selectionPose)) {
      if (this.job && !this.covers(this.job.pose)) this.cancelJob();
      PerfCounters.inc(this.counter('Urgent'));
      this.advance(() => false);
      return;
    }
    const current = this.publishedRows === this.instances && this.selectionPose
      && (!this.levels || this.viewportHeight === drawingBufferHeight(this.view.terrainView.renderer))
      && this.pose.within(this.selectionPose, RESELECT_METERS, this.marginDegrees * RESELECT_TURN);
    if (this.job || !current) runDeferred(() => this.advance(shouldYield));
    else {
      const sync = this.auxiliary.pending(this.auxiliaryRows);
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
    return { pose, steps: this.select(this.instances, pose, frustum, origin, this.lens(camera, origin)) };
  }

  /** Where the levels are judged from; null draws every plant in full. */
  lens(camera, origin) {
    if (!camera || !this.levels?.enabled) return null;
    this.viewportHeight = drawingBufferHeight(this.view.terrainView.renderer);
    if (!(this.viewportHeight > 0)) return null;
    return { x: camera.position.x + origin.x, y: camera.position.y, z: camera.position.z + origin.z,
      pixels: pixelsPerMeter(camera, this.viewportHeight), perspective: camera.isPerspectiveCamera === true };
  }

  *select(instances, pose, frustum, origin, lens) {
    const selected = new Array(instances.length), counts = [], scratch = [];
    const plan = this.gpu?.plan(instances, lens);
    if (plan && this.gpu.reuse(plan, origin) && instances.every((rows, i) => !rows.length || plan.pages.has(i))) {
      if (this.gpu.run(plan, frustum, origin, lens)) {
        this.selectionPose = pose;
        this.publishedRows = instances;
        return;
      }
      this.publishedRows = this.selectionPose = null;
      return;
    }
    let visits = 0;
    for (const [prototype, rows] of instances.entries()) {
      if (plan?.pages.has(prototype)) {
        selected[prototype] = rows;
        counts[prototype] = [rows.length];
        continue;
      }
      const errors = lens ? this.levels.errorsOf(this.view.prototypes[prototype]) : FULL_ONLY;
      const visible = selected[prototype] = [];
      const sizes = counts[prototype] = new Array(errors.length);
      for (let i = 1; i < errors.length; i++) (scratch[i] ??= []).length = 0;
      for (const row of rows) {
        if (++visits % ROWS_PER_STEP === 0) yield;
        const sphere = this.sphereFor(prototype, row);
        if (row.detailRange) {
          if (!pose) continue;
          const [x, y, z] = pose.values;
          const center = sphere.center;
          if (Math.hypot(center.x - x, center.y - y, center.z - z) > row.detailRange) continue;
        }
        if (frustum && !this.inView(frustum, sphere, origin)) continue;
        const level = errors.length > 1 ? this.levelOf(errors, row, sphere, lens) : 0;
        (level ? scratch[level] : visible).push(row);
      }
      sizes[0] = visible.length;
      for (let i = 1; i < errors.length; i++) {
        sizes[i] = scratch[i].length;
        for (const row of scratch[i]) visible.push(row);
      }
    }
    const growth = this.view.poolGrowth();
    try {
      yield* growth.prepare(selected.map(rows => rows.length));
      const reuse = this.gpu?.reuse(plan, this.view.terrainView.floatingOrigin.getState());
      if (!reuse) this.gpu?.clear();
      this.publish(selected, counts, growth, reuse ? plan.pages : null, plan?.pages);
      if (plan && !this.gpu.run(plan, frustum, origin, lens)) {
        this.publishedRows = null;
        this.selectionPose = null;
        return;
      }
    } finally {
      growth.cancel();
    }
    this.publishedRows = instances;
    this.selectionPose = pose;
  }

  /** One synchronous step: anchor, rows, counts and grown meshes change together. */
  publish(selected, counts, growth, reused, gpuPages) {
    const { view } = this;
    const uploadedBefore = PerfCounters.get('attributeBytesUploaded');
    const origin = view.terrainView.floatingOrigin.getState();
    view.instanceAnchor.follow(origin);
    const targets = reused ? growth.renderers.map((parts, i) => reused.has(i) ? null : parts) : growth.renderers;
    const submitted = writeInstances(targets, selected, view.instanceAnchor);
    for (const prototype of growth.replacements.keys()) this.auxiliary.drop(prototype);
    growth.commit();
    this.drawLevels(counts, reused, gpuPages);
    view.instanceAnchor.place(view.root, origin);
    PerfCounters.inc(this.counter('UploadBytes'), PerfCounters.get('attributeBytesUploaded') - uploadedBefore);
    PerfCounters.set(this.counter('Submitted'), submitted);
  }

  drawLevels(counts, reused, gpuPages) {
    let triangles = 0;
    for (const [prototype, parts] of this.view.meshes.entries()) {
      if (reused?.has(prototype)) continue;
      const levels = counts[prototype] ?? [0];
      for (const mesh of parts) {
        // A mesh keeps its indirect draw once it has one, also while every plant is full.
        if (gpuPages?.has(prototype) || levels.length > 1 || mesh.geometry.indirect) this.levels.draw(mesh, levels);
        for (const [level, count] of levels.entries()) triangles += count * levelTriangles(mesh, level);
      }
    }
    PerfCounters.set(this.counter('Triangles'), triangles);
  }

  /**
   * The bounds already hold the movement until the next selection, so the error is judged
   * from nearer than the plant ever gets before it is chosen again.
   */
  levelOf(errors, row, sphere, lens) {
    const { center, radius } = sphere;
    const distance = Math.hypot(center.x - lens.x, center.y - lens.y, center.z - lens.z) - radius;
    if (distance <= 0) { this.levels.previous.set(row.matrix, 0); return 0; }
    return this.levels.levelFor(errors, row, lens.perspective ? lens.pixels / distance : lens.pixels, row.matrix.getMaxScaleOnAxis());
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
  withAuxiliaryCamera(camera, operation) {
    this.auxiliary.request();
    if (!this.auxiliary.ready) return operation();
    if (this.levels) this.auxiliary.setLevels(prototype => this.auxiliaryLevel(camera, prototype));
    return this.auxiliary.draw(operation);
  }

  /** One level for all of a prototype, from its nearest plant: a capture is small and shows few up close. */
  auxiliaryLevel(camera, prototype) {
    const errors = this.levels.errorsOf(this.view.prototypes[prototype]);
    if (errors.length < 2) return 0;
    const { renderer, floatingOrigin } = this.view.terrainView;
    const origin = floatingOrigin.getState(), eye = camera.matrixWorld.elements;
    const height = renderer?.getRenderTarget?.()?.height || drawingBufferHeight(renderer);
    let nearest = Infinity, scale = 0;
    for (const row of this.auxiliary.published[prototype]) {
      const { center, radius } = this.sphereFor(prototype, row);
      nearest = Math.min(nearest, Math.hypot(center.x - origin.x - eye[12], center.y - eye[13], center.z - origin.z - eye[14])
        - radius + PADDING_METERS);
      scale = Math.max(scale, row.matrix.getMaxScaleOnAxis());
    }
    if (!(nearest > 0) || !(height > 0)) return 0;
    const pixels = pixelsPerMeter(camera, height) * scale;
    return this.levels.level(errors, camera.isPerspectiveCamera ? pixels / nearest : pixels, errors.length);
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
    this.gpu?.clear();
    this.auxiliaryRows = null;
    this.auxiliary.dispose();
    this.leases.dispose();
    this.instances = null;
    this.publishedRows = null;
    this.selectionPose = null;
  }

  dispose() { this.reset(); }
}
