import { InteriorNumericBuffer } from './InteriorNumericBuffer.js';
import { HEARTH_BIT, POWER_MASK } from './RoomLightPacking.js';
import { FireTransfer, share } from './FireTransfer.js';
import { onShell } from './RoomShellLayout.js';
import { frameRole } from './InteriorRoomIndex.js';
import { drainJob } from '../../SettlementArrayJobs.js';
import { writeWindowFrame } from './WindowFrame.js';
import { packOpenings, roomAngle } from './OpeningBake.js';
import { InteriorBatchStore } from './InteriorBatchStore.js';
/**
 * Gathers a town's rooms into bounded spatial/material batches with baked light.
 *
 * A room has a fire, a few candles and a window or two. Real lights for every
 * room of a town would not scale, and direct sunlight enters only through openings, so
 * each vertex records what its room's lights give it: `fire` (warm, RGB) and
 * `sky` (three opening weights and room yaw).
 * Large faces are cut into cells so that light falls off across them.
 *
 * Everything is given in the footprint frame of the building last `enter`ed —
 * x along the frontage, z toward the front, y absolute — and stored in
 * settlement-local space (x plan x, z minus plan z). No three.
 */

/** Largest cell, in metres, a lit face is cut into. */
const CELL = 1.1;
/** A face turned away from a light still catches this share of it, as bounce. */
const WRAP = 0.15;
/** How many radii out a light's reach ends. */
const RANGE = 2.5;
/** What of a light still reaches a point a piece of furniture hides it from. */
const SHADOWED = 0.2;
/** Below this much of a light a shadow would not show: skip the test. */
const SHADOW_FLOOR = 0.03;

const UV_ORIGIN = Object.freeze([0, 0]);
/** A stable place in the texture, 0..1, for a piece standing at these room coordinates. */
const cutAt = (a, b, c) => { const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return v - Math.floor(v); };
const CARD_UV = Object.freeze([0, 0, 1, 0, 1, 1, 0, 1]);
const OUTWARD_ORDER = Object.freeze([0, 1, 2, 0, 2, 3]);
const INWARD_ORDER = Object.freeze([0, 3, 2, 0, 2, 1]);

export const INTERIOR_MATERIALS = Object.freeze([
  'wood',
  'plaster',
  'stone',
  'plain',
  'cloth',
  'flame',
  'sparks',
  'ember',
  'props',
  'furnishings',
  'sky',
  'exterior',
  'exteriorWood',
  'exteriorIron',
  'exteriorStone',
  'exteriorFurnishings',
]);

// Keep the hot vertex loop uniform across panes, hearths and individual wicks.
function prepareLight({ at, radius, dir, color, strength, fill, focus, sky, opening, hearth, indirect, gain, wicks }) {
  const limit = radius * RANGE;
  return { at, radius, dir, color, strength, fill, focus, sky, opening: opening ?? 0, hearth, indirect, gain, wicks, limit, limitSquared: limit * limit };
}

export class InteriorBuilder {
  constructor(options = {}) {
    this.batches = new InteriorBatchStore(options);
    this.materialKey = 'plain';
    this.lights = [];
    /** Optional settings of a traced bounce (RoomBounce). Each room turns it on with `traceBounce`. */
    this.bounceSettings = options.bounce ?? null;
    this.splitFire = false;
    this.wrap = WRAP;
    this.shadowed = SHADOWED;
    this.shadowFloor = SHADOW_FLOOR;
  }

  /**
   * Aim the builder at one building, and light what follows with `lights`,
   * shaded by `occlusion(point, n)` (RoomOcclusion) and kept from a light by
   * `shadow(point, n, at)` (RoomShadow) where given.
   */
  enter(building, lights = [], occlusion = null, shadow = null, windows = null) {
    this.windows = windows;
    this.contacts = null;
    /** Surfaces lit by the room's own map (RoomShellBake) keep its shade out of their colour. */
    this.shellMap = null;
    this.panes = 0;
    if (windows) for (const light of lights) if (light.sky && light.opening) this.panes |= light.opening;
    this.bounce = null;
    this.flameTint = null;
    this.partition = null;
    this.wrap = WRAP * (this.standardFill ?? 1);
    this.shadowed = SHADOWED * (this.standardFill ?? 1);
    // +x is (cos, −sin) and +z is (sin, cos) in plan space, and local z is minus plan z.
    const angle = roomAngle(building.yaw);
    this.angle = angle >> 6;
    this.angleDetail = (angle & 63) << 2;
    this.sin = Math.sin(building.yaw);
    this.cos = Math.cos(building.yaw);
    this.originX = building.x;
    this.originZ = building.z;
    this.lights = lights.map(prepareLight);
    this.transfer = this.sourceMotion ? new FireTransfer(lights, building.x, building.z) : null;
    this.occlusion = occlusion;
    this.shadow = shadow;
    this.batches.enter(building.x, -building.z);
  }

  /** Light what follows with a traced bounce, keeping only `fill` of the fixed shares it replaces (RoomMood). */
  traceBounce(bounce, { fill, bounce: gain, fire }) {
    this.flameTint = fire;
    this.bounce = bounce;
    this.bounceGain = gain;
    this.wrap = WRAP * fill;
    this.shadowed = SHADOWED * fill;
  }

  /** Whether the faces being laid carry their member's grain along their first edge (`box`). */
  grainAlongS = false;
  /** Where in the texture the piece being laid was cut from. */
  cutOrigin = UV_ORIGIN;

  /** Which material what follows is made of. */
  use(key) {
    if (!INTERIOR_MATERIALS.includes(key)) throw new Error(`Unknown interior material: ${key}.`);
    this.materialKey = key;
    return this;
  }

  reserveVertices(count) {
    this.group = this.batches.acquire(this.materialKey, count);
    return this.group.vertexCount - count;
  }

  /**
   * What the room's lights give a point with normal `n`: `[fireR, fireG, fireB, door, left, right]`,
   * in one scratch array reused for every vertex. A city's rooms run to tens of
   * millions of vertices, and fresh arrays for each pushed its tab past Chrome's memory limit.
   */
  lightAt(point, n, indirect = false) {
    this.windowMask = this.panes;
    const light = this.light ??= [0, 0, 0, 0, 0, 0];
    light[0] = light[1] = light[2] = light[3] = light[4] = light[5] = 0;
    if (this.splitFire) light[6] = light[7] = light[8] = 0;
    const { lights, shadow, wrap, shadowed } = this;
    const highlight = !indirect && this.group?.update && this.materialKey === 'plain' && this.bounceSettings?.highlights;
    let hearthSource = false, strongest = 0, sx = 0, sy = 0, sz = 0;
    const transfer = indirect || this.group?.update ? null : this.transfer;
    transfer?.reset();
    const px = point[0], py = point[1], pz = point[2];
    const nx = n[0], ny = n[1], nz = n[2];
    for (let index = 0; index < lights.length; index += 1) {
      const source = lights[index];
      const { at, radius, dir, color, limit } = source;
      const dx = at[0] - px, dy = at[1] - py, dz = at[2] - pz;
      const squared = dx * dx + dy * dy + dz * dz;
      // A pane can project a patch beyond the range of its diffuse light.
      if (squared >= source.limitSquared) {
        if (source.sky && source.opening && this.partition?.cast(px, py, pz, dx, dy, dz, 1, true)) this.windowMask &= ~source.opening;
        continue;
      }
      const distance = Math.sqrt(squared) || 1e-3;
      const cosine = Math.max(0, (nx * dx + ny * dy + nz * dz) / distance);
      const facing = cosine * (1 - WRAP) + WRAP;
      // Falloff windowed to zero at RANGE radii, so a fire lights its end of the room rather than all of it.
      const end = distance / limit;
      const end2 = end * end;
      const fade = 1 - end2 * end2;
      const spread = distance / radius;
      let reach = facing * (fade * fade) * source.strength / (1 + spread * spread);
      // An opening throws its light one way: a beam along `dir`, over a little soft fill.
      if (dir) {
        const along = Math.max(0, -(dx * dir[0] + dy * dir[1] + dz * dir[2]) / distance);
        reach *= source.fill + (1 - source.fill) * along ** source.focus;
      }
      if (this.partition?.cast(px, py, pz, dx, dy, dz, 1, true)) {
        if (source.sky && source.opening > 0) this.windowMask &= ~source.opening;
        continue;
      }
      // Behind furniture only what bounces off the room reaches. A soft shadow hides a share of the light.
      const blocked = shadow && reach > this.shadowFloor ? Number(shadow(point, n, at)) : 0;
      if (blocked) {
        reach *= 1 - blocked * (1 - shadowed);
        if (source.sky && source.opening > 0) this.windowMask &= ~source.opening;
      }
      // Applied last: which windows a point can see does not depend on the room's mood.
      if (wrap !== WRAP) reach *= (cosine * (1 - wrap) + wrap) / facing;
      if (indirect && source.indirect !== undefined) reach *= source.indirect;
      if (source.gain !== undefined) reach *= source.gain;
      if (source.sky) light[3 + source.opening] += reach;
      else {
        if (highlight && !blocked && cosine > 0 && reach * color[0] > strongest) {
          strongest = reach * color[0];
          hearthSource = source.hearth;
          sx = dx / distance;
          sy = dy / distance;
          sz = dz / distance;
        }
        transfer?.add(index, color[0] * reach);
        if (this.flux) {
          const lean = color[0] * reach / distance;
          this.flux[0] += dx * lean;
          this.flux[1] += dy * lean;
          this.flux[2] += dz * lean;
        }
        if (this.splitFire && source.hearth) {
          light[6] += color[0] * reach;
          light[7] += color[1] * reach;
          light[8] += color[2] * reach;
        }
        light[0] += color[0] * reach;
        light[1] += color[1] * reach;
        light[2] += color[2] * reach;
      }
    }
    if (highlight) {
      const direction = this.group.direction ??= new InteriorNumericBuffer(Uint8ClampedArray);
      direction.push(128 + 127 * (this.cos * sx + this.sin * sz), 128 + 127 * sy,
        128 + 127 * (this.sin * sx - this.cos * sz), (hearthSource ? HEARTH_BIT : 0) + POWER_MASK * Math.min(1, strongest));
    }
    return light;
  }

  vertex(point, n, color, u, v) {
    // Glass and flames have no surface for it to fall on.
    const bounced = this.bounce && this.bounceSettings.reflectance[this.materialKey] ? this.bounce.at(point, n, Boolean(this.nearBases)) : null;
    const light = this.lightAt(point, n);
    // Baked into the colour, so it shades the ambient term as well as the lights.
    const mapped = this.shellMap && frameRole(this.materialKey) && onShell(point, n, this.shellMap, this.shellMap.settings);
    const open = this.occlusion && !mapped ? this.occlusion(point, n) : 1;
    // Traced light already met whatever stands near, so the occlusion in the colour is taken back out of it.
    if (bounced) {
      const visibility = this.bounceGain ? this.bounce.visibility ?? 1 : 1;
      if (bounced.length === 12 && !this.group.update && this.group.windowFrame) {
        const tint = this.group.skyTint ??= new InteriorNumericBuffer(Float32Array);
        const neutral = bounced[3] + bounced[4] + bounced[5];
        const gain = this.bounceGain / open;
        tint.push((bounced[9] - neutral) * gain, (bounced[10] - neutral) * gain, (bounced[11] - neutral) * gain);
      }
      for (let channel = 0; channel < Math.min(this.splitFire ? 9 : 6, bounced.length); channel++) {
        light[channel] = light[channel] * visibility + bounced[channel] * this.bounceGain / open;
      }
    }
    // Shared scans keep their tint. Fade contact with all of their mutable light channels.
    if (this.scanBases && n[1] > 0) {
      const transfer = 1 - n[1] * (1 - this.contacts.shade(point, this.scanBases));
      for (let i = 0; i < light.length; i++) light[i] *= transfer;
    }
    const contact = this.nearBases && !mapped ? this.contacts.shade(point, this.nearBases) : 1;
    this.store(point, n, color, open * contact, u, v, light[0], light[1], light[2],
      this.group.windowFrame ? packOpenings(light[3], light[4], light[5], this.angle) : 0);
  }

  /** One vertex as given, frame → settlement-local: no light is gathered for it. */
  store(point, n, color, open, u, v, fireR, fireG, fireB, sky) {
    const { group, sin, cos } = this;
    const [x, y, z] = point;
    if (!group.update) {
      group.positions.push(this.originX + cos * x + sin * z, y, -(this.originZ - sin * x + cos * z));
      group.normals.push(cos * n[0] + sin * n[2], n[1], -(-sin * n[0] + cos * n[2]));
      if (group.windowFrame) {
        // Four tint bytes and eight frame bytes replace three float tint channels.
        const scale = 255 * open;
        group.colors.push(color[0] * scale, color[1] * scale, color[2] * scale, this.angleDetail | this.windowMask);
        writeWindowFrame(group.windowFrame, this.windows, x, y, z);
      } else if (this.materialKey !== 'flame') {
        group.colors.push(color[0] * open, color[1] * open, color[2] * open);
      }
      // Untextured fitted batches carry finish coefficients in their unused UV pair.
      if (this.wareFinishes && this.materialKey === 'plain') group.uvs.push(this.finish?.[0] ?? 0, this.finish?.[1] ?? 0);
      else group.uvs.push(u, v);
      // Live embers already use all eight portable vertex buffer slots.
      if (this.transfer && this.materialKey !== 'ember' && (group.windowFrame || this.materialKey === 'flame')) this.transfer.write(group);
    }
    if (this.materialKey === 'flame') {
      const tint = this.flameTint;
      if (tint) group.colors.push(color[0] * tint[0], color[1] * tint[1], color[2] * tint[2]);
      else group.colors.push(color[0] * open, color[1] * open, color[2] * open);
    }
    if (this.splitFire && (group.windowFrame || this.materialKey === 'flame')) {
      const compact = this.sourceMotion && group.windowFrame;
      const hearth = group.hearth ??= new InteriorNumericBuffer(compact ? Uint16Array : Float32Array);
      if (compact) hearth.push(share(this.light[6], fireR), share(this.light[7], fireG), share(this.light[8], fireB));
      else if (group.windowFrame) hearth.push(this.light[6], this.light[7], this.light[8]);
      else {
        const gain = this.hearthCard ? 1 : 0;
        hearth.push(gain, gain, gain);
      }
    }
    if (group.update && this.materialKey === 'flame') return;
    group.fire.push(fireR, fireG, fireB);
    group.sky.push(sky);
  }

  /**
   * A card a→b→c→d (frame points) with UVs 0..1 across it, for the self-lit
   * fire materials: nothing is baked into it, and `tag` rides in `sky` for the
   * material to read (a spark's seed).
   */
  card(a, b, c, d, color, tag = 0, glow = 0) {
    const base = this.reserveVertices(4);
    if (!this.group.update && this.transfer && this.materialKey === 'flame') {
      this.transfer.flame(a.map((value, i) => (value + b[i]) / 2), Boolean(this.hearthCard));
    }
    const n = this.cardNormal ??= [0, 0, 0];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    n[0] = u[1] * v[2] - u[2] * v[1]; n[1] = u[2] * v[0] - u[0] * v[2]; n[2] = u[0] * v[1] - u[1] * v[0];
    // Negated: the frame mirrors on its way to settlement space, which turns the winding round.
    const length = -(Math.hypot(n[0], n[1], n[2]) || 1);
    n[0] /= length; n[1] /= length; n[2] /= length;
    const corners = [a, b, c, d];
    for (let index = 0; index < 4; index += 1) {
      this.store(corners[index], n, color, 1, CARD_UV[index * 2], CARD_UV[index * 2 + 1], glow, 0, 0, tag);
    }
    this.group.indices.push(base, base + 1, base + 2);
    this.group.indices.push(base, base + 2, base + 3);
  }

  /**
   * A flat quad a→b→c→d (frame points), facing along `n`. Cut into cells when
   * it is large, so baked light varies across it. UVs follow the face in metres,
   * from `uvOrigin`. `color` is an RGB array, or a function of each corner's
   * frame point returning one (read at once, so it may reuse a scratch array).
   */
  quad(a, b, c, d, n, color, density = 0.6, uvOrigin = this.cutOrigin, spacing = CELL, grid = null) {
    const length = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    if (this.contacts && n[1] > 0 && frameRole(this.materialKey)) {
      this.nearBases = this.contacts.select(a, b, c, d);
      if (this.nearBases) {
        const target = Math.min(spacing, this.contacts.spacingAt(a[1]));
        const size = step => (1 + Math.ceil(length(a, b) / step)) * (1 + Math.ceil(length(a, d) / step));
        const extra = size(target) - size(spacing);
        if (!grid && extra <= this.contacts.remaining) {
          this.contacts.remaining -= extra;
          spacing = target;
        }
      }
    }
    const columns = grid ? grid.columns.length - 1 : Math.max(1, Math.ceil(length(a, b) / spacing));
    const rows = grid ? grid.rows.length - 1 : Math.max(1, Math.ceil(length(a, d) / spacing));
    const cross = [
      (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]),
      (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]),
      (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]),
    ];
    // The footprint frame is a mirror image of settlement-local space (its z is
    // negated), so a face wound to look along `n` here looks the other way there.
    const outward = cross[0] * n[0] + cross[1] * n[1] + cross[2] * n[2] < 0;
    const point = this.point ??= [0, 0, 0];
    const at = (s, t) => {
      for (let axis = 0; axis < 3; axis += 1) {
        const near = a[axis] + (b[axis] - a[axis]) * s;
        const far = d[axis] + (c[axis] - d[axis]) * s;
        point[axis] = near + (far - near) * t;
      }
      return point;
    };
    const width = length(a, b) * density;
    const height = length(a, d) * density;
    const order = outward ? OUTWARD_ORDER : INWARD_ORDER;
    // The timber sets are grained along v; a face whose member runs along s takes its texture turned.
    const turned = this.grainAlongS;
    const paint = typeof color === 'function';
    const stride = columns + 1;
    if ((grid || this.nearBases) && stride * (rows + 1) <= this.batches.maxVertices) {
      const start = this.reserveVertices(stride * (rows + 1));
      for (let row = 0; row <= rows; row++) for (let column = 0; column <= columns; column++) {
        const s = grid ? grid.columns[column] : column / columns;
        const t = grid ? grid.rows[row] : row / rows, p = at(s, t);
        this.vertex(p, n, paint ? color(p) : color, uvOrigin[0] + (turned ? t * height : s * width), uvOrigin[1] + (turned ? s * width : t * height));
        if (!row || !column) continue;
        const end = start + row * stride + column, first = end - stride - 1;
        const second = outward ? first + 1 : end - 1, fourth = outward ? end - 1 : first + 1;
        this.group.indices.push(first, second, end);
        this.group.indices.push(first, end, fourth);
      }
      this.nearBases = null;
      return;
    }
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const base = this.reserveVertices(4);
        for (let index = 0; index < 4; index++) {
          // Corners 0..3 run (s0,t0) (s1,t0) (s1,t1) (s0,t1).
          const x = column + (index === 1 || index === 2 ? 1 : 0), y = row + (index >= 2 ? 1 : 0);
          const s = grid ? grid.columns[x] : x / columns, t = grid ? grid.rows[y] : y / rows;
          const p = at(s, t);
          this.vertex(p, n, paint ? color(p) : color, uvOrigin[0] + (turned ? t * height : s * width), uvOrigin[1] + (turned ? s * width : t * height));
        }
        this.group.indices.push(base + order[0], base + order[1], base + order[2]);
        this.group.indices.push(base + order[3], base + order[4], base + order[5]);
      }
    }
    this.nearBases = null;
  }

  /**
   * A small curved face, three or four frame points with a normal each, so the
   * light bends smoothly across it (round things, worn arrises): no cells.
   */
  smoothFace(points, normals, color, density = 0.6, uvOrigin = UV_ORIGIN) {
    const [a, b] = points;
    const d = points[points.length - 1];
    const n = [0, 1, 2].map((axis) => normals.reduce((sum, normal) => sum + normal[axis], 0));
    const cross = [
      (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]),
      (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]),
      (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]),
    ];
    // Mirrored frame, as in `quad`: wound against the normal here looks along it there.
    const outward = cross[0] * n[0] + cross[1] * n[1] + cross[2] * n[2] < 0;
    const across = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * density;
    const up = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]) * density;
    const base = this.reserveVertices(points.length);
    points.forEach((point, index) => {
      const s = index === 1 || index === 2 ? 1 : 0;
      const t = index >= 2 ? 1 : 0;
      this.vertex(point, normals[index], color, uvOrigin[0] + s * across, uvOrigin[1] + t * up);
    });
    const order = points.length === 4 ? (outward ? OUTWARD_ORDER : INWARD_ORDER) : (outward ? [0, 1, 2] : [0, 2, 1]);
    for (const index of order) this.group.indices.push(base + index);
  }

  /** One triangle (frame points), wound to face along `n`. */
  tri(a, b, c, n, color) {
    const cross = [
      (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
      (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
      (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
    ];
    const outward = cross[0] * n[0] + cross[1] * n[1] + cross[2] * n[2] < 0;
    const base = this.reserveVertices(3);
    for (const point of outward ? [a, b, c] : [a, c, b]) this.vertex(point, n, color, point[0] * 0.6, point[2] * 0.6);
    this.group.indices.push(base, base + 1, base + 2);
  }

  /** An upright rectangle from (ax, az) to (bx, bz) between two heights, facing `[fx, fz]`. */
  wall(ax, az, bx, bz, bottom, top, facing, color, density) {
    this.quad([ax, bottom, az], [bx, bottom, bz], [bx, top, bz], [ax, top, az], [facing[0], 0, facing[1]], color, density);
  }

  /** A level rectangle at height `y`, facing up or down. */
  slab(x0, x1, z0, z1, y, up, color, density) {
    this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [0, up ? 1 : -1, 0], color, density);
  }

  /** A box seen from outside: four sides, a top, and a bottom when it hangs in the air. */
  box(x0, x1, z0, z1, bottom, top, color, { underside = false, density } = {}) {
    this.parts?.boundary(this, true);
    // Wood is cut along its length: each side is grained the way the piece is longest.
    const [w, d, h] = [Math.abs(x1 - x0), Math.abs(z1 - z0), Math.abs(top - bottom)];
    const wood = this.materialKey === 'wood', alongX = wood && w > d && w > h, alongZ = wood && !alongX && d > h;
    // Each its own cut: from one origin, every board of a counter had the same crack.
    if (wood) this.cutOrigin = [cutAt(x0, z0, bottom), cutAt(z0, bottom, x0)];
    this.grainAlongS = alongX;
    this.wall(x0, z1, x1, z1, bottom, top, [0, 1], color, density);
    this.wall(x0, z0, x1, z0, bottom, top, [0, -1], color, density);
    this.grainAlongS = alongZ;
    this.wall(x1, z0, x1, z1, bottom, top, [1, 0], color, density);
    this.wall(x0, z0, x0, z1, bottom, top, [-1, 0], color, density);
    this.grainAlongS = alongX;
    this.slab(x0, x1, z0, z1, top, true, color, density);
    if (underside) this.slab(x0, x1, z0, z1, bottom, false, color, density);
    this.grainAlongS = false;
    this.cutOrigin = UV_ORIGIN;
    this.parts?.boundary(this, false);
  }

  /** An upright prism — a cask, a pot, a candle — optionally wider in the belly, or drawn in toward its top. */
  prism(x, z, radius, bottom, top, color, { sides = 10, belly = 0, taper = 0, cap = true } = {}) {
    this.parts?.boundary(this, true);
    const rings = belly > 0 ? 6 : 1;
    const ringRadius = (ring) => radius * (1 + belly * Math.sin(Math.PI * ring / rings)) * (1 - taper * ring / rings);
    for (let ring = 0; ring < rings; ring += 1) {
      const [y0, y1] = [bottom + (top - bottom) * ring / rings, bottom + (top - bottom) * (ring + 1) / rings];
      const [r0, r1] = [ringRadius(ring), ringRadius(ring + 1)];
      for (let side = 0; side < sides; side += 1) {
        const [a0, a1] = [Math.PI * 2 * side / sides, Math.PI * 2 * (side + 1) / sides];
        // Normals round the side, so it shades as a curve rather than as facets.
        const [n0, n1] = [[Math.cos(a0), 0, Math.sin(a0)], [Math.cos(a1), 0, Math.sin(a1)]];
        this.smoothFace([
          [x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0], [x + Math.cos(a1) * r0, y0, z + Math.sin(a1) * r0],
          [x + Math.cos(a1) * r1, y1, z + Math.sin(a1) * r1], [x + Math.cos(a0) * r1, y1, z + Math.sin(a0) * r1],
        ], [n0, n1, n1, n0], color);
      }
    }
    if (cap) for (let side = 0; side < sides; side += 1) {
      const [a0, a1] = [Math.PI * 2 * side / sides, Math.PI * 2 * (side + 1) / sides];
      this.tri([x, top, z], [x + Math.cos(a0) * radius, top, z + Math.sin(a0) * radius],
        [x + Math.cos(a1) * radius, top, z + Math.sin(a1) * radius], [0, 1, 0], color);
    }
    this.parts?.boundary(this, false);
  }

  /** A disc hung flat on a wall — a shield, a trencher — facing `[fx, fz]`. */
  disc(x, y, z, radius, facing, color, sides = 12) {
    const across = [facing[1], -facing[0]];
    const rim = (angle) => [x + across[0] * Math.cos(angle) * radius, y + Math.sin(angle) * radius, z + across[1] * Math.cos(angle) * radius];
    for (let side = 0; side < sides; side += 1) {
      const [a0, a1] = [Math.PI * 2 * side / sides, Math.PI * 2 * (side + 1) / sides];
      this.tri([x, y, z], rim(a0), rim(a1), [facing[0], 0, facing[1]], color);
    }
  }

  /**
   * An indexed mesh (RoomProps) stood at frame point (x, y, z), turned by `yaw`
   * and scaled by `[sx, sy, sz]`. Its z is mirrored on the way in, because the
   * frame is the mirror of settlement space: the scan reads true once stored.
   */
  mesh({ positions, normals, uvs, indices, size, tones, finish, minY = 0 }, x, y, z, yaw, [sx, sy, sz], color) {
    this.parts?.boundary(this, true);
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    if (this.contacts && size && !frameRole(this.materialKey)) {
      const half = Math.hypot(size[0] * sx, size[2] * sz) / 2;
      const bottom = y + minY * sy;
      const low = [x - half, bottom, z - half], high = [x + half, bottom + size[1] * sy, z + half];
      this.scanBases = this.contacts.select(low, high, low, high);
    }
    const base = this.reserveVertices(positions.length / 3);
    this.finish = finish;
    const tint = tones ? (this.meshTint ??= [0, 0, 0]) : color;
    const point = this.meshPoint ??= [0, 0, 0];
    const n = this.meshNormal ??= [0, 0, 0];
    for (let index = 0, corner = 0; index < positions.length; index += 3, corner += 2) {
      const px = positions[index] * sx, pz = -positions[index + 2] * sz;
      point[0] = x + cos * px + sin * pz;
      point[1] = y + positions[index + 1] * sy;
      point[2] = z - sin * px + cos * pz;
      // A stretched mesh's normals scale by the inverse.
      const nx = normals[index] / sx, ny = normals[index + 1] / sy, nz = -normals[index + 2] / sz;
      const length = Math.hypot(nx, ny, nz) || 1;
      n[0] = (cos * nx + sin * nz) / length;
      n[1] = ny / length;
      n[2] = (-sin * nx + cos * nz) / length;
      if (tones) for (let k = 0; k < 3; k++) tint[k] = color[k] * tones[index / 3];
      this.vertex(point, n, tint, uvs[corner], uvs[corner + 1]);
    }
    this.finish = null;
    this.scanBases = null;
    for (let index = 0; index < indices.length; index += 3) {
      this.group.indices.push(base + indices[index], base + indices[index + 1], base + indices[index + 2]);
    }
    this.parts?.boundary(this, false);
  }

  /** Indexed spatial/material batches, copied one fixed page per scheduling step. */
  *arraysJob() {
    return yield* this.batches.arraysJob();
  }
  arrays() { return drainJob(this.arraysJob()); }
}
