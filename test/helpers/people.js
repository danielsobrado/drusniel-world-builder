import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import * as THREE from 'three';
import { Wardrobe } from '../../src/editor/people/Wardrobe.js';

export const config = yaml.load(readFileSync('config/people.yaml', 'utf8'));
export const wardrobe = new Wardrobe(config);

/** People whose movements are asked about and not their looks, as `MadePeople` gives them to `NpcSystem`. */
export const unseenPeople = () => ({
  group: new THREE.Group(),
  load: async () => ({}),
  add: () => ({ height: 1.7, still: 'idle' }),
  move() {}, remove() {}, update() {}, retain() {}, dispose() {},
});
