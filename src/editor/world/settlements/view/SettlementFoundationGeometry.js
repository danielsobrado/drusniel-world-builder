import { typedArrayJob } from '../SettlementArrayJobs.js';

/**
 * Slope-adaptive stone retaining plinths and entry steps for buildings whose
 * levelled `pad` sits above the surrounding terrain grade.
 *
 * Pure data + geometry in settlement-local space (`x = planX, z = -planZ, y = absolute`).
 * Both `settlementFoundationJob` (rendering) and `SettlementCollisionProvider`
 * (walkable step collision) consume `planBuildingFoundations` so visuals,
 * collision, and traversal stay strictly consistent.
 */

export const FOUNDATION_SPEC = Object.freeze({
  plinthInset: 0.48,
  minHalfExtent: 1.2,
  minSlopeDrop: 0.16,
  footingBury: 0.85,
  capOverhang: 0.08,
  capHeight: 0.14,
  stepRise: 0.18,
  stepRun: 0.40,
  stepWidth: 1.85,
  maxSteps: 7,
});

const STONE_BASE = [0.76, 0.74, 0.71];
const STONE_DARK = [0.56, 0.54, 0.52];
const CAP_STONE = [0.84, 0.82, 0.78];

const SKIP_KINDS = new Set(['wall', 'tower', 'gatehouse']);

class FoundationBuffer {
  constructor() {
    this.positions = [];
    this.uvs = [];
    this.colors = [];
    this.footHeights = [];
    this.indices = [];
  }

  /** Appends an oriented quad in settlement-local space with outward CCW winding and world-scale UVs. */
  quad(a, b, c, d, colorBottom, colorTop = colorBottom, footBottom = 0, footTop = footBottom) {
    const base = this.positions.length / 3;
    const width = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const height = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const uMax = Math.max(0.25, width * 0.55);
    const vMax = Math.max(0.25, height * 0.55);
    const verts = [
      [a, [0, 0], colorBottom, footBottom],
      [b, [uMax, 0], colorBottom, footBottom],
      [c, [uMax, vMax], colorTop, footTop],
      [d, [0, vMax], colorTop, footTop],
    ];
    for (const [p, uv, col, fh] of verts) {
      this.positions.push(p[0], p[1], p[2]);
      this.uvs.push(uv[0], uv[1]);
      this.colors.push(col[0], col[1], col[2]);
      this.footHeights.push(fh);
    }
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Appends an oriented 3D box in a building's local frame `(cx, cz, yaw)` with outward normals. */
  orientedBox(cx, cz, yaw, lx0, lx1, lz0, lz1, y0, y1, colorBottom, colorTop = colorBottom, groundRef = y0) {
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    // Settlement-local space negates plan Z (left-handed flip), so CCW outward winding
    // on each face runs right-to-left in plan-local coordinates.
    const toLocal = (lx, y, lz) => [
      cx + cos * lx + sin * lz,
      y,
      -(cz - sin * lx + cos * lz),
    ];
    const p000 = toLocal(lx0, y0, lz0);
    const p100 = toLocal(lx1, y0, lz0);
    const p101 = toLocal(lx1, y0, lz1);
    const p001 = toLocal(lx0, y0, lz1);
    const p010 = toLocal(lx0, y1, lz0);
    const p110 = toLocal(lx1, y1, lz0);
    const p111 = toLocal(lx1, y1, lz1);
    const p011 = toLocal(lx0, y1, lz1);
    const fh0 = Math.max(0, y0 - groundRef);
    const fh1 = Math.max(0, y1 - groundRef);
    // Front (+lz plan → outward -Z at yaw=0)
    this.quad(p101, p001, p011, p111, colorBottom, colorTop, fh0, fh1);
    // Back (-lz plan → outward +Z at yaw=0)
    this.quad(p000, p100, p110, p010, colorBottom, colorTop, fh0, fh1);
    // Right (+lx plan → outward +X at yaw=0)
    this.quad(p100, p101, p111, p110, colorBottom, colorTop, fh0, fh1);
    // Left (-lx plan → outward -X at yaw=0)
    this.quad(p001, p000, p010, p011, colorBottom, colorTop, fh0, fh1);
    // Top (+y → outward +Y)
    this.quad(p010, p110, p111, p011, colorTop, colorTop, fh1, fh1);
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

/**
 * Pure deterministic foundation + entry-step plan shared by rendering,
 * collision, and decoration-clearance checks.
 */
export function planBuildingFoundations(plan, heightAt) {
  const plinths = [];
  const steps = [];
  const buildings = plan?.buildings ?? [];
  for (let index = 0; index < buildings.length; index += 1) {
    const building = buildings[index];
    if (!building.front || SKIP_KINDS.has(building.kind) || !Number.isFinite(building.pad)) continue;
    const rawHalfW = (building.width ?? 0) * 0.5;
    const rawHalfD = (building.depth ?? 0) * 0.5;
    if (!(rawHalfW > 0.8 && rawHalfD > 0.8)) continue;
    const inset = Math.min(FOUNDATION_SPEC.plinthInset, Math.max(0.1, Math.min(rawHalfW, rawHalfD) - FOUNDATION_SPEC.minHalfExtent));
    const halfW = Math.max(FOUNDATION_SPEC.minHalfExtent, rawHalfW - inset);
    const halfD = Math.max(FOUNDATION_SPEC.minHalfExtent, rawHalfD - inset);
    const minGround = samplePerimeterMin(building, halfW, halfD, heightAt);
    const drop = building.pad - minGround;
    if (!Number.isFinite(drop) || drop < FOUNDATION_SPEC.minSlopeDrop) continue;

    const topY = building.pad + 0.05;
    const bottomY = minGround - FOUNDATION_SPEC.footingBury;
    plinths.push({
      buildingIndex: index,
      x: building.x,
      z: building.z,
      yaw: building.yaw,
      halfW,
      halfD,
      bottomY,
      topY,
      minGround,
    });

    const sin = Math.sin(building.yaw);
    const cos = Math.cos(building.yaw);
    const stepHalfW = Math.max(0.55, Math.min(halfW - 0.15, FOUNDATION_SPEC.stepWidth * 0.5));
    const rawDoorX = Number.isFinite(building.door?.x) ? building.door.x : 0;
    const maxDoorShift = Math.max(0, halfW - stepHalfW - 0.1);
    const doorOffsetX = Math.max(-maxDoorShift, Math.min(maxDoorShift, rawDoorX));
    const frontProbeX = building.x + cos * doorOffsetX + sin * (halfD + 1.1);
    const frontProbeZ = building.z - sin * doorOffsetX + cos * (halfD + 1.1);
    const frontGround = heightAt(frontProbeX, frontProbeZ);
    const frontDrop = building.pad - frontGround;
    if (Number.isFinite(frontDrop) && frontDrop > 0.18) {
      const count = Math.min(FOUNDATION_SPEC.maxSteps, Math.max(1, Math.ceil(frontDrop / FOUNDATION_SPEC.stepRise)));
      for (let s = 0; s < count; s += 1) {
        const stepTop = topY - (s + 1) * (frontDrop / (count + 0.35));
        const z0 = halfD + s * FOUNDATION_SPEC.stepRun;
        const z1 = z0 + FOUNDATION_SPEC.stepRun;
        const localZ = (z0 + z1) * 0.5;
        const stepPlanX = building.x + cos * doorOffsetX + sin * localZ;
        const stepPlanZ = building.z - sin * doorOffsetX + cos * localZ;
        const localGround = heightAt(stepPlanX, stepPlanZ);
        const stepBottom = Math.min(stepTop - 0.35, (Number.isFinite(localGround) ? localGround : minGround) - 0.45);
        steps.push({
          buildingIndex: index,
          stepIndex: s,
          x: building.x,
          z: building.z,
          planX: stepPlanX,
          planZ: stepPlanZ,
          yaw: building.yaw,
          localX: doorOffsetX,
          localZ,
          lx0: doorOffsetX - stepHalfW,
          lx1: doorOffsetX + stepHalfW,
          lz0: z0,
          lz1: z1 + 0.04,
          width: stepHalfW * 2,
          depth: FOUNDATION_SPEC.stepRun,
          bottomY: stepBottom,
          topY: stepTop,
          minGround: Number.isFinite(localGround) ? localGround : minGround,
        });
      }
    }
  }
  return { plinths, steps };
}

/**
 * Builds slope-adaptive retaining stone plinths and entry steps for all
 * qualifying buildings in a settlement plan.
 */
export function* settlementFoundationJob(plan, heightAt) {
  const buffer = new FoundationBuffer();
  const { plinths, steps } = planBuildingFoundations(plan, heightAt);
  for (let index = 0; index < plinths.length; index += 1) {
    const p = plinths[index];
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
      p.minGround,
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
      p.minGround,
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
      s.minGround,
    );
    if (index % 24 === 23) yield;
  }
  return yield* buffer.arraysJob();
}
