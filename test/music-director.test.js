import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { load } from 'js-yaml';

import { MusicDirector } from '../src/editor/audio/music_director.js';
import { MusicDeck } from '../src/editor/audio/music_deck.js';
import { musicMood } from '../src/editor/audio/music_mood.js';

const read = (file) => load(readFileSync(file, 'utf8'));
const config = read('config/music.yaml');

/** A deck whose tracks last `seconds`, with a clock moved by hand. */
function fakeDeck(seconds = 60) {
  const deck = { now: 0, opened: [], closed: [], open(name) {
    const from = deck.now;
    deck.opened.push(name);
    return { gain: { value: 0 }, left: () => Math.max(0, seconds - (deck.now - from)), close: () => deck.closed.push(name) };
  } };
  return deck;
}
const start = (seconds) => {
  const deck = fakeDeck(seconds), director = new MusicDirector({ config, deck, random: () => 0.5 });
  const run = (time, mood, options, each = () => {}) => {
    for (let t = 0; t < time; t += 0.1) { deck.now += 0.1; director.update(0.1, mood, options); each(); }
  };
  return { deck, director, run };
};

test('the shipped score names moods, tracks and places that exist', () => {
  for (const [mood, { tracks }] of Object.entries(config.moods)) for (const [name, count] of Object.entries(tracks)) {
    for (let take = 1; take <= count; take += 1) assert.ok(existsSync(`public/audio/music/${name}-0${take}.mp3`), `${mood}: ${name} ${take}`);
  }
  const { archetypes } = read('config/instanced-locations.yaml').instancedLocations;
  assert.deepEqual(Object.keys(config.sites).sort(), Object.keys(archetypes).sort());
  for (const mood of [config.open, ...Object.values(config.sites), ...config.biomes.map((row) => row.mood)]) assert.ok(config.moods[mood], mood);
  const biomes = config.biomes.flatMap(({ ids }) => ids);
  for (const id of Object.keys(read('config/biome-looks.yaml').biomeLooks.byTileId)) assert.ok(biomes.includes(Number(id)), `biome ${id}`);
});

test('a fight comes before a place, a place before the country', () => {
  const town = { distance: 100, radius: 100 }, place = { distance: 30, radius: 15 };
  const mood = (scene, current) => musicMood(config, { playing: true, tile: 6, ...scene }, current);
  assert.equal(mood({ battle: true, town }), 'battle');
  assert.equal(mood({ site: { archetypeKey: 'working_mine' } }), 'deep');
  assert.equal(mood({ town, place }), 'town');
  assert.equal(mood({ town, night: true }), 'townNight');
  assert.equal(mood({ place }), 'ruin');
  assert.equal(mood({}), 'forest');
  assert.equal(mood({ night: true }), 'night');
  assert.equal(mood({ tile: 200 }), config.open);
  assert.equal(musicMood(config, { playing: false, town }), null);
  const edge = { town: { distance: 120, radius: 100 } };
  assert.equal(mood(edge), 'forest', 'not yet in');
  assert.equal(mood(edge, 'town'), 'town', 'not yet out');
});

test('tracks have quiet between them and do not repeat at once', () => {
  const { deck, director, run } = start();
  run(600, 'green');
  assert.ok(deck.opened.length >= 3 && deck.opened.length <= 5, `${deck.opened.length} tracks in ten minutes`);
  deck.opened.forEach((name, i) => assert.notEqual(name, deck.opened[i - 1]));
  assert.ok(director.leaving.size === 0);
});

test('country lets a track finish, a town fades it out', () => {
  const { deck, director, run } = start();
  run(30, 'green');
  const playing = director.track.name;
  run(10, 'forest');
  assert.equal(director.track.name, playing);
  run(1, 'town');
  assert.equal(director.track.name, playing, 'a moment at the edge changes nothing');
  run(15, 'town');
  assert.match(director.track.name, /^town-day/);
  assert.ok(deck.closed.includes(playing));
});

test('a fight cuts in, runs without a gap, lingers and closes', () => {
  const { deck, director, run } = start(20);
  run(15, 'green');
  run(0.3, 'battle');
  assert.match(director.track.name, /^battle-0/);
  run(5, 'battle');
  let least = Infinity;
  run(60, 'battle', {}, () => {
    least = Math.min(least, director.track.voice.gain.value + [...director.leaving].reduce((sum, { voice }) => sum + voice.gain.value, 0));
  });
  assert.ok(least > config.moods.battle.volume * 0.6, `never below ${least}`);
  run(3, 'green');
  assert.match(director.track.name, /^battle-0/, 'it lingers');
  run(5, 'green');
  assert.equal(director.track.name, 'battle-won-01');
  const moving = start(20);
  moving.run(3, 'battle');
  moving.run(4, 'green');
  moving.run(4, 'forest');
  assert.equal(moving.director.mood, 'forest', 'crossing into another place does not draw the fight out');
  const slow = start(20);
  for (let frame = 0; frame < 4; frame += 1) slow.director.update(1, 'battle');
  for (let frame = 0; frame < 8; frame += 1) slow.director.update(1, 'green');
  assert.equal(slow.director.mood, 'green', 'one frame a second keeps the same time');
  const skirmish = start(20);
  skirmish.run(3, 'battle');
  skirmish.run(9, 'green');
  assert.ok(!skirmish.deck.opened.includes('battle-won-01'), 'no closing phrase for a scuffle');
  assert.ok(deck.closed.length > 0);
});

test('sound off or music at nothing stops it, and the setting scales it', () => {
  const { director, run } = start();
  run(30, 'green', { volume: 0.5 });
  assert.ok(Math.abs(director.track.voice.gain.value - config.moods.green.volume * 0.5) < 0.01);
  run(20, 'green', { volume: 0 });
  assert.equal(director.track, null);
  assert.equal(director.leaving.size, 0);
  run(30, 'green', { enabled: false });
  assert.equal(director.track, null);
});

test('the deck waits for audio, streams a track and survives a refusal', async () => {
  const node = () => ({ connect() {}, disconnect() {} });
  const context = { state: 'suspended', createGain: () => ({ ...node(), gain: { value: 1 } }), createMediaElementSource: node };
  const elements = [];
  const deck = new MusicDeck({ getContext: () => context, getDestination: node, createElement: (url) => {
    const element = { url, duration: NaN, currentTime: 0, play: () => Promise.reject(new Error('refused')), pause() { this.paused = true; } };
    elements.push(element);
    return element;
  } });
  assert.equal(deck.open('town-day-01'), null);
  context.state = 'running';
  const voice = deck.open('town-day-01');
  assert.equal(elements[0].url, '/audio/music/town-day-01.mp3');
  assert.equal(voice.gain.value, 0);
  assert.equal(voice.left(), Infinity);
  await new Promise(setImmediate);
  assert.equal(voice.left(), 0, 'refused, so over');
  voice.close();
  assert.ok(elements[0].paused);
});
