import { worldToCell } from '../../world/WorldCoordinates.js';
import { isBiomeId } from '../../environment/EnvironmentLooks.js';

export function prepareEnvironmentLookFixture(controller, { x, z }) {
  const { tileMap } = controller;
  const cell = worldToCell(x, z, tileMap.tileSize);
  const id = tileMap.get(cell.x, cell.z);
  const point = (dx, dz) => ({ x: x + dx, z: z + dz });
  const node = (id, kind, value, inputs = []) => ({ id, kind, value, inputs, x: 0, y: 0 });
  controller.commitEnvironmentLooks({
    version: 1,
    biomes: isBiomeId(id) ? { [id]: { palette: { soil: '#957051' } } } : {},
    areas: [{
      id: 'qa-grove',
      name: 'QA Grove',
      points: [point(-72, -35), point(72, -35), point(72, 35), point(-72, 35)],
      feather: 10,
      palette: { canopy: '#527151', rock: '#4d6471' },
      graphs: {
        terrain: { nodes: [node('pigment', 'color', '#634d3d')], outputs: { color: 'pigment' } },
        rock: {
          nodes: [node('dry', 'number', 0.8), node('wet', 'number', 0.3), node('rain', 'wetness'),
            node('roughness', 'mixNumber', undefined, ['dry', 'wet', 'rain'])],
          outputs: { roughness: 'roughness' },
        },
      },
    }],
  });
}
