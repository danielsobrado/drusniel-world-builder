import {
  Color, DirectionalLight, HemisphereLight, Mesh, NoColorSpace, PerspectiveCamera, PlaneGeometry,
  RepeatWrapping, Scene, SphereGeometry, SRGBColorSpace, TextureLoader, WebGPURenderer,
} from 'three/webgpu';
import { uniform } from 'three/tsl';
import { createAlpineRockGeometry } from '../stylized/alpine/alpineRockGeometry.js';
import { createStylizedRockMaterial } from '../stylized/StylizedRockView.js';
import { resolveRockWeathering } from '../stylized/rockWeathering.js';
import { GRAPH_OPS, isTextureNode } from './EnvironmentLooks.js';
import { createMaterialLabSurface, DEBUG_MODES, materialProgramKey } from './MaterialLabSurface.js';

const LIGHTS = {
  studio: { sky: '#dbe7ff', ground: '#6d6260', fill: 1.8, sun: '#fff4e4', key: 2.2 },
  sun: { sky: '#d0e5ff', ground: '#9a7459', fill: 1.4, sun: '#fff1cb', key: 3.1 },
  night: { sky: '#91b9ff', ground: '#343744', fill: 0.5, sun: '#abbcff', key: 0.9 },
};

const DEFAULT_ORBIT = { azimuth: 0.69, elevation: 0.44, radius: 4.95 };

/** Sloped terrain patch with ridge & hollow variation for inspecting tiling, seams, and slope masks. */
function createSlopedTerrainPatchGeometry() {
  const geo = new PlaneGeometry(3.6, 3.6, 48, 48);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const slope = -x * 0.28 + z * 0.14;
    const ridge = Math.sin(x * 1.4) * Math.cos(z * 1.2) * 0.18 + Math.sin((x + z) * 2.4) * 0.05;
    pos.setY(i, slope + ridge - 0.1);
  }
  geo.computeVertexNormals();
  return geo;
}

function estimateTextureBytes(textures) {
  let bytes = 0;
  const seen = new Set();
  for (const map of textures) {
    if (!map || seen.has(map)) continue;
    seen.add(map);
    const w = map.image?.width || 512;
    const h = map.image?.height || 512;
    // RGBA8 + ~33% mip chain estimate
    bytes += Math.round(w * h * 4 * 1.33);
  }
  return bytes;
}

export class MaterialLabPreview {
  constructor(host, { config, worldRenderer, onStatus }) {
    this.config = config;
    this.onStatus = onStatus;
    this.isWebGL = worldRenderer.backend.isWebGLBackend === true;
    this.renderer = new WebGPURenderer({
      antialias: true, forceWebGL: this.isWebGL, alpha: false,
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
    this.orbit = { ...DEFAULT_ORBIT };
    this.updateCamera();
    this.geometries = {
      rock: createAlpineRockGeometry(0, true),
      sphere: new SphereGeometry(0.92, 40, 24),
      terrain: createSlopedTerrainPatchGeometry(),
    };
    this.rain = uniform(0);
    this.debugMode = uniform(DEBUG_MODES.pbr);
    this.baseline = this.material();
    this.mesh = new Mesh(this.geometries.rock, this.baseline);
    this.fill = new HemisphereLight();
    this.key = new DirectionalLight();
    this.key.position.set(-2.5, 3.5, 1.8);
    this.rim = new DirectionalLight('#c5ddff', 1.1);
    this.rim.position.set(2, 1.8, -3);
    this.scene.add(this.mesh, this.fill, this.key, this.rim);
    this.maps = new Map();
    this.abort = new AbortController();
    this.attachOrbitControls();
    this.setLighting('studio');
  }

  attachOrbitControls() {
    const canvas = this.renderer.domElement;
    const { signal } = this.abort;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    canvas.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
      canvas.setPointerCapture?.(event.pointerId);
    }, { signal });
    canvas.addEventListener('pointermove', event => {
      if (!dragging) return;
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;
      this.orbit.azimuth -= dx * 0.012;
      this.orbit.elevation = Math.max(-0.4, Math.min(1.35, this.orbit.elevation + dy * 0.01));
      this.updateCamera();
      this.draw();
    }, { signal });
    const stop = () => { dragging = false; };
    canvas.addEventListener('pointerup', stop, { signal });
    canvas.addEventListener('pointercancel', stop, { signal });
    canvas.addEventListener('dblclick', () => {
      this.orbit = { ...DEFAULT_ORBIT };
      this.updateCamera();
      this.draw();
    }, { signal });
  }

  updateCamera() {
    const { azimuth, elevation, radius } = this.orbit;
    const cosE = Math.cos(elevation);
    this.camera.position.set(
      Math.sin(azimuth) * cosE * radius,
      Math.sin(elevation) * radius + 0.05,
      Math.cos(azimuth) * cosE * radius,
    );
    this.camera.lookAt(0, 0.05, 0);
  }

  material(surfaceLook) {
    return createStylizedRockMaterial(null, this.config, {
      settings: resolveRockWeathering({ ...this.config.rocks?.weathering, enabled: true }),
      localWater: false, biomeLook: false, rainAmount: this.rain,
      surfaceLook: surfaceLook ?? ((_channel, color, roughness) => ({ color, roughness })),
    }, null, { flatShading: false });
  }

  setLighting(id) {
    const light = LIGHTS[id] ?? LIGHTS.studio;
    this.fill.color.set(light.sky);
    this.fill.groundColor.set(light.ground);
    this.fill.intensity = light.fill;
    this.key.color.set(light.sun);
    this.key.intensity = light.key;
    this.draw();
  }

  setView({ subject, wetness, compare, debugMode = 'pbr' }) {
    this.mesh.geometry = this.geometries[subject] ?? this.geometries.rock;
    this.rain.value = wetness;
    this.compare = compare;
    this.debugMode.value = DEBUG_MODES[debugMode] ?? DEBUG_MODES.pbr;
    if (!this.compiling) this.draw();
  }

  captureThumbnail() {
    if (this.disposed) return null;
    try {
      this.draw();
      return this.renderer.domElement.toDataURL('image/png');
    } catch {
      return null;
    }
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
    const kinds = Object.keys(GRAPH_OPS);
    const maps = await Promise.all(program.instructions.map(async ({ op, value }) => {
      const kind = kinds[op];
      if (!isTextureNode(kind)) return null;
      const asset = assets.find(item => item.id === value.asset);
      if (!asset) throw new Error('A referenced texture is missing from the lab library.');
      return this.mapFor(asset, op === GRAPH_OPS.textureColor);
    }));
    if (this.disposed || this.pending) return;
    const key = materialProgramKey(program);
    const activeTextures = maps.filter(Boolean);
    const diagnostics = {
      textures: activeTextures.length,
      estimatedBytes: estimateTextureBytes(activeTextures),
      instructions: program.instructions.length,
      variantKey: key,
      backend: this.isWebGL ? 'WebGL' : 'WebGPU',
    };
    if (key === this.variant?.key) {
      this.variant.graph.update(program, maps);
      this.onStatus({ cached: true, ...diagnostics });
      return;
    }
    const graph = createMaterialLabSurface(program, maps, { debugModeUniform: this.debugMode });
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
    if (!this.pending) this.onStatus({ compileMs: performance.now() - start, ...diagnostics });
  }

  draw() {
    if (this.disposed || this.compiling || !this.variant) return;
    this.mesh.material = this.compare ? this.baseline : this.variant.material;
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    this.abort.abort();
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

export const MATERIAL_LAB_FIXTURES = Object.freeze({
  rock: MaterialLabPreview,
  terrain: MaterialLabPreview,
});
