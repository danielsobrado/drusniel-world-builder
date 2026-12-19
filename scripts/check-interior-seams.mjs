import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { Matrix4, PerspectiveCamera } from 'three';
import yaml from 'js-yaml';
import { addRoom, houseShell, roomLevels } from '../src/editor/world/settlements/view/SettlementInteriorGeometry.js';
import { interiorConstruction } from '../src/editor/world/settlements/view/interior/InteriorConstruction.js';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';

const load = name => yaml.load(readFileSync('config/' + name + '.yaml', 'utf8'));
const { town, rooms } = JSON.parse(readFileSync('docs/plans/interior-hybrid-gi/fixtures/marlne.json', 'utf8'));
const { building } = rooms.find(room => room.building.kind === 'tavern');
const site = { settlement: { id: town.burgId }, plan: {}, tileSize: town.tileSize };
const settings = { ...load('interior-construction'), timber: load('qa/marlne-joinery').timber };
const shell = houseShell(building);
const layout = interiorConstruction(site, settings)(building, shell);
assert.ok(layout?.drawFrame, 'Marlne fixture needs a fitted frame');

function geometry(frame, sealed) {
  const builder = new InteriorBuilder();
  builder.sealFloor = sealed;
  builder.fitShelves = true;
  addRoom(builder, building, shell, null, frame);
  const positions = [], indices = [];
  for (const group of builder.arrays()) {
    if (group.materialKey === 'flame' || group.materialKey === 'sparks') continue;
    const start = positions.length / 3;
    for (const value of group.positions) positions.push(value);
    for (const index of group.indices) indices.push(index + start);
  }
  return { positions, indices };
}

function sweep({ resolution, fov, clip, eye, target, stepX, frames }) {
  const { floor } = roomLevels(building);
  const world = (x, y, z) => [building.x + x, floor + y, z - building.z];
  const camera = new PerspectiveCamera(fov, resolution[0] / resolution[1], ...clip);
  return Array.from({ length: frames }, (_, i) => {
    camera.position.set(...world(eye[0] + i * stepX, eye[1], eye[2]));
    camera.lookAt(...world(...target));
    camera.updateMatrixWorld();
    return new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).toArray();
  });
}

// Render opaque coverage only. Even one uncovered MSAA sample leaves some red in the resolved pixel.
function uncovered({ positions, indices, matrices, resolution: [width, height] }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext('webgl2', { antialias: true });
  if (!gl || gl.getParameter(gl.SAMPLES) < 2) throw new Error('Multisampled WebGL2 required');
  const program = gl.createProgram();
  function attach(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  attach(gl.VERTEX_SHADER, 'attribute vec3 p; uniform mat4 m; void main(){ gl_Position = m * vec4(p,1.); }');
  attach(gl.FRAGMENT_SHADER, 'void main(){ gl_FragColor = vec4(0.,0.,0.,1.); }');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const location = gl.getAttribLocation(program, 'p');
  const matrix = gl.getUniformLocation(program, 'm');
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(positions), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(indices), gl.STATIC_DRAW);
  gl.clearColor(1, 0, 0, 1);
  const pixels = new Uint8Array(width * height * 4);
  const counts = matrices.map(view => {
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniformMatrix4fv(matrix, false, view);
    gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_INT, 0);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw new Error('Coverage readback failed');
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i]) count++;
    return count;
  });
  return { samples: gl.getParameter(gl.SAMPLES), counts, total: counts.reduce((a, b) => a + b, 0) };
}

const config = load('qa/interior-seams');
const matrices = sweep(config);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  const results = {};
  for (const [name, frame, sealed] of [['unsealed', null, false], ['standard', null, true], ['fitted', layout, true]]) {
    results[name] = await page.evaluate(uncovered, { ...geometry(frame, sealed), matrices, resolution: config.resolution });
  }
  console.log(JSON.stringify(results));
  assert.ok(results.unsealed.total > 0, 'Camera sweep missed the exposed deck edge');
  assert.equal(results.standard.total, 0, 'Standard shell exposes the background');
  assert.equal(results.fitted.total, 0, 'Fitted shell exposes the background');
} finally {
  await browser.close();
}
