import { Box3, Frustum, Matrix4, Vector3 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { IndoorAdaptation } from './IndoorAdaptation.js';
import { RoomEnvironment } from './RoomEnvironment.js';
import { roomLevels } from '../SettlementInteriorGeometry.js';

/** Temporary main-view suppression. Keep streaming, simulation and light uniforms live. */
export class InteriorRenderBudget {
  frustum = new Frustum();
  matrix = new Matrix4();
  portal = new Box3();
  corner = new Vector3();
  hidden = [];
  frozen = [];
  active = false;
  frames = 0;
  culled = 0;

  deferredFrames = 0;
  proxyRootsSkipped = 0;

  constructor({ exitLead, portalMargin, wallMargin, shaftDensity, shaftReach, landIntervalMs, adaptation, environment, dust }) {
    if (![exitLead, portalMargin, wallMargin, shaftReach].every(n => Number.isFinite(n) && n > 0)
      || !(Number.isFinite(shaftDensity) && shaftDensity >= 0)) throw new Error('Invalid indoor budget');
    Object.assign(this, { exitLead, portalMargin, wallMargin, shaftDensity });
    if (!Number.isFinite(landIntervalMs) || landIntervalMs < 0 ||
      ![dust.depth, dust.spacing, dust.radius, dust.fall].every(n => Number.isFinite(n) && n > 0)
      || dust.depth > shaftReach || dust.radius >= dust.spacing / 2 || !(dust.gain >= 0 && dust.gain <= 1)) {
      throw new Error('Invalid indoor cadence or dust');
    }
    this.landIntervalMs = landIntervalMs;
    this.adaptation = new IndoorAdaptation(adaptation);
    this.environment = new RoomEnvironment(environment);
    this.shaft = { density: uniform(0), reach: shaftReach, dust };
  }

  update(view, camera, now) {
    const hidden = this.covered(view, camera);
    this.adaptation.update(now, this.inside);
    this.frameTime = now;
    const origin = view.floatingOrigin.getState();
    this.deferLand = hidden && this.originX === origin.x && this.originZ === origin.z
      && this.chunk === view.focusChunkKey && now >= this.lastLand && now - this.lastLand < this.landIntervalMs;
    if (this.deferLand) this.deferredFrames++;
    else {
      this.lastLand = hidden ? now : undefined;
      this.originX = origin.x;
      this.originZ = origin.z;
      this.chunk = view.focusChunkKey;
    }
    return hidden;
  }

  deferProxySelection(now) {
    return this.deferLand && this.frameTime === now;
  }

  covered(view, camera) {
    this.inside = this.environment.weight.value = this.shaft.density.value = 0;
    const state = view.interiorResidency?.state;
    if (!camera?.isPerspectiveCamera || !state?.patch || state.room.failed) return false;
    const { room } = state;
    const { site, building, shell, cos, sin } = room;
    if (site.disposed || !site.paving.visible || !site.paving.parent?.visible || !room.meshes.some(m => m.visible)) return false;
    const { floor, top, doorTop } = room.levels ??= roomLevels(building);
    const { x0, x1, inner, back, doorLeft, doorRight } = shell;
    camera.updateWorldMatrix(true, false);
    const eye = camera.matrixWorld.elements;
    const ox = site.paving.position.x + building.x, oz = site.paving.position.z - building.z;
    const dx = eye[12] - ox, dz = eye[14] - oz;
    const x = dx * cos + dz * sin, z = dx * sin - dz * cos;
    const clearance = Math.min(x - x0, x1 - x, z - back, inner - z, eye[13] - floor, top - eye[13]);
    if (!(clearance > this.wallMargin)) return false;
    this.inside = Math.min(1, (clearance - this.wallMargin) / this.portalMargin);
    this.environment.update(state, this.inside);
    this.shaft.density.value = this.shaftDensity * this.inside;
    const offset = Math.max(0, doorLeft - x, x - doorRight);
    if (Math.hypot(offset, inner - z) <= this.exitLead) return false;
    // The leaded panes are opaque. Treat every entrance as open, even behind a closed leaf.
    this.portal.makeEmpty();
    this.portal.expandByPoint(this.corner.set(ox + doorLeft * cos + inner * sin, floor, oz + doorLeft * sin - inner * cos));
    this.portal.expandByPoint(this.corner.set(ox + doorRight * cos + inner * sin, doorTop, oz + doorRight * sin - inner * cos));
    this.portal.expandByScalar(this.portalMargin);
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix, camera.coordinateSystem, camera.reversedDepth);
    return !this.frustum.intersectsBox(this.portal);
  }

  hide(object) {
    if (object?.visible) {
      object.visible = false;
      this.hidden.push(object);
    }
  }

  freeze(shadow) {
    if (shadow?.autoUpdate && !shadow.needsUpdate) {
      shadow.autoUpdate = false;
      this.frozen.push(shadow);
    }
  }

  hideGrass(layer) {
    if (layer) for (const page of layer.batches.surfaceResidencyPages()) this.hide(page.mesh);
  }

  begin(view, surface, camera) {
    if (!this.covered(view, camera)) return false;
    this.active = true;
    const { room } = view.interiorResidency.state;
    const sky = surface.skyView;
    this.freeze(sky?.directional?.shadow);
    for (const light of sky?.cascades?.node.lights ?? []) this.freeze(light.shadow);
    this.hide(sky?.mesh);
    // Vista sectors inherit the backdrop's visibility. Preserve individual publication flags.
    if (view.exteriorProxyRoots) {
      const before = this.hidden.length;
      for (const root of view.exteriorProxyRoots) this.hide(root);
      this.proxyRootsSkipped += this.hidden.length - before;
    }
    this.hide(view.settlementView.root);
    this.hide(view.settlementView.skyline?.root);
    this.hide(surface.treeView?.root);
    this.hide(surface.rockView?.root);
    this.hide(surface.bushView?.root);
    for (const detail of surface.detailViews) this.hide(detail.root);
    this.hideGrass(surface.meadowGrass?.blades);
    this.hideGrass(surface.meadowGrass?.cards);
    if (surface.flowerView) for (const slot of surface.flowerView.slots) this.hide(slot.mesh);
    for (const slot of view.slots) this.hide(slot.mesh);
    for (const slot of surface.waterSlots) this.hide(slot.mesh);
    for (const slot of surface.slots) this.hide(slot.mesh);
    for (const site of view.settlementView.sites.values()) {
      if (site !== room.site) this.hide(site.paving);
      // Paving, exterior doorways, foundations and streamed cells share this list.
      // The arriving detailed frame and its dissolve are separate and stay visible.
      else for (const mesh of site.surfaceResidencyMeshes) if (!room.meshes.includes(mesh)) this.hide(mesh);
    }
    this.frames++;
    this.culled += this.hidden.length;
    return true;
  }

  end() {
    for (const object of this.hidden) object.visible = true;
    for (const shadow of this.frozen) shadow.autoUpdate = true;
    this.hidden.length = this.frozen.length = 0;
    this.active = false;
  }
}
