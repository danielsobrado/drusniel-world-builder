import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { CharacterMotor } from '../src/editor/collision/character/CharacterMotor.js';
import { SettlementCollisionProvider } from '../src/editor/collision/providers/SettlementCollisionProvider.js';
import { TerrainCollisionProvider } from '../src/editor/collision/providers/TerrainCollisionProvider.js';
import { rectContains } from '../src/editor/world/settlements/SettlementGeometry.js';
import { settlementPavingJob } from '../src/editor/world/settlements/paving/SettlementPavingGeometry.js';
import { TERRACE, planTerrace, terraceFooting, terraceFootprints, terraceHeight, terraceMasonry, terracePavingHeight, terracePoint, terraceSpots } from '../src/editor/world/settlements/SettlementTerraces.js';

const square = { x: 0, z: 0, radius: 27 };
const tileSize = 2;
/** The paving's own lift off the ground, with a square's (SettlementPavingGeometry). */
const PAVING_LIFT = 0.095;
const plan = (sampleHeight, offset = 0.74) => planTerrace({ square, sampleHeight, tileSize, vertexAt: () => offset });
const slopes = {
  'up +x': (x, z) => 20 + 0.26 * x + 0.03 * z,
  'up -x': (x) => 20 - 0.24 * x,
  'up +z': (x, z) => 20 + 0.25 * z,
  'up -z': (x, z) => 20 - 0.2 * z + 0.05 * x,
};
/** The drawn ground: the terrain's vertices, joined by its own two triangles a cell. */
function ground(terrace, hill, offset = 0.74) {
  const vertex = (i, j) => { const x = offset + i * tileSize, z = offset + j * tileSize; return terraceHeight(terrace, x, z, hill(x, z)); };
  return (x, z) => {
    const cx = (x - offset) / tileSize, cz = (z - offset) / tileSize, i = Math.floor(cx), j = Math.floor(cz), tx = cx - i, tz = cz - j;
    const low = vertex(i, j), high = vertex(i + 1, j + 1);
    return tx >= tz ? low + (vertex(i + 1, j) - low) * tx + (high - vertex(i + 1, j)) * tz : low + (vertex(i, j + 1) - low) * tz + (high - vertex(i, j + 1)) * tx;
  };
}

test('a level square is left as it is', () => {
  assert.equal(plan((x) => 20 + 0.05 * x), null);
});

for (const [name, hill] of Object.entries(slopes)) {
  test(`${name}: neither ground nor paving shows through walls, walks or steps`, () => {
    const terrace = plan(hill), drawn = ground(terrace, hill), paved = terracePavingHeight(terrace, drawn);
    for (const { x, z, width, depth, topY, role } of terraceMasonry(terrace)) {
      if (role === 'pier' || role === 'parapet') continue;
      // Walls are built in lifts under a dressed walk: the walk is what has to cover the ground.
      if (role === 'wall') continue;
      const top = topY;
      for (let i = 0; i <= 4; i += 1) for (let j = 0; j <= 4; j += 1) {
        const px = x + (i / 4 - 0.5) * (width - 0.02), pz = z + (j / 4 - 0.5) * (depth - 0.02);
        if (Math.hypot(px, pz) > square.radius) continue;
        assert.ok(drawn(px, pz) <= top + 0.01, `${role} at ${px.toFixed(1)},${pz.toFixed(1)}`);
        assert.ok(paved(px, pz) + PAVING_LIFT <= top, `${role} paving at ${px.toFixed(1)},${pz.toFixed(1)}`);
      }
    }
  });

  test(`${name}: the hillside is itself again past the rim, and steps can be climbed`, () => {
    const terrace = plan(hill);
    for (let turn = 0; turn < 16; turn += 1) {
      const r = terrace.reach + TERRACE.blend + 0.01, x = Math.sin(turn * Math.PI / 8) * r, z = Math.cos(turn * Math.PI / 8) * r;
      assert.equal(terraceHeight(terrace, x, z, hill(x, z)), hill(x, z));
    }
    const steps = terraceMasonry(terrace).filter(({ role }) => role === 'step');
    for (const { from, to, v, low } of terrace.flights) {
      // A flight's own treads: those between its foot and its head, on its side of the square.
      const inFlight = steps.filter((step) => {
        const along = terrace.axis, u = step[along] * terrace.sign, across = step[along === 'x' ? 'z' : 'x'];
        return u > from && u < to + TERRACE.landing && Math.abs(across - v) < 0.01;
      }).map(({ topY }) => topY);
      assert.ok(inFlight.length > 3);
      inFlight.reduce((below, top) => { assert.ok(top > below && top - below <= TERRACE.rise + 1e-6); return top; }, low);
    }
  });

  test(`${name}: stalls and lanterns are set out clear of the masonry`, () => {
    const terrace = plan(hill), taken = terraceFootprints(terrace), spots = terraceSpots(terrace);
    assert.ok(spots.filter(({ kind }) => kind === 'stall').length >= 10);
    for (const { kind, x, z } of spots) {
      if (kind === 'lantern') assert.ok(!taken.some((box) => rectContains(box, x, z, 0)), `${kind} at ${x.toFixed(1)},${z.toFixed(1)}`);
    }
  });
}

const { player } = yaml.load(readFileSync('editor.config.yaml', 'utf8'));
const walker = { radius: 0.35, bodyHeight: 1.8, skinWidth: 0.03, maxSlopeDegrees: 50, maxSubstepDistance: 0.25, maxIterations: 6 };
const CHUNK = 64;

/** The game's own walker on a terraced square, from one `(u, v)` straight towards another; where it ends, and how high. */
function walk(terrace, hill, from, to) {
  const drawn = ground(terrace, hill), entry = { settlement: { id: 1, cellX: 0, cellZ: 0 } };
  const plan = { buildings: [], props: [], squares: [{ ...square, terrace }], foundationPlan: { plinths: [], steps: [] } };
  const field = { tileSize: 1, entriesNear: () => [{ entry }], ensurePlan: () => ({ plan }), sampleGround: drawn };
  const provider = new SettlementCollisionProvider({ terrainView: { worldStore: { generator: { ensureSettlementField: () => field } } }, chunkWorldSize: CHUNK });
  const colliders = [-1, 0].flatMap((x) => [-1, 0].flatMap((z) => provider.preparedChunkData(x, z).colliders));
  const motor = new CharacterMotor({
    collisionRuntime: {
      checkMovementReadiness: () => ({ ready: true, missing: [], truncated: false }),
      querySweptCapsule: ({ out = [] }) => { out.length = 0; out.push(...colliders); return out; },
    },
    terrainProvider: new TerrainCollisionProvider({ getHeight: (x, z) => drawn(x, -z), sampleDistance: walker.radius }),
    config: walker, stepHeight: player.stepHeight, groundSnapDistance: player.groundSnapDistance,
  });
  const world = ([u, v]) => { const [x, z] = terracePoint(terrace, u, v); return { x, z: -z }; };
  const goal = world(to);
  let at = world(from);
  at.y = drawn(at.x, -at.z);
  for (let step = 0; step < 400; step += 1) {
    const dx = goal.x - at.x, dz = goal.z - at.z, left = Math.hypot(dx, dz);
    if (left < 0.05) break;
    const pace = Math.min(0.12, left) / left;
    const { position, supportHeight } = motor.move({ start: at, displacement: { x: dx * pace, z: dz * pace }, grounded: true });
    at = { x: position.x, y: supportHeight, z: position.z };
  }
  return { short: Math.hypot(goal.x - at.x, goal.z - at.z), y: at.y };
}

for (const [name, hill] of Object.entries(slopes)) {
  test(`${name}: every flight can be walked up and down, and no wall can`, () => {
    const terrace = plan(hill);
    terrace.flights.forEach(({ from, to, v, low, high }, index) => {
      const foot = [from - 1, v], head = [to + 1.6, v];
      const up = walk(terrace, hill, foot, head);
      assert.ok(up.short < 0.1 && Math.abs(up.y - high) < 0.4, `flight ${index} up: ${up.short.toFixed(2)} m short`);
      const down = walk(terrace, hill, head, foot);
      assert.ok(down.short < 0.1 && Math.abs(down.y - low) < 0.4, `flight ${index} down: ${down.short.toFixed(2)} m short`);
      const wall = terrace.walls[index];
      assert.ok(walk(terrace, hill, [wall.from - 2, 0], [wall.to + 1, 0]).short > 1.5, `wall ${index}`);
    });
  });
}

test('people stand on the masonry, and never on a parapet', () => {
  const terrace = plan(slopes['up +x']);
  for (const { x, z, topY, role } of terraceMasonry(terrace)) {
    if (Math.hypot(x, z) > square.radius) continue;
    const footing = terraceFooting(terrace, x, z);
    if (role === 'step') assert.ok(Math.abs(footing - topY) < 0.2, `${role} ${footing} ${topY}`);
    if (role === 'parapet') assert.equal(footing, false);
  }
  assert.equal(terraceFooting(terrace, 0, 0), null);
});

test('no paving climbs the drop inside a wall', () => {
  const hill = slopes['up +x'], terrace = plan(hill), drawn = ground(terrace, hill);
  const town = { profile: { rank: 2, radius: 90 }, streets: [], buildings: [], squares: [{ ...square, terrace }] };
  const job = settlementPavingJob(town, drawn, { earth: 2, cobble: 2, flagstone: 2 });
  let step = job.next();
  while (!step.done) step = job.next();
  const flags = step.value.find(({ kind }) => kind === 'flagstone');
  assert.ok(flags.indices.length > 3000);
  for (let at = 0; at < flags.indices.length; at += 3) {
    const heights = [0, 1, 2].map((corner) => flags.positions[flags.indices[at + corner] * 3 + 1]);
    assert.ok(Math.max(...heights) - Math.min(...heights) <= 0.61);
  }
});
