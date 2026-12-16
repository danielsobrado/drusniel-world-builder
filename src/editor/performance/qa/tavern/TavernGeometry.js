import { drawTavernFrame } from './TavernFrame.js';
import { joinedCounter } from '../../../world/settlements/view/interior/JoinedCounter.js';
import { drawCup } from './TavernCup.js';
import { addHouse, HOUSE_SHELL } from '../../../world/settlements/view/SettlementInteriorGeometry.js';
import { InteriorBuilder } from '../../../world/settlements/view/interior/InteriorBuilder.js';
import { drawTrestle } from '../../../world/settlements/view/interior/TrestleFurniture.js';
import { drawPiece } from '../../../world/settlements/view/interior/RoomFurnitureMesh.js';
import { plankFloor, PLANK_FLOOR } from '../../../world/settlements/view/interior/PlankFloor.js';
import { roomOcclusion } from '../../../world/settlements/view/interior/RoomOcclusion.js';
import { roomShadow } from '../../../world/settlements/view/interior/RoomShadow.js';
import { OPENING } from '../../../world/settlements/view/interior/OpeningBake.js';

const OAK = [0.37, 0.21, 0.12];
const DARK = [0.16, 0.085, 0.043];
const STONE = [0.33, 0.29, 0.24];
const WHITE = [1, 1, 1];

class HallBuilder extends InteriorBuilder {
  use(key) {
    if (key !== 'polished' && key !== 'wet') return super.use(key);
    this.materialKey = key;
    return this;
  }

  lightAt(point, normal) {
    if (this.windows && point[0] >= this.storeFace && normal[0] > 0) {
      this.windowMask = 0;
      return [0, 0, 0, 0, 0, 0];
    }
    const light = super.lightAt(point, normal);
    this.windowMask &= OPENING.left;
    return light;
  }
}

function partition(b, room, floor, top) {
  const { start, end, far, hall, settings, panel } = room;
  const x = hall.x1;
  const lintel = floor + settings.partition.height;
  b.use('plaster');
  for (const [a, c] of [[hall.back, start - 0.055], [end + 0.055, hall.inner]]) b.box(x, far, a, c, floor - PLANK_FLOOR.void, top, STONE);
  b.use('wood').box(x - 0.02, far + 0.02, start, end, lintel, top, DARK, { underside: true });
  for (const z of [start - 0.055, end + 0.055, hall.inner - 0.06]) {
    b.box(x - 0.04, far + 0.035, z - 0.055, z + 0.055, floor, top, DARK);
  }
  const width = room.panelWidth / 6;
  b.box(far + 0.04, far + 0.065, panel, panel + room.panelWidth, floor - PLANK_FLOOR.void, lintel + settings.partition.overlap, DARK);
  for (let i = 0; i < 6; i++) {
    const z = panel + i * width;
    b.box(far + 0.035, far + 0.07, z, z + width - 0.004, floor - PLANK_FLOOR.void, lintel + settings.partition.overlap, OAK);
  }
  for (const y of [0.25, 1.6]) b.box(far + 0.07, far + 0.10, panel, panel + room.panelWidth, floor + y, floor + y + 0.1, DARK);
  swatches(b, settings, x, floor);
}

function swatches(b, settings, x, floor) {
  for (const [i, colour] of settings.swatches.entries()) {
    const z = -0.65 + i * 0.18;
    b.use('plain').wall(x - 0.012, z, x - 0.012, z + 0.16, floor + 1.14, floor + 1.44, [-1, 0], colour);
  }
}

function samples(b, { metal, wet }, floor) {
  const y = floor + 0.78;
  b.use('polished').prism(metal.x, metal.z, 0.084, y, y + 0.18, WHITE, { sides: 20, belly: 0.15 });
  b.prism(metal.x, metal.z, 0.088, y + 0.17, y + 0.19, WHITE, { sides: 20 });
  const point = (angle) => {
    const r = wet.radius * (1 + 0.18 * Math.sin(angle * 3) + 0.09 * Math.cos(angle * 7));
    return [wet.x + r * Math.cos(angle), floor + 0.002, wet.z + r * 0.61 * Math.sin(angle)];
  };
  b.use('wet');
  const step = Math.PI / 14;
  for (let i = 0; i < 28; i++) b.tri([wet.x, floor + 0.002, wet.z], point(i * step), point((i + 1) * step), [0, 1, 0], WHITE);
}

function store(b, room, floor, props) {
  const { shell, far, building, stock, height, state } = room;
  const top = floor + height;
  const { back, inner, x1 } = shell;
  const door = room.settings.partition;
  const lights = state === 'closed' ? [] : [{
    at: [far, floor + 1, door.centre], ...room.settings.spill,
  }];
  b.enter(building, lights, roomOcclusion({ ...shell, x0: far }, floor, top, stock), roomShadow(floor, stock));
  b.use('wood');
  plankFloor(b, room.hall.x1, x1, back, inner, floor, OAK, room.settings.floorSeed, { from: [far, door.centre], to: [x1 - 0.6, inner] });
  b.slab(far, x1, back, inner, top, false, OAK);
  const bottom = floor - PLANK_FLOOR.void;
  b.use('stone');
  b.wall(far, back, x1, back, bottom, top, [0, 1], STONE);
  b.wall(x1, inner, far, inner, bottom, top, [0, -1], STONE);
  b.wall(x1, back, x1, inner, bottom, top, [-1, 0], STONE);
  for (const piece of stock) drawPiece(b, piece, floor, height, props);
}

export function tavernBatches(room, props = null, study = null) {
  const { hall, building, pieces, lights } = room;
  const floor = building.pad + HOUSE_SHELL.floorOffset;
  const b = new HallBuilder();
  b.storeFace = room.far;
  function drawFurniture(builder, piece, bottom, height, pack) {
    if (study?.timber && (piece.type === 'table' || (piece.type === 'bench' && !piece.back))) {
      const seed = room.settings.floorSeed ^ Math.round(piece.x * 1000) ^ (Math.round(piece.z * 1000) << 16);
      drawTrestle(builder, piece, bottom, study.timber, seed);
    } else if (study?.frame && piece.type === 'counter') {
      joinedCounter(builder, piece, bottom, study, room.settings.floorSeed);
    } else drawPiece(builder, piece, bottom, height, pack);
  }
  addHouse(b, building, hall, props, { pieces, lights, windows: true, openEntrance: true,
    drawPiece: drawFurniture,
    drawFrame: study?.frame ? (builder, bottom, top, doorTop) => {
      drawTavernFrame(builder, room, bottom, top, doorTop, study);
      swatches(builder, room.settings, hall.x1, bottom);
    } : null,
    thresholdMaterial: study ? 'wet' : 'stone',
    partition: (builder, bottom, top) => partition(builder, room, bottom, top) });
  b.enter(building);
  b.use('stone').wall(hall.doorLeft, hall.inner, hall.doorRight, hall.inner,
    floor - PLANK_FLOOR.void, floor, [0, -1], STONE);
  if (study) drawCup(b, room.settings.metal, floor, study.cup);
  else samples(b, room.settings, floor);
  store(b, room, floor, props);
  return b.arrays();
}
