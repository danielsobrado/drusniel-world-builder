import { CylinderGeometry, DataTexture, LinearFilter, Mesh, RepeatWrapping, Vector2 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { applyReflectionParticipation } from '../../../render/visibility/RenderPassParticipation.js';
import { valueNoise } from '../valueNoise2d.js';
import { HorizonProfile } from './HorizonProfile.js';
import { originalHorizonMaterial } from './OriginalHorizonMaterial.js';
import { enhancedMaterial } from './HorizonMaterial.js';

const SEGMENTS = 48;
const RELIEF_SIZE = 64;

function strip(width, height) {
  const map = new DataTexture(new Uint8Array(width * height * 4), width, height);
  map.wrapS = RepeatWrapping;
  map.minFilter = map.magFilter = LinearFilter;
  return map;
}

function buffers(profile) {
  const create = () => strip(profile.columns, profile.radii.length);
  return { atlas: create(), detail: profile.detail ? create() : null };
}

// Sample two circles so both axes join at the tile boundary.
function reliefTexture() {
  const map = strip(RELIEF_SIZE, RELIEF_SIZE);
  map.wrapT = RepeatWrapping;
  const phase = Math.PI * 2 / RELIEF_SIZE;
  for (let y = 0; y < RELIEF_SIZE; y++) {
    for (let x = 0; x < RELIEF_SIZE; x++) {
      const u = x * phase, v = y * phase;
      const i = (y * RELIEF_SIZE + x) * 4;
      const a = 5 * Math.sin(u) + 2 * Math.cos(v);
      const b = 3 * Math.sin(v) + 4 * Math.cos(u);
      map.image.data[i] = Math.round(127.5 * (1 + valueNoise(a, b, 17)));
      map.image.data[i + 1] = Math.round(127.5 * (1 + valueNoise(a, b, 31)));
    }
  }
  map.needsUpdate = true;
  return map;
}

function upload(map, pixels) {
  map.image.data.set(pixels);
  map.needsUpdate = true;
}

export class ParallaxHorizon {
  constructor(view, sun, sky, densityScale) {
    const source = view.vistaConfig.horizon;
    const quality = sky ? source.quality ?? 'original' : 'original';
    const high = quality === 'high';
    this.config = { ...source, quality, columns: high ? source.highColumns : source.columns };
    this.profile = new HorizonProfile(this.config);
    this.sea = uniform(0);
    this.summit = uniform(0);
    this.current = buffers(this.profile);
    this.previous = high && source.transitionMs ? buffers(this.profile) : null;
    this.relief = high && source.relief ? reliefTexture() : null;
    this.shift = uniform(new Vector2());
    this.blend = uniform(1).onFrameUpdate(() => this.progress());
    this.teleport = view.radius * 0.25;
    const geometry = new CylinderGeometry(1, 1, 1, SEGMENTS, 1, true);
    const material = quality === 'original'
      ? originalHorizonMaterial(view, this.current.atlas, sun, this.sea, this.summit)
      : enhancedMaterial(view, this, sun, sky, densityScale / view.radius);
    this.mesh = new Mesh(geometry, material);
    this.mesh.name = 'macro-parallax-horizon';
    this.mesh.visible = this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
    this.mesh.raycast = () => {};
    this.mesh.userData.excludeFromOcclusion = true;
    applyReflectionParticipation(this.mesh, 'planar');
    view.mesh.add(this.mesh);
    const bytes = this.profile.pixels.byteLength + (this.profile.detail?.byteLength ?? 0);
    this.stats = { quality, bytes, allocatedBytes: bytes * (this.previous ? 2 : 1)
      + (this.relief?.image.data.byteLength ?? 0), generation: 0, uploads: 0 };
    this.reset();
  }

  reset() {
    this.mesh.visible = false;
    this.last = null;
    this.pending = null;
    this.mesh.position.set(0, 0, 0);
    this.transitionStart = null;
    this.shift.value.set(0, 0);
    this.blend.value = 1;
  }

  progress() {
    if (this.transitionStart === null) return 1;
    const t = (performance.now() - this.transitionStart) / this.config.transitionMs;
    if (t < 1) return t;
    this.transitionStart = null;
    this.shift.value.set(0, 0);
    this.summit.value = this.last.peak;
    return 1;
  }

  // Keep the live shells in canonical space until the replacement is complete.
  schedule(job, view) {
    const { originX, originZ, relief } = job;
    if (originX === view.builtOriginX && originZ === view.builtOriginZ) return;
    if (this.last) {
      const dx = this.last.x - originX, dz = this.last.z - originZ;
      if (Math.hypot(dx, dz) >= this.teleport) this.reset();
      else this.mesh.position.set(dx, 0, dz);
    }
    this.pending = { originX, originZ, relief };
  }

  advance(view, shouldYield) {
    const job = this.pending;
    if (!job) return;
    const start = performance.now();
    const deadline = start + this.config.sliceMs;
    const yieldSlice = shouldYield && this.profile.detail
      ? () => shouldYield() || performance.now() >= deadline : shouldYield;
    const done = this.profile.advance(job, view, yieldSlice);
    const duration = performance.now() - start;
    job.horizonMs = (job.horizonMs ?? 0) + duration;
    job.horizonWorst = Math.max(job.horizonWorst ?? 0, duration);
    if (done) {
      this.pending = null;
      this.mesh.position.set(0, 0, 0);
      this.publish(job);
    }
  }

  publish(job) {
    if (job.horizonCursor === undefined) return;
    const sea = job.relief.generator.seaLevel;
    const { originX: x, originZ: z, peakMeters: peak } = job;
    Object.assign(this.stats, { samples: job.horizonSamples, cpuMs: job.horizonMs,
      worstSliceMs: job.horizonWorst, generation: this.stats.generation + 1 });
    if (!job.hasHorizon) { this.reset(); return; }
    const old = this.last;
    const transition = this.previous && old && this.sea.value === sea
      && Math.hypot(old.x - x, old.z - z) < this.teleport;
    if (transition) {
      this.shift.value.set(old.x - x, old.z - z);
      upload(this.previous.atlas, this.current.atlas.image.data);
      upload(this.previous.detail, this.current.detail.image.data);
      this.stats.uploads += 2;
    } else this.shift.value.set(0, 0);
    this.transitionStart = transition ? performance.now() : null;
    this.blend.value = transition ? 0 : 1;
    this.summit.value = transition ? Math.max(peak, old.peak) : peak;
    this.last = { x, z, peak };
    this.sea.value = sea;
    upload(this.current.atlas, this.profile.pixels);
    if (this.current.detail) upload(this.current.detail, this.profile.detail);
    this.stats.uploads += this.current.detail ? 2 : 1;
    this.mesh.visible = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    for (const set of [this.current, this.previous]) {
      set?.atlas.dispose();
      set?.detail?.dispose();
    }
    this.relief?.dispose();
  }
}
