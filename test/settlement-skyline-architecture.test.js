import assert from 'node:assert/strict';
import test from 'node:test';
import { skylineHouseProfile } from '../src/editor/world/settlements/view/SettlementSkylineArchitecture.js';
import { settlementSkylineArrays } from '../src/editor/world/settlements/view/SettlementSkylineGeometry.js';

const style = { key: 'granite-slate', style: 'granite', topStyle: 'slate', finishes: ['masonry', 'plaster'], roofPitch: 40 };
const colors = { stone: [0.4, 0.4, 0.4], roof: [0.3, 0.3, 0.3], wood: [0.2, 0.1, 0.1], walls: () => [0.7, 0.7, 0.7] };
const grammar = { roofForm: 'gable', wallLayering: 'stone', chimneyStyle: 'none' };
const base = { kind: 'house', variant: 0, x: 0, z: 0, width: 9.2, depth: 8, yaw: 0, pad: 10, grammar };
const withForm = roofForm => ({ ...base, grammar: { ...grammar, roofForm } });
const massing = buildings => settlementSkylineArrays({ profile: { style }, buildings }, colors);
const triangle = (mesh, offset) => [0, 1, 2].map(i => Array.from(mesh.positions.subarray(mesh.indices[offset+i]*3, mesh.indices[offset+i]*3+3)));
function normal([a,b,c]) {
  const u = b.map((v,i) => v-a[i]), v = c.map((x,i) => x-a[i]);
  return [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
}

test('skyline profiles follow seeded roof forms and pitch', () => {
  for (const form of ['gable', 'hip', 'shed', 'steep-gable']) {
    assert.equal(skylineHouseProfile(withForm(form), style).form, form === 'steep-gable' ? 'gable' : form);
  }
  assert.equal(massing([withForm('shed')]).indices.length, 30);
  assert.notDeepEqual(massing([withForm('hip')]).positions, massing([base]).positions);
  assert.ok(skylineHouseProfile(withForm('steep-gable'), style).rise >= skylineHouseProfile(base, style).rise);
});

test('roof and wall faces are finite, nondegenerate and outward', () => {
  for (const form of ['gable','hip','shed']) {
    const mesh = massing([withForm(form)]);
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const points = triangle(mesh, i), n = normal(points);
      const mid = points[0].map((x,j) => (x+points[1][j]+points[2][j])/3);
      assert.ok(n.every(Number.isFinite) && Math.hypot(...n) > 1e-6);
      assert.ok(n[1] > 1e-6 || n[0]*mid[0]+n[2]*mid[2] > 0);
    }
  }
});

test('chimneys and chapel bellcotes preserve recognizable silhouettes within low triangle budgets', () => {
  const chimney = { ...base, grammar: { ...grammar, chimneyStyle: 'stone-stack' } };
  assert.equal(massing([chimney]).indices.length, massing([base]).indices.length + 30);
  const chapel = { ...base, kind: 'chapel', width: 8.2, depth: 12.2 };
  assert.equal(skylineHouseProfile(chapel, style).axis, 'z');
  assert.ok(skylineHouseProfile(chapel, style).bellcote);
  assert.equal(massing([chapel]).indices.length, 132);
});

test('fortifications have finite geometry and preserve the gate opening', () => {
  for (const kind of ['wall', 'tower', 'keep', 'gatehouse']) {
    const mesh = massing([{ ...base, kind, width: 16, depth: 16 }]);
    assert.ok(mesh.indices.length / 3 > 10 && mesh.indices.length / 3 < 300);
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const points = triangle(mesh, i);
      assert.ok(Math.hypot(...normal(points)) > 1e-6);
      if (kind !== 'gatehouse') continue;
      // At the central passage no face below head height may span the centre line.
      if (points.every(p => p[1] > base.pad + 3.4)) continue;
      const xs = points.map(p => p[0]);
      assert.ok(Math.min(...xs) >= 1.39 || Math.max(...xs) <= -1.39 || points.every(p => p[1] >= base.pad + 3.5));
    }
  }
});

test('mixed districts have deterministic contiguous ranges and local indices', () => {
  const buildings = Array.from({ length: 100 }, (_, i) => ({
    ...withForm(['gable','hip','shed'][i%3]), x: i*10, z: i%2*100,
    ...(i%10 === 0 ? { kind: 'tower' } : {}),
  }));
  const a = massing(buildings);
  assert.deepEqual(a, massing(buildings));
  assert.ok(a.districts.length > 1);
  for (const d of a.districts) {
    assert.ok(a.indices.subarray(d.indexStart, d.indexStart+d.indexCount).every(i => i >= d.vertexStart && i < d.vertexStart+d.vertexCount));
  }
});
