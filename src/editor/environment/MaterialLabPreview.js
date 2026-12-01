import {
  Color, DirectionalLight, HemisphereLight, Mesh, NoColorSpace, PerspectiveCamera, RepeatWrapping,
  Scene, SphereGeometry, SRGBColorSpace, TextureLoader, WebGPURenderer,
} from 'three/webgpu';
import { uniform } from 'three/tsl';
import { createAlpineRockGeometry } from '../stylized/alpine/alpineRockGeometry.js';
import { createStylizedRockMaterial } from '../stylized/StylizedRockView.js';
import { resolveRockWeathering } from '../stylized/rockWeathering.js';
import { GRAPH_OPS } from './EnvironmentLooks.js';
import { createMaterialLabSurface, materialProgramKey } from './MaterialLabSurface.js';

const LIGHTS = {
  studio: { sky: '#dbe7ff', ground: '#6d6260', fill: 1.8, sun: '#fff4e4', key: 2.2 },
  sun: { sky: '#d0e5ff', ground: '#9a7459', fill: 1.4, sun: '#fff1cb', key: 3.1 },
  night: { sky: '#91b9ff', ground: '#343744', fill: 0.5, sun: '#abbcff', key: 0.9 },
};

export class MaterialLabPreview {
  constructor(host, { config, worldRenderer, onStatus }) {
    this.config = config;
    this.onStatus = onStatus;
    this.renderer = new WebGPURenderer({
      antialias: true, forceWebGL: worldRenderer.backend.isWebGLBackend === true, alpha: false,
    });
    this.renderer.outputColorSpace = worldRenderer.outputColorSpace;
    this.renderer.toneMapping = worldRenderer.toneMapping;
    this.renderer.toneMappingExposure = worldRenderer.toneMappingExposure;
    this.renderer.domElement.setAttribute('aria-label', 'Material preview');
    host.append(this.renderer.domElement);
    this.ready = this.renderer.init().then(() => this.renderer.setSize(360, 248));
    this.ready.catch(() => {});
    this.renderer.debug.onShaderError = (gl, program) => {
      this.shaderError = gl.getProgramInfoLog(program) || 'The material shader failed to link.';
    };
    this.scene = new Scene();
    this.scene.background = new Color('#202833');
    this.camera = new PerspectiveCamera(37, 360 / 248, 0.1, 40);
    this.camera.position.set(2.9, 2.1, 3.5);
    this.camera.lookAt(0, 0.05, 0);
    this.geometries = { rock: createAlpineRockGeometry(0, true), sphere: new SphereGeometry(0.92, 40, 24) };
    this.rain = uniform(0);
    this.baseline = this.material();
    this.mesh = new Mesh(this.geometries.rock, this.baseline);
    this.fill = new HemisphereLight();
    this.key = new DirectionalLight();
    this.key.position.set(-2.5, 3.5, 1.8);
    this.rim = new DirectionalLight('#c5ddff', 1.1);
    this.rim.position.set(2, 1.8, -3);
    this.scene.add(this.mesh, this.fill, this.key, this.rim);
    this.maps = new Map();
    this.setLighting('studio');
  }

  material(surfaceLook) {
    return createStylizedRockMaterial(null, this.config, {
      settings: resolveRockWeathering({ ...this.config.rocks?.weathering, enabled: true }),
      localWater: false, biomeLook: false, rainAmount: this.rain,
      surfaceLook: surfaceLook ?? ((_channel, color, roughness) => ({ color, roughness })),
    }, null, { flatShading: false });
  }

  setLighting(id) {
    const light = LIGHTS[id];
    this.fill.color.set(light.sky);
    this.fill.groundColor.set(light.ground);
    this.fill.intensity = light.fill;
    this.key.color.set(light.sun);
    this.key.intensity = light.key;
    this.draw();
  }

  setView({ subject, wetness, compare }) {
    this.mesh.geometry = this.geometries[subject];
    this.rain.value = wetness;
    this.compare = compare;
    if (!this.compiling) this.draw();
  }

  async mapFor(asset, srgb) {
    const key = `${asset.id}:${srgb}`;
    if (!this.maps.has(key)) {
      const source = asset.url.startsWith('data:') ? asset.url : `${import.meta.env.BASE_URL}${asset.url}`;
      const loading = new TextureLoader().loadAsync(source).then(map => {
        map.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
        map.wrapS = map.wrapT = RepeatWrapping;
        return map;
      }).catch(error => {
        this.maps.delete(key);
        throw error;
      });
      this.maps.set(key, loading);
    }
    return this.maps.get(key);
  }

  request(program, assets) {
    this.pending = { program, assets };
    if (!this.compiling) this.compiling = this.work();
  }

  async work() {
    await Promise.resolve();
    while (this.pending && !this.disposed) {
      const { program, assets } = this.pending;
      this.pending = null;
      try {
        await this.ready;
        if (!this.disposed) await this.install(program, assets);
      } catch (error) {
        if (!this.disposed && !this.pending) this.onStatus({ error: error.message });
      }
    }
    this.compiling = null;
    if (this.disposed) this.release();
    else this.draw();
  }

  async install(program, assets) {
    const maps = await Promise.all(program.instructions.map(async ({ op, value }) => {
      if (op !== GRAPH_OPS.textureColor && op !== GRAPH_OPS.textureChannel) return null;
      const asset = assets.find(asset => asset.id === value.asset);
      if (!asset) throw new Error('A referenced texture is missing from the lab library.');
      return this.mapFor(asset, op === GRAPH_OPS.textureColor);
    }));
    if (this.disposed || this.pending) return;
    const key = materialProgramKey(program);
    if (key === this.variant?.key) {
      this.variant.graph.update(program, maps);
      this.onStatus({ cached: true, textures: maps.filter(Boolean).length });
      return;
    }
    const graph = createMaterialLabSurface(program, maps);
    const material = this.material(graph.surface);
    const original = this.mesh.material;
    this.mesh.material = material;
    this.shaderError = null;
    const device = this.renderer.backend.device;
    const start = performance.now();
    device?.pushErrorScope('validation');
    let compileError;
    try { await this.renderer.compileAsync(this.scene, this.camera); }
    catch (error) { compileError = error; }
    const validation = await device?.popErrorScope();
    this.mesh.material = original;
    if (this.disposed || compileError || validation || this.shaderError) {
      material.dispose();
      if (!this.disposed) throw compileError ?? new Error(validation?.message ?? this.shaderError);
      return;
    }
    this.variant?.material.dispose();
    this.variant = { key, graph, material };
    if (!this.pending) this.onStatus({ compileMs: performance.now() - start, textures: maps.filter(Boolean).length });
  }

  draw() {
    if (this.disposed || this.compiling || !this.variant) return;
    this.mesh.material = this.compare ? this.baseline : this.variant.material;
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    this.renderer.domElement.remove();
    if (!this.compiling) this.release();
  }

  release() {
    this.variant?.material.dispose();
    this.baseline.dispose();
    Object.values(this.geometries).forEach(geometry => geometry.dispose());
    this.maps.forEach(map => map.then(texture => texture.dispose()).catch(() => {}));
    this.maps.clear();
    this.ready.finally(() => this.renderer.dispose()).catch(() => {});
  }
}

export const MATERIAL_LAB_FIXTURES = Object.freeze({ rock: MaterialLabPreview });
