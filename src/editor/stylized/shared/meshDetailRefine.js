import * as THREE from 'three/webgpu';

const SMOOTH_MIN_DOT = 0.15;
const SMOOTH_MIN_DOT_SQ = SMOOTH_MIN_DOT * SMOOTH_MIN_DOT;
const INV_CAVITY_RADIUS = 1.0 / 0.34;
// cavityAO = Math.max(0.62, 1.0 - Math.min(0.38, occ * 0.036)); once occ >= 0.38 / 0.036, it is saturated.
const MAX_USEFUL_OCC = 0.38 / 0.036;
const PAIR_STRIDE = 0x1000000; // 16,777,216 — exact safe integer packing for two 24-bit indices.

export function smoothstep(edge0, edge1, x) {
  if (edge1 === edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function countGeometryTriangles(geometry) {
  if (!geometry) return 0;
  if (geometry.index) return Math.floor(geometry.index.count / 3);
  const pos = geometry.attributes?.position;
  return pos ? Math.floor(pos.count / 3) : 0;
}

function posKey(x, y, z) {
  const qx = Math.round(x * 1e4);
  const qy = Math.round(y * 1e4);
  const qz = Math.round(z * 1e4);
  if (qx > -65536 && qx < 65536 && qy > -65536 && qy < 65536 && qz > -65536 && qz < 65536) {
    return (qx + 65536) * 0x400000000 + (qy + 65536) * 0x20000 + (qz + 65536);
  }
  return `${qx},${qy},${qz}`;
}

function packPairKey(a, b) {
  return a <= b ? a * PAIR_STRIDE + b : b * PAIR_STRIDE + a;
}

function packCellKey(cx, cy, cz) {
  if (cx > -65536 && cx < 65536 && cy > -65536 && cy < 65536 && cz > -65536 && cz < 65536) {
    return (cx + 65536) * 0x400000000 + (cy + 65536) * 0x20000 + (cz + 65536);
  }
  return `${cx},${cy},${cz}`;
}

function aoCacheKey(x, y, z, nx, ny, nz) {
  const qx = Math.round(x * 1e3);
  const qy = Math.round(y * 1e3);
  const qz = Math.round(z * 1e3);
  const qnx = Math.round(nx * 2);
  const qny = Math.round(ny * 2);
  const qnz = Math.round(nz * 2);
  if (
    qx > -16384 && qx < 16384
    && qy > -16384 && qy < 16384
    && qz > -16384 && qz < 16384
    && qnx >= -2 && qnx <= 2
    && qny >= -2 && qny <= 2
    && qnz >= -2 && qnz <= 2
  ) {
    const nCode = (qnx + 2) * 25 + (qny + 2) * 5 + (qnz + 2); // 0..124 (< 128)
    const pCode = (qx + 16384) * 0x40000000 + (qy + 16384) * 0x8000 + (qz + 16384); // < 2^45
    return pCode * 128 + nCode; // < 2^52 (exact IEEE-754 safe integer)
  }
  return `${qx},${qy},${qz},${qnx},${qny},${qnz}`;
}

function triAreaSq(ax, ay, az, bx, by, bz, cx, cy, cz) {
  const ux = bx - ax, uy = by - ay, uz = bz - az;
  const vx = cx - ax, vy = cy - ay, vz = cz - az;
  const cxp = uy * vz - uz * vy;
  const cyp = uz * vx - ux * vz;
  const czp = ux * vy - uy * vx;
  return (cxp * cxp + cyp * cyp + czp * czp) * 0.25;
}

function noise3(x, y, z, seed = 1, freq = 9.0) {
  const s = seed * 0.173;
  const n1 = Math.sin(x * freq + y * (freq * 0.67) + z * (freq * 0.53) + s)
    * Math.cos(y * (freq * 1.13) - z * (freq * 0.89) + s * 0.6);
  const n2 = Math.sin(x * (freq * 2.11) - z * (freq * 1.77) + y * (freq * 1.37) + s * 1.4) * 0.45;
  const n3 = Math.cos(y * (freq * 3.43) + x * (freq * 2.91) + z * (freq * 2.57) - s * 1.1) * 0.22;
  return (n1 + n2 + n3) / 1.67;
}

/**
 * Conformal 1->4 / 1->2 / 1->3 midpoint subdivision keeping every shared geometric edge
 * watermark-matched across indexed or non-indexed triangles (zero cracks / T-junctions).
 */
export function subdivideGeometryRedGreen(geometry, targetTris, { maxTris = 32000 } = {}) {
  const posAttr = geometry.attributes?.position;
  if (!posAttr || posAttr.count < 3) return geometry;

  const isIndexed = Boolean(geometry.index);
  const attrNames = Object.keys(geometry.attributes).filter((k) => k !== 'normal');
  const currentTris = countGeometryTriangles(geometry);
  if (currentTris <= 0 || currentTris >= targetTris) return geometry;

  // Extract triangle index list (converting non-indexed to temporary sequential indices).
  let indices = isIndexed
    ? Array.from(geometry.index.array)
    : Array.from({ length: posAttr.count }, (_, i) => i);

  const arrays = {};
  const itemSizes = {};
  for (const name of attrNames) {
    const a = geometry.attributes[name];
    arrays[name] = Array.from(a.array);
    itemSizes[name] = a.itemSize;
  }

  let triCount = Math.floor(indices.length / 3);
  let guard = 0;

  while (triCount < targetTris && triCount < maxTris && guard < 6) {
    guard += 1;
    const pos = arrays.position;

    // Key midpoints by vertex-index pair (keeps distinct hard/UV/color values per seam while sharing XYZ).
    const midCache = new Map();
    const attrCount = attrNames.length;
    const attrArrays = attrNames.map((name) => arrays[name]);
    const attrSizes = attrNames.map((name) => itemSizes[name]);
    const getMid = (va, vb) => {
      const key = packPairKey(va, vb);
      let idx = midCache.get(key);
      if (idx !== undefined) return idx;
      idx = pos.length / 3;
      for (let ai = 0; ai < attrCount; ai += 1) {
        const arr = attrArrays[ai];
        const sz = attrSizes[ai];
        const aOff = va * sz;
        const bOff = vb * sz;
        if (sz === 3) {
          arr.push(
            (arr[aOff] + arr[bOff]) * 0.5,
            (arr[aOff + 1] + arr[bOff + 1]) * 0.5,
            (arr[aOff + 2] + arr[bOff + 2]) * 0.5,
          );
        } else if (sz === 2) {
          arr.push(
            (arr[aOff] + arr[bOff]) * 0.5,
            (arr[aOff + 1] + arr[bOff + 1]) * 0.5,
          );
        } else {
          for (let k = 0; k < sz; k += 1) {
            arr.push((arr[aOff + k] + arr[bOff + k]) * 0.5);
          }
        }
      }
      midCache.set(key, idx);
      return idx;
    };

    if (triCount * 4 <= maxTris) {
      // Uniform 1->4 pass: every edge of every triangle is split, so position-key edge tracking is unnecessary.
      const nextIndices = new Array(triCount * 12);
      let outIdx = 0;
      for (let t = 0; t < triCount; t += 1) {
        const t3 = t * 3;
        const v0 = indices[t3], v1 = indices[t3 + 1], v2 = indices[t3 + 2];
        const mA = getMid(v0, v1);
        const mB = getMid(v1, v2);
        const mC = getMid(v2, v0);
        nextIndices[outIdx++] = v0;
        nextIndices[outIdx++] = mA;
        nextIndices[outIdx++] = mC;
        nextIndices[outIdx++] = mA;
        nextIndices[outIdx++] = v1;
        nextIndices[outIdx++] = mB;
        nextIndices[outIdx++] = mC;
        nextIndices[outIdx++] = mB;
        nextIndices[outIdx++] = v2;
        nextIndices[outIdx++] = mA;
        nextIndices[outIdx++] = mB;
        nextIndices[outIdx++] = mC;
      }
      indices = nextIndices;
      triCount = Math.floor(indices.length / 3);
      continue;
    }

    const vCount = pos.length / 3;
    const pKeyToId = new Map();
    const pIds = new Uint32Array(vCount);
    let nextPId = 0;
    for (let v = 0; v < vCount; v += 1) {
      const p3 = v * 3;
      const pk = posKey(pos[p3], pos[p3 + 1], pos[p3 + 2]);
      let id = pKeyToId.get(pk);
      if (id === undefined) {
        id = nextPId++;
        pKeyToId.set(pk, id);
      }
      pIds[v] = id;
    }

    const ranked = new Array(triCount);
    for (let t = 0; t < triCount; t += 1) {
      const i0 = indices[t * 3] * 3;
      const i1 = indices[t * 3 + 1] * 3;
      const i2 = indices[t * 3 + 2] * 3;
      ranked[t] = {
        t,
        area: triAreaSq(
          pos[i0], pos[i0 + 1], pos[i0 + 2],
          pos[i1], pos[i1 + 1], pos[i1 + 2],
          pos[i2], pos[i2 + 1], pos[i2 + 2],
        ),
      };
    }
    ranked.sort((a, b) => b.area - a.area);
    const needed = targetTris - triCount;
    const pick = Math.max(1, Math.min(triCount, Math.ceil(needed / 1.9) + 64));
    const splitMask = new Uint8Array(triCount);
    for (let k = 0; k < pick; k += 1) splitMask[ranked[k].t] = 1;

    // Track marked edges by quantized position ID so non-welded faces share split boundaries identically.
    const markedEdges = new Set();
    for (let t = 0; t < triCount; t += 1) {
      if (!splitMask[t]) continue;
      const a = pIds[indices[t * 3]], b = pIds[indices[t * 3 + 1]], c = pIds[indices[t * 3 + 2]];
      markedEdges.add(packPairKey(a, b));
      markedEdges.add(packPairKey(b, c));
      markedEdges.add(packPairKey(c, a));
    }

    const nextIndices = [];
    for (let t = 0; t < triCount; t += 1) {
      const v0 = indices[t * 3], v1 = indices[t * 3 + 1], v2 = indices[t * 3 + 2];
      const p0 = pIds[v0], p1 = pIds[v1], p2 = pIds[v2];
      const m01 = markedEdges.has(packPairKey(p0, p1));
      const m12 = markedEdges.has(packPairKey(p1, p2));
      const m20 = markedEdges.has(packPairKey(p2, p0));
      const count = (m01 ? 1 : 0) + (m12 ? 1 : 0) + (m20 ? 1 : 0);

      if (count === 0) {
        nextIndices.push(v0, v1, v2);
      } else if (count === 3) {
        const mA = getMid(v0, v1);
        const mB = getMid(v1, v2);
        const mC = getMid(v2, v0);
        nextIndices.push(
          v0, mA, mC,
          mA, v1, mB,
          mC, mB, v2,
          mA, mB, mC,
        );
      } else if (count === 1) {
        const [a, b, c] = m01 ? [v0, v1, v2] : m12 ? [v1, v2, v0] : [v2, v0, v1];
        const m = getMid(a, b);
        nextIndices.push(a, m, c, m, b, c);
      } else {
        const [a, b, c] = !m12 ? [v0, v1, v2] : !m20 ? [v1, v2, v0] : [v2, v0, v1];
        const mab = getMid(a, b);
        const mac = getMid(a, c);
        nextIndices.push(a, mab, mac, mab, b, c, mab, c, mac);
      }
    }

    indices = nextIndices;
    triCount = Math.floor(indices.length / 3);
  }

  let out;
  if (isIndexed) {
    out = new THREE.BufferGeometry();
    for (const name of attrNames) {
      out.setAttribute(name, new THREE.Float32BufferAttribute(arrays[name], itemSizes[name]));
    }
    const use32 = (arrays.position.length / 3) > 65535;
    out.setIndex(use32 ? new THREE.Uint32BufferAttribute(indices, 1) : new THREE.Uint16BufferAttribute(indices, 1));
  } else {
    // Expand back to non-indexed buffer so LocationBuilder's pipeline gets consistent non-indexed geometry.
    const triVerts = indices.length;
    out = new THREE.BufferGeometry();
    for (const name of attrNames) {
      const src = arrays[name];
      const sz = itemSizes[name];
      const dst = new Float32Array(triVerts * sz);
      for (let i = 0; i < triVerts; i += 1) {
        const srcOff = indices[i] * sz;
        const dstOff = i * sz;
        for (let k = 0; k < sz; k += 1) dst[dstOff + k] = src[srcOff + k];
      }
      out.setAttribute(name, new THREE.BufferAttribute(dst, sz));
    }
  }
  out.computeVertexNormals();
  return out;
}

/**
 * Adds seamless quantized-position micro-relief along averaged vertex normals so flat faces
 * and sharp box corners gain organic/hewn surface texture without ever cracking seams.
 */
export function sculptPositionKeyedRelief(geometry, {
  amplitude = 0.008,
  freq = 9.0,
  seed = 1,
  groundY = 0,
  groundFade = true,
  weightFn = null,
} = {}) {
  const posAttr = geometry.attributes?.position;
  if (!posAttr || amplitude <= 1e-6) return geometry;

  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  const nAttr = geometry.attributes.normal;
  const vCount = posAttr.count;
  const posArr = posAttr.array;
  const nArr = nAttr.array;

  const keyToGroup = new Map();
  const vertGroup = new Uint32Array(vCount);
  const accN = [];
  const accP = [];
  let groupCount = 0;

  for (let i = 0; i < vCount; i += 1) {
    const o = i * 3;
    const x = posArr[o], y = posArr[o + 1], z = posArr[o + 2];
    const key = posKey(x, y, z);
    let g = keyToGroup.get(key);
    if (g === undefined) {
      g = groupCount++;
      keyToGroup.set(key, g);
      accN.push(nArr[o], nArr[o + 1], nArr[o + 2]);
      accP.push(x, y, z);
    } else {
      const g3 = g * 3;
      accN[g3] += nArr[o];
      accN[g3 + 1] += nArr[o + 1];
      accN[g3 + 2] += nArr[o + 2];
    }
    vertGroup[i] = g;
  }

  const disp = new Float32Array(groupCount * 3);
  for (let g = 0; g < groupCount; g += 1) {
    const g3 = g * 3;
    const nx = accN[g3], ny = accN[g3 + 1], nz = accN[g3 + 2];
    const lenSq = nx * nx + ny * ny + nz * nz;
    if (lenSq < 1e-10) continue;
    const x = accP[g3], y = accP[g3 + 1], z = accP[g3 + 2];
    const fade = groundFade ? smoothstep(-0.06, 0.14, y - groundY) : 1.0;
    const w = weightFn ? weightFn(x, y, z) : 1.0;
    const scale = (amplitude * fade * w * noise3(x, y, z, seed, freq)) / Math.sqrt(lenSq);
    disp[g3] = nx * scale;
    disp[g3 + 1] = ny * scale;
    disp[g3 + 2] = nz * scale;
  }

  for (let i = 0; i < vCount; i += 1) {
    const o = i * 3;
    const g3 = vertGroup[i] * 3;
    posArr[o] += disp[g3];
    posArr[o + 1] += disp[g3 + 1];
    posArr[o + 2] += disp[g3 + 2];
  }
  posAttr.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Generates an irregular, multi-lobed 3D soil/rubble/ice/humus skirt centered around `origin`
 * so flora, trunks, and architectural props bed organically into uneven terrain & neighbours.
 */
export function buildBasalSoilSkirtGeometry({
  origin = { x: 0, y: 0, z: 0 },
  radiusX = 0.55,
  radiusZ = 0.55,
  height = 0.12,
  sides = 14,
  rings = 5,
  seed = 1,
  colorHex = 0x5d5244,
  indexed = true,
  withUv = true,
} = {}) {
  const col = new THREE.Color(colorHex);
  const darkCol = col.clone().multiplyScalar(0.68);
  const topCol = col.clone().multiplyScalar(1.06);
  const positions = [];
  const colors = [];
  const uvs = [];
  const indices = [];

  const pushMound = (cx, cy, cz, rx, ry, rz, phase, mSides, mRings) => {
    const start = positions.length / 3;
    for (let r = 0; r < mRings; r += 1) {
      const rt = r / (mRings - 1);
      const rProf = Math.cos(rt * Math.PI * 0.46);
      const yProf = Math.sin(rt * Math.PI * 0.5);
      const c = darkCol.clone().lerp(topCol, rt);
      for (let s = 0; s < mSides; s += 1) {
        const a = (s / mSides) * Math.PI * 2;
        const wob = 1.0 + 0.18 * Math.sin(a * 3 + phase) + 0.11 * Math.cos(a * 5 - phase * 0.8);
        const px = cx + Math.cos(a) * rx * rProf * wob;
        const pz = cz + Math.sin(a) * rz * rProf * wob;
        const py = cy - 0.055 + yProf * (ry + 0.055) * (0.9 + 0.14 * Math.sin(a * 2 + phase));
        positions.push(px, py, pz);
        colors.push(c.r, c.g, c.b);
        uvs.push(0.5 + (px - cx) / Math.max(0.1, rx * 2.2), 0.5 + (pz - cz) / Math.max(0.1, rz * 2.2));
      }
    }
    for (let r = 0; r + 1 < mRings; r += 1) {
      for (let s = 0; s < mSides; s += 1) {
        const sn = (s + 1) % mSides;
        const a = start + r * mSides + s;
        const b = start + r * mSides + sn;
        const cIdx = a + mSides;
        const dIdx = b + mSides;
        indices.push(a, cIdx, b, b, cIdx, dIdx);
      }
    }
    const topIdx = positions.length / 3;
    positions.push(cx, cy + ry * 0.88, cz);
    colors.push(topCol.r, topCol.g, topCol.b);
    uvs.push(0.5, 0.5);
    const lastRow = start + (mRings - 1) * mSides;
    for (let s = 0; s < mSides; s += 1) {
      indices.push(topIdx, lastRow + ((s + 1) % mSides), lastRow + s);
    }
  };

  pushMound(origin.x, origin.y, origin.z, radiusX, height, radiusZ, seed * 0.37, sides, rings);
  const satCount = 5;
  for (let i = 0; i < satCount; i += 1) {
    const a = (i / satCount) * Math.PI * 2 + (seed % 7) * 0.23;
    const dist = 0.72 + 0.14 * Math.sin(i * 2.1 + seed);
    pushMound(
      origin.x + Math.cos(a) * radiusX * dist,
      origin.y - 0.01,
      origin.z + Math.sin(a) * radiusZ * dist,
      radiusX * (0.28 + 0.06 * (i % 2)),
      height * (0.56 + 0.12 * (i % 3)),
      radiusZ * (0.26 + 0.05 * ((i + 1) % 2)),
      seed + i * 1.9,
      8,
      3,
    );
  }

  let geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  if (withUv) geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  if (!indexed) {
    const nonIdx = geom.toNonIndexed();
    geom.dispose();
    geom = nonIdx;
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * Builds a spatial hash cell map (cell = 0.14 m) from one or more geometries so multi-part
 * props and dense clusters can evaluate inter-part cavity & proximity occlusion quickly.
 */
export function buildSpatialSampleGrid(geometries, cellSize = 0.14) {
  const cells = new Map();
  const seen = new Set();
  const invCell = 1 / cellSize;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const coords = [];
  const buckets = [];

  for (const geo of geometries) {
    const pos = geo.attributes?.position;
    if (!pos) continue;
    const posArr = pos.array;
    const count = pos.count;
    const stride = count > 6000 ? 2 : 1;
    for (let i = 0; i < count; i += stride) {
      const o = i * 3;
      const x = posArr[o], y = posArr[o + 1], z = posArr[o + 2];
      const qk = packCellKey(Math.round(x * 20), Math.round(y * 20), Math.round(z * 20));
      if (seen.has(qk)) continue;
      seen.add(qk);
      const cx = Math.floor(x * invCell);
      const cy = Math.floor(y * invCell);
      const cz = Math.floor(z * invCell);
      const ck = packCellKey(cx, cy, cz);
      let list = cells.get(ck);
      if (!list) {
        list = [];
        cells.set(ck, list);
        coords.push(cx, cy, cz);
        buckets.push(list);
        if (cx < minX) minX = cx;
        if (cy < minY) minY = cy;
        if (cz < minZ) minZ = cz;
        if (cx > maxX) maxX = cx;
        if (cy > maxY) maxY = cy;
        if (cz > maxZ) maxZ = cz;
      }
      list.push(x, y, z);
    }
  }

  let flatCells = null;
  let nx = 0, ny = 0, nz = 0;
  if (buckets.length > 0) {
    nx = maxX - minX + 1;
    ny = maxY - minY + 1;
    nz = maxZ - minZ + 1;
    if (nx * ny * nz <= 65536) {
      flatCells = new Array(nx * ny * nz);
      for (let b = 0; b < buckets.length; b += 1) {
        const ix = coords[b * 3] - minX;
        const iy = coords[b * 3 + 1] - minY;
        const iz = coords[b * 3 + 2] - minZ;
        flatCells[ix + nx * (iy + ny * iz)] = new Float32Array(buckets[b]);
      }
    }
  }
  return { cells, cellSize, flatCells, minX, minY, minZ, nx, ny, nz };
}

/**
 * Bakes soil-contact ramp, peripheral neighbour feathering, and spatial-hash cavity AO
 * into vertex `color` or `tint`, plus optional upward normal blending right at ground level.
 */
export function bakeContactAndNeighbourAO(geometry, {
  groundY = 0,
  origin = null,
  radiusXZ = null,
  attrName = 'color',
  sampleGrid = null,
  strength = 0.44,
  minAO = 0.36,
  preserveUpNormals = false,
  blendBasalNormals = true,
} = {}) {
  const posAttr = geometry.attributes?.position;
  if (!posAttr) return geometry;
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  const nAttr = geometry.attributes.normal;
  const colAttr = geometry.attributes?.[attrName];

  const vCount = posAttr.count;
  const posArr = posAttr.array;
  const nArr = nAttr.array;
  const ox = origin ? origin.x : 0;
  const oz = origin ? origin.z : 0;

  let maxR = radiusXZ ?? 0;
  if (!maxR) {
    let maxR2 = 0;
    for (let i = 0; i < vCount; i += 1) {
      const o = i * 3;
      const dx = posArr[o] - ox;
      const dz = posArr[o + 2] - oz;
      const r2 = dx * dx + dz * dz;
      if (r2 > maxR2) maxR2 = r2;
    }
    maxR = Math.max(0.25, Math.sqrt(maxR2));
  }
  const invMaxR = 1 / maxR;

  const grid = sampleGrid ?? buildSpatialSampleGrid([geometry]);
  const invCell = 1 / grid.cellSize;
  const { flatCells, minX, minY, minZ, nx: gnx, ny: gny, nz: gnz } = grid;

  if (colAttr) {
    const colArr = colAttr.array;
    const cache = new Map();
    for (let i = 0; i < vCount; i += 1) {
      const o = i * 3;
      const x = posArr[o], y = posArr[o + 1], z = posArr[o + 2];
      const nx = nArr[o], ny = nArr[o + 1], nz = nArr[o + 2];
      const k = aoCacheKey(x, y, z, nx, ny, nz);
      let ao = cache.get(k);
      if (ao === undefined) {
        const dy = y - groundY;
        const soilAO = 0.56 + 0.44 * smoothstep(-0.04, 0.36, dy);
        const rdx = x - ox;
        const rdz = z - oz;
        const radU = Math.sqrt(rdx * rdx + rdz * rdz) * invMaxR;
        const periphAO = 1.0 - 0.12 * smoothstep(0.72, 1.08, radU) * (1.0 - smoothstep(0.0, 0.24, dy));
        const skyAO = 0.88 + 0.12 * Math.max(-0.2, Math.min(1.0, ny));

        let occ = 0;
        const gx = Math.floor(x * invCell);
        const gy = Math.floor(y * invCell);
        const gz = Math.floor(z * invCell);
        if (flatCells) {
          const x0 = Math.max(0, gx - 1 - minX);
          const x1 = Math.min(gnx - 1, gx + 1 - minX);
          const y0 = Math.max(0, gy - 1 - minY);
          const y1 = Math.min(gny - 1, gy + 1 - minY);
          const z0 = Math.max(0, gz - 1 - minZ);
          const z1 = Math.min(gnz - 1, gz + 1 - minZ);
          outerFlat: for (let iz = z0; iz <= z1; iz += 1) {
            const zBase = iz * gny;
            for (let iy = y0; iy <= y1; iy += 1) {
              const yzBase = (zBase + iy) * gnx;
              for (let ix = x0; ix <= x1; ix += 1) {
                const bucket = flatCells[yzBase + ix];
                if (!bucket) continue;
                for (let j = 0, len = bucket.length; j < len; j += 3) {
                  const vx = bucket[j] - x;
                  const vy = bucket[j + 1] - y;
                  const vz = bucket[j + 2] - z;
                  const d2 = vx * vx + vy * vy + vz * vz;
                  if (d2 < 0.0012 || d2 > 0.11) continue;
                  const proj = vx * nx + vy * ny + vz * nz;
                  if (proj <= 0 || proj * proj <= SMOOTH_MIN_DOT_SQ * d2) continue;
                  const dist = Math.sqrt(d2);
                  occ += (proj / dist) * (1.0 - dist * INV_CAVITY_RADIUS);
                  if (occ >= MAX_USEFUL_OCC) break outerFlat;
                }
              }
            }
          }
        } else {
          outerMap: for (let dx = -1; dx <= 1; dx += 1) {
            for (let dyy = -1; dyy <= 1; dyy += 1) {
              for (let dz = -1; dz <= 1; dz += 1) {
                const bucket = grid.cells.get(packCellKey(gx + dx, gy + dyy, gz + dz));
                if (!bucket) continue;
                for (let j = 0, len = bucket.length; j < len; j += 3) {
                  const vx = bucket[j] - x;
                  const vy = bucket[j + 1] - y;
                  const vz = bucket[j + 2] - z;
                  const d2 = vx * vx + vy * vy + vz * vz;
                  if (d2 < 0.0012 || d2 > 0.11) continue;
                  const proj = vx * nx + vy * ny + vz * nz;
                  if (proj <= 0 || proj * proj <= SMOOTH_MIN_DOT_SQ * d2) continue;
                  const dist = Math.sqrt(d2);
                  occ += (proj / dist) * (1.0 - dist * INV_CAVITY_RADIUS);
                  if (occ >= MAX_USEFUL_OCC) break outerMap;
                }
              }
            }
          }
        }
        const cavityAO = Math.max(0.62, 1.0 - Math.min(0.38, occ * 0.036));
        ao = Math.max(minAO, Math.min(1.0, 1.0 - strength + strength * (soilAO * periphAO * skyAO * cavityAO)));
        cache.set(k, ao);
      }
      const cr = colArr[o] * ao;
      const cg = colArr[o + 1] * ao;
      const cb = colArr[o + 2] * ao;
      colArr[o] = cr > 1.0 ? 1.0 : cr;
      colArr[o + 1] = cg > 1.0 ? 1.0 : cg;
      colArr[o + 2] = cb > 1.0 ? 1.0 : cb;
    }
    colAttr.needsUpdate = true;
  }

  if (blendBasalNormals && !preserveUpNormals) {
    for (let i = 0; i < vCount; i += 1) {
      const o = i * 3;
      const y = posArr[o + 1];
      const blend = 0.72 * (1.0 - smoothstep(-0.02, 0.11, y - groundY));
      if (blend > 0.01) {
        const inv = 1 - blend;
        const nx = nArr[o] * inv;
        const ny = nArr[o + 1] * inv + blend;
        const nz = nArr[o + 2] * inv;
        const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        nArr[o] = nx / l;
        nArr[o + 1] = ny / l;
        nArr[o + 2] = nz / l;
      }
    }
    nAttr.needsUpdate = true;
  }

  return geometry;
}
