// Build a mesh's real three WGSL node graph on the CPU, without a GPU device,
// and run its per-object event callbacks the way NodeManager.updateForRender
// does before each draw. Enough to catch node state that is created but never
// set up (null uniform buffers and the like); it does not compile shaders.
import * as THREE from 'three/webgpu';

function createHeadlessRenderer() {
  const canvas = {
    width: 1,
    height: 1,
    style: {},
    getContext: () => null,
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect: () => ({ width: 1, height: 1 }),
  };
  const renderer = new THREE.WebGPURenderer({ canvas });
  renderer.hasFeature = () => false;
  renderer.backend.hasFeature = () => false;
  renderer._bindings = undefined;
  return renderer;
}

export function buildNodeMaterial(mesh) {
  const renderer = createHeadlessRenderer();
  const builder = new THREE.WGSLNodeBuilder(mesh, renderer);
  builder.scene = new THREE.Scene();
  builder.camera = new THREE.PerspectiveCamera();
  builder.material = mesh.material;
  builder.build();
  return builder;
}

// Event nodes (OnObjectUpdate and friends) are the per-draw callbacks a
// render runs for this object; other update nodes need a live renderer.
export function runObjectEvents(builder, mesh) {
  const frame = new THREE.NodeFrame();
  frame.object = mesh;
  frame.material = mesh.material;
  for (const node of builder.updateNodes) {
    if (node.isEventNode || node.constructor.name === 'EventNode') node.update(frame);
  }
}
