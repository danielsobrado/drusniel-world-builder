#!/usr/bin/env node
/**
 * The people of towns on the native GPU, seen close: three residents a town, each asked to stand and face the camera.
 *   node scripts/run-people-qa.mjs --out tmp/people-qa [--races giant,rakhnid,serpent,gnome] [--burgs 11,118] [--camp] [--hour 12]
 * --races finds the town where each race is most common. Writes the pictures and report.json.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { PERF_CHROMIUM_GPU_ARGS } from './lib/perf-environment.mjs';
import { createBrowserErrorMonitor } from './lib/perf-browser-errors.mjs';

const { values: args } = parseArgs({ options: {
  url: { type: 'string', default: 'http://localhost:5173/' }, out: { type: 'string' }, flags: { type: 'string', default: '' },
  races: { type: 'string', default: '' }, burgs: { type: 'string', default: '' }, camp: { type: 'boolean', default: false },
  hour: { type: 'string', default: '12' }, people: { type: 'string', default: '3' },
} });
if (!args.out) throw new Error('Expected --out');
mkdirSync(args.out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: 'chromium', args: [...PERF_CHROMIUM_GPU_ARGS] });
const report = { towns: [] };
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = createBrowserErrorMonitor(page), warnings = report.warnings = [];
  page.on('console', (message) => { if (/people|npc|worker/i.test(message.text()) && message.type() !== 'log') warnings.push(message.text().slice(0, 300)); });
  await page.goto(`${args.url}?qaVisual=1&${args.flags}`, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__worldVisualQa && window.__editor?.terrainView?.renderer, null, { timeout: 240_000, polling: 250 });
  const towns = await page.evaluate(choose, { races: args.races.split(',').filter(Boolean), burgs: args.burgs.split(',').filter(Boolean).map(Number), camp: args.camp });
  await page.evaluate(() => window.__worldVisualQa.setCaptureUi(true));
  for (const town of towns) {
    const entry = { ...town, shots: [] };
    report.towns.push(entry);
    await page.evaluate(({ x, z }) => window.__worldVisualQa.cut({ mode: 'player', x, z, heightAboveGround: 1.7, yaw: 0, pitch: 0, fov: 60 }), town);
    await page.evaluate((hour) => window.__worldVisualQa.setLighting({ hour, weather: 'off' }), Number(args.hour));
    const arrived = Date.now();
    entry.count = await page.waitForFunction((id) => {
      const { npcs } = window.__editor.exploration.residents, own = [...npcs.desired.keys()].filter((key) => key.startsWith(`settlement:${id}:`) || key.startsWith(`npc:${id}:`));
      return own.length > 2 && own.every((key) => npcs.entries.has(key) || npcs.failed.has(key)) && own.length;
    }, town.id, { timeout: 90_000, polling: 250 }).then((handle) => handle.jsonValue(), () => 0);
    entry.seconds = (Date.now() - arrived) / 1000;
    entry.failed = await page.evaluate(() => window.__editor.exploration.residents.npcs.failed.size);
    // Houses, paving and ground must be whole before anybody is pictured.
    await page.evaluate(async () => { await window.__worldVisualQa.settle({ timeoutMs: 60_000 }); await window.__worldVisualQa.settleLighting(); });
    for (let index = 0; index < Number(args.people) && index < entry.count; index += 1) {
      const shot = await page.evaluate(faceOne, { index, race: town.race });
      if (!shot) continue;
      await page.waitForTimeout(3000);
      await sharp(await page.screenshot({ style: 'body *:not(canvas):not(:has(canvas)), [class*=minimap], [class*=minimap] * { visibility: hidden !important; }' })).jpeg({ quality: 88 }).toFile(`${args.out}/${town.id}-${index}.jpg`);
      entry.shots.push(shot);
    }
    console.log(JSON.stringify(entry));
  }
  report.errors = errors.snapshot();
  console.log(JSON.stringify(report.errors?.byMessage ?? report.errors), warnings.length, warnings.slice(0, 3));
} finally {
  await browser.close();
  writeFileSync(`${args.out}/report.json`, JSON.stringify(report, null, 1));
}

/** Loads the map and finds the towns asked for. */
async function choose({ races, burgs, camp }) {
  await window.__worldVisualQa.loadStillmeadow(burgs[0] ?? 11);
  const { residentManifest } = await import('/src/editor/actors/ResidentManifest.js');
  const { residents } = window.__editor.exploration, { worldStore } = window.__editor.terrainView;
  const field = worldStore.generator.ensureSettlementField(), { tileSize } = field;
  const at = ({ settlement: { id, name, cellX, cellZ } }, race = null) => ({ id: `${id}`, name, race, x: cellX * tileSize + 6, z: -cellZ * tileSize });
  const towns = field.entries.filter(({ settlement }) => !settlement.outpost && settlement.population > 0);
  const shares = towns.map((entry) => {
    const people = residentManifest(entry.settlement, { tileSize, worldSeed: worldStore.generator.worldSeed ?? 1, settings: residents.settings, wardrobe: residents.wardrobe });
    return { entry, share: (race) => people.length > 6 ? people.filter((one) => one.race === race).length / people.length : 0 };
  });
  const found = races.map((race) => {
    const best = shares.reduce((a, b) => b.share(race) > a.share(race) ? b : a);
    return { ...at(best.entry, race), share: best.share(race) };
  });
  const lair = camp && field.entries.find(({ settlement }) => settlement.outpost === 'camp');
  return [...burgs.map((id) => at(towns.find(({ settlement }) => Number(settlement.id) === id))), ...found, ...(lair ? [at(lair)] : [])];
}

/** Puts the camera before one resident in the open, who stands and turns to it. */
async function faceOne({ index, race }) {
  const { residents } = window.__editor.exploration, { npcs } = residents;
  const people = [...npcs.entries.values()].filter(({ record }) => !race || record.race === race).sort((a, b) => a.record.id < b.record.id ? -1 : 1);
  const [subject] = people.slice(index * Math.max(1, Math.floor(people.length / 3)));
  if (!subject) return null;
  const height = subject.definition.targetHeight, reach = Math.max(2.2, height * 1.5);
  const angle = [0, 1, 2, 3, 4, 5, 6, 7].map((step) => step * Math.PI / 4)
    .find((turn) => [0.4, 0.7, 1].every((part) => residents.canStand(subject.x + Math.sin(turn) * reach * part, subject.z + Math.cos(turn) * reach * part))) ?? 0;
  const eye = { x: subject.x + Math.sin(angle) * reach, z: subject.z + Math.cos(angle) * reach };
  for (const one of npcs.entries.values()) one.listening = Math.hypot(one.x - subject.x, one.z - subject.z) < 12 ? eye : null;
  await window.__worldVisualQa.cut({ mode: 'player', ...eye, heightAboveGround: 1.7, yaw: angle, pitch: Math.atan2(height * 0.55 - 1.7, reach), fov: 60 });
  return { id: subject.record.id, race: subject.record.race, trade: subject.record.trade, height };
}
