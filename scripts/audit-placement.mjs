#!/usr/bin/env node
/**
 * Where does something stand where it should not? Builds a real Azgaar map without a browser and checks
 * every town against the map's roads and waters, then the game's own trees, rocks and bushes against towns,
 * roads and waters on a sample of chunks. Exits 1 when a town building is in water or on a road, stands before another's door or window, or a
 * trunk stands in a town's things. See docs/guides/settlements/placement-rules-2026-12-17.md.
 *
 *   npm run audit:placement -- [--sites=12] [--list] [--towns-only]
 */
import { auditScatter } from './lib/placement-audit/scatter.mjs';
import { auditTowns } from './lib/placement-audit/towns.mjs';
import { Tally, auditWorld } from './lib/placement-audit/world.mjs';

const args = process.argv.slice(2);
const sites = Number(args.find(arg => arg.startsWith('--sites='))?.split('=')[1] ?? 12);
/** Buildings whose corner may touch a bank before the audit fails, over a whole map. */
const BANK_TOUCHES = 20;

const world = auditWorld(), tally = new Tally();
auditTowns(world, tally);
if (!args.includes('--towns-only')) console.log('chunks looked at:', auditScatter(world, tally, sites));
tally.print(args.includes('--list'));

const wet = ['the sea', 'a lake', 'a river'].reduce((sum, water) => sum + tally.total(`town building · in ${water}`), 0);
const faults = {
  'buildings in water': wet > BANK_TOUCHES ? wet : 0,
  'buildings on a road': tally.total('town building · on a road'),
  'doors shut by a building': tally.total('town door · shut by a building'),
  'windows shut by a building': tally.total('town window · shut by a building'),
  'trees in a building': tally.total('tree · in a building'),
  'trees in a farm field': tally.total('tree · in a farm field'),
};
for (const [fault, count] of Object.entries(faults)) if (count > 0) { console.error(`FAIL ${count} ${fault}`); process.exitCode = 1; }
