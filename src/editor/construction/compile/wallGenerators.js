import { walls } from '../../../labs/walls.js';
import { planConstruction } from '../planning/ConstructionPlanner.js';
import { buildConstructionGeometry } from './buildConstructionGeometry.js';

const GENERATORS = Object.freeze({ library: walls, workshop: Object.freeze({ plan: planConstruction, build: buildConstructionGeometry }) });

/** Who plans and builds drawn walls (`walls` in config/labs.yaml). Only the construction workers load this. */
export function wallGenerator(name = 'workshop') {
  const generator = GENERATORS[name];
  if (!generator) throw new Error(`Unknown wall generator: ${name}.`);
  return generator;
}
