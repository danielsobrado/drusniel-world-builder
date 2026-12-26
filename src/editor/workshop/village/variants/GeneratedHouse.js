import { resolveGeneratedHouseGrammar } from '../GeneratedHouseGrammar.js';
import { buildChimney } from '../HouseDetails.js';
import { buildDormer } from '../HouseDormer.js';
import { buildRoof } from '../HouseRoof.js';
import { joists, storeyHostId, storeyRoot } from '../HouseStoreys.js';
import { bays, design, OpeningNumbering, roofRise, sideLength } from '../HouseDesign.js';
import { buildBalcony, buildOuterStair, sideCenterX, wantedFeatures, stairLayout } from '../HouseOuterFeatures.js';

const SIDES = Object.freeze(['front', 'back', 'left', 'right']);

function storeyStack(grammar, footprint, idPrefix, labelPrefix) {
  const result = [];
  let box = footprint;
  let y0 = 0;
  const upperHeight = grammar.storeys > 1 ? (grammar.eave - grammar.groundHeight) / (grammar.storeys - 1) : 0;
  for (let index = 0; index < grammar.storeys; index += 1) {
    const ground = index === 0;
    const y1 = ground ? grammar.groundHeight : y0 + upperHeight;
    if (!ground) {
      const jetty = grammar.jetties[index - 1];
      box = { ...box, z0: box.z0 - jetty, z1: box.z1 + (grammar.frontJetty ? jetty : 0) };
    }
    const wall = ground ? grammar.groundWall : grammar.upperWall;
    result.push({
      id: index === 0 ? idPrefix : `${idPrefix}-${index === 1 ? 'upper' : 'top'}`,
      label: `${labelPrefix}${['ground floor', 'first floor', 'second floor'][index]}`,
      wall,
      ground,
      box: { ...box, y0: ground ? 0 : y0 + 0.11, y1 },
      roofed: index === grammar.storeys - 1,
      ...(ground ? {} : { plate: { overhang: 0.07, offset: -0.11 } }),
      frame: { spacing: grammar.spacing[index], braces: grammar.braces[index], rails: upperHeight > 2.8 ? [y0 + upperHeight * 0.38] : [] },
      openings: { shutters: grammar.shutters, flowers: grammar.flowers },
    });
    y0 = y1;
  }
  return result;
}

/** The stretches of [-half + 1, half - 1] that no interval in `avoid` covers. */
function clearStretches(half, avoid) {
  const clear = [[-half + 1.0, half - 1.0]];
  for (const [a, b] of avoid) {
    const next = [];
    for (const [start, end] of clear) {
      if (b <= start || a >= end) next.push([start, end]);
      else {
        if (a > start) next.push([start, a]);
        if (b < end) next.push([b, end]);
      }
    }
    clear.splice(0, clear.length, ...next);
  }
  return clear;
}

const widestClear = (half, avoid) => (
  clearStretches(half, avoid).sort((left, right) => (right[1] - right[0]) - (left[1] - left[0]))[0] ?? [0, 0]);

/** Door centre within the widest clear stretch of the front, nudged by the seed. */
function doorPosition(grammar, half, avoid) {
  const [start, end] = widestClear(half, avoid);
  return (start + end) / 2 + grammar.doorAt * Math.max(0, end - start - 1.0);
}

/**
 * `extra[index]` adds per-storey bands: `avoid` keeps windows off a side's
 * facade-centred intervals, `bare` leaves a side without windows (a flight
 * climbs it), `doors` are further doors (a balcony's, a stair's).
 */
function addOpenings(numbering, grammar, storeys, { avoid = [], skip = [], doorX = null, extra = {} } = {}) {
  storeys.forEach((storey, index) => {
    const height = storey.box.y1 - storey.box.y0;
    const windowHeight = Math.min(1.1, height * 0.42);
    const bottom = index === 0 ? Math.min(0.95, height * 0.35) : height * 0.3;
    const more = extra[index] ?? {};
    // Only stone turns an arch over a doorway.
    const masonry = storey.wall === 'stone' || Boolean(grammar.stoneTrim && storey.wall === 'plaster');
    for (const door of more.doors ?? []) {
      numbering.door(storey, door.side, { centerX: door.centerX, bottom: 0.02, width: 0.9, height: Math.min(2.0, height - 0.25) });
    }
    for (const side of SIDES) {
      if (skip.includes(side) || (more.bare ?? []).includes(side)) continue;
      const bands = [...(side === 'front' ? avoid : []), ...(more.avoid?.[side] ?? [])];
      if (index === 0 && side === 'front') {
        const x = doorX ?? doorPosition(grammar, sideLength(storey, side) / 2, avoid);
        numbering.door(storey, side, { centerX: x, width: 1.0, height: Math.min(2.1, height - 0.2), arch: grammar.archedGround && masonry });
        const windows = { bottom, width: grammar.windowWidth, height: windowHeight, arch: grammar.archedGround };
        if (grammar.stoneTrim) {
          // The stones round the door and round a window both need room between them, so windows part the wall either side.
          const reach = grammar.windowWidth / 2, blocked = [...bands, [x - 1.2, x + 1.2]].map(([a, b]) => [a - reach, b + reach]);
          for (const [start, end] of clearStretches(sideLength(storey, side) / 2, blocked)) {
            for (const centerX of bays(start, end, grammar.windowSpacing)) numbering.add(storeyHostId(storey, side), { ...windows, centerX });
          }
          continue;
        }
        numbering.row(storey, side, { ...windows, spacing: grammar.windowSpacing, avoid: [...bands, [x - 0.9, x + 0.9]] });
        continue;
      }
      numbering.row(storey, side, {
        spacing: grammar.windowSpacing * (side === 'left' || side === 'right' ? 1.2 : 1),
        bottom,
        width: grammar.windowWidth,
        height: windowHeight,
        arch: index === 0 && grammar.archedGround && masonry,
        avoid: bands,
      });
    }
  });
}

/** Where the balcony and the outside stair go, and the openings they bring. */
function planOuterFeatures(recipe, grammar, storeys, wingBand) {
  const wanted = wantedFeatures(recipe, grammar.storeys);
  const ground = storeys[0];
  const half = sideLength(ground, 'front') / 2;
  const doorX = doorPosition(grammar, half, wingBand);
  const extra = { 0: { avoid: {}, bare: [] }, 1: { avoid: {}, doors: [] } };
  let balcony = null;
  if (wanted.balcony) {
    const [start, end] = widestClear(half, [...wingBand, [doorX - 1.0, doorX + 1.0]]);
    const width = Math.min(2.6, end - start);
    if (width >= 1.8) {
      const centerX = (start + end) / 2;
      balcony = { centerX, width };
      extra[0].avoid.front = [[centerX - width / 2 - 0.2, centerX + width / 2 + 0.2]];
      extra[1].avoid.front = [[centerX - 0.75, centerX + 0.75]];
      extra[1].doors.push({ side: 'front', centerX });
    }
  }
  let stair = null;
  if (wanted.stair) {
    // Clear of a gable chimney, and on the side away from the main door.
    const side = grammar.chimney === 'gable' && grammar.ridgeAlongX ? 'left' : (doorX > 0 ? 'left' : 'right');
    stair = stairLayout(ground, side);
    const centerX = sideCenterX(storeys[1].box, side, stair.doorZ);
    extra[0].bare.push(side);
    extra[1].avoid[side] = [[centerX - 0.75, centerX + 0.75]];
    extra[1].doors.push({ side, centerX });
  }
  return { doorX, balcony, stair, extra };
}

const flueBox = ({ x, z, width, depth }, y1) => ({ x0: x - width / 2, x1: x + width / 2, z0: z - depth / 2, z1: z + depth / 2, y0: 0, y1 });

/** A seeded village or town house: every reroll is a different building. */
export function generatedHouseDesign(recipe) {
  const grammar = resolveGeneratedHouseGrammar(recipe);
  const { width, depth, eave } = grammar;
  const main = { x0: -width / 2, x1: width / 2, z0: -depth / 2, z1: depth / 2 };
  const storeys = storeyStack(grammar, main, 'structure-main', '');
  const numbering = new OpeningNumbering(recipe);

  let wing = null;
  let wingStoreys = [];
  if (grammar.wing) {
    const x0 = grammar.wing === 'left' ? main.x0 : main.x1 - grammar.wingWidth;
    wing = { x0, x1: x0 + grammar.wingWidth, z0: main.z1, z1: main.z1 + grammar.wingDepth };
    wingStoreys = storeyStack({ ...grammar, jetties: grammar.jetties.map(() => 0) }, wing, 'structure-wing', 'Wing ')
      .map((storey) => ({ ...storey, skip: ['back'] }));
  }
  const wingBand = wing ? [[wing.x0 - 0.2, wing.x1 + 0.2]] : [];
  const outer = planOuterFeatures(recipe, grammar, storeys, wingBand);
  addOpenings(numbering, grammar, storeys, { avoid: wingBand, doorX: outer.doorX, extra: outer.extra });
  if (wing) addOpenings(numbering, { ...grammar, doorAt: 0 }, wingStoreys, { skip: ['back'] });

  const top = storeys.at(-1);
  return design({
    storeys: [...storeys, ...wingStoreys],
    openings: numbering.openings,
    masses: grammar.flue ? [flueBox(grammar.flue, eave)] : [],
    build(kit, { facades }) {
      if (outer.balcony) buildBalcony(kit, storeys[1], outer.balcony.centerX, outer.balcony.width);
      if (outer.stair) buildOuterStair(kit, storeys[0], outer.stair);
      storeys.slice(0, -1).forEach((storey, index) => {
        if (!grammar.jetties[index]) return;
        kit.within(storeyRoot(storey), () => {
          const stacked = facades.get(storey.id);
          joists(kit, stacked.back, storey.box.y1 - 0.14, { out: grammar.jetties[index] + 0.1 });
          if (grammar.frontJetty) joists(kit, stacked.front, storey.box.y1 - 0.14, { out: grammar.jetties[index] + 0.1 });
        });
      });
      kit.within(storeyRoot(top), () => {
        const roofBox = { x0: top.box.x0, x1: top.box.x1, z0: top.box.z0, z1: top.box.z1 };
        const acrossHalf = grammar.ridgeAlongX ? (roofBox.z1 - roofBox.z0) / 2 : (roofBox.x1 - roofBox.x0) / 2;
        const roof = buildRoof(kit, {
          ...roofBox,
          axis: grammar.ridgeAlongX ? 'x' : 'z',
          wallTop: eave,
          rise: roofRise(recipe, acrossHalf, { pitchScale: grammar.pitchScale }),
          overhang: recipe.roofOverhang,
          sweep: grammar.sweep,
          sag: grammar.sag,
          hip: grammar.hip,
          shed: grammar.shed ?? false,
        }, { gableFrame: top.wall === 'plaster', ...(grammar.shed && top.wall === 'boards' ? { gableEnds: { start: 'boards', end: 'boards' } } : {}) });
        if (grammar.ridgeAlongX) {
          const reach = (roofBox.x1 - roofBox.x0) / 2 - 1.2;
          const positions = grammar.dormers === 2 ? [-reach * 0.5, reach * 0.5] : grammar.dormers === 1 ? [0] : [];
          for (const at of positions) {
            if (wing && at + roof.center[0] > wing.x0 - 0.8 && at + roof.center[0] < wing.x1 + 0.8) continue;
            buildDormer(kit, roof, { at, side: 1, width: 0.9, height: 0.8 });
          }
        }
        if (grammar.chimney === 'ridge') {
          buildChimney(kit, { x: (roofBox.x1 - roofBox.x0) * 0.2, z: 0, width: 0.7, depth: 0.7, y0: eave - 0.4, y1: eave + roof.rise + 0.7, pots: 2 });
        } else if (grammar.chimney === 'gable') {
          buildChimney(kit, { ...grammar.flue, y0: -0.2, y1: eave + roof.rise * 0.9 + 0.6, pots: 2 });
        }
      });
      if (!wing) return;
      kit.within(storeyRoot(wingStoreys.at(-1)), () => {
        // Cross gable: the wing's ridge runs out from the main roof, into which it dies.
        buildRoof(kit, {
          x0: wing.x0,
          x1: wing.x1,
          z0: wing.z0 - depth * 0.3,
          z1: wing.z1,
          axis: 'z',
          wallTop: eave,
          rise: roofRise(recipe, grammar.wingWidth / 2, { pitchScale: grammar.pitchScale }) * 0.92,
          overhang: recipe.roofOverhang,
          sweep: grammar.sweep,
        }, { gableEnds: { start: null, end: 'plaster' }, gableFrame: true });
      });
    },
  });
}
