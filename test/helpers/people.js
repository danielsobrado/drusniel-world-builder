import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';
import { PeopleParts } from '../../src/editor/people/PeopleParts.js';
import { Wardrobe } from '../../src/editor/people/Wardrobe.js';

export const config = yaml.load(readFileSync('config/mock-people.yaml', 'utf8'));
export const wardrobe = new Wardrobe(config);
const bytes = readFileSync(`public/${config.assets}.bin`);
export const parts = new PeopleParts(JSON.parse(readFileSync(`public/${config.assets}.json`, 'utf8')), bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
