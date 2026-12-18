/**
 * Deterministic glTF 2.0 geometry and skeletal-bird builder for repo-local fallback assets.
 * Uses only @gltf-transform/core (already in package.json) and guarantees welded,
 * non-degenerate triangles with unit normals so gltfpack preserves exact triangle counts.
 */
import { Accessor, Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

/** Mulberry32 deterministic PRNG so regenerated fallback GLBs are reproducible. */
export function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Collects indexed triangles for one material slot and writes a clean glTF primitive. */
export class PrimitiveBuilder {
  constructor(materialSpec) {
    this.materialSpec = materialSpec;
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.colors = [];
    this.joints = [];
    this.weights = [];
    this.indices = [];
    this.skinned = false;
  }

  vertex(x, y, z, nx, ny, nz, u, v, r = 1, g = 1, b = 1, joint = null, weight = null) {
    const len = Math.hypot(nx, ny, nz) || 1;
    const index = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.normals.push(nx / len, ny / len, nz / len);
    this.uvs.push(u, v);
    this.colors.push(r, g, b, 1);
    if (joint) {
      this.skinned = true;
      this.joints.push(joint[0], joint[1], joint[2], joint[3]);
      this.weights.push(weight[0], weight[1], weight[2], weight[3]);
    }
    return index;
  }

  tri(a, b, c) {
    if (a === b || b === c || a === c) return;
    const ax = this.positions[a * 3], ay = this.positions[a * 3 + 1], az = this.positions[a * 3 + 2];
    const bx = this.positions[b * 3], by = this.positions[b * 3 + 1], bz = this.positions[b * 3 + 2];
    const cx = this.positions[c * 3], cy = this.positions[c * 3 + 1], cz = this.positions[c * 3 + 2];
    const ex = bx - ax, ey = by - ay, ez = bz - az;
    const fx = cx - ax, fy = cy - ay, fz = cz - az;
    const area2 = Math.hypot(ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx);
    if (area2 < 1e-8) return;
    this.indices.push(a, b, c);
  }

  quad(a, b, c, d) {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  /** Recompute smooth per-vertex normals from triangle faces so shading is crisp. */
  recomputeNormals() {
    this.normals.fill(0);
    for (let i = 0; i < this.indices.length; i += 3) {
      const a = this.indices[i] * 3, b = this.indices[i + 1] * 3, c = this.indices[i + 2] * 3;
      const ex = this.positions[b] - this.positions[a];
      const ey = this.positions[b + 1] - this.positions[a + 1];
      const ez = this.positions[b + 2] - this.positions[a + 2];
      const fx = this.positions[c] - this.positions[a];
      const fy = this.positions[c + 1] - this.positions[a + 1];
      const fz = this.positions[c + 2] - this.positions[a + 2];
      const nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
      for (const k of [a, b, c]) {
        this.normals[k] += nx;
        this.normals[k + 1] += ny;
        this.normals[k + 2] += nz;
      }
    }
    for (let i = 0; i < this.normals.length; i += 3) {
      const len = Math.hypot(this.normals[i], this.normals[i + 1], this.normals[i + 2]);
      if (len > 1e-8) {
        this.normals[i] /= len;
        this.normals[i + 1] /= len;
        this.normals[i + 2] /= len;
      } else {
        this.normals[i] = 0;
        this.normals[i + 1] = 1;
        this.normals[i + 2] = 0;
      }
    }
  }
}

/** Adds one curved, tapered grass or reed blade with root-to-tip shading and a single tip vertex. */
export function addGrassBlade(builder, {
  baseX, baseZ, yaw, lean, height, width, segments = 4, arch = 0.35,
  rootColor = [0.32, 0.42, 0.22], tipColor = [0.78, 0.88, 0.56],
}) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const sideX = -sin, sideZ = cos;
  const rows = [];
  for (let s = 0; s < segments; s++) {
    const t = s / segments;
    const curve = t * t * arch + t * lean;
    const y = Math.max(0, height * Math.sin(t * Math.PI * 0.5) * (1 - 0.12 * curve));
    const reach = height * curve * 0.48;
    const cx = baseX + cos * reach;
    const cz = baseZ + sin * reach;
    const halfW = Math.max(0.0025, width * 0.5 * (1 - 0.82 * t * t));
    const r = rootColor[0] + (tipColor[0] - rootColor[0]) * t;
    const g = rootColor[1] + (tipColor[1] - rootColor[1]) * t;
    const b = rootColor[2] + (tipColor[2] - rootColor[2]) * t;
    const left = builder.vertex(cx - sideX * halfW, y, cz - sideZ * halfW, 0, 1, 0, 0, t, r, g, b);
    const right = builder.vertex(cx + sideX * halfW, y, cz + sideZ * halfW, 0, 1, 0, 1, t, r, g, b);
    rows.push([left, right]);
  }
  const tipCurve = arch + lean;
  const tipY = Math.max(0.01, height * (1 - 0.12 * tipCurve));
  const tipReach = height * tipCurve * 0.48;
  const tip = builder.vertex(
    baseX + cos * tipReach, tipY, baseZ + sin * tipReach,
    0, 1, 0, 0.5, 1, tipColor[0], tipColor[1], tipColor[2],
  );
  for (let s = 0; s < rows.length - 1; s++) {
    builder.quad(rows[s][0], rows[s][1], rows[s + 1][1], rows[s + 1][0]);
  }
  const last = rows[rows.length - 1];
  builder.tri(last[0], last[1], tip);
}

/** Adds one lanceolate broadleaf or petal starting at (bx, by, bz) tilted along yaw and pitch. */
export function addLeaf(builder, {
  bx, by, bz, yaw, pitch, length, width,
  baseColor = [0.45, 0.55, 0.3], tipColor = [0.72, 0.82, 0.48],
}) {
  const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch), sinP = Math.sin(pitch);
  const dirX = cosY * cosP, dirY = sinP, dirZ = sinY * cosP;
  const sideX = -sinY, sideZ = cosY;
  const midX = bx + dirX * length * 0.48, midY = Math.max(0, by + dirY * length * 0.48 + length * 0.06);
  const midZ = bz + dirZ * length * 0.48;
  const tipX = bx + dirX * length, tipY = Math.max(0, by + dirY * length * 0.85);
  const tipZ = bz + dirZ * length;
  const mr = (baseColor[0] + tipColor[0]) * 0.5;
  const mg = (baseColor[1] + tipColor[1]) * 0.5;
  const mb = (baseColor[2] + tipColor[2]) * 0.5;
  const v0 = builder.vertex(bx, Math.max(0, by), bz, 0, 1, 0, 0.5, 0, ...baseColor);
  const vl = builder.vertex(midX - sideX * width * 0.5, midY, midZ - sideZ * width * 0.5, 0, 1, 0, 0, 0.5, mr, mg, mb);
  const vr = builder.vertex(midX + sideX * width * 0.5, midY, midZ + sideZ * width * 0.5, 0, 1, 0, 1, 0.5, mr, mg, mb);
  const vt = builder.vertex(tipX, tipY, tipZ, 0, 1, 0, 0.5, 1, ...tipColor);
  builder.tri(v0, vr, vl);
  builder.tri(vl, vr, vt);
}

/** Builds a glTF Document from one or more PrimitiveBuilders and returns GLB bytes. */
export async function buildStaticGlb({ nodeName, primitives, extras = {} }) {
  const doc = new Document();
  const root = doc.getRoot();
  root.getAsset().generator = 'SimCity-DnD fallback asset builder';
  root.getAsset().extras = extras;
  const buffer = doc.createBuffer();
  const scene = doc.createScene(nodeName);
  const mesh = doc.createMesh(nodeName);

  for (const primBuilder of primitives) {
    primBuilder.recomputeNormals();
    const spec = primBuilder.materialSpec;
    const mat = doc.createMaterial(spec.name)
      .setBaseColorFactor(spec.baseColor ?? [1, 1, 1, 1])
      .setMetallicFactor(spec.metallic ?? 0)
      .setRoughnessFactor(spec.roughness ?? 0.85)
      .setDoubleSided(spec.doubleSided !== false);
    const prim = doc.createPrimitive()
      .setMaterial(mat)
      .setAttribute('POSITION', doc.createAccessor().setType(Accessor.Type.VEC3).setArray(new Float32Array(primBuilder.positions)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType(Accessor.Type.VEC3).setArray(new Float32Array(primBuilder.normals)).setBuffer(buffer))
      .setAttribute('TEXCOORD_0', doc.createAccessor().setType(Accessor.Type.VEC2).setArray(new Float32Array(primBuilder.uvs)).setBuffer(buffer))
      .setAttribute('COLOR_0', doc.createAccessor().setType(Accessor.Type.VEC4).setArray(new Float32Array(primBuilder.colors)).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType(Accessor.Type.SCALAR).setArray(new Uint16Array(primBuilder.indices)).setBuffer(buffer));
    mesh.addPrimitive(prim);
  }
  const node = doc.createNode(nodeName).setMesh(mesh);
  scene.addChild(node);
  root.setDefaultScene(scene);
  return Buffer.from(await io.writeBinary(doc));
}

function quatZ(radians) {
  const half = radians * 0.5;
  return [0, 0, Math.sin(half), Math.cos(half)];
}

/** Builds a rigged, wing-flapping flying bird GLB (+Z forward, wings along ±X). */
export async function buildBirdGlb({
  species, clipName, duration, wingSpan, bodyLength,
  bodyColor, wingColor, beakColor, flapAmplitude = 0.52,
}) {
  const doc = new Document();
  const root = doc.getRoot();
  root.getAsset().generator = 'SimCity-DnD fallback wildlife builder';
  root.getAsset().extras = { runtimeSpecies: species, runtimeClip: clipName, fallbackSource: 'scripts/build-fallback-assets.mjs' };
  const buffer = doc.createBuffer();
  const scene = doc.createScene(`${species}_scene`);

  // 7-joint rig: 0=root, 1..3=left wing (inner, mid, tip), 4..6=right wing (inner, mid, tip).
  const seg = wingSpan * 0.5 / 3;
  const jRoot = doc.createNode('root').setTranslation([0, 0, 0]);
  const jL1 = doc.createNode('wing_l_inner').setTranslation([seg * 0.25, 0.04, 0.06]);
  const jL2 = doc.createNode('wing_l_mid').setTranslation([seg, 0, -0.04]);
  const jL3 = doc.createNode('wing_l_tip').setTranslation([seg, 0, -0.08]);
  const jR1 = doc.createNode('wing_r_inner').setTranslation([-seg * 0.25, 0.04, 0.06]);
  const jR2 = doc.createNode('wing_r_mid').setTranslation([-seg, 0, -0.04]);
  const jR3 = doc.createNode('wing_r_tip').setTranslation([-seg, 0, -0.08]);
  jRoot.addChild(jL1).addChild(jR1);
  jL1.addChild(jL2); jL2.addChild(jL3);
  jR1.addChild(jR2); jR2.addChild(jR3);

  const joints = [jRoot, jL1, jL2, jL3, jR1, jR2, jR3];
  const worldPositions = [
    [0, 0, 0],
    [seg * 0.25, 0.04, 0.06], [seg * 1.25, 0.04, 0.02], [seg * 2.25, 0.04, -0.06],
    [-seg * 0.25, 0.04, 0.06], [-seg * 1.25, 0.04, 0.02], [-seg * 2.25, 0.04, -0.06],
  ];
  const ibm = new Float32Array(joints.length * 16);
  for (let i = 0; i < joints.length; i++) {
    const o = i * 16;
    ibm[o] = 1; ibm[o + 5] = 1; ibm[o + 10] = 1; ibm[o + 15] = 1;
    ibm[o + 12] = -worldPositions[i][0];
    ibm[o + 13] = -worldPositions[i][1];
    ibm[o + 14] = -worldPositions[i][2];
  }
  const skin = doc.createSkin(`${species}_skin`)
    .setSkeleton(jRoot)
    .setInverseBindMatrices(doc.createAccessor().setType(Accessor.Type.MAT4).setArray(ibm).setBuffer(buffer));
  for (const j of joints) skin.addJoint(j);

  const body = new PrimitiveBuilder({ name: `${species}_body`, baseColor: bodyColor, roughness: 0.72, doubleSided: true });
  const wings = new PrimitiveBuilder({ name: `${species}_wings`, baseColor: wingColor, roughness: 0.78, doubleSided: true });
  const beak = new PrimitiveBuilder({ name: `${species}_beak`, baseColor: beakColor, roughness: 0.5, doubleSided: false });

  // Streamlined fuselage (lofts along Z from tail to head, skinned to root joint 0).
  const halfL = bodyLength * 0.5;
  const rings = [
    { z: -halfL * 1.15, rx: 0.16 * bodyLength, ry: 0.02 * bodyLength, y: 0.02 },
    { z: -halfL * 0.6, rx: 0.07 * bodyLength, ry: 0.06 * bodyLength, y: 0.0 },
    { z: 0.0, rx: 0.12 * bodyLength, ry: 0.11 * bodyLength, y: 0.0 },
    { z: halfL * 0.55, rx: 0.09 * bodyLength, ry: 0.09 * bodyLength, y: 0.03 },
    { z: halfL * 0.9, rx: 0.06 * bodyLength, ry: 0.065 * bodyLength, y: 0.05 },
  ];
  const sides = 8;
  const ringVerts = rings.map((ring, ri) => Array.from({ length: sides }, (_, si) => {
    const a = (si / sides) * Math.PI * 2;
    return body.vertex(
      Math.cos(a) * ring.rx, ring.y + Math.sin(a) * ring.ry, ring.z,
      Math.cos(a), Math.sin(a), 0, si / sides, ri / (rings.length - 1),
      1, 1, 1, [0, 0, 0, 0], [1, 0, 0, 0],
    );
  }));
  for (let ri = 0; ri < ringVerts.length - 1; ri++) {
    for (let si = 0; si < sides; si++) {
      const next = (si + 1) % sides;
      body.quad(ringVerts[ri][si], ringVerts[ri][next], ringVerts[ri + 1][next], ringVerts[ri + 1][si]);
    }
  }
  const headTip = body.vertex(0, 0.05, halfL * 1.02, 0, 0, 1, 0.5, 1, 1, 1, 1, [0, 0, 0, 0], [1, 0, 0, 0]);
  const tailTip = body.vertex(0, 0.02, -halfL * 1.32, 0, 0, -1, 0.5, 0, 0.9, 0.9, 0.9, [0, 0, 0, 0], [1, 0, 0, 0]);
  for (let si = 0; si < sides; si++) {
    const next = (si + 1) % sides;
    body.tri(ringVerts[ringVerts.length - 1][si], ringVerts[ringVerts.length - 1][next], headTip);
    body.tri(ringVerts[0][next], ringVerts[0][si], tailTip);
  }

  // Beak pyramid extending +Z from head.
  const bBase = [
    beak.vertex(0, 0.075, halfL * 0.92, 0, 1, 0, 0.5, 0, 1, 1, 1, [0, 0, 0, 0], [1, 0, 0, 0]),
    beak.vertex(0.03 * bodyLength, 0.04, halfL * 0.92, 1, 0, 0, 1, 0, 1, 1, 1, [0, 0, 0, 0], [1, 0, 0, 0]),
    beak.vertex(0, 0.02, halfL * 0.92, 0, -1, 0, 0.5, 0, 1, 1, 1, [0, 0, 0, 0], [1, 0, 0, 0]),
    beak.vertex(-0.03 * bodyLength, 0.04, halfL * 0.92, -1, 0, 0, 0, 0, 1, 1, 1, [0, 0, 0, 0], [1, 0, 0, 0]),
  ];
  const bTip = beak.vertex(0, 0.04, halfL * 1.24, 0, 0, 1, 0.5, 1, 1, 1, 1, [0, 0, 0, 0], [1, 0, 0, 0]);
  for (let i = 0; i < 4; i++) beak.tri(bBase[i], bBase[(i + 1) % 4], bTip);

  // Swept cambered left (+X, joints 1,2,3) and right (-X, joints 4,5,6) wings.
  const stations = [
    { x: seg * 0.15, zLead: 0.24 * bodyLength, zTrail: -0.22 * bodyLength, y: 0.04, jOff: 0 },
    { x: seg * 0.9, zLead: 0.22 * bodyLength, zTrail: -0.24 * bodyLength, y: 0.07, jOff: 1 },
    { x: seg * 1.85, zLead: 0.14 * bodyLength, zTrail: -0.22 * bodyLength, y: 0.06, jOff: 2 },
    { x: seg * 2.75, zLead: 0.02 * bodyLength, zTrail: -0.18 * bodyLength, y: 0.04, jOff: 3 },
    { x: seg * 3.15, zLead: -0.10 * bodyLength, zTrail: -0.16 * bodyLength, y: 0.03, jOff: 3 },
  ];
  for (const [sign, baseJoint] of [[1, 1], [-1, 4]]) {
    const cols = stations.map((st, si) => {
      const joint = st.jOff === 0 ? [0, baseJoint, 0, 0] : [baseJoint + st.jOff - 1, 0, 0, 0];
      const weight = st.jOff === 0 ? [0.5, 0.5, 0, 0] : [1, 0, 0, 0];
      const u = si / (stations.length - 1);
      const shade = 1 - 0.18 * u;
      return [
        wings.vertex(sign * st.x, st.y, st.zLead, 0, 1, 0, u, 0, shade, shade, shade, joint, weight),
        wings.vertex(sign * st.x, st.y + 0.02, (st.zLead + st.zTrail) * 0.5, 0, 1, 0, u, 0.5, shade, shade, shade, joint, weight),
        wings.vertex(sign * st.x, st.y - 0.01, st.zTrail, 0, 1, 0, u, 1, shade * 0.85, shade * 0.85, shade * 0.85, joint, weight),
      ];
    });
    for (let si = 0; si < cols.length - 1; si++) {
      for (let k = 0; k < 2; k++) {
        if (sign > 0) wings.quad(cols[si][k], cols[si][k + 1], cols[si + 1][k + 1], cols[si + 1][k]);
        else wings.quad(cols[si][k], cols[si + 1][k], cols[si + 1][k + 1], cols[si][k + 1]);
      }
    }
  }

  const mesh = doc.createMesh(`${species}_mesh`);
  for (const pb of [body, wings, beak]) {
    pb.recomputeNormals();
    const spec = pb.materialSpec;
    const mat = doc.createMaterial(spec.name)
      .setBaseColorFactor(spec.baseColor)
      .setMetallicFactor(0)
      .setRoughnessFactor(spec.roughness)
      .setDoubleSided(spec.doubleSided);
    const prim = doc.createPrimitive()
      .setMaterial(mat)
      .setAttribute('POSITION', doc.createAccessor().setType(Accessor.Type.VEC3).setArray(new Float32Array(pb.positions)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType(Accessor.Type.VEC3).setArray(new Float32Array(pb.normals)).setBuffer(buffer))
      .setAttribute('TEXCOORD_0', doc.createAccessor().setType(Accessor.Type.VEC2).setArray(new Float32Array(pb.uvs)).setBuffer(buffer))
      .setAttribute('COLOR_0', doc.createAccessor().setType(Accessor.Type.VEC4).setArray(new Float32Array(pb.colors)).setBuffer(buffer))
      .setAttribute('JOINTS_0', doc.createAccessor().setType(Accessor.Type.VEC4).setArray(new Uint8Array(pb.joints)).setBuffer(buffer))
      .setAttribute('WEIGHTS_0', doc.createAccessor().setType(Accessor.Type.VEC4).setArray(new Float32Array(pb.weights)).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType(Accessor.Type.SCALAR).setArray(new Uint16Array(pb.indices)).setBuffer(buffer));
    mesh.addPrimitive(prim);
  }

  const meshNode = doc.createNode(`${species}_model`).setMesh(mesh).setSkin(skin);
  scene.addChild(jRoot).addChild(meshNode);

  // Cyclic wing-flap animation with progressive outer-wing phase lag.
  const keys = 16;
  const times = new Float32Array(keys + 1);
  for (let i = 0; i <= keys; i++) times[i] = (i / keys) * duration;
  const timeAccessor = doc.createAccessor().setType(Accessor.Type.SCALAR).setArray(times).setBuffer(buffer);
  const anim = doc.createAnimation(clipName);
  const cycles = species === 'crow' ? 3 : 1;
  const wingJointSpecs = [
    [jL1, 1, flapAmplitude, 0.0],
    [jL2, 1, flapAmplitude * 0.55, 0.45],
    [jL3, 1, flapAmplitude * 0.35, 0.9],
    [jR1, -1, flapAmplitude, 0.0],
    [jR2, -1, flapAmplitude * 0.55, 0.45],
    [jR3, -1, flapAmplitude * 0.35, 0.9],
  ];
  for (const [jointNode, sign, amp, lag] of wingJointSpecs) {
    const quats = new Float32Array((keys + 1) * 4);
    for (let i = 0; i <= keys; i++) {
      const phase = (i / keys) * Math.PI * 2 * cycles - lag;
      const q = quatZ(sign * Math.sin(phase) * amp);
      quats.set(q, i * 4);
    }
    const out = doc.createAccessor().setType(Accessor.Type.VEC4).setArray(quats).setBuffer(buffer);
    const sampler = doc.createAnimationSampler().setInput(timeAccessor).setOutput(out);
    anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(jointNode).setTargetPath('rotation').setSampler(sampler));
  }

  root.setDefaultScene(scene);
  return Buffer.from(await io.writeBinary(doc));
}
