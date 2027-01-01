import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { crawling, depthFights, PopWatch, standingFlicker } from '../scripts/lib/flicker/flicker-detectors.mjs';

const { capture, detect } = yaml.load(readFileSync('config/qa/flicker.yaml', 'utf8'));
const WIDTH = 320, HEIGHT = 192, FAULT = { x: 128, y: 64, size: 48 };

/** A picture from a function of the place in it, in 0..1 for each of three channels. */
function paint(colour) {
  const data = new Uint8Array(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y += 1) for (let x = 0; x < WIDTH; x += 1) {
    const at = (y * WIDTH + x) * 4;
    colour(x, y).forEach((value, channel) => { data[at + channel] = Math.round(Math.min(1, Math.max(0, value)) * 255); });
    data[at + 3] = 255;
  }
  return { width: WIDTH, height: HEIGHT, data };
}
const inFault = (x, y) => x >= FAULT.x && x < FAULT.x + FAULT.size && y >= FAULT.y && y < FAULT.y + FAULT.size;
const smooth = (x, y) => [0.5 + 0.3 * Math.sin(x / 9), 0.5 + 0.3 * Math.sin(y / 11), 0.4];
const grain = (x, y, seed) => { const value = Math.sin(x * 12.9898 + y * 78.233 + seed * 37.719) * 43758.5453; return value - Math.floor(value); };
const around = (patch) => patch.x <= FAULT.x && patch.y <= FAULT.y && patch.x + patch.width >= FAULT.x + FAULT.size && patch.y + patch.height >= FAULT.y + FAULT.size;
const held = [paint(smooth), paint(smooth)];

test('surfaces that trade places when depth is rounded anew are found, and nothing else', () => {
  const fight = (seed) => paint((x, y) => (inFault(x, y) && grain(x, y, seed) > 0.5 ? [0.1, 0.1, 0.1] : smooth(x, y)));
  const found = depthFights({ held: [fight(1), fight(1)], nudged: [[fight(1), fight(2)]], stirred: [fight(3)] }, detect.zFighting);
  assert.equal(found.length, 1);
  assert.ok(around(found[0]));
  assert.equal(depthFights({ held, nudged: [held], stirred: held }, detect.zFighting).length, 0);
  // What only a slide changes is a fine pattern or an edge.
  assert.equal(depthFights({ held: [fight(1), fight(1)], nudged: [[fight(1), fight(1)]], stirred: [fight(3)] }, detect.zFighting).length, 0);
});

test('what flickers by itself counts as flicker and never as z-fighting', () => {
  const restless = [1, 2, 3].map((seed) => paint((x, y) => (inFault(x, y) ? [grain(x, y, seed), 0.5, 0.5] : smooth(x, y))));
  assert.equal(standingFlicker(restless, detect.flicker).length, 1);
  assert.equal(depthFights({ held: restless, nudged: [[restless[0], restless[1]]], stirred: [restless[2]] }, detect.zFighting).length, 0);
  assert.equal(standingFlicker(held, detect.flicker).length, 0);
});

test('detail finer than a pixel crawls under a slid picture; a smooth one and hard edges do not', () => {
  const view = (inside) => ([dx, dy]) => paint((x, y) => (inFault(x, y) ? inside(x + dx, y + dy) : smooth(x + dx, y + dy)));
  const look = (inside) => crawling({ held: [view(inside)([0, 0]), view(inside)([0, 0])], slid: capture.slides.map(view(inside)) }, detect.shimmer);
  const fine = (x, y) => Array(3).fill(Math.floor(x * 3.4) % 2 === Math.floor(y * 3.1) % 2 ? 0.1 : 0.9);
  const bars = (x) => Array(3).fill(Math.floor(x / 5) % 2 ? 0.1 : 0.9);
  const found = look(fine);
  assert.equal(found.length, 1);
  assert.ok(around(found[0]));
  assert.equal(look(bars).length, 0);
  assert.equal(look(smooth).length, 0);
});

/** Frames of a walk past a smooth wall, one pixel each. */
function walk(scene, frames = 40) {
  const watch = new PopWatch(detect.popping), pops = [];
  for (let frame = 0; frame < frames; frame += 1) {
    const pop = watch.push(paint((x, y) => scene(x, y, frame)), { frame });
    if (pop) pops.push(pop);
  }
  return pops;
}

test('a thing that appears in one frame of a walk is a pop, at that frame', () => {
  const pops = walk((x, y, frame) => (frame >= 20 && inFault(x, y) ? [0.9, 0.1, 0.1] : smooth(x + frame, y)));
  assert.equal(pops.length, 1);
  assert.equal(pops[0].note.frame, 20);
  assert.ok(around(pops[0].patches[0]));
});

test('movement, a fire that never rests, a slow fade and a jump of the camera are no pops', () => {
  assert.equal(walk((x, y, frame) => smooth(x + frame, y)).length, 0);
  assert.equal(walk((x, y, frame) => (inFault(x, y) ? [0.5 + 0.5 * Math.sin(frame * 2.1 + y / 5), 0.3, 0.1] : smooth(x + frame, y))).length, 0);
  assert.equal(walk((x, y, frame) => (inFault(x, y) ? smooth(x + frame, y).map((value) => value * (1 - Math.min(1, Math.max(0, frame - 12) / 16))) : smooth(x + frame, y))).length, 0);
  // A dark post sweeps past, faster than things may move between two frames.
  assert.equal(walk((x, y, frame) => (x >= 20 + frame * 6 && x < 60 + frame * 6 && y > 40 ? [0.05, 0.05, 0.05] : smooth(x, y))).length, 0);
  const watch = new PopWatch(detect.popping);
  const jumps = Array.from({ length: 30 }, (_, frame) => watch.push(paint((x, y) => smooth(x + frame + (frame >= 15 ? 90 : 0), y)), { frame, skip: frame === 15 }));
  assert.ok(jumps.every((pop) => pop === null));
});
