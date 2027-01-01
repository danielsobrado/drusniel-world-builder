import { DataUtils } from 'three/webgpu';
import { RoomBounce } from './RoomBounce.js';
import { OPENING } from './OpeningBake.js';
import { SHELL_CHANNELS, SHELL_LAYERS, shellExtent, shellFaces, shellLayout } from './RoomShellLayout.js';
import { SIDE_PANE } from './WindowFrame.js';

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const OFFSET = 0.006;
/** Rays that must agree before a light counts as fully seen or fully hidden. */
const PROBES = 4;
const DOOR_HEIGHT = 2;
/** Repeats of the per-texel turn of the sample pattern; the filter below spans one. */
const TURNS = 3;
/** Light too faint for its shadow to show. */
const FAINT = 0.004;
const FLUX = SHELL_CHANNELS * 2;

/** Points over each light as it is seen: a flame's small ball, or the whole of an opening. */
function emitterPoints({ at, sky, opening, hearth, wicks }, shell, floor, { samples, flame, hearthFlame }) {
  const points = [];
  for (let i = 0; i < samples; i++) {
    const share = (i + 0.5) / samples, turn = i * GOLDEN;
    if (sky) {
      // A rank-one lattice fills a rectangle evenly for any sample count.
      const s = ((i * 0.7548776662) % 1) - 0.5, t = ((i * 0.569840291 + 0.5) % 1) - 0.5;
      if (opening === OPENING.door) points.push([at[0] + s * (shell.doorRight - shell.doorLeft), floor + DOOR_HEIGHT * (t + 0.5), at[2]]);
      else points.push([at[0], floor + SIDE_PANE.sill + SIDE_PANE.height * (t + 0.5), at[2] + s * 2 * SIDE_PANE.halfWidth]);
      continue;
    }
    const y = 1 - 2 * share, ring = Math.sqrt(1 - y * y), radius = hearth ? hearthFlame : flame;
    const centre = wicks?.length ? [wicks[i % wicks.length][0], floor + wicks[i % wicks.length][1], wicks[i % wicks.length][2]] : at;
    points.push([centre[0] + radius * ring * Math.cos(turn), centre[1] + radius * y, centre[2] + radius * ring * Math.sin(turn)]);
  }
  // Strided, so the first few already span the light.
  const step = samples % PROBES ? PROBES : PROBES + 1;
  return points.map((_, i) => points[i * step % samples]);
}

/** Share of a light hidden from a point, by the room's own triangles. */
function softShadow(tracer, lights, shell, floor, settings) {
  const emitters = new Map(lights.map(light => [light.at, emitterPoints(light, shell, floor, settings)]));
  return (point, n, at) => {
    const points = emitters.get(at), [nx, ny, nz] = n;
    const x = point[0] + nx * OFFSET, y = point[1] + ny * OFFSET, z = point[2] + nz * OFFSET;
    let hidden = 0;
    for (let i = 0; i < points.length; i++) {
      const p = points[i], dx = p[0] - x, dy = p[1] - y, dz = p[2] - z;
      if (dx * nx + dy * ny + dz * nz <= 0 || tracer.cast(x, y, z, dx, dy, dz, 1, true)) hidden++;
      if (i === PROBES - 1 && (!hidden || hidden === PROBES)) return hidden / PROBES;
    }
    return hidden / points.length;
  };
}

/** How open a point is to the room round it, its corners and its furniture, `turn` about its normal. */
function openness(tracer, point, n, turn, { rays, reach, strength }) {
  const [nx, ny, nz] = n;
  const sign = nz >= 0 ? 1 : -1, a = -1 / (sign + nz), b = nx * ny * a;
  let closed = 0;
  for (let i = 0; i < rays; i++) {
    const share = (i + 0.5) / rays, radius = Math.sqrt(share), angle = i * GOLDEN + turn;
    const x = radius * Math.cos(angle), y = radius * Math.sin(angle), z = Math.sqrt(1 - share);
    if (tracer.cast(point[0] + nx * OFFSET, point[1] + ny * OFFSET, point[2] + nz * OFFSET,
      x * (1 + sign * nx * nx * a) + y * b + z * nx, x * sign * b + y * (sign + ny * ny * a) + z * ny, -x * sign * nx - y * ny + z * nz, reach)) {
      closed += 1 - (tracer.distance / reach) ** 2;
    }
  }
  return 1 - strength * closed / rays;
}

/** Bounced light over one face on a coarse grid, read back between its points. */
function coarseBounce(bounce, face, place, spacing) {
  const columns = Math.max(2, Math.ceil(face.across / spacing) + 1), lines = Math.max(2, Math.ceil(face.up / spacing) + 1);
  const points = Array.from({ length: columns * lines }, (_, i) => {
    const spot = place((i % columns + 0.5) * face.across / columns, (Math.floor(i / columns) + 0.5) * face.up / lines);
    if (!spot) return null;
    const light = Float64Array.from(bounce.gather(spot, face.n));
    return bounce.confidence ? light : null;
  });
  return (u, v, out) => {
    out.fill(0);
    const s = Math.max(0, Math.min(columns - 1, u / face.across * columns - 0.5)), t = Math.max(0, Math.min(lines - 1, v / face.up * lines - 0.5));
    const i = Math.min(columns - 2, Math.floor(s)), j = Math.min(lines - 2, Math.floor(t));
    let total = 0;
    for (let k = 0; k < 4; k++) {
      const light = points[(j + (k >> 1)) * columns + i + (k & 1)];
      if (!light) continue;
      const weight = 1e-3 + (k & 1 ? s - i : 1 - s + i) * (k >> 1 ? t - j : 1 - t + j);
      total += weight;
      for (let c = 0; c < out.length; c++) out[c] += light[c] * weight;
    }
    if (total) for (let c = 0; c < out.length; c++) out[c] /= total;
    return out;
  };
}

/** Fill what nothing in the room can see from its neighbours, then soften the sample pattern. */
function settle(values, known, { columns, lines }, channels) {
  const at = (i, j) => j * columns + i;
  for (let pass = 0; pass < columns + lines; pass++) {
    const filled = [];
    for (let j = 0; j < lines; j++) for (let i = 0; i < columns; i++) {
      if (known[at(i, j)]) continue;
      const near = [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].filter(([x, y]) => x >= 0 && y >= 0 && x < columns && y < lines && known[at(x, y)]);
      if (!near.length) continue;
      for (let c = 0; c < channels; c++) {
        values[at(i, j) * channels + c] = near.reduce((sum, [x, y]) => sum + values[at(x, y) * channels + c], 0) / near.length;
      }
      filled.push(at(i, j));
    }
    if (!filled.length) break;
    for (const index of filled) known[index] = 1;
  }
  const line = new Float32Array(Math.max(columns, lines) * channels);
  const soften = (start, stride, count) => {
    for (let k = 0; k < count; k++) for (let c = 0; c < channels; c++) line[k * channels + c] = values[(start + k * stride) * channels + c];
    for (let k = 0; k < count; k++) for (let c = 0; c < channels; c++) {
      const before = line[Math.max(0, k - 1) * channels + c], after = line[Math.min(count - 1, k + 1) * channels + c];
      values[(start + k * stride) * channels + c] = (before + 2 * line[k * channels + c] + after) / 4;
    }
  };
  for (let j = 0; j < lines; j++) soften(j * columns, 1, columns);
  for (let i = 0; i < columns; i++) soften(i, columns, lines);
}

/**
 * The light on a room's floor, ceiling and walls, traced texel by texel against the
 * triangles that are drawn: soft shadows of furniture and timber that the vertices of a
 * wide board cannot hold. Layers: fire and the hearth's share of it; the three
 * openings and how open the spot is; where the fire's light comes from, in the room's frame.
 */
export function bakeShell(builder, shell, { floor, height }, settings) {
  const { bounce, bounceSettings, lights, shadow, shadowFloor, materialKey, group } = builder;
  const extent = shellExtent(shell, height), layout = shellLayout(extent, settings);
  const { tracer } = bounce;
  const fine = new RoomBounce(bounce, bounce.lightAt, { ...bounceSettings, landmark: null, dense: null, splitFire: builder.splitFire, rays: settings.bounceRays }, builder.partition, tracer);
  const data = new Uint16Array(settings.side * layout.used * SHELL_LAYERS * SHELL_CHANNELS);
  const origin = [shell.x0, floor, shell.back];
  const flux = [0, 0, 0], extra = new Float64Array(fine.channels);
  builder.shadow = softShadow(tracer, lights, shell, floor, settings);
  // A dim light's shadow fades with the light instead of ending in an arc across the wall.
  builder.shadowFloor = FAINT;
  builder.flux = flux;
  builder.group = null;
  builder.materialKey = 'wood';
  for (const face of shellFaces(extent, layout)) {
    const { n, u, v, columns, lines } = face;
    const axis = n.findIndex(Boolean), inward = n[axis];
    const reach = axis === 1 ? settings.floorReach : settings.wallReach;
    // Timber and stone stand proud of the shell: light falls on what is seen first.
    const place = (across, up) => {
      const point = [0, 0, 0];
      point[u] = origin[u] + across;
      point[v] = origin[v] + up;
      const plane = origin[axis] + face.plane;
      point[axis] = plane + inward * reach;
      if (tracer.cast(point[0], point[1], point[2], -n[0], -n[1], -n[2], reach * 1.5)) {
        const corner = bounce.indices[tracer.triangle * 3] * 3;
        if (bounce.normals[corner + axis] * inward <= 0) return null;
        point[axis] -= inward * tracer.distance;
      } else point[axis] = plane;
      return point;
    };
    const bounced = coarseBounce(fine, face, place, settings.bounceSpacing);
    const channels = FLUX + SHELL_CHANNELS;
    const values = new Float32Array(columns * lines * channels), known = new Uint8Array(columns * lines);
    for (let j = 0; j < lines; j++) for (let i = 0; i < columns; i++) {
      const across = Math.min(face.across - OFFSET, (i + 0.5) * layout.size), up = Math.min(face.up - OFFSET, (j + 0.5) * layout.size);
      const point = place(across, up);
      if (!point) continue;
      const index = j * columns + i, start = index * channels;
      flux.fill(0);
      const light = builder.lightAt(point, n);
      const open = openness(tracer, point, n, (i % TURNS + TURNS * (j % TURNS)) * 2 * Math.PI / TURNS ** 2, settings.openness);
      const gain = builder.bounceGain * open;
      bounced(across, up, extra);
      let total = 0, hearth = 0;
      for (let c = 0; c < 3; c++) {
        total += values[start + c] = light[c] + extra[c] * gain;
        if (builder.splitFire) hearth += light[6 + c] + extra[6 + c] * gain;
        values[start + 4 + c] = light[3 + c] + extra[3 + c] * gain;
        values[start + 8 + c] = flux[c];
      }
      values[start + 3] = total ? Math.min(1, hearth / total) : 0;
      values[start + 7] = open;
      // Bounced light has no one direction: it weakens the lean of the whole.
      values[start + 11] = light[0] + extra[0] * gain;
      known[index] = 1;
    }
    settle(values, known, face, channels);
    for (let j = 0; j < lines; j++) for (let i = 0; i < columns; i++) for (let layer = 0; layer < SHELL_LAYERS; layer++) {
      const to = ((layer * layout.used + face.y + j) * settings.side + face.x + i) * SHELL_CHANNELS;
      const from = (j * columns + i) * channels + layer * SHELL_CHANNELS;
      for (let c = 0; c < SHELL_CHANNELS; c++) data[to + c] = DataUtils.toHalfFloat(values[from + c]);
    }
  }
  Object.assign(builder, { shadow, shadowFloor, materialKey, group, flux: null });
  return data;
}
