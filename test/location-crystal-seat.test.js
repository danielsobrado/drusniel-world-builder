import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { crystalClusterUnit } from '../src/editor/locations/gen/iceKit.js';
import { seatDepth } from '../src/editor/locations/generators/LocationCrystalField.js';

test('a crystal cluster growing upward from a wall keeps its whole foot in the ice', () => {
  const unit = crystalClusterUnit({ prisms: 5, seed: 114, height: 0.92, radius: 0.15 });
  const at = unit.attributes.position;
  for (const normal of [[0, 1, 0], [0.8, 0.6, 0], [1, 0, 0], [0.99, -0.14, 0]]) {
    const axis = [normal[0] * 0.72, normal[1] * 0.72 + 0.34, 0.11];
    for (const scale of [0.5, 1, 1.6]) {
      const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...axis).normalize());
      const sink = seatDepth(normal, axis, 0.24 * scale, 0.14);
      const point = new THREE.Vector3(), up = new THREE.Vector3(...normal);
      // The base caps are the ring of every prism that lies below the cluster's own origin.
      for (let i = 0; i < at.count; i += 1) {
        if (at.getY(i) > 0) continue;
        point.fromBufferAttribute(at, i).multiplyScalar(scale).applyQuaternion(turn);
        assert.ok(point.dot(up) - sink <= 0.001, `a foot stands ${(point.dot(up) - sink).toFixed(3)} m clear of ${normal}`);
      }
    }
  }
});
