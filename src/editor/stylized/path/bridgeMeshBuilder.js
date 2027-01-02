import * as THREE from 'three/webgpu';
import { cutBlock, STONE_FACES } from '../../craft/CutStone.js';
import { hashCoords } from '../../locations/gen/propKit.js';

/** Geometry groups, in the order of the bridge's material array. */
export const BRIDGE_WOOD = 0;
export const BRIDGE_STONE = 1;

function clamp01(v) {
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function normalize(a) {
  const len = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / len, a[1] / len, a[2] / len];
}

/**
 * Batches every bridge in view into one indexed mesh with UVs in metres (the
 * long axis of each face on V, where the timber grain runs) and one geometry
 * group per material. Vertex colours carry the hue and the wet band at the
 * water line; the textures carry the grain, the normal and the roughness.
 * `bridgeSnow` is the snow that always lies where the bridge stands.
 */
export class BridgeMeshBuilder {
  constructor(anchorX = 0, anchorZ = 0) {
    this.anchorX = anchorX;
    this.anchorZ = anchorZ;
    this.positions = [];
    this.normals = [];
    this.colors = [];
    this.uvs = [];
    this.snows = [];
    this.snow = 0;
    this.groups = [[], []];
    this.waterSurface = NaN;
    this.bucket = BRIDGE_WOOD;
  }

  pushVertex(p, n, uv, rgb) {
    this.positions.push(p[0], p[1], p[2]);
    this.normals.push(n[0], n[1], n[2]);
    this.uvs.push(uv[0], uv[1]);
    this.snows.push(this.snow);
    const ws = this.waterSurface;
    const wet = Number.isFinite(ws) && p[1] < ws + 0.28 ? clamp01((ws + 0.28 - p[1]) / 0.55) : 0;
    const shade = (0.88 + 0.12 * Math.max(0, n[1])) * (1 - wet * 0.44);
    this.colors.push(rgb[0] * shade * (1 - wet * 0.08), rgb[1] * shade * (1 + wet * 0.04), rgb[2] * shade * (1 - wet * 0.06));
    return this.positions.length / 3 - 1;
  }

  pushTriangle(i0, i1, i2) {
    this.groups[this.bucket].push(i0, i1, i2);
  }

  pushQuad(a, b, c, d, rgb) {
    const n = normalize(cross(sub(b, a), sub(c, a)));
    const ab = sub(b, a);
    const ad = sub(d, a);
    const long = normalize(dot(ab, ab) >= dot(ad, ad) ? ab : ad);
    const across = normalize(cross(n, long));
    const base = this.positions.length / 3;
    for (const p of [a, b, c, d]) this.pushVertex(p, n, [dot(p, across), dot(p, long)], rgb);
    this.pushTriangle(base, base + 1, base + 2);
    this.pushTriangle(base, base + 2, base + 3);
  }

  /** Right-handed hexahedron: bottom `b00 b10 b11 b01`, top `t00 t10 t11 t01`. */
  pushHex(b00, b10, b11, b01, t00, t10, t11, t01, rgb) {
    this.pushQuad(t00, t01, t11, t10, rgb);
    this.pushQuad(b00, b10, b11, b01, rgb);
    this.pushQuad(b10, t10, t11, b11, rgb);
    this.pushQuad(b01, t01, t00, b00, rgb);
    this.pushQuad(b01, b11, t11, t01, rgb);
    this.pushQuad(b00, t00, t10, b10, rgb);
  }

  /** A hand-cut stone between eight corners, ordered as `pushHex` takes them. */
  pushStone(corners, rgb) {
    // Seeded by its place in the world, so a stone keeps its shape wherever the mesh is anchored.
    const [x, y, z] = corners[0], { points, normals } = cutBlock(corners, hashCoords(x + this.anchorX, y, z + this.anchorZ, 29));
    for (const face of STONE_FACES) {
      const [a, b, c, d = a] = face.map((point) => points[point]);
      const n = normalize(cross(sub(b, a), sub(c, a))), ab = sub(b, a), ad = sub(d, a);
      const long = normalize(dot(ab, ab) >= dot(ad, ad) ? ab : ad), across = normalize(cross(n, long));
      const ids = face.map((point) => this.pushVertex(points[point], normals[point], [dot(points[point], across), dot(points[point], long)], rgb));
      for (let index = 2; index < ids.length; index += 1) this.pushTriangle(ids[0], ids[index - 1], ids[index]);
    }
  }

  /** A round, smooth-shaded log from `p0` to `p1`, capped at both ends. */
  pushPrism(p0, p1, radius, rgb, sides = 8, radius1 = radius) {
    const axis = normalize(sub(p1, p0));
    const length = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    const ref = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = normalize(cross(axis, ref));
    const w = cross(axis, u);
    const ring0 = [];
    const ring1 = [];
    for (let i = 0; i <= sides; i += 1) {
      const angle = (i / sides) * Math.PI * 2;
      const n = [u[0] * Math.cos(angle) + w[0] * Math.sin(angle), u[1] * Math.cos(angle) + w[1] * Math.sin(angle),
        u[2] * Math.cos(angle) + w[2] * Math.sin(angle)];
      const around = angle * (radius + radius1) * 0.5;
      ring0.push(this.pushVertex([p0[0] + n[0] * radius, p0[1] + n[1] * radius, p0[2] + n[2] * radius], n, [around, 0], rgb));
      ring1.push(this.pushVertex([p1[0] + n[0] * radius1, p1[1] + n[1] * radius1, p1[2] + n[2] * radius1], n, [around, length], rgb));
    }
    for (let i = 0; i < sides; i += 1) {
      this.pushTriangle(ring0[i], ring0[i + 1], ring1[i + 1]);
      this.pushTriangle(ring0[i], ring1[i + 1], ring1[i]);
    }
    this.pushCap(p1, axis, u, w, radius1, rgb, sides, false);
    this.pushCap(p0, axis, u, w, radius, rgb, sides, true);
  }

  pushCap(center, axis, u, w, radius, rgb, sides, flip) {
    const n = flip ? [-axis[0], -axis[1], -axis[2]] : axis;
    const mid = this.pushVertex(center, n, [0, 0], rgb);
    const ring = [];
    for (let i = 0; i <= sides; i += 1) {
      const angle = (i / sides) * Math.PI * 2;
      const c = Math.cos(angle) * radius;
      const s = Math.sin(angle) * radius;
      ring.push(this.pushVertex([center[0] + u[0] * c + w[0] * s, center[1] + u[1] * c + w[1] * s,
        center[2] + u[2] * c + w[2] * s], n, [c, s], rgb));
    }
    for (let i = 0; i < sides; i += 1) {
      if (flip) this.pushTriangle(mid, ring[i + 1], ring[i]);
      else this.pushTriangle(mid, ring[i], ring[i + 1]);
    }
  }

  toWorld(bridge, along, y, lateral) {
    return [
      (bridge.startX - this.anchorX) + bridge.dirX * along + bridge.perpX * lateral,
      y,
      (bridge.startZ - this.anchorZ) + bridge.dirZ * along + bridge.perpZ * lateral,
    ];
  }

  addBeamSegment(bridge, a0, y0Bot, y0Top, w0, w1, a1, y1Bot, y1Top, w2, w3, rgb, cut = false) {
    const corners = [
      this.toWorld(bridge, a0, y0Bot, w0), this.toWorld(bridge, a1, y1Bot, w2),
      this.toWorld(bridge, a1, y1Bot, w3), this.toWorld(bridge, a0, y0Bot, w1),
      this.toWorld(bridge, a0, y0Top, w0), this.toWorld(bridge, a1, y1Top, w2),
      this.toWorld(bridge, a1, y1Top, w3), this.toWorld(bridge, a0, y0Top, w1),
    ];
    if (cut) this.pushStone(corners, rgb); else this.pushHex(...corners, rgb);
  }

  addBox(bridge, alongCenter, halfLen, yBot, yTop, latCenter, halfLat, rgb) {
    this.addBeamSegment(
      bridge,
      alongCenter - halfLen, yBot, yTop, latCenter - halfLat, latCenter + halfLat,
      alongCenter + halfLen, yBot, yTop, latCenter - halfLat, latCenter + halfLat,
      rgb,
    );
  }

  /** A log between two bridge-space points `(along, y, lateral)`. */
  addLog(bridge, from, to, radius, rgb, sides = 8, radiusTo = radius) {
    this.pushPrism(this.toWorld(bridge, ...from), this.toWorld(bridge, ...to), radius, rgb, sides, radiusTo);
  }

  build() {
    const [wood, stone] = this.groups;
    if (!wood.length && !stone.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute('bridgeSnow', new THREE.Float32BufferAttribute(this.snows, 1));
    geometry.setIndex([...wood, ...stone]);
    geometry.addGroup(0, wood.length, BRIDGE_WOOD);
    geometry.addGroup(wood.length, stone.length, BRIDGE_STONE);
    geometry.computeBoundingSphere();
    return geometry;
  }
}
