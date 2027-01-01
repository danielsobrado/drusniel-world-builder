/** Faults made on purpose, to see that the flicker check finds them: in front of the camera of any scene. Served by Vite. */
import * as THREE from 'three/webgpu';

const flat = (options) => new THREE.MeshBasicNodeMaterial({ fog: false, ...options });

/** Two boards in one plane, cut into triangles differently, as where two parts of a building were given the same face. */
function zFighting() {
  const group = new THREE.Group(), turned = new THREE.PlaneGeometry(1.5, 1.5, 7, 5);
  group.add(new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5, 3, 4), flat({ color: 0xc08040 })), new THREE.Mesh(turned, flat({ color: 0x304860 })));
  group.rotation.set(0.31, 0.47, 0.11);
  return { object: group, aside: -1.1, ahead: 5 };
}

/** A board whose pattern is finer than a pixel and has no smaller versions of itself for the distance. */
function shimmer() {
  const size = 512, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) data.fill((x ^ y) & 1 ? 235 : 20, (y * size + x) * 4, (y * size + x) * 4 + 3);
  const texture = new THREE.DataTexture(data, size, size);
  Object.assign(texture, { magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter, generateMipmaps: false, needsUpdate: true });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), flat({ map: texture }));
  mesh.rotation.y = 0.2;
  return { object: mesh, aside: 1.1, ahead: 6 };
}

/** A box that is only there once the walker is near enough. */
function popping() {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 1.1), flat({ color: 0xd04030 }));
  return { object: mesh, aside: 2.4, ahead: 12, update: (distance) => { mesh.visible = distance < 4.8; } };
}

const PLANTS = { zFighting, shimmer, popping };

/** @param {{ scene: THREE.Scene, camera: THREE.Camera }} view @param {string[]} kinds @returns {() => void} takes them out again */
export function plantFaults({ scene, camera }, kinds) {
  camera.updateWorldMatrix(true, false);
  const ahead = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize(), aside = new THREE.Vector3(-ahead.z, 0, ahead.x);
  const eye = camera.getWorldPosition(new THREE.Vector3()), plants = kinds.map((kind) => PLANTS[kind]());
  for (const { object, ahead: far, aside: across } of plants) {
    const holder = new THREE.Group();
    holder.position.copy(eye).addScaledVector(ahead, far).addScaledVector(aside, across);
    holder.lookAt(eye);
    holder.add(object);
    holder.updateMatrixWorld(true);
    holder.traverse((part) => { part.frustumCulled = false; });
    scene.add(holder);
  }
  let planted = true;
  const here = new THREE.Vector3(), there = new THREE.Vector3();
  const follow = () => {
    if (!planted) return;
    camera.getWorldPosition(here);
    for (const { object, update } of plants) update?.(object.getWorldPosition(there).distanceTo(here));
    requestAnimationFrame(follow);
  };
  follow();
  return () => { planted = false; for (const { object } of plants) object.parent.removeFromParent(); };
}
