import { craft } from '../../../craft/settings.generated.js';
import { finishFor, noise, tone } from '../../../craft/finish.js';
import { plinthSkin, wornCap } from '../../../craft/Masonry.js';
import { FORMED_KINDS } from '../formed/FormedKinds.js';
import { terraceMasonry } from '../SettlementTerraces.js';
import { typedArrayJob } from '../SettlementArrayJobs.js';

/**
 * Slope-adaptive stone retaining plinths and entry staircases for buildings
 * whose levelled `pad` sits above the surrounding terrain grade.
 *
 * Pure data + geometry in settlement-local space (`x = planX, z = -planZ, y = absolute`).
 * Both `settlementFoundationJob` (rendering) and `SettlementCollisionProvider`
 * (plinth blocking + walkable stair/landing colliders) consume the exact same
 * cached `planBuildingFoundations` specification and shared bilinear terrain
 * height sampler so visuals, collision, and traversal stay strictly identical.
 */

export const FOUNDATION_SPEC = Object.freeze({
  plinthInset: 0.48,
  minHalfExtent: 1.2,
  minSlopeDrop: 0.16,
  footingBury: 0.85,
  capOverhang: 0.08,
  capHeight: 0.14,
  /** Strict maximum vertical riser height in metres (never silently exceeded). */
  stepRise: 0.18,
  /** Supporting tread depth (wide enough for character capsule ledge support). */
  stepRun: 0.45,
  stepWidth: 1.85,
  /** Straight flights beyond this count split into an upper flight, landing, and turned lower flight. */
  maxStraightSteps: 6,
  maxTotalSteps: 40,
  landingDepth: 1.15,
});

const STONE_BASE = [0.76, 0.74, 0.71];
const STONE_DARK = [0.56, 0.54, 0.52];
const CAP_STONE = [0.84, 0.82, 0.78];

/** How each piece of a terraced square is cut: coursed faces for walls, a worn dressed top for what is walked on. */
const TERRACE_STONE = Object.freeze({
  // Darker than a house's plinth: long faces in full sun, which the plinth's own tone turned white.
  wall: { dark: [0.17, 0.152, 0.126], light: [0.292, 0.264, 0.222], role: 'plinth' },
  pier: { dark: [0.262, 0.24, 0.205], light: [0.402, 0.368, 0.315], role: 'plinth' },
  parapet: { dark: [0.295, 0.272, 0.232], light: [0.41, 0.376, 0.323], role: 'cap' },
  // Whole stones, each cut at the texture's own scale: a doorstep's worn strips would stretch its grain.
  ledge: { dark: [0.31, 0.282, 0.236], light: [0.377, 0.342, 0.286], role: 'cap' },
  step: { dark: [0.23, 0.212, 0.182], light: [0.369, 0.335, 0.28], role: 'cap' },
});

/** Metres of a walk's flagstone and of a tread's block, and the joint left open between two. */
const LAID = Object.freeze({ ledge: 0.72, step: 0.95, joint: 0.012 });

/**
 * A walk or tread as the stones it is laid of: uneven lengths, open joints, some
 * settled by a finger's breadth. For the eye alone; what is walked on stays whole.
 */
function laidStones(piece) {
  const length = LAID[piece.role];
  if (!length) return [piece];
  const alongX = piece.width >= piece.depth, long = Math.max(piece.width, piece.depth), short = Math.min(piece.width, piece.depth);
  const seed = (...key) => noise(Math.round(piece.x * 50), Math.round(piece.z * 50), Math.round(piece.topY * 50), ...key);
  const rows = piece.role === 'ledge' ? 3 : 1, stones = [];
  for (let row = 0; row < rows; row += 1) {
    const count = Math.max(1, Math.round(long / length)), edge = (i) => (i === 0 ? 0 : i === count ? long : long * (i + (seed(row, i, 'split') - 0.5) * 0.5) / count);
    for (let i = 0; i < count; i += 1) {
      const from = edge(i) + (i ? LAID.joint / 2 : 0), to = edge(i + 1) - (i < count - 1 ? LAID.joint / 2 : 0);
      const near = short * row / rows + (row ? LAID.joint / 2 : 0), far = short * (row + 1) / rows - (row < rows - 1 ? LAID.joint / 2 : 0);
      const along = (from + to) / 2 - long / 2, across = (near + far) / 2 - short / 2;
      stones.push({ ...piece, x: piece.x + (alongX ? along : across), z: piece.z + (alongX ? across : along),
        width: alongX ? to - from : far - near, depth: alongX ? far - near : to - from,
        topY: piece.topY - seed(row, i, 'settled') ** 3 * 0.018, shade: 0.82 + seed(row, i, 'shade') * 0.32 });
    }
  }
  return stones;
}

const SKIP_KINDS = new Set(['wall', 'tower', 'gatehouse', ...FORMED_KINDS]);

/**
 * Shared terrain height sampler matching the rendered terrain mesh, triangle for triangle.
 * Used by both `SettlementSite` and `SettlementCollisionProvider` so rendering
 * and collision sample identical ground elevations at every foundation vertex.
 */
export function createSettlementTerrainHeightSampler(sampleCellHeight, settlement, tileSize) {
  const cache = new Map();
  const vertex = (x, z) => {
    const key = `${x},${z}`;
    let height = cache.get(key);
    if (height === undefined) {
      height = sampleCellHeight(x, z);
      cache.set(key, height);
    }
    return height;
  };
  return (planX, planZ) => {
    const cellX = settlement.cellX + planX / tileSize;
    const cellZ = settlement.cellZ + planZ / tileSize;
    const x0 = Math.floor(cellX);
    const z0 = Math.floor(cellZ);
    const tx = cellX - x0;
    const tz = cellZ - z0;
    // The mesh splits a cell along the diagonal from its low corner to its high one. A bilinear
    // blend curves between them, and on a bent cell the ground came up through paving laid on it.
    const low = vertex(x0, z0);
    const high = vertex(x0 + 1, z0 + 1);
    if (tx >= tz) {
      const side = vertex(x0 + 1, z0);
      return low + (side - low) * tx + (high - side) * tz;
    }
    const side = vertex(x0, z0 + 1);
    return low + (side - low) * tz + (high - side) * tx;
  };
}

class FoundationBuffer {
  constructor() {
    this.positions = [];
    this.uvs = [];
    this.colors = [];
    this.footHeights = [];
    this.indices = [];
    /** Where in the stone's texture the next pieces are cut from, so that neighbours are not cut alike. */
    this.cut = [0, 0];
  }

  /** Appends an oriented quad in settlement-local space with outward CCW winding and per-vertex footHeight. */
  quad(a, b, c, d, colorBottom, colorTop, fhA, fhB, fhC, fhD) {
    const base = this.positions.length / 3;
    const width = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const height = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const uMax = Math.max(0.25, width * 0.55);
    const vMax = Math.max(0.25, height * 0.55);
    const verts = [
      [a, [0, 0], colorBottom, fhA],
      [b, [uMax, 0], colorBottom, fhB],
      [c, [uMax, vMax], colorTop, fhC],
      [d, [0, vMax], colorTop, fhD],
    ];
    for (const [p, uv, col, fh] of verts) {
      this.positions.push(p[0], p[1], p[2]);
      this.uvs.push(uv[0] + this.cut[0], uv[1] + this.cut[1]);
      this.colors.push(col[0], col[1], col[2]);
      this.footHeights.push(fh);
    }
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /**
   * Appends an oriented 3D box in a building's local frame `(cx, cz, yaw)` with
   * outward normals and per-vertex ground-relative `footHeight`.
   */
  orientedBox(cx, cz, yaw, lx0, lx1, lz0, lz1, y0, y1, colorBottom, colorTop, heightAt, finish, role, faces) {
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const toPlan = (lx, lz) => [cx + cos * lx + sin * lz, cz - sin * lx + cos * lz];
    const corner = (lx, y, lz) => {
      const [px, pz] = toPlan(lx, lz);
      const ground = heightAt(px, pz);
      const fh = Number.isFinite(ground) ? Math.max(0, y - ground) : 0;
      return { p: [px, y, -pz], fh };
    };
    const top = y1;
    const textured = craft.groups.foundations && y1-y0 > craft.wear.nose*2;
    const cap = textured && role !== 'plinth';
    if (cap) y1 -= Math.min(craft.wear.nose,(lx1-lx0)*0.09,(lz1-lz0)*0.09);
    const quad = ([a,b,c,d], low, high) => this.quad(a.p,b.p,c.p,d.p,low,high,a.fh,b.fh,c.fh,d.fh);
    if (textured && !cap) {
      plinthSkin(corner,quad,[lx0,lx1,lz0,lz1,y0,y1],finish,colorTop,faces);
      colorTop = tone(colorTop,0.68);
      colorBottom = tone(colorBottom,0.76);
    }
    const v000 = corner(lx0, y0, lz0);
    const v100 = corner(lx1, y0, lz0);
    const v101 = corner(lx1, y0, lz1);
    const v001 = corner(lx0, y0, lz1);
    const v010 = corner(lx0, y1, lz0);
    const v110 = corner(lx1, y1, lz0);
    const v111 = corner(lx1, y1, lz1);
    const v011 = corner(lx0, y1, lz1);
    // Front (+lz plan → outward -Z at yaw=0)
    this.quad(v101.p, v001.p, v011.p, v111.p, colorBottom, colorTop, v101.fh, v001.fh, v011.fh, v111.fh);
    // Back (-lz plan → outward +Z at yaw=0)
    this.quad(v000.p, v100.p, v110.p, v010.p, colorBottom, colorTop, v000.fh, v100.fh, v110.fh, v010.fh);
    // Right (+lx plan → outward +X at yaw=0)
    this.quad(v100.p, v101.p, v111.p, v110.p, colorBottom, colorTop, v100.fh, v101.fh, v111.fh, v110.fh);
    // Left (-lx plan → outward -X at yaw=0)
    this.quad(v001.p, v000.p, v010.p, v011.p, colorBottom, colorTop, v001.fh, v000.fh, v010.fh, v011.fh);
    if (cap) return wornCap(corner,quad,[lx0,lx1,lz0,lz1,top],finish,colorTop,role === 'step');
    // Top (+y → outward +Y)
    this.quad(v010.p, v110.p, v111.p, v011.p, colorTop, colorTop, v010.fh, v110.fh, v111.fh, v011.fh);
  }

  *arraysJob() {
    if (this.indices.length === 0) return null;
    const arrays = { kind: 'foundation' };
    for (const name of ['positions', 'uvs', 'colors', 'footHeights', 'indices']) {
      arrays[name] = yield* typedArrayJob(this[name], name === 'indices' ? Uint32Array : Float32Array);
    }
    return arrays;
  }
}

function samplePerimeterMin(building, halfW, halfD, heightAt) {
  const sin = Math.sin(building.yaw);
  const cos = Math.cos(building.yaw);
  const samples = [
    [-halfW, -halfD], [0, -halfD], [halfW, -halfD],
    [halfW, 0], [halfW, halfD], [0, halfD],
    [-halfW, halfD], [-halfW, 0],
  ];
  let minY = Infinity;
  for (const [lx, lz] of samples) {
    const px = building.x + cos * lx + sin * lz;
    const pz = building.z - sin * lx + cos * lz;
    const h = heightAt(px, pz);
    if (Number.isFinite(h) && h < minY) minY = h;
  }
  return minY;
}

function makeStepRecord({ building, buildingIndex, stepIndex, lx0, lx1, lz0, lz1, topY, heightAt, fallbackGround, isLanding = false }) {
  const sin = Math.sin(building.yaw);
  const cos = Math.cos(building.yaw);
  const localX = (lx0 + lx1) * 0.5;
  const localZ = (lz0 + lz1) * 0.5;
  const planX = building.x + cos * localX + sin * localZ;
  const planZ = building.z - sin * localX + cos * localZ;
  const localGround = heightAt(planX, planZ);
  const groundRef = Number.isFinite(localGround) ? localGround : fallbackGround;
  const bottomY = Math.min(topY - 0.35, groundRef - 0.45);
  return {
    buildingIndex,
    stepIndex,
    isLanding,
    x: building.x,
    z: building.z,
    planX,
    planZ,
    yaw: building.yaw,
    localX,
    localZ,
    lx0,
    lx1,
    lz0,
    lz1,
    width: Math.abs(lx1 - lx0),
    depth: Math.abs(lz1 - lz0),
    bottomY,
    topY,
    minGround: groundRef,
  };
}

function planBuildingStairs({ building, index, halfW, halfD, minGround, heightAt, steps, canPlace, reserve }) {
  const sin = Math.sin(building.yaw);
  const cos = Math.cos(building.yaw);
  const toPlan = (x, z) => [building.x + cos * x + sin * z, building.z - sin * x + cos * z];
  const stepHalfW = Math.max(0.55, Math.min(halfW - 0.15, FOUNDATION_SPEC.stepWidth * 0.5));
  const doorX = Number.isFinite(building.door?.x) ? building.door.x : 0;
  const startZ = Math.max(halfD + FOUNDATION_SPEC.capOverhang, building.door?.z ?? 0);
  const { stepRise, stepRun, maxStraightSteps, landingDepth } = FOUNDATION_SPEC;
  const frontGround = heightAt(...toPlan(doorX, startZ + stepRun * 3));
  if (!Number.isFinite(frontGround)) return false;
  if (Math.abs(building.pad - frontGround) <= stepRise) {
    const probes = [0, 1, 2].map((i) => heightAt(...toPlan(doorX, startZ + stepRun * i)));
    if (probes.every(Number.isFinite) && probes.every((h) => Math.abs(building.pad - h) <= stepRise)) return true;
  }
  if (frontGround > building.pad + stepRise) return false;

  const tryFlight = (count, turn) => {
    const upper = turn === 0 ? count : Math.min(4, Math.floor(count / 2));
    const rectangles = [];
    for (let i = 0; i < upper; i += 1) {
      rectangles.push({ lx0: doorX - stepHalfW, lx1: doorX + stepHalfW,
        lz0: startZ + i * stepRun, lz1: startZ + (i + 1) * stepRun });
    }
    let endX = doorX;
    let endZ = startZ + upper * stepRun;
    if (turn !== 0) {
      const landingZ0 = endZ;
      const landingZ1 = landingZ0 + landingDepth;
      rectangles.push({ lx0: doorX - stepHalfW, lx1: doorX + stepHalfW,
        lz0: landingZ0, lz1: landingZ1, isLanding: true });
      const lowerCount = count - upper - 1;
      const edge = doorX + turn * stepHalfW;
      for (let i = 0; i < lowerCount; i += 1) {
        const a = edge + turn * i * stepRun;
        const b = a + turn * stepRun;
        rectangles.push({ lx0: Math.min(a, b), lx1: Math.max(a, b), lz0: landingZ0, lz1: landingZ1 });
      }
      endX = edge + turn * lowerCount * stepRun;
      endZ = (landingZ0 + landingZ1) / 2;
    }
    const endGround = heightAt(...toPlan(endX, endZ));
    const riser = (building.pad - endGround) / count;
    if (!Number.isFinite(riser) || riser <= 0 || riser > stepRise + 1e-9) return false;

    const candidate = rectangles.map((box, i) => makeStepRecord({
      ...box, building, buildingIndex: index, stepIndex: i,
      topY: building.pad - (i + 1) * riser, heightAt, fallbackGround: minGround,
    }));
    const last = candidate.at(-1);
    last.exit = toPlan(endX, endZ);
    if (Math.abs(last.topY - last.minGround) > stepRise + 1e-9) return false;
    if (candidate.some((step) => step.minGround > step.topY + stepRise)) return false;
    if (canPlace && !canPlace(building, candidate)) return false;
    reserve?.(candidate);
    steps.push(...candidate);
    return true;
  };

  for (let count = 1; count <= maxStraightSteps; count += 1) {
    if (tryFlight(count, 0)) return true;
  }
  const preferredTurn = doorX >= 0 ? -1 : 1;
  for (let count = maxStraightSteps + 1; count <= FOUNDATION_SPEC.maxTotalSteps; count += 1) {
    if (tryFlight(count, preferredTurn) || tryFlight(count, -preferredTurn)) return true;
  }
  return false;
}

const FOUNDATION_PLAN_CACHE = new WeakMap();

/**
 * Incremental generator for planning foundations & stairs without main-thread
 * hitches on large cities. Caches the completed specification per `plan`.
 */
export function* planBuildingFoundationsJob(plan, heightAt, { plinthHeightAt = heightAt, canPlace, reserve } = {}) {
  if (plan?.foundationPlan) return plan.foundationPlan;
  if (plan && FOUNDATION_PLAN_CACHE.has(plan)) return FOUNDATION_PLAN_CACHE.get(plan);
  const plinths = [];
  const steps = [];
  const unresolvedEntrances = [];
  const buildings = plan?.buildings ?? [];
  for (let index = 0; index < buildings.length; index += 1) {
    const building = buildings[index];
    if (!building.front || SKIP_KINDS.has(building.kind) || !Number.isFinite(building.pad)) continue;
    const rawHalfW = (building.width ?? 0) * 0.5;
    const rawHalfD = (building.depth ?? 0) * 0.5;
    if (!(rawHalfW > 0.8 && rawHalfD > 0.8)) continue;
    const inset = Math.min(
      FOUNDATION_SPEC.plinthInset,
      Math.max(0.1, Math.min(rawHalfW, rawHalfD) - FOUNDATION_SPEC.minHalfExtent),
    );
    const halfW = Math.max(FOUNDATION_SPEC.minHalfExtent, rawHalfW - inset);
    const halfD = Math.max(FOUNDATION_SPEC.minHalfExtent, rawHalfD - inset);
    const minGround = samplePerimeterMin(building, halfW, halfD, plinthHeightAt);
    const drop = building.pad - minGround;
    const minDrop = building.grammar?.foundationStyle === 'terraced-cellar' ? 0.10 : FOUNDATION_SPEC.minSlopeDrop;
    if (!Number.isFinite(drop)) {
      if (building.door) unresolvedEntrances.push(index);
      continue;
    }
    if (drop < minDrop) {
      if (building.door && !planBuildingStairs({ building, index, halfW, halfD, minGround, heightAt, steps, canPlace, reserve })) unresolvedEntrances.push(index);
      if (index % 8 === 7) yield;
      continue;
    }

    const topY = building.pad;
    const bottomY = minGround - FOUNDATION_SPEC.footingBury;
    plinths.push({
      buildingIndex: index,
      x: building.x,
      z: building.z,
      yaw: building.yaw,
      halfW,
      halfD,
      width: halfW * 2,
      depth: halfD * 2,
      bottomY,
      topY,
      minGround,
    });

    if (!planBuildingStairs({ building, index, halfW, halfD, minGround, heightAt, steps, canPlace, reserve })) unresolvedEntrances.push(index);
    if (index % 8 === 7) yield;
  }
  const result = Object.freeze({ plinths, steps, unresolvedEntrances });
  if (plan) FOUNDATION_PLAN_CACHE.set(plan, result);
  return result;
}

/** Synchronous convenience wrapper (reuses cached result when already planned incrementally). */
export function planBuildingFoundations(plan, heightAt, options) {
  if (plan?.foundationPlan) return plan.foundationPlan;
  if (plan && FOUNDATION_PLAN_CACHE.has(plan)) return FOUNDATION_PLAN_CACHE.get(plan);
  const job = planBuildingFoundationsJob(plan, heightAt, options);
  let step = job.next();
  while (!step.done) step = job.next();
  return step.value;
}

/**
 * Builds slope-adaptive retaining stone plinths and entry staircases for all
 * qualifying buildings in a settlement plan, yielding incrementally.
 */
export function* settlementFoundationJob(plan, heightAt) {
  const buffer = new FoundationBuffer();
  const { plinths, steps } = yield* planBuildingFoundationsJob(plan, heightAt);
  for (let index = 0; index < plinths.length; index += 1) {
    const p = plinths[index];
    const finish = finishFor(plan.buildings?.[p.buildingIndex] ?? p, plan.profile);
    buffer.orientedBox(
      p.x,
      p.z,
      p.yaw,
      -p.halfW,
      p.halfW,
      -p.halfD,
      p.halfD,
      p.bottomY,
      p.topY - FOUNDATION_SPEC.capHeight,
      STONE_DARK,
      STONE_BASE,
      heightAt, finish, 'plinth',
    );
    buffer.orientedBox(
      p.x,
      p.z,
      p.yaw,
      -p.halfW - FOUNDATION_SPEC.capOverhang,
      p.halfW + FOUNDATION_SPEC.capOverhang,
      -p.halfD - FOUNDATION_SPEC.capOverhang,
      p.halfD + FOUNDATION_SPEC.capOverhang,
      p.topY - FOUNDATION_SPEC.capHeight,
      p.topY,
      STONE_BASE,
      CAP_STONE,
      heightAt, finish, 'cap',
    );
    if (index % 12 === 11) yield;
  }
  for (let index = 0; index < steps.length; index += 1) {
    const s = steps[index];
    buffer.orientedBox(
      s.x,
      s.z,
      s.yaw,
      s.lx0,
      s.lx1,
      s.lz0,
      s.lz1,
      s.bottomY,
      s.topY,
      STONE_DARK,
      CAP_STONE,
      heightAt, finishFor(plan.buildings?.[s.buildingIndex] ?? s, plan.profile), 'step',
    );
    if (index % 24 === 23) yield;
  }
  // Moss and damp gather at the foot of a wall, never on stone that is walked on all day.
  const trodden = (x, z) => heightAt(x, z) - 1.5;
  for (const { terrace } of plan.squares ?? []) {
    if (!terrace) continue;
    for (const [index, stone] of terraceMasonry(terrace).flatMap(laidStones).entries()) {
      const finish = finishFor(stone, plan.profile);
      const { dark, light, role } = TERRACE_STONE[stone.role];
      buffer.cut = [noise(finish.id, 'u') * 7, noise(finish.id, 'v') * 7];
      buffer.orientedBox(stone.x, stone.z, 0, -stone.width / 2, stone.width / 2, -stone.depth / 2, stone.depth / 2,
        stone.bottomY, stone.topY, tone(dark, stone.shade ?? 1), tone(light, stone.shade ?? 1), stone.role === 'step' || stone.role === 'ledge' ? trodden : heightAt, finish, role, stone.faces);
      if (index % 12 === 11) yield;
    }
    buffer.cut = [0, 0];
  }
  return yield* buffer.arraysJob();
}
