import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { buildingDoor, SETTLEMENT_BUILDINGS } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { addRoom, houseShell, roomLevels } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { interiorConstruction } from '../src/editor/world/settlements/view/interior/InteriorConstruction.js';
import { RoomSurfaces } from '../src/editor/world/settlements/view/interior/RoomSurfaces.js';
import { RoomTracer } from '../src/editor/world/settlements/view/interior/RoomTracer.js';

const load = name => yaml.load(readFileSync('config/' + name + '.yaml', 'utf8'));
const settings = { ...load('interior-construction'), timber: load('qa/marlne-joinery').timber };

test('only the entrance can expose distant terrain from the centre of a generated room', () => {
  const layout = interiorConstruction({ settlement: { id: 8, cellX: 0, cellZ: 0 }, plan: {}, tileSize: 2 }, settings);
  let checked = 0;
  for (const { key } of SETTLEMENT_STYLES) for (const [kind, variants] of Object.entries(SETTLEMENT_BUILDINGS)) {
    for (const variant of variants.keys()) {
      const door = buildingDoor(key, kind, variant);
      const building = { kind, variant, door, x: 0, z: 0, yaw: 0, pad: 0 };
      const shell = houseShell(building);
      if (!shell) continue;
      const { floor, doorTop } = roomLevels(building);
      const { x0, x1, inner, back, doorLeft, doorRight } = shell;
      const x = (x0 + x1) / 2, z = (back + inner) / 2, y = floor + 1.6;
      for (const detail of [null, layout(building, shell)]) {
        const mesh = new RoomSurfaces(null);
        mesh.sealFloor = true;
        addRoom(mesh, building, shell, null, detail);
        const tracer = new RoomTracer(mesh.positions, mesh.indices);
        for (let i = 0; i < 128; i++) {
          const angle = (i + 0.5) * 2 * Math.PI / 128;
          const dx = Math.sin(angle), dz = Math.cos(angle);
          for (const dy of [-1.5, -0.5, -0.1, 0, 0.15, 0.6, 1.5]) {
            const t = (inner - z) / dz;
            const u = x + t * dx, v = y + t * dy;
            if (t > 0 && u >= doorLeft && u <= doorRight && v >= floor && v <= doorTop) continue;
            assert.ok(tracer.cast(x, y, z, dx, dy, dz), [key, kind, variant, Boolean(detail), i, dy].join('/'));
            checked++;
          }
        }
      }
    }
  }
  assert.ok(checked > 0);
});
