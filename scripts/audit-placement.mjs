#!/usr/bin/env node
/**
 * Where does something stand where it should not? Builds a real Azgaar map without a browser and checks
 * every town against the map's roads and waters, then the game's own trees, rocks and bushes against towns,
 * roads and waters on a sample of chunks. Exits 1 when anything of a town but a wharf is in water, on a road or
 * past the ground the town keeps, when a building stands before another's door or window, or when a trunk stands in a town's things. See docs/guides/settlements/placement-rules-2026-12-31.md.
 *
 *   npm run audit:placement -- [--sites=12] [--list] [--towns-only] [--part=1/4]
 *
 * `--part` looks at one part of the towns, so that several can run at the same time.
 */
import { auditScatter } from './lib/placement-audit/scatter.mjs';
import { auditTowns } from './lib/placement-audit/towns.mjs';
import { Tally, auditWorld } from './lib/placement-audit/world.mjs';

const args = process.argv.slice(2);
const sites = Number(args.find(arg => arg.startsWith('--sites='))?.split('=')[1] ?? 12);
const part = (args.find(arg => arg.startsWith('--part='))?.split('=')[1] ?? '1/1').split('/').map(Number);

const world = auditWorld(), tally = new Tally();
auditTowns(world, tally, part);
if (!args.includes('--towns-only')) console.log('chunks looked at:', auditScatter(world, tally, sites));
tally.print(args.includes('--list'));

/** Everything of a town or outpost but wharves, which stand in water by design. */
const TOWN_THINGS = ['outpost piece', 'town building', 'town gatehouse', 'town field', 'town furniture', 'town yard prop', 'wall plant'];
const WRONG = ['in the sea', 'in a lake', 'in a river', 'on a road', 'past its ground'];
const faults = {
  ...Object.fromEntries(TOWN_THINGS.flatMap(what => WRONG.map(wrong => [`${what} · ${wrong}`, tally.total(`${what} · ${wrong}`)]))),
  'doors shut by a building': tally.total('town door · shut by a building'),
  'windows shut by a building': tally.total('town window · shut by a building'),
  'wall plants before a door or window': tally.total('wall plant · before an opening'),
  'trees in a building': tally.total('tree · in a building'),
  'trees in a farm field': tally.total('tree · in a farm field'),
};
for (const [fault, count] of Object.entries(faults)) if (count > 0) { console.error(`FAIL ${count} ${fault}`); process.exitCode = 1; }
