import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { footOf, layOnUnderside } from '../src/editor/stylized/propSeat.js';
import { StylizedGroundDetailView } from '../src/editor/stylized/StylizedGroundDetailView.js';
import { computePrototypeFootprint } from '../src/editor/stylized/UnderstoryClearance.js';

/** A log whose trunk climbs away from the end it rests on, lying along x or z. */
function climbingLog(along) {
  const geometry = new THREE.BoxGeometry(4, 0.4, 0.4, 20, 2, 2).rotateZ(0.16);
  if (along === 'z') geometry.rotateY(Math.PI / 2);
  geometry.computeBoundingBox();
  return [{ geometry: geometry.translate(0, -geometry.boundingBox.min.y, 0) }];
}

function viewOf(parts, { conform, slopeX, slopeZ }) {
  return Object.assign(Object.create(StylizedGroundDetailView.prototype), {
    terrainView: { getCanonicalHeight: (x, z) => x * slopeX + z * slopeZ },
    prototypeConform: [conform], prototypeHeightOffsets: [0],
    prototypeFootprints: [computePrototypeFootprint(parts)], prototypeFeet: [conform ? null : footOf(parts)],
  });
}

/** Height over the ground of each vertex as placed. */
function gaps(parts, view, rotationY) {
  const ground = view.terrainView.getCanonicalHeight;
  const matrix = view.placementMatrix({ prototypeIndex: 0, x: 3, z: -5, height: ground(3, -5), rotationY, scale: 1.3 });
  const { position } = parts[0].geometry.attributes;
  return Array.from({ length: position.count }, (_, i) => {
    const local = new THREE.Vector3().fromBufferAttribute(position, i), world = local.clone().applyMatrix4(matrix);
    return { local, gap: world.y - ground(world.x, world.z) };
  });
}

for (const along of ['x', 'z']) {
  test(`a lying prop along ${along} that climbs from one end meets the ground with both`, () => {
    const parts = climbingLog(along);
    layOnUnderside(parts, computePrototypeFootprint(parts));
    const view = viewOf(parts, { conform: true, slopeX: 0.25, slopeZ: -0.1 });
    for (const yaw of [0, 0.9, 2.4, 4.4]) {
      const placed = gaps(parts, view, yaw);
      for (const side of [-1, 1]) {
        const end = placed.filter(({ local }) => local[along] * side > 1.6);
        assert.ok(Math.min(...end.map(({ gap }) => gap)) < 0.02, `yaw ${yaw}: the ${side} end hangs`);
      }
    }
  });
}

test('a thin branch under a log goes into the ground and does not hold the log up', () => {
  const trunk = new THREE.BoxGeometry(4, 0.4, 0.4, 80, 4, 4).translate(0, 0.9, 0);
  const stub = new THREE.BoxGeometry(0.05, 0.8, 0.05).translate(-1.6, 0.4, 0);
  const parts = [trunk, stub].map((geometry) => ({ geometry }));
  layOnUnderside(parts, computePrototypeFootprint(parts));
  trunk.computeBoundingBox();
  assert.ok(trunk.boundingBox.min.y < 0.02, `the trunk hangs ${trunk.boundingBox.min.y} m`);
  stub.computeBoundingBox();
  assert.ok(stub.boundingBox.min.y < -0.5, 'the branch is above the ground');
});

test('a crooked log, one end in the air however it lies, settles into the soil', () => {
  const trunk = new THREE.BoxGeometry(3, 0.4, 0.4, 60, 4, 4).translate(0.5, 0.2, 0);
  const fork = new THREE.BoxGeometry(1, 0.4, 0.4, 20, 4, 4).rotateZ(-0.6).translate(-1.4, 0.5, 0);
  const parts = [trunk, fork].map((geometry) => ({ geometry }));
  layOnUnderside(parts, computePrototypeFootprint(parts));
  trunk.computeBoundingBox();
  assert.ok(trunk.boundingBox.min.y < -0.08, 'the trunk is in the soil');
  assert.ok(trunk.boundingBox.max.y > 0.1, 'and still shows');
});

test('a prop that already lies level is not turned', () => {
  const geometry = new THREE.BoxGeometry(2, 0.4, 0.4, 20, 2, 2).translate(0, 0.2, 0), before = [...geometry.attributes.position.array];
  layOnUnderside([{ geometry }], computePrototypeFootprint([{ geometry }]));
  geometry.attributes.position.array.forEach((value, i) => assert.ok(Math.abs(value - before[i]) < 1e-6));
});

test('a rooted stump stays upright and its downhill rim meets the ground', () => {
  const parts = [{ geometry: new THREE.CylinderGeometry(0.3, 0.5, 1, 24).translate(0, 0.42, 0) }];
  for (const slopeX of [0, 0.3, 0.7]) {
    const view = viewOf(parts, { conform: false, slopeX, slopeZ: 0 });
    const rim = gaps(parts, view, 0.4).filter(({ local }) => local.y < 0);
    assert.ok(Math.max(...rim.map(({ gap }) => gap)) < 1e-6, `slope ${slopeX}: the rim hangs`);
  }
});
