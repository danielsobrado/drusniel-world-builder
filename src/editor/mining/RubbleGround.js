import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';

const shapes = new WeakMap();

/** The same shape object for the same geometry, so that the physics prepares it once. */
function shapeOf(geometry) {
  let shape = shapes.get(geometry);
  if (shape) return shape;
  const { position } = geometry.attributes, positions = new Float32Array(position.count * 3);
  for (let at = 0; at < positions.length; at += 1) positions[at] = position.getComponent(Math.floor(at / 3), at % 3);
  shapes.set(geometry, shape = { kind: 'mesh', positions, indices: geometry.index?.array });
  return shape;
}

/** A rock of the world as something that pieces fall against. */
export function rockObstacle({ id, geometry, matrix, material }, frame) {
  const [position, turn, scale] = [new Vector3(), new Quaternion(), new Vector3()];
  new Matrix4().copy(matrix).decompose(position, turn, scale);
  return {
    id: `rock ${id}`, shape: shapeOf(geometry), material: material.ore ?? material.host, scale: scale.toArray(),
    pose: { position: [position.x - frame.x, position.y, position.z - frame.z], rotation: turn.toArray() },
  };
}

/** The ground round a place, for broken rock to land on. `heightAt` and `middle` are in the space of mining. */
export function groundObstacle(heightAt, middle, { half, cells }) {
  const heights = new Float32Array((cells + 1) ** 2);
  for (let column = 0; column <= cells; column += 1) {
    for (let row = 0; row <= cells; row += 1) {
      heights[column * (cells + 1) + row] = heightAt(middle.x + (column / cells * 2 - 1) * half, middle.z + (row / cells * 2 - 1) * half);
    }
  }
  return { id: 'ground', shape: { kind: 'field', columns: cells, rows: cells, size: [half * 2, half * 2], heights }, pose: { position: [middle.x, 0, middle.z], rotation: [0, 0, 0, 1] } };
}
