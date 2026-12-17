import { coursedWall, hewnBeam, stoneBlock } from '../../gen/propKit.js';
import { worn } from '../../gen/wear.js';
import { bridge, shutFlight, stairs } from '../kits.js';
import { onWall } from './holdGeometry.js';
import { BRIDGE, FLIGHT, RISE, TREAD } from './planHold.js';

/** A terrace's parapet: where it stands in from the edge, its height and thickness, and how far apart its posts are. */
const PARAPET = Object.freeze({ in: 0.34, height: 0.82, thick: 0.4, post: 4.6 });
/** How far in from a wall or an edge a walker's middle stays. */
const MARGIN = 0.5, EDGE_MARGIN = 0.95;
/** The stone in the heart of a wall, which is seen only in its joints. */
const CORE = 0x7a756c;
const STEP_FILL = 8, HEADROOM = 2;

const turnOf = ({ axis }) => Math.atan2(axis[1], axis[0]);

/** The floors people walk on: the bottom of the cut and, over it, each terrace between its parapet and its wall. */
export function layFloors(b, { levels, walls }, depthIn) {
  for (const { index, y, back } of levels) {
    b.nav.addSurface(() => y, (x, z) => depthIn(walls, back, x, z) >= MARGIN && (!index || depthIn(walls, back - TREAD, x, z) <= -EDGE_MARGIN));
  }
}

/** The stretches of an edge left between the gaps in its parapet. */
function between(half, gaps) {
  const stretches = [];
  let from = -half;
  for (const [start, end] of [...gaps].sort((a, b) => a[0] - b[0])) {
    if (start - from > 0.4) stretches.push([from, start]);
    from = end;
  }
  if (half - from > 0.4) stretches.push([from, half]);
  return stretches;
}

/** Stone parapets along every terrace, open where a flight or a bridge arrives. */
export function raiseParapets(b, { levels, flights, crossing }, alongOf) {
  for (const { index, y } of levels.slice(1)) {
    for (const wall of levels[index - 1].walls) {
      if (wall.sheer) continue;
      const gaps = flights.filter((flight) => flight.level === index - 1 && flight.wall === wall).map(({ head, flip }) => [head, head + flip * FLIGHT.landing].sort((a, c) => a - c));
      if (crossing && index === 1) for (const end of [crossing.from, crossing.to]) {
        if (Math.abs((end.x - wall.middle[0]) * wall.normal[0] + (end.z - wall.middle[1]) * wall.normal[1] - 0.9) < 0.01) gaps.push([-1, 1].map((side) => alongOf(wall, end) + side * BRIDGE.width / 2));
      }
      for (const [from, to] of between(wall.length / 2 + PARAPET.in * 0.4, gaps)) {
        const at = (along, up) => onWall(wall, along, PARAPET.in, y + up);
        // A core behind the joints, so that no daylight shows through them.
        b.prop('masonry', hewnBeam(at(from + 0.06, PARAPET.height / 2), at(to - 0.06, PARAPET.height / 2), PARAPET.thick * 0.6, PARAPET.height, { bevel: 0.01, irregular: 0 }), CORE);
        b.prop('masonry', coursedWall(at(from, 0), at(to, 0), PARAPET.height, PARAPET.thick, { courseHeight: 0.41, stoneWidth: 1.3, irregular: 0.22, bevel: 0.04 }));
        b.prop('masonry', hewnBeam(at(from, PARAPET.height + 0.07), at(to, PARAPET.height + 0.07), PARAPET.thick + 0.14, 0.18, { bevel: 0.035, irregular: 0.3 }));
        const posts = Math.max(1, Math.round((to - from) / PARAPET.post));
        for (let post = 0; post <= posts; post += 1) {
          const along = Math.min(to - 0.25, Math.max(from + 0.25, from + (to - from) * post / posts));
          b.prop('masonry', stoneBlock(0.56, PARAPET.height + 0.36, 0.56, at(along, 0), { yaw: wall.yaw, bevel: 0.06, batter: 0.06, irregular: 0.3 }));
        }
      }
    }
  }
}

/** Buttresses on bare wall: a battered shaft between a base and a cap, as high as the terrace over them. */
export function raiseButtresses(b, { buttresses }) {
  for (const { wall, y, along, width, top } of buttresses) {
    const tall = RISE - (top ? 0.6 : 0.5);
    for (const [wide, out, from, to] of [[1.35, 0.95, -0.2, 0.55], [1, 0.62, 0.5, tall - 0.5], [1.3, 0.86, tall - 0.55, tall - 0.2], [1.5, 1.02, tall - 0.24, tall]]) {
      const at = onWall(wall, along, 0.2 - out / 4, y + from);
      b.prop('carved', worn(stoneBlock(width * wide, to - from, out + 0.6, at, { yaw: wall.yaw, bevel: 0.04, irregular: 0 }), { seed: b.seed + Math.round(along * 10), edge: 0.8, amount: 0.07 }));
    }
  }
}

/** Flights of steps up the walls, solid underneath, each onto a landing that opens through the parapet. */
export function raiseFlights(b, { flights }) {
  const { width, out, landing, run } = FLIGHT;
  for (const { wall, foot, head, flip, y } of flights) {
    const turn = turnOf(wall), at = (along, up, away = out) => onWall(wall, along, -away, y + up);
    stairs(b, at(foot, 0), at(head, RISE), width);
    for (let part = 0; part < STEP_FILL; part += 1) {
      const low = RISE * part / STEP_FILL, middle = foot + flip * run * (part + 0.5) / STEP_FILL;
      if (low > 0.3) b.prop('carved', worn(stoneBlock(run / STEP_FILL + 0.03, low - 0.06, width - 0.08, at(middle, 0), { yaw: wall.yaw, bevel: 0.01, irregular: 0 }), { seed: b.seed, edge: 0.8, amount: 0.05, scale: 0.9 }));
    }
    shutFlight(b, at(foot, 0), at(head, RISE), width);
    const end = head + flip * landing / 2;
    b.prop('carved', worn(stoneBlock(landing, RISE - 0.28, width + 0.1, at(end, 0), { yaw: wall.yaw, bevel: 0.04, irregular: 0 }), { seed: b.seed, edge: 0.8, amount: 0.05, scale: 0.9 }));
    b.prop('masonry', stoneBlock(landing + 0.16, 0.3, width + 0.3, at(end, RISE - 0.29), { yaw: wall.yaw, bevel: 0.04, irregular: 0.16 }));
    b.nav.blockRect(at(end, 0), landing / 2 + 0.3, width / 2 + 0.35, RISE - HEADROOM, turn);
    // Over the landing and through the parapet onto the terrace.
    b.nav.addRect(onWall(wall, end, (1 - out - width / 2 + 0.3) / 2, y + RISE), landing / 2 - 0.2, (1 + out + width / 2 - 0.3) / 2, turn);
    // A curb keeps people from the drop at its far end and along its outer side.
    for (const [from, to] of [[[foot + flip * 0.2, 0.1], [head, RISE]], [[head, RISE], [head + flip * landing, RISE]]]) {
      b.prop('masonry', hewnBeam(at(from[0], from[1] + 0.42, out + width / 2 - 0.12), at(to[0], to[1] + 0.42, out + width / 2 - 0.12), 0.28, 0.6, { bevel: 0.04, irregular: 0.28 }));
    }
    b.prop('masonry', hewnBeam(at(head + flip * (landing - 0.14), RISE + 0.42, out + width / 2), at(head + flip * (landing - 0.14), RISE + 0.42, 0.1), 0.28, 0.6, { bevel: 0.04, irregular: 0.28 }));
  }
}

/** The bridge over the cut and, on the floor, the feet of its piers. */
export function raiseCrossing(b, { crossing }, floor) {
  if (!crossing) return;
  const { from, to, width, spans } = crossing;
  bridge(b, from, to, width, { footY: 0, spans, parapet: 1 });
  for (let pier = 1; pier < spans; pier += 1) {
    const at = { x: from.x + (to.x - from.x) * pier / spans, y: 0, z: from.z + (to.z - from.z) * pier / spans };
    b.nav.blockRect(at, 1.3, width / 2 + 0.4, RISE - HEADROOM);
    floor.found(at, width / 2 + 0.3);
  }
}
