import { createRandom, mixSeed } from '../ProceduralRandom.js';
import { houseDressing, risesStraight } from './HouseDressing.js';

const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));

/** Where an outside chimney stands against the wall of a house, as its middle and size; null for any other chimney. */
function gableFlue({ chimney, ridgeAlongX, width, depth }) {
  if (chimney !== 'gable') return null;
  return { x: ridgeAlongX ? width / 2 + 0.4 : 0, z: ridgeAlongX ? 0 : -depth / 2 - 0.4, width: 0.8, depth: 0.8 };
}

function rollGrammar(recipe) {
  const random = createRandom(mixSeed(recipe.seed, 0x6e11));
  const pick = (items) => items[Math.floor(random() * items.length) % items.length];
  const chance = (probability) => random() < probability;
  const width = clamp(recipe.width, 5, 16);
  const depth = clamp(recipe.depth, 4, 10);
  const eave = clamp(recipe.height, 3, 11);
  const storeys = eave < 4.6 ? 1 : eave < 7.2 ? 2 : 3;
  const ridgeAlongX = width >= depth ? !chance(0.2) : chance(0.2);
  // A front wing's cross roof needs the main ridge to run along the front.
  const wing = ridgeAlongX && width >= 7 && chance(0.35) ? pick(['left', 'right']) : null;
  const hipped = chance(0.3);
  return {
    width,
    depth,
    eave,
    storeys,
    groundWall: chance(0.72) ? 'stone' : pick(['plaster', 'boards']),
    upperWall: chance(0.85) ? 'plaster' : 'boards',
    groundHeight: storeys === 1 ? eave : clamp(eave / storeys * (0.9 + random() * 0.3), 2.3, 3.6),
    // A front wing and a front jetty would collide, so a winged house jetties at the back only.
    jetties: Array.from({ length: storeys - 1 }, () => pick([0, 0.2, 0.35])),
    frontJetty: !wing,
    braces: Array.from({ length: storeys }, () => pick(['none', 'diagonal', 'cross'])),
    spacing: Array.from({ length: storeys }, () => 1.2 + random() * 1.0),
    shutters: chance(0.5),
    flowers: chance(0.5),
    ridgeAlongX,
    hip: hipped ? 0.4 + random() * 0.5 : 0,
    sweep: chance(0.6) ? random() * 0.55 : 0,
    sag: chance(0.3) ? random() * 0.3 : undefined,
    pitchScale: 0.9 + random() * 0.35,
    wing,
    wingWidth: clamp(width * (0.3 + random() * 0.12), 2.6, 4.5),
    wingDepth: clamp(depth * (0.4 + random() * 0.2), 2, 4),
    dormers: hipped ? pick([0, 1]) : pick([0, 1, 2]),
    chimney: pick(['gable', 'ridge', 'none']),
    doorAt: (random() - 0.5) * 0.5,
    windowSpacing: 2 + random() * 1.2,
    windowWidth: 0.7 + random() * 0.3,
    archedGround: chance(0.4),
    random,
  };
}


function applySettlementArchitecture(grammar, architecture) {
  if (!architecture?.roofForm) return grammar;
  const result = { ...grammar };
  switch (architecture.roofForm) {
    case 'hip':
      result.hip = 0.65;
      result.dormers = 0;
      break;
    case 'dormer-gable':
      result.hip = 0;
      result.dormers = 1;
      break;
    case 'steep-gable':
      result.hip = 0;
      result.dormers = 0;
      result.pitchScale = Math.max(grammar.pitchScale, 1.15);
      break;
    case 'shed':
      result.shed = true;
      result.hip = 0;
      result.dormers = 0;
      result.pitchScale = Math.min(grammar.pitchScale, 0.65);
      break;
    default:
      result.hip = 0;
      result.dormers = 0;
  }
  if (architecture.wallLayering === 'timber') result.upperWall = 'boards';
  else if (architecture.wallLayering === 'stone') result.upperWall = 'stone';
  else result.upperWall = 'plaster';
  if (architecture.chimneyStyle === 'none') result.chimney = 'none';
  else if (result.chimney === 'none') result.chimney = 'ridge';
  return result;
}


/** Stone corners rise straight from the ground, and half the houses trimmed in stone are rendered down to a footing. */
function applyDressing(grammar, recipe) {
  if (!risesStraight(recipe)) return grammar;
  const stoneTrim = houseDressing(recipe).trim === 'stone';
  return {
    ...grammar,
    jetties: grammar.jetties.map(() => 0),
    stoneTrim,
    groundWall: grammar.groundWall === 'boards' || (stoneTrim && mixSeed(recipe.seed, 0x57a1) % 2) ? 'plaster' : grammar.groundWall,
  };
}

export function resolveGeneratedHouseGrammar(recipe) {
  const rolled = applyDressing(rollGrammar(recipe), recipe);
  // The flue's place is kept even where a town builds without it, so one house has the same windows in every town.
  return { ...applySettlementArchitecture(rolled, recipe.houseArchitecture), flue: gableFlue(rolled) };
}
