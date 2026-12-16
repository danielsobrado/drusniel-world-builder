import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { Vector2, Vector3 } from 'three/webgpu';
import { float, normalLocal, uniform } from 'three/tsl';
import { buildingDoor } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { interiorCellJob } from '../src/editor/world/settlements/view/interior/InteriorCellBake.js';
import { InteriorCellStreamer } from '../src/editor/world/settlements/view/interior/InteriorCellStreamer.js';
import { createInteriorMeshes } from '../src/editor/world/settlements/view/interior/InteriorMeshes.js';
import { patchGlow, townGlow, validatePatchGlow } from '../src/editor/world/settlements/view/interior/PatchGlow.js';
import { LORE_REALM_CATALOG } from '../src/worldIdentity/VisualIdentityCatalog.js';
import { buildShader, shaderTestRenderer } from './helpers/buildShader.js';
import { evaluateShaderNode } from './helpers/evaluateShaderNode.js';

const load = name => yaml.load(readFileSync('config/' + name + '.yaml', 'utf8'));
const { moods, patchGlow: settings } = load('interior-moods');
const { bounce } = load('qa/interior-bounce');
const WIDTH = 6, FLOOR = -1.45;

/** Light at a room point: metres from the middle of the floor, with the sun toward `sun`. */
function glowAt([x, y, z], n, sun, realm = 'contia') {
  const direction = new Vector3(...sun).normalize();
  const local = { x: float(x + WIDTH / 2), y: float(WIDTH / 2 - x), z: float(z), w: float(FLOOR + y) };
  const node = patchGlow(townGlow(settings, realm), uniform(direction), local, float(direction.x), float(direction.z),
    uniform(new Vector2(1, 0)), uniform(new Vector2(0, 1)));
  return evaluateShaderNode(node, { values: new Map([[normalLocal, n]]) });
}

test('the glow sits where the sun lands and moves with it', () => {
  const up = [0, 1, 0];
  // Sun through the right window at 45 degrees: 1.45 m in from the right wall.
  const high = [1, 1, 0], low = [1, 0.4, 0];
  const patch = [WIDTH / 2 - 1.45, 0, 0];
  const beside = glowAt(patch, up, high)[2];
  assert.ok(beside > glowAt([-1, 0, 0], up, high)[2] * 3);
  // A lower sun carries it across the room.
  assert.ok(glowAt([-0.6, 0, 0], up, low)[2] > glowAt([-0.6, 0, 0], up, high)[2] * 2);
  // From the other side it mirrors.
  assert.ok(Math.abs(glowAt([-patch[0], 0, 0], up, [-1, 1, 0])[2] - beside) < 1e-6);
  // It reaches the ceiling above, more weakly, and not a surface turned away from it.
  const above = glowAt([patch[0], 2.4, 0], [0, -1, 0], high)[2];
  assert.ok(above > 0 && above < beside);
  assert.equal(glowAt([patch[0], 2.4, 0], up, high)[2], 0);
});

test('there is none without a sun in the window, and it stays finite everywhere', () => {
  for (const sun of [[0, 1, 0.4], [1, -0.2, 0], [0.02, 0.5, 1]]) assert.deepEqual(glowAt([0, 0, 0], [0, 1, 0], sun), [0, 0, 0]);
  const colour = settings.realms.contia;
  for (const sun of [[1, 0.001, 0], [1, 1, 0], [-1, 0.3, 2], [0.3, 1, -1]]) for (const x of [-3, 0, 1.55, 3]) for (const y of [0, 0.35, 2.4]) {
    glowAt([x, y, 0], [0, 1, 0], sun).forEach((value, c) => assert.ok(value >= 0 && value <= colour[c] + 1e-9));
  }
});

test('only the chosen realms have one, each in its own colour', () => {
  validatePatchGlow(settings);
  const chosen = Object.keys(settings.realms);
  for (const realm of chosen) assert.ok(Object.hasOwn(LORE_REALM_CATALOG, realm), realm);
  assert.ok(chosen.includes('contia') && chosen.length < Object.keys(LORE_REALM_CATALOG).length / 2);
  assert.equal(new Set(Object.values(settings.realms).map(String)).size, chosen.length);
  for (const realm of ['lumeshire', 'constructor', null]) assert.equal(townGlow(settings, realm), null);
  const broken = value => ({ ...settings, ...value });
  for (const value of [{ radius: 0 }, { wrap: 2 }, { lift: NaN }, { realms: { contia: [1, 1] } }, { realms: { contia: [1, -1, 1] } }]) {
    assert.throws(() => validatePatchGlow(broken(value)), /Invalid patch glow/);
  }
});

test('a town takes the glow of its realm or of the one under review, never without the moods', () => {
  const attach = (lighting, loreRealm, hasRegionalIdentity = true) => {
    const site = { plan: { buildings: [], profile: { hasRegionalIdentity, identity: { loreRealm } } } };
    new InteriorCellStreamer(load('qa/interior-cells'), undefined, lighting).attach(site);
    return site.interiorGlow?.colour.value.toArray() ?? null;
  };
  const lighting = { bounce, moods, patchGlow: settings };
  assert.deepEqual(attach(lighting, 'contia'), settings.realms.contia);
  assert.equal(attach(lighting, 'stonehold'), null);
  assert.equal(attach(lighting, 'contia', false), null);
  assert.deepEqual(attach({ ...lighting, realm: 'elenoria' }, 'stonehold'), settings.realms.elenoria);
  assert.equal(attach(null, 'contia'), null);
});

test('it compiles for both backends, and other towns keep the shader they had', () => {
  const tavern = { kind: 'tavern', x: 0, z: 0, yaw: 0.4, pad: 0, variant: 0, door: buildingDoor('granite-slate', 'tavern', 0) };
  const { groups } = drainJob(interiorCellJob([tavern], null, 64));
  const shaders = (glow, forceWebGL) => createInteriorMeshes(groups, null, new Map(), { glow })
    .map(mesh => [mesh.userData.interiorKey, buildShader(mesh, shaderTestRenderer({ forceWebGL })).vertexShader]);
  for (const forceWebGL of [false, true]) {
    const plain = shaders(null, forceWebGL), contia = shaders(townGlow(settings, 'contia'), forceWebGL), elenoria = shaders(townGlow(settings, 'elenoria'), forceWebGL);
    plain.forEach(([key, code], i) => {
      const changed = !['flame', 'sparks', 'sky'].includes(key);
      assert.equal(contia[i][1] !== code, changed, key);
      // Two enchanted realms differ in a uniform only, so they share their pipelines.
      assert.equal(contia[i][1], elenoria[i][1], key);
    });
  }
});
