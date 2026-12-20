// The room worker against real IndexedDB: revisits, killed workers, two tabs, damage, a small budget and a full disk.
// Needs the app serving (npm run dev). Opens no window.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import yaml from 'js-yaml';
import { qaBrowserLaunchOptions } from './lib/perf-environment.mjs';
import { SETTLEMENT_BUILDINGS, buildingDoor } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { SETTLEMENT_STYLES } from '../src/editor/world/settlements/SettlementProfile.js';
import { houseShell } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { roomMood } from '../src/editor/world/settlements/view/interior/RoomMood.js';

const load = name => yaml.load(readFileSync(`config/${name}.yaml`, 'utf8'));
const at = process.argv.indexOf('--url');
const url = new URL('/__interior-storage-qa', at < 0 ? 'http://localhost:5173' : process.argv[at + 1]).href;
const { rooms, killsMs, writeKillsMs, smallBudgetRecords, quotaBytes, seed } = load('qa/interior-storage-check');
const { bounce } = load('qa/interior-bounce');
const { moods } = load('interior-moods');

const messages = [];
const [{ key: style }] = SETTLEMENT_STYLES;
for (const [kind, variants] of Object.entries(SETTLEMENT_BUILDINGS)) for (const variant of variants.keys()) {
  const building = { kind, variant, door: buildingDoor(style, kind, variant), x: 8, z: -16, yaw: seed + messages.length, pad: 10 };
  if (messages.length < rooms && houseShell(building)) {
    messages.push({ building, limits: null, recipe: null, lightOnly: true, refine: true, lighting: { bounce, moods: [roomMood(moods, null, kind)] } });
  }
}

/** Runs in the page. */
function install() {
  const WORKER = '/src/editor/world/settlements/view/interior/InteriorFrame.worker.js';
  const digest = async ({ groups, channels }) => {
    const parts = [...groups, ...channels].flatMap(group => Object.entries(group).filter(([, field]) => field !== undefined).map(([name, field]) =>
      (ArrayBuffer.isView(field) ? [name, new Uint8Array(field.buffer, field.byteOffset, field.byteLength)] : [name, new TextEncoder().encode(String(field))])));
    const bytes = new Uint8Array(await new Blob(parts.flat()).arrayBuffer());
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  };
  class Room {
    constructor() {
      this.worker = new Worker(WORKER, { type: 'module' });
      this.first = true;
    }
    async visit(message, diskBytes) {
      const { bounce, moods } = message.lighting;
      const data = { ...message, token: 1, lighting: { moods, bounce: { ...bounce, ...(diskBytes === undefined ? {} : { diskBytes }) } } };
      if (this.first) data.props = null;
      this.first = false;
      const reply = await new Promise((resolve, reject) => {
        this.worker.onmessage = event => resolve(event.data);
        this.worker.onerror = event => reject(new Error(event.message));
        this.worker.postMessage(data);
      });
      if (reply.error || !reply.groups) throw new Error(reply.error ?? 'No room');
      return { digest: await digest(reply), disk: reply.diskHit, memory: reply.cacheHit && !reply.diskHit, ms: reply.ms };
    }
    stop() { this.worker.terminate(); }
  }
  const open = () => new Promise((resolve, reject) => {
    const request = indexedDB.open('drusniel-room-bakes');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const all = (db, name) => new Promise((resolve, reject) => {
    const request = db.transaction(name).objectStore(name).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  /** Each visit in a worker of its own, as after leaving a town. */
  const once = async (message, diskBytes) => {
    const room = new Room();
    try {
      const result = await room.visit(message, diskBytes);
      // The record is written after the reply.
      await pause(150);
      return result;
    } finally { room.stop(); }
  };
  async function stored() {
    const db = await open();
    try {
      const meta = await all(db, 'meta'), blobs = await all(db, 'blobs');
      const records = meta.filter(row => 'byteLength' in row);
      return { records: records.length, blobs: blobs.length, bytes: records.reduce((sum, row) => sum + row.byteLength, 0),
        total: meta.find(row => 'totalBytes' in row)?.totalBytes ?? 0,
        paired: records.every(row => blobs.find(blob => blob.key === row.key)?.bytes.byteLength === row.byteLength) };
    } finally { db.close(); }
  }
  async function damage() {
    const db = await open();
    const blobs = await all(db, 'blobs');
    const tx = db.transaction('blobs', 'readwrite');
    for (const blob of blobs) {
      blob.bytes[blob.bytes.length >> 1] ^= 1;
      tx.objectStore('blobs').put(blob);
    }
    await new Promise(resolve => { tx.oncomplete = resolve; });
    db.close();
    return blobs.length;
  }
  async function empty() {
    const db = await open();
    const tx = db.transaction(['meta', 'blobs'], 'readwrite');
    tx.objectStore('meta').clear();
    tx.objectStore('blobs').clear();
    await new Promise(resolve => { tx.oncomplete = resolve; });
    db.close();
  }
  window.qa = { Room, once, stored, damage, empty, pause };
}

const browser = await chromium.launch({ ...qaBrowserLaunchOptions() });
const report = {};
try {
  const errors = [];
  /** A page with storage of its own, limited before it holds anything: the browser remembers how much is left. */
  const profile = async quotaSize => {
    const page = await (await browser.newContext()).newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Room storage QA</title>' }));
    await page.goto(url);
    if (quotaSize) {
      const session = await page.context().newCDPSession(page);
      await session.send('Storage.overrideQuotaForOrigin', { origin: new URL(url).origin, quotaSize });
    }
    await page.evaluate(install);
    return page;
  };
  const page = await profile();
  const consistent = state => {
    assert.equal(state.records, state.blobs);
    assert.ok(state.paired, 'a record without its bytes');
    assert.equal(state.total, state.bytes);
  };
  const visit = (index, diskBytes, from = page) => from.evaluate(([message, bytes]) => window.qa.once(message, bytes), [messages[index], diskBytes]);

  const clean = [];
  for (const i of messages.keys()) clean.push(await visit(i, 0));
  assert.ok(clean.every(({ disk }) => !disk));
  const same = (result, i) => assert.equal(result.digest, clean[i].digest, `room ${i} changed`);

  // Kill workers while they bake and while they write. Nothing half written may stay.
  same(await visit(0), 0);
  const kills = [...killsMs.map(ms => [ms, false]), ...writeKillsMs.map(ms => [ms, true])];
  let written = 0;
  for (const [i, kill] of kills.entries()) {
    const state = await page.evaluate(async ([message, [delay, replied]]) => {
      await window.qa.empty();
      const room = new window.qa.Room();
      const reply = room.visit(message).catch(() => {});
      if (replied) await reply;
      await window.qa.pause(delay);
      room.stop();
      return window.qa.stored();
    }, [messages[i % messages.length], kill]);
    assert.ok(state.records <= 1);
    // An interrupted write leaves the whole record or none of it.
    assert.deepEqual([state.blobs, state.total], [state.records, state.bytes]);
    assert.ok(state.paired);
    written += state.records;
  }
  for (const i of messages.keys()) same(await visit(i), i);
  const full = await page.evaluate(() => window.qa.stored());
  consistent(full);
  assert.equal(full.records, messages.length);
  const disk = [];
  for (const i of messages.keys()) disk.push(await visit(i));
  disk.forEach(same);
  assert.ok(disk.every(result => result.disk));
  report.interrupted = { kills: kills.length, written };
  const median = list => list.map(({ ms }) => ms).sort((a, b) => a - b)[list.length >> 1];
  report.revisits = { rooms: messages.length, storedBytes: full.bytes, bakeMs: Math.round(median(clean)), diskMs: Math.round(median(disk)) };

  const damaged = await page.evaluate(() => window.qa.damage());
  for (const i of messages.keys()) {
    const result = await visit(i);
    same(result, i);
    assert.ok(!result.disk, 'a damaged record was used');
  }
  assert.ok((await visit(0)).disk, 'a damaged record was not replaced');
  report.damaged = { records: damaged, replaced: true };

  // Two tabs writing the same rooms at once.
  await page.evaluate(() => window.qa.empty());
  const pairs = await page.evaluate(list => Promise.all([0, 1].map(async () => {
    const results = [];
    for (const message of list) results.push(await window.qa.once(message));
    return results;
  })), messages);
  pairs.forEach(list => list.forEach(same));
  const shared = await page.evaluate(() => window.qa.stored());
  consistent(shared);
  assert.equal(shared.records, messages.length);
  report.twoTabs = { records: shared.records };

  await page.evaluate(() => window.qa.empty());
  const budget = Math.ceil(full.bytes / messages.length * smallBudgetRecords);
  let peak = 0;
  for (const i of messages.keys()) {
    same(await visit(i, budget), i);
    const state = await page.evaluate(() => window.qa.stored());
    consistent(state);
    peak = Math.max(peak, state.bytes);
  }
  assert.ok(peak <= budget, 'over the storage budget');
  assert.ok((await visit(messages.length - 1, budget)).disk, 'the latest room was evicted');
  const first = await visit(0, budget);
  same(first, 0);
  assert.ok(!first.disk, 'the oldest room was kept');
  report.smallBudget = { budget, peak };

  // The browser itself refuses to store more. It counts compressed pages, so its limit is not a sum of record sizes.
  const limited = await profile(quotaBytes);
  for (const i of messages.keys()) same(await visit(i, undefined, limited), i);
  const again = await limited.evaluate(async message => {
    const room = new window.qa.Room();
    try {
      await room.visit(message);
      return await room.visit(message);
    } finally { room.stop(); }
  }, messages[0]);
  same(again, 0);
  assert.ok(again.memory, 'a worker that could not write forgot its own room');
  const refused = await limited.evaluate(() => window.qa.stored());
  consistent(refused);
  assert.ok(refused.records < messages.length, 'no write was refused');
  report.fullDisk = { quotaBytes, records: refused.records };
  assert.deepEqual(errors, []);
  console.log('Room storage passed', report);
} finally {
  await browser.close();
}
