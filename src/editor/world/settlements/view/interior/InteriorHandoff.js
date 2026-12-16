import { BufferAttribute, BufferGeometry, Mesh } from 'three/webgpu';
import { mix, step, uniform } from 'three/tsl';
import { orientedScreenDitherThreshold } from '../../../../stylized/lod/screenDither.js';

const ARRIVING = 1, DEPARTING = -1;

/**
 * Dissolves the standard furnishing of one room into its detailed frame and back.
 * Every pixel belongs to exactly one of the two, so neither holes nor double
 * brightness appear. Settled rooms use their ordinary materials and pay nothing.
 */
export class InteriorHandoff {
  constructor({ seconds, maxStep }) {
    if (![seconds, maxStep].every(n => Number.isFinite(n) && n > 0)) throw new Error('Invalid interior handoff settings');
    this.seconds = seconds;
    this.maxStep = maxStep;
    /** Share of pixels that show the detailed frame. One room is exchanged at a time. */
    this.coverage = uniform(0);
    this.direction = uniform(ARRIVING).onObjectUpdate(({ object }) => object.userData.handoff);
  }

  get settled() { return this.coverage.value === 1; }

  begin(now) {
    this.coverage.value = 0;
    this.at = now;
  }

  /** Move toward the detailed (1) or standard (0) room. A long frame cannot skip the dissolve. Returns whether it got there. */
  advance(target, now) {
    const elapsed = Math.min(this.maxStep, Math.max(0, (now - this.at) / 1000));
    this.at = now;
    const moved = this.coverage.value + (target ? elapsed : -elapsed) / this.seconds;
    this.coverage.value = Math.min(1, Math.max(0, moved));
    return this.coverage.value === target;
  }

  /** Kept with the site's materials, so a revisit reuses the compiled pipeline. */
  material(source, materials) {
    const key = `${source.name}-handoff`;
    let material = materials.get(key);
    if (!material) {
      material = source.clone();
      material.name = key;
      const { coverage, direction } = this;
      const share = mix(coverage.oneMinus(), coverage, step(0, direction));
      material.maskNode = share.greaterThanEqual(orientedScreenDitherThreshold(uniform(0), direction));
      materials.set(key, material);
    }
    return material;
  }

  arriving(mesh, materials) {
    return this.mesh(mesh.geometry, mesh, ARRIVING, materials);
  }

  departing(batch, range, materials) {
    return this.mesh(roomGeometry(batch.geometry, range), batch, DEPARTING, materials);
  }

  mesh(geometry, source, direction, materials) {
    const mesh = new Mesh(geometry, this.material(source.material, materials));
    mesh.name = mesh.material.name;
    mesh.matrixAutoUpdate = false;
    Object.assign(mesh.userData, { handoff: direction, skipWarmup: true });
    return mesh;
  }
}

/** One room's triangles out of a shared batch, with buffers of their own to free. */
export function roomGeometry({ index, attributes }, { start, count }) {
  const indices = index.array.slice(start, start + count);
  let low = Infinity, high = 0;
  for (const vertex of indices) {
    if (vertex < low) low = vertex;
    if (vertex > high) high = vertex;
  }
  for (let i = 0; i < count; i++) indices[i] -= low;
  const geometry = new BufferGeometry().setIndex(new BufferAttribute(indices, 1));
  for (const [name, { array, itemSize, normalized }] of Object.entries(attributes)) {
    geometry.setAttribute(name, new BufferAttribute(array.slice(low * itemSize, (high + 1) * itemSize), itemSize, normalized));
  }
  geometry.computeBoundingSphere();
  return geometry;
}
