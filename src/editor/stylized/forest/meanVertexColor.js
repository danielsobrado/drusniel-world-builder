import * as THREE from 'three/webgpu';

/** A geometry's mean COLOR_0, or white when it has none. */
export function meanVertexColor(geometry) {
  const colors = geometry?.getAttribute('color');
  if (!colors?.count) return new THREE.Color(1, 1, 1);
  const sum = [0, 0, 0];
  for (let i = 0; i < colors.count; i++) {
    sum[0] += colors.getX(i); sum[1] += colors.getY(i); sum[2] += colors.getZ(i);
  }
  return new THREE.Color(sum[0] / colors.count, sum[1] / colors.count, sum[2] / colors.count);
}
