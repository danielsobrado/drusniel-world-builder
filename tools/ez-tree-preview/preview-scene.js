import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export function disposeModel(root) {
  const materials = new Set(), geometries = new Set(), textures = new Set();
  root.traverse(node => {
    if (!node.isMesh) return;
    geometries.add(node.geometry);
    for (const m of Array.isArray(node.material) ? node.material : [node.material]) {
      materials.add(m);
      for (const value of Object.values(m)) if (value?.isTexture) textures.add(value);
    }
  });
  for (const g of geometries) g.dispose();
  for (const m of materials) m.dispose();
  for (const t of textures) { t.source?.data?.close?.(); t.dispose(); }
}

export class PreviewScene {
  constructor(viewport) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x738a9b);
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.05, 1000);
    this.camera.position.set(10, 6, 12);
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    viewport.append(this.renderer.domElement);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.ambient = new THREE.HemisphereLight(0xd9e7ff, 0x6a5740, 0.75);
    this.sun = new THREE.DirectionalLight(0xfff1d4, 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.scene.add(this.ambient, this.sun, this.sun.target);
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x657456, roughness: 1 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.02;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
    this.model = null;
    this.lightSettings = [45, 45, 0.75];
    this.observer = new ResizeObserver(() => {
      const {clientWidth: w, clientHeight: h} = viewport;
      if (!w || !h) return;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    });
    this.observer.observe(viewport);
    this.light(...this.lightSettings);
    this.renderer.setAnimationLoop(() => { this.controls.update(); this.renderer.render(this.scene, this.camera); });
  }

  light(azimuth, elevation, fill) {
    this.lightSettings = [azimuth, elevation, fill];
    const a = THREE.MathUtils.degToRad(azimuth), e = THREE.MathUtils.degToRad(elevation);
    this.sun.position.set(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)).multiplyScalar(50).add(this.sun.target.position);
    this.ambient.intensity = fill;
  }

  replace(model, reframe) {
    if (this.model) { this.scene.remove(this.model); disposeModel(this.model); }
    this.model = model;
    model.traverse(node => { if (node.isMesh) { node.castShadow = true; node.receiveShadow = true; } });
    this.scene.add(model);
    if (reframe) this.frame();
  }

  frame() {
    if (!this.model) return;
    const bounds = new THREE.Box3().setFromObject(this.model);
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const radius = Math.max(size.length() / 2, 0.1);
    this.controls.target.copy(center);
    this.camera.position.copy(center).add(new THREE.Vector3(1, 0.45, 1).normalize().multiplyScalar(radius * 3));
    this.camera.near = Math.max(radius / 1000, 0.001);
    this.camera.far = radius * 20 + 100;
    this.camera.updateProjectionMatrix();
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -radius * 1.5;
    sc.right = sc.top = radius * 1.5;
    sc.near = 0.1; sc.far = 100 + radius * 2;
    sc.updateProjectionMatrix();
    this.sun.target.position.copy(center);
    this.light(...this.lightSettings);
    this.controls.update();
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    this.observer.disconnect();
    this.controls.dispose();
    if (this.model) disposeModel(this.model);
    disposeModel(this.ground);
    this.sun.shadow.dispose();
    this.renderer.dispose();
  }
}
