import { typedArrayJob } from '../SettlementArrayJobs.js';

/**
 * Slope-adaptive stone retaining plinths and entry steps for buildings whose
 * levelled `pad` sits above the surrounding terrain grade.
 *
 * Pure geometry in settlement-local space (`x = planX, z = -planZ, y = absolute`).
 * Batched into one static mesh per settlement so sloped streets show grounded
 * coursed masonry foundations rather than exposed triangular dirt embankments.
 */

const PLINTH_INSET = 0.48;
const MIN_SLOPE_DROP = 0.16;
const FOOTING_BURY = 0.85;
const CAP_OVERHANG = 0.08;
const CAP_HEIGHT = 0.14;
const STEP_RISE = 0.18;
const STEP_RUN = 0.34;
const STEP_WIDTH = 1.85;
const MAX_STEPS = 7;

const STONE_BASE = [0.76, 0.74, 0.71];
const STONE_DARK = [0.56, 0.54, 0.52];
const CAP_STONE = [0.84, 0.82, 0.78];

const SKIP_KINDS = new Set(['wall', 'tower', 'gatehouse']);

class FoundationBuffer {
  constructor() {
    this.positions = [];
    this.uvs = [];
    this.colors = [];
    this.indices = [];
  }

  /** Appends an oriented quad in settlement-local space with outward winding and world-scale UVs. */
  quad(a, b, c, d, colorBottom, colorTop = colorBottom) {
    const base = this.positions.length / 3;
    const width = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const height = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const uMax = Math.max(0.25, width * 0.55);
    const vMax = Math.max(0.25, height * 0.55);
    const verts = [
      [a, [0, 0], colorBottom],
      [b, [uMax, 0], colorBottom],
      [c, [uMax, vMax], colorTop],
      [d, [0, vMax], colorTop],
    ];
    for (const [p, uv, col] of verts) {
      this.positions.push(p[0], p[1], p[2]);
      this.uvs.push(uv[0], uv[1]);
      this.colors.push(col[0], col[1], col[2]);
    }
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Appends an oriented 3D box in a building's local frame `(cx, cz, yaw)`. */
  orientedBox(cx, cz, yaw, lx0, lx1, lz0, lz1, y0, y1, colorBottom, colorTop = colorBottom) {
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const toLocal = (lx, y, lz) => [
      cx + cos * lx + sin * lz,
      y,
      -(cz - sin * lx + cos * lz),
    ];
    // Four vertical walls (outward normals) + top cap.
    const p000 = toLocal(lx0, y0, lz0);
    const p100 = toLocal(lx1, y0, lz0);
    const p101 = toLocal(lx1, y0, lz1);
    const p001 = toLocal(lx0, y0, lz1);
    const p010 = toLocal(lx0, y1, lz0);
    const p110 = toLocal(lx1, y1, lz0);
    const p111 = toLocal(lx1, y1, lz1);
    const p011 = toLocal(lx0, y1, lz1);
    // Front (+lz)
    this.quad(p001, p101, p111, p011, colorBottom, colorTop);
    // Back (-lz)
    this.quad(p100, p000, p010, p110, colorBottom, colorTop);
    // Right (+lx)
    this.quad(p101, p100, p110, p111, colorBottom, colorTop);
    // Left (-lx)
    this.quad(p000, p001, p011, p010, colorBottom, colorTop);
    // Top (+y)
    this.quad(p011, p111, p110, p010, colorTop, colorTop);
  }

  *arraysJob() {
    if (this.indices.length === 0) return null;
    const arrays = { kind: 'foundation' };
    for (const name of ['positions', 'uvs', 'colors', 'indices']) {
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

/**
 * Builds slope-adaptive retaining stone plinths and entry steps for all
 * qualifying buildings in a settlement plan.
 */
export function* settlementFoundationJob(plan, heightAt) {
  const buffer = new FoundationBuffer();
  const buildings = plan?.buildings ?? [];
  for (let index = 0; index < buildings.length; index += 1) {
    const building = buildings[index];
    if (!building.front || SKIP_KINDS.has(building.kind) || !Number.isFinite(building.pad)) continue;
    const halfW = Math.max(1.5, building.width / 2 - PLINTH_INSET);
    const halfD = Math.max(1.5, building.depth / 2 - PLINTH_INSET);
    const minGround = samplePerimeterMin(building, halfW, halfD, heightAt);
    const drop = building.pad - minGround;
    if (!Number.isFinite(drop) || drop < MIN_SLOPE_DROP) continue;

    const topY = building.pad + 0.05;
    const bottomY = minGround - FOOTING_BURY;
    // Main retaining plinth body (darker at buried foot for natural ground-contact AO).
    buffer.orientedBox(
      building.x,
      building.z,
      building.yaw,
      -halfW,
      halfW,
      -halfD,
      halfD,
      bottomY,
      topY - CAP_HEIGHT,
      STONE_DARK,
      STONE_BASE,
    );
    // Projecting bevelled coping ledge at pad level.
    buffer.orientedBox(
      building.x,
      building.z,
      building.yaw,
      -halfW - CAP_OVERHANG,
      halfW + CAP_OVERHANG,
      -halfD - CAP_OVERHANG,
      halfD + CAP_OVERHANG,
      topY - CAP_HEIGHT,
      topY,
      STONE_BASE,
      CAP_STONE,
    );

    // Entry steps when the front doorway threshold sits above the street-side grade.
    const sin = Math.sin(building.yaw);
    const cos = Math.cos(building.yaw);
    const doorOffsetX = Number.isFinite(building.door?.x) ? building.door.x : 0;
    const frontProbeX = building.x + cos * doorOffsetX + sin * (halfD + 1.1);
    const frontProbeZ = building.z - sin * doorOffsetX + cos * (halfD + 1.1);
    const frontDrop = building.pad - heightAt(frontProbeX, frontProbeZ);
    if (Number.isFinite(frontDrop) && frontDrop > 0.18) {
      const steps = Math.min(MAX_STEPS, Math.max(1, Math.ceil(frontDrop / STEP_RISE)));
      const stepHalfW = Math.min(halfW - 0.25, STEP_WIDTH * 0.5);
      for (let s = 0; s < steps; s += 1) {
        const stepTop = topY - (s + 1) * (frontDrop / (steps + 0.35));
        const z0 = halfD + s * STEP_RUN;
        const z1 = z0 + STEP_RUN + 0.04;
        buffer.orientedBox(
          building.x,
          building.z,
          building.yaw,
          doorOffsetX - stepHalfW,
          doorOffsetX + stepHalfW,
          z0,
          z1,
          Math.min(stepTop - 0.35, bottomY * 0.25 + stepTop * 0.75),
          stepTop,
          STONE_DARK,
          CAP_STONE,
        );
      }
    }
    if (index % 12 === 11) yield;
  }
  return yield* buffer.arraysJob();
}
