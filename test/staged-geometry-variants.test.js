import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene, Mesh, PlaneGeometry, MeshBasicMaterial } from 'three/webgpu';
import { StreamedDrawPreparation } from '../src/render/preparation/StreamedDrawPreparation.js';

function fixture(render) {
  const scene = new Scene(), base = new PlaneGeometry(), refined = new PlaneGeometry(1, 1, 4, 4);
  const material = new MeshBasicMaterial(), alternate = new MeshBasicMaterial();
  const mesh = new Mesh(base, material);
  scene.add(mesh);
  const preparation = new StreamedDrawPreparation({ scene, renderer: {}, settings: { enabled: true, meshesPerFrame: 1 },
    render: () => render(mesh, refined) });
  preparation.markPrepared(mesh, material);
  preparation.markPrepared(mesh, alternate);
  return { mesh, base, refined, material, alternate, preparation, dispose() {
    preparation.dispose(); base.dispose(); refined.dispose(); material.dispose(); alternate.dispose();
  } };
}

test('alternate geometry warms on the real mesh without hiding the coarse draw', () => {
  let draws = 0;
  const f = fixture((mesh, refined) => {
    draws++;
    assert.equal(mesh.geometry, refined);
    assert.equal(refined.drawRange.count, 0);
    assert.ok(mesh.visible);
  });
  const { preparation: p, mesh, material, alternate, base, refined } = f;
  try {
    assert.equal(p.requestGeometry(mesh, material, refined), true);
    assert.equal(p.geometryStatus(mesh, material, refined), 'pending');
    assert.equal(p.requiredPending, 0);
    p.hidePending();
    assert.ok(mesh.visible);
    assert.equal(mesh.geometry, base);
    p.flush({});
    assert.equal(p.geometryStatus(mesh, material, refined), 'ready');
    assert.equal(p.geometryStatus(mesh, alternate, refined), 'idle');
    assert.equal(mesh.geometry, base);
    assert.equal(mesh.material, material);
    assert.equal(p.requestGeometry(mesh, alternate, refined), true);
    p.flush({});
    assert.equal(p.geometryStatus(mesh, alternate, refined), 'ready');
    assert.equal(draws, 2);
    assert.equal(mesh.geometry, base);
  } finally { f.dispose(); }
});

test('failed or cancelled alternate geometry cannot be promoted', () => {
  const f = fixture(() => { throw new Error('test failure'); });
  const { preparation: p, mesh, material, base, refined } = f;
  try {
    p.requestGeometry(mesh, material, refined);
    p.cancelGeometry(mesh);
    assert.equal(p.geometryStatus(mesh, material, refined), 'idle');
    p.requestGeometry(mesh, material, refined);
    p.flush({});
    assert.equal(p.geometryStatus(mesh, material, refined), 'failed');
    assert.equal(mesh.geometry, base);
    assert.equal(p.isMaterialReady(mesh, material), true);
    assert.equal(p.requestGeometry(mesh, material, refined), false);
    assert.ok(mesh.visible);
  } finally { f.dispose(); }
});

test('ordinary material demand supersedes optional staged geometry', () => {
  const f = fixture(() => {});
  const { preparation: p, mesh, material, refined } = f;
  const next = new MeshBasicMaterial();
  try {
    p.requestGeometry(mesh, material, refined);
    assert.equal(p.requestMaterial(mesh, next), true);
    assert.equal(p.geometryStatus(mesh, material, refined), 'idle');
    p.flush({});
    assert.equal(p.isMaterialReady(mesh, next), true);
  } finally { next.dispose(); f.dispose(); }
});
