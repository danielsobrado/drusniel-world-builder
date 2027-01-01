import * as THREE from 'three/webgpu';
import { fbm3 } from '../gen/noise.js';

/** Columns and rows of the picture: enough for a ridge to have peaks. */
const COLUMNS = 56, ROWS = 30;
/** Where the snowfield ends and how high the peaks stand over it, as shares of the height. */
const HORIZON = 0.44, PEAKS = 0.26;
const SKY = ['#a9c6dc', '#4f86bd'].map((hex) => new THREE.Color(hex));
const RIDGE = ['#6f93b8', '#8fb0cc'].map((hex) => new THREE.Color(hex));
const SNOW = ['#9fbfda', '#cfe0ec'].map((hex) => new THREE.Color(hex));

/**
 * What is seen of the day from inside a cave: a snowfield, a far ridge and the sky over them, for a steady
 * `glow` material. It stands upright at `at` (its middle) and faces along -z, and shows a view in place of a white sheet.
 */
export function caveMouthView(at, width, height, seed = 1) {
  const sheet = new THREE.PlaneGeometry(width, height, COLUMNS, ROWS);
  const { position } = sheet.attributes, tint = new Float32Array(position.count * 3), colour = new THREE.Color();
  for (let v = 0; v < position.count; v += 1) {
    const u = position.getX(v) / width, up = position.getY(v) / height + 0.5;
    const ridge = HORIZON + PEAKS * (1 - 2 * Math.abs(fbm3(u * 5 + 3.1, 0.5, 0.5, seed, 4) - 0.5)) ** 3;
    const mottle = fbm3(u * 14, up * 30, 0.5, seed + 7, 2);
    if (up > ridge) colour.lerpColors(SKY[0], SKY[1], Math.min(1, (up - HORIZON) / (1 - HORIZON) * 1.3));
    else if (up > HORIZON) colour.lerpColors(RIDGE[0], RIDGE[1], mottle);
    else colour.lerpColors(SNOW[0], SNOW[1], mottle * 0.7 + 0.3 * up / HORIZON);
    colour.toArray(tint, v * 3);
  }
  sheet.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
  return sheet.rotateY(Math.PI).translate(at.x, at.y, at.z);
}
