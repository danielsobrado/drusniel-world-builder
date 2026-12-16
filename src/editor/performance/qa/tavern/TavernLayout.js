import { houseShell, roomHeight } from '../../../world/settlements/view/SettlementInteriorGeometry.js';
import { lightsOf, planRoom } from '../../../world/settlements/view/interior/RoomPlan.js';
import { OPENING } from '../../../world/settlements/view/interior/OpeningBake.js';

const STOCK = { crate: [0.32, 0.55], cask: [0.32, 0.78], sack: [0.22, 0.62] };

function stockPiece({ type, x, z }) {
  const [radius, height] = STOCK[type];
  return { type, x, z, solid: [x - radius, x + radius, z - radius, z + radius, height] };
}

export function tavernLayout(building, settings, state) {
  if (!['open', 'closed'].includes(state)) throw new Error('Expected open or closed store');
  const shell = houseShell(building);
  const height = roomHeight(building);
  const { x, thickness, centre, width, height: lintel, overlap } = settings.partition;
  const start = centre - width / 2, end = centre + width / 2, far = x + thickness;
  if (!(x > shell.doorRight && far < shell.x1 && shell.back < start && start < end && end < shell.inner
    && lintel > 0 && lintel < height && thickness > 0 && overlap > 0)) throw new Error('Invalid tavern partition');
  const hall = { ...shell, x1: x };
  const walls = [[x, far, shell.back, start, height], [x, far, end, shell.inner, height]];
  const openPanel = end + 0.12;
  const panel = state === 'closed' ? start - overlap : openPanel;
  const panelWidth = width + 2 * overlap;
  const panelSolid = [far + 0.035, far + 0.1, panel, panel + panelWidth, lintel];
  walls.push(panelSolid);
  const stock = settings.storage.map(stockPiece);
  const original = planRoom(building, shell, height);
  // Keep the original table set and service aisle. The second bay becomes the store.
  const pieces = original.pieces.filter(piece => piece.x < x && (!piece.solid || piece.solid[1] < x));
  pieces.push({ type: 'banner', x: x - 0.045, z: 0.72, y: 1.01, facing: [-1, 0], hue: 0 });
  const lights = lightsOf({ ...hall, middleZ: (shell.back + shell.inner) / 2, depth: shell.inner - shell.back }, pieces, height)
    .filter(light => light.opening !== OPENING.right);
  const solids = [...pieces, ...stock].filter(piece => piece.solid).map(piece => piece.solid);
  solids.push(...walls);
  solids.push([shell.doorRight + 0.1, shell.doorRight + 0.25, shell.front + 0.14,
    shell.front + 0.14 + (shell.doorRight - shell.doorLeft) * 0.92, building.door.height]);
  return { building, shell, height, hall, pieces, lights, stock, panel, panelWidth, panelSolid, openPanel, solids, state, settings, start, end, far };
}

export function matchTavern(control, settings, state) {
  const { index, building: expected } = control.rooms.find(room => room.building.kind === 'tavern');
  return (entry, plan) => {
    if (entry.settlement.id !== control.town.burgId || entry.settlement.name !== control.town.name) return null;
    const building = plan.buildings[index];
    if (plan.profile.style.key !== control.town.style || building?.kind !== expected.kind || building.variant !== expected.variant
      || ['x', 'z', 'yaw', 'pad'].some(key => !(Math.abs(building[key] - expected[key]) < 1e-5))) {
      throw new Error('Marlne tavern changed. Run qa:interiors:check before review.');
    }
    const room = tavernLayout(building, settings, state);
    return { index, room, solids: room.solids };
  };
}
