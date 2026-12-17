import { Box3, BufferAttribute, BufferGeometry, Mesh, Sphere, Vector3 } from 'three/webgpu';
import { applyReflectionParticipation } from '../../../render/visibility/RenderPassParticipation.js';

const point = new Vector3();

function include(box, positions, lifts, index) {
  point.fromArray(positions, index * 3);
  box.expandByPoint(point);
  point.y -= lifts[index];
  box.expandByPoint(point);
}

/** Fixed-capacity double-buffered indices. Vertices are shared with the regional mesh. */
class VistaSector {
  constructor(parent, material, cells, vertexCount) {
    const geometry = new BufferGeometry();
    for (const [name, attribute] of Object.entries(parent.geometry.attributes)) geometry.setAttribute(name, attribute);
    const Index = vertexCount > 65535 ? Uint32Array : Uint16Array;
    this.indices = new Index(cells * 12);
    geometry.setIndex(new BufferAttribute(new Index(this.indices.length), 1));
    geometry.setDrawRange(0, 0);
    geometry.boundingSphere = new Sphere();
    geometry.boundingBox = new Box3();
    this.bounds = new Box3();
    this.mesh = new Mesh(geometry, material);
    this.mesh.name = 'macro-far-terrain-vista';
    this.mesh.renderOrder = parent.renderOrder;
    this.mesh.userData.excludeFromOcclusion = true;
    this.mesh.raycast = () => {};
    applyReflectionParticipation(this.mesh, 'planar');
    parent.add(this.mesh);
  }

  triangle(a, b, c) {
    this.indices[this.count++] = a;
    this.indices[this.count++] = b;
    this.indices[this.count++] = c;
  }

  // Each angular edge is split once for both adjoining cells, including the wrap.
  cell(a, b, c, d, inner, outer, positions, lifts) {
    include(this.bounds, positions, lifts, a);
    include(this.bounds, positions, lifts, b);
    include(this.bounds, positions, lifts, c);
    include(this.bounds, positions, lifts, d);
    if (inner) include(this.bounds, positions, lifts, inner);
    if (outer) include(this.bounds, positions, lifts, outer);
    this.triangle(a, c, inner || b);
    if (inner) this.triangle(inner, c, outer || b);
    if (inner && outer) this.triangle(inner, outer, b);
    if (outer && !inner) this.triangle(b, c, outer);
    this.triangle(b, outer || c, d);
  }

  publish() {
    const geometry = this.mesh.geometry;
    geometry.index.array.set(this.indices.subarray(0, this.count));
    geometry.index.clearUpdateRanges();
    geometry.index.addUpdateRange(0, this.count);
    geometry.index.needsUpdate = true;
    geometry.setDrawRange(0, this.count);
    geometry.boundingBox.copy(this.bounds).getBoundingSphere(geometry.boundingSphere);
  }
}

export class VistaSectors {
  constructor(view, split, material) {
    this.split = split;
    this.material = material;
    const spokes = view.angularResolution;
    const count = view.vistaConfig.sectors;
    const rows = view.radialResolution - split - 1;
    this.bySpoke = [];
    this.parts = [];
    for (let i = 0; i < count; i++) {
      const first = Math.floor(i * spokes / count);
      const end = Math.floor((i + 1) * spokes / count);
      const sector = new VistaSector(view.mesh, material, (end - first) * rows, view.snow.length);
      this.parts.push(sector);
      for (let s = first; s < end; s++) this.bySpoke.push(sector);
    }
    this.midpoints = new Uint32Array(spokes * 2);
    this.begin();
  }

  begin() {
    this.midpoints.fill(0);
    this.added = 0;
    for (const part of this.parts) {
      part.bounds.makeEmpty();
      part.count = 0;
    }
  }

  append(view, ring, spoke, midpoint) {
    const n = view.angularResolution;
    const c = ring * n + spoke;
    const d = ring * n + (spoke + 1) % n;
    const slot = ring % 2 * n;
    const inner = this.midpoints[n - slot + spoke];
    this.midpoints[slot + spoke] = midpoint;
    this.bySpoke[spoke].cell(c - n, d - n, c, d, inner, midpoint,
      view.pendingPositions, view.pendingLift);
  }

  publish() {
    let triangles = 0;
    for (const part of this.parts) {
      part.publish();
      triangles += part.count / 3;
    }
    this.stats = { sectors: this.parts.length, extraVertices: this.added, triangles };
  }

  get stagingBytes() {
    return this.parts.reduce((sum, part) => sum + part.indices.byteLength, this.midpoints.byteLength);
  }

  dispose() {
    for (const part of this.parts) {
      part.mesh.removeFromParent();
      part.mesh.geometry.dispose();
    }
    this.material.dispose();
  }
}
