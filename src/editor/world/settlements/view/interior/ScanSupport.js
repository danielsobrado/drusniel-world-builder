/** The height bin used to identify a board in a decimated mesh, in scan metres. */
export const SHELF_STEP = 0.05;

function supportFaces({ positions: p, indices, normals }, level, side) {
  const faces = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    if (side * (normals[a + 1] + normals[b + 1] + normals[c + 1]) <= 0) continue;
    if (level !== undefined && (Math.max(p[a + 1], p[b + 1], p[c + 1]) < level - SHELF_STEP
      || Math.min(p[a + 1], p[b + 1], p[c + 1]) > level + SHELF_STEP)) continue;
    faces.push(i);
  }
  return faces;
}

function surfaceAt({ positions: p, indices }, faces, x, z, level, hit, side = 1) {
  let top = -Infinity;
  for (const i of faces) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const ax = p[a], az = p[a + 2];
    const ux = p[b] - ax, uz = p[b + 2] - az, vx = p[c] - ax, vz = p[c + 2] - az;
    const area = side * (uz * vx - ux * vz);
    if (area <= 0) continue;
    const u = side * ((z - az) * vx - (x - ax) * vz);
    const v = side * ((x - ax) * uz - (z - az) * ux);
    if (u < 0 || v < 0 || u + v > area) continue;
    const y = p[a + 1] + (u * (p[b + 1] - p[a + 1]) + v * (p[c + 1] - p[a + 1])) / area;
    if (side < 0) {
      if (y > level) top = Math.max(top, -y);
      continue;
    }
    if (y <= top || (level !== undefined && Math.abs(y - level) > SHELF_STEP)) continue;
    top = y;
    if (hit) {
      hit.face = i;
      hit.u = u / area;
      hit.v = v / area;
    }
  }
  return side * top;
}

function fitClearance(child, cos, sin, width, depth, height) {
  const { positions, size } = child.prop;
  let halfX = 0, halfZ = 0;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], z = positions[i + 2];
    halfX = Math.max(halfX, Math.abs(cos * x - sin * z));
    halfZ = Math.max(halfZ, Math.abs(sin * x + cos * z));
  }
  const scale = Math.min(child.scale[0], width / halfX, depth / halfZ, height / size[1]);
  if (!(scale > 0)) return false;
  child.scale.fill(scale);
  return true;
}

/** Invert the supporting scan's mirrored footprint transform, then seat the child on its highest bearing. */
export function seatScan(parent, child, level, inset) {
  const { prop, x, z, yaw, scale: [sx, sy, sz] } = parent;
  const dx = child.x - x, dz = child.z - z;
  const cx = Math.cos(yaw) * dx - Math.sin(yaw) * dz;
  const cz = -Math.sin(yaw) * dx - Math.cos(yaw) * dz;
  const faces = supportFaces(prop, level, 1);
  const center = surfaceAt(prop, faces, cx / sx, cz / sz, level);
  if (!Number.isFinite(center)) return false;
  const angle = child.yaw - yaw, cos = Math.cos(angle), sin = Math.sin(angle);
  if (inset !== undefined) {
    const upper = surfaceAt(prop, supportFaces(prop, undefined, -1), cx / sx, cz / sz, center, null, -1);
    const width = prop.size[0] * sx / 2 - inset - Math.abs(cx);
    const depth = prop.size[2] * sz / 2 - Math.abs(cz);
    if (!fitClearance(child, cos, sin, width, depth, (upper - center) * sy)) return false;
  }
  const scale = child.scale, p = child.prop.positions;
  const sample = {};
  let base = -Infinity, bearing;
  const ceiling = (level === undefined ? prop.size[1] + (prop.minY ?? 0) : level + SHELF_STEP) * sy;
  for (let i = 0; i < p.length; i += 3) {
    const rise = p[i + 1] * scale[1];
    if (base + rise > ceiling) continue;
    const u = (cx + cos * p[i] * scale[0] - sin * p[i + 2] * scale[2]) / sx;
    const v = (cz + sin * p[i] * scale[0] + cos * p[i + 2] * scale[2]) / sz;
    const hit = surfaceAt(prop, faces, u, v, level, sample);
    if (!Number.isFinite(hit) && p[i + 1] === (child.prop.minY ?? 0)) return false;
    if (hit * sy - rise > base) {
      base = hit * sy - rise;
      bearing = { ...sample };
    }
  }
  if (!Number.isFinite(base)) return false;
  child.y = parent.y + base;
  bearing.reach = Math.max(child.prop.size[0] * scale[0], child.prop.size[2] * scale[2]) / 2;
  (parent.hits ??= []).push(bearing);
  return true;
}
