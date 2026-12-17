import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { Vector2, Vector3 } from 'three/webgpu';
import { float, normalLocal, uniform } from 'three/tsl';
import { buildingDoor } from '../src/editor/world/settlements/SettlementBuildingCatalog.js';
import { drainJob } from '../src/editor/world/settlements/SettlementArrayJobs.js';
import { interiorCellJob } from '../src/editor/world/settlements/view/interior/InteriorCellBake.js';
import { InteriorRenderBudget } from '../src/editor/world/settlements/view/interior/InteriorRenderBudget.js';
import { InteriorCellStreamer } from '../src/editor/world/settlements/view/interior/InteriorCellStreamer.js';
import { createInteriorMeshes } from '../src/editor/world/settlements/view/interior/InteriorMeshes.js';
import { paneAfterglow, patchGlow, sunlightReturn, townGlow, validatePatchGlow } from '../src/editor/world/settlements/view/interior/PatchGlow.js';
import { LORE_REALM_CATALOG } from '../src/worldIdentity/VisualIdentityCatalog.js';
import { buildShader, shaderTestRenderer } from './helpers/buildShader.js';
import { evaluateShaderNode } from './helpers/evaluateShaderNode.js';

const load = name => yaml.load(readFileSync('config/' + name + '.yaml', 'utf8'));
const { moods, patchGlow: settings } = load('interior-moods');
const { bounce, sunReturn, response, indoor } = load('qa/interior-bounce');
const WIDTH = 6, FLOOR = -1.45;

/** Light at a room point: metres from the middle of the floor, with the sun toward `sun`. */
function glowAt([x, y, z], n, sun, realm = 'contia', mask = 3) {
  const direction = new Vector3(...sun).normalize();
  const local = { x: float(x + WIDTH / 2), y: float(WIDTH / 2 - x), z: float(z), w: float(FLOOR + y) };
  const node = patchGlow(realm === null ? sunlightReturn(sunReturn) : townGlow(settings, realm), uniform(direction), local, float(direction.x), float(direction.z),
    uniform(new Vector2(1, 0)), uniform(new Vector2(0, 1)), float(mask));
  return evaluateShaderNode(node, { values: new Map([[normalLocal, n]]) });
}

test('the sun returns only through a visible pane and moves without a rebake', () => {
  for (const realm of [null, 'contia']) for (const sign of [-1, 1]) {
    const visible = sign === 1 ? 2 : 1;
    const at = (mask, y) => glowAt([1.55 * sign, 0, 0], [0, 1, 0], [sign, y, 0], realm, mask);
    assert.deepEqual(at(0, 1), [0, 0, 0]);
    assert.deepEqual(at(3 - visible, 1), [0, 0, 0]);
    assert.deepEqual(at(visible, -1), [0, 0, 0]);
    assert.ok(at(visible, 1)[0] > at(visible, 0.4)[0]);
  }
});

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

test('glass keeps the day, evenly at both windows and only after dark', () => {
  const at = (x, night, mask = 3) => {
    const local = { x: float(x + WIDTH / 2), y: float(WIDTH / 2 - x), z: float(0), w: float(FLOOR + 1.45) };
    const node = paneAfterglow(townGlow(settings, 'contia'), local, uniform(new Vector2(1, 0)), uniform(new Vector2(0, 1)), float(night), float(mask));
    return evaluateShaderNode(node, { values: new Map([[normalLocal, [0, 1, 0]]]) });
  };
  assert.deepEqual(at(2, 1, 0), [0, 0, 0]);
  assert.ok(at(2, 1, 2)[2] > at(2, 1, 1)[2]);
  assert.deepEqual(at(2, 0), [0, 0, 0]);
  assert.ok(Math.abs(at(2, 1)[2] - at(-2, 1)[2]) < 1e-9);
  assert.ok(at(2.5, 1)[2] > at(0, 1)[2] * 2 && at(2, 1)[2] > at(2, 0.5)[2]);
  assert.ok(at(2.65, 1)[2] < settings.afterglow.contia[2] * 2);
});

test('only the realm of mages has one', () => {
  validatePatchGlow(settings);
  const chosen = Object.keys(settings.realms);
  for (const realm of chosen) assert.ok(Object.hasOwn(LORE_REALM_CATALOG, realm), realm);
  // Elenoria is elven and Umbra'kor lies underground: neither has sunlit cottage windows.
  assert.deepEqual(chosen, ['contia']);
  for (const realm of ['lumeshire', 'elenoria', 'umbrakor', 'constructor', null]) assert.equal(townGlow(settings, realm), null);
  const broken = value => ({ ...settings, ...value });
  for (const value of [{ radius: 0 }, { wrap: 2 }, { lift: NaN }, { realms: { contia: [1, 1] } }, { realms: { contia: [1, -1, 1] } },
    { glass: -1 }, { afterglow: { contia: [1] } }, { afterglow: { stonehold: [1, 1, 1] } }]) {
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
  assert.deepEqual(attach({ ...lighting, sunReturn }, 'stonehold'), sunReturn.colour);
  assert.deepEqual(attach({ ...lighting, sunReturn }, 'contia'), settings.realms.contia);
  assert.equal(attach(lighting, 'contia', false), null);
  assert.deepEqual(attach({ ...lighting, realm: 'contia' }, 'stonehold'), settings.realms.contia);
  assert.equal(attach(null, 'contia'), null);
});

test('it compiles for both backends, and other towns keep the shader they had', () => {
  const tavern = { kind: 'tavern', x: 0, z: 0, yaw: 0.4, pad: 0, variant: 0, door: buildingDoor('granite-slate', 'tavern', 0) };
  const { groups } = drainJob(interiorCellJob([tavern], null, 64));
  const shaders = (glow, forceWebGL, response = null) => createInteriorMeshes(groups, null, new Map(), { glow, response })
    .map(mesh => {
      const { fragmentShader, vertexShader } = buildShader(mesh, shaderTestRenderer({ forceWebGL }));
      return [mesh.userData.interiorKey, fragmentShader + vertexShader];
    });
  for (const forceWebGL of [false, true]) {
    const day = { ...settings, afterglow: {} };
    const [plain, returned, byDay, byNight] = [null, sunlightReturn(sunReturn), townGlow(day, 'contia'), townGlow(settings, 'contia')].map(glow => shaders(glow, forceWebGL));
    const reflected = shaders(null, forceWebGL, response);
    const { shaft, environment } = new InteriorRenderBudget(indoor);
    const air = shaders(townGlow(settings, 'contia'), forceWebGL, { ...response, shaft, environment });
    assert.ok(air.some(([key, code], i) => key === 'cloth' && code !== byNight[i][1]));
    plain.forEach(([key, code], i) => {
      if (response.materials[key]) assert.notEqual(reflected[i][1], code, key);
      const unlit = ['flame', 'sparks', 'sky'].includes(key);
      assert.equal(returned[i][1] === code, unlit, key);
      assert.equal(byDay[i][1] === code, unlit, key);
      // Glass that keeps the day adds its own light.
      assert.equal(byNight[i][1] === byDay[i][1], unlit && key !== 'sky', key);
    });
  }
});
