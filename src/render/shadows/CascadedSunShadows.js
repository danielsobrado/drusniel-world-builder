import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';

/** Two shadow cascades under the existing sun; no additional illumination. */
export class CascadedSunShadows {
  constructor(light, distance) {
    this.light = light;
    this.previous = light.shadow.shadowNode;
    this.node = new CSMShadowNode(light, { cascades: 2, maxFar: distance, lightMargin: distance, mode: 'practical' });
    this.node.fade = true;
    light.shadow.shadowNode = this.node;
    this.projection = new Float64Array(16);
    this.cameraId = null;
    this.near = null;
    this.far = null;
  }

  prepare(camera) {
    if (!this.node.mainFrustum) return; // Three initializes on the first actual pass.
    const elements = camera.projectionMatrix.elements;
    this.node.camera = camera;
    let changed = this.cameraId !== camera.uuid || this.near !== camera.near || this.far !== camera.far;
    for (let i = 0; !changed && i < elements.length; i++) changed = this.projection[i] !== elements[i];
    if (!changed) return;
    this.node.updateFrustums();
    this.cameraId = camera.uuid;
    this.near = camera.near;
    this.far = camera.far;
    this.projection.set(elements);
  }

  dispose() {
    if (this.light.shadow.shadowNode === this.node) this.light.shadow.shadowNode = this.previous;
    this.node.dispose();
  }
}
