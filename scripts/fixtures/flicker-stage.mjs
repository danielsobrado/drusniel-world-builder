/** A small scene without faults, but with a fire, water and a walker that move as they should. The flicker check tests itself on it. */
import * as THREE from 'three/webgpu';
import { color, float, mix, mx_noise_float, positionLocal, sin, time, vec3 } from 'three/tsl';

const EYE = 1.7;
const renderer = new THREE.WebGPURenderer({ antialias: false });
renderer.setSize(innerWidth, innerHeight);
document.body.append(renderer.domElement);
await renderer.init();

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 2000);
scene.background = new THREE.Color(0x8fa6b8);
camera.position.set(0, EYE, 0);
scene.add(new THREE.HemisphereLight(0xdfeaff, 0x5a5040, 2));
const sun = new THREE.DirectionalLight(0xfff0dd, 2);
sun.position.set(4, 9, 5);
scene.add(sun);

const lit = (node) => new THREE.MeshStandardNodeMaterial({ roughness: 0.9, ...(node.isNode ? { colorNode: node } : { color: node }) });
const put = (geometry, material, x, y, z, turn = 0) => {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.rotation.y = turn;
  scene.add(mesh);
  return mesh;
};
const ground = put(new THREE.PlaneGeometry(120, 120), lit(mix(color(0x6d6a4c), color(0x57613f), mx_noise_float(positionLocal.mul(0.6)).mul(0.5).add(0.5))), 0, 0, 0);
ground.rotation.x = -Math.PI / 2;
for (let index = 0; index < 9; index += 1) put(new THREE.BoxGeometry(2, 3 + index % 3, 2), lit(0x9a8a70 + index * 0x050403), (index - 4) * 4.5, 1.5 + (index % 3) / 2, -24 - index % 2 * 3, index * 0.3);

const wave = sin(positionLocal.x.mul(5).add(time.mul(2))).mul(sin(positionLocal.y.mul(4).sub(time.mul(1.3))));
const water = put(new THREE.PlaneGeometry(7, 7, 40, 40), lit(mix(color(0x24505e), color(0x6fa6ad), wave.mul(0.5).add(0.5))), -7, 0.05, -13);
water.rotation.x = -Math.PI / 2;
const flicker = mx_noise_float(vec3(positionLocal.x.mul(4), positionLocal.y.mul(3).sub(time.mul(5)), time)).mul(0.5).add(0.5);
put(new THREE.ConeGeometry(0.4, 1.2, 12), new THREE.MeshBasicNodeMaterial({ colorNode: mix(color(0xff5510), color(0xffe090), flicker.pow(float(1.5))) }), 4.5, 0.6, -10);
const walker = put(new THREE.CapsuleGeometry(0.3, 1.1, 6, 12), lit(0x7a4a5a), 0, 0.9, -15);

let speed = 0, last = null;
window.__flickerView = {
  camera, scene, canvas: renderer.domElement,
  rest() {}, walk(metresPerSecond) { speed = metresPerSecond; }, turn(radians) { camera.rotation.y += radians; },
};
renderer.setAnimationLoop((timestamp) => {
  const seconds = timestamp / 1000, passed = last === null ? 0 : seconds - last;
  last = seconds;
  walker.position.x = Math.sin(seconds * 0.9) * 3;
  camera.position.z -= speed * passed;
  renderer.render(scene, camera);
  window.__flickerStageReady = true;
});
