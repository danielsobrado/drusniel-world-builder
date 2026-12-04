import assert from 'node:assert/strict';
import test from 'node:test';
import { float } from 'three/tsl';
import { canopyMossGain, topDepositGroundShare } from '../src/editor/stylized/rockForestFloor.js';
import { resolveRockWeathering } from '../src/editor/stylized/rockWeathering.js';
import { evaluateShaderNode } from '../test/helpers/evaluateShaderNode.js';

const wsc = ({ canopy = 0, litter = 0, vegetationCoverage = 0, validity = 1 }) => ({
  canopy: float(canopy), litter: float(litter), vegetationCoverage: float(vegetationCoverage), validity: float(validity),
});
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('a boulder under closed canopy grows more moss; one in the open or outside the WSC window does not', () => {
  near(evaluateShaderNode(canopyMossGain(wsc({ canopy: 1 }), 0.6)), 1.6);
  near(evaluateShaderNode(canopyMossGain(wsc({ canopy: 0 }), 0.6)), 1);
  near(evaluateShaderNode(canopyMossGain(wsc({ canopy: 1, validity: 0 }), 0.6)), 1);
});

test('bare tops take blown dust in the open and fallen litter under a canopy', () => {
  const settings = { dustFromGround: 0.75, litterOnTops: 0.8 };
  // Grassed meadow: neutral dust, not green.
  near(evaluateShaderNode(topDepositGroundShare(wsc({ vegetationCoverage: 1 }), settings)), 0);
  // Bare scree: the ground's grit.
  near(evaluateShaderNode(topDepositGroundShare(wsc({}), settings)), 0.75);
  // Grassed but under a littered canopy: the floor's litter wins.
  near(evaluateShaderNode(topDepositGroundShare(wsc({ vegetationCoverage: 1, canopy: 1, litter: 1 }), settings)), 0.8);
  near(evaluateShaderNode(topDepositGroundShare(wsc({ canopy: 1, litter: 1, validity: 0 }), settings)), 0);
});

test('the forest-floor rock keys are configured within [0, 1]', () => {
  assert.equal(resolveRockWeathering({}).mossUnderCanopy, 0.6);
  assert.throws(() => resolveRockWeathering({ litterOnTops: 1.5 }), /litterOnTops/);
});

test('trunks share the canopy moss rule with their own key', async () => {
  const { resolveBarkWeathering } = await import('../src/editor/stylized/barkWeathering.js');
  assert.equal(resolveBarkWeathering({}).mossUnderCanopy, 0.5);
  assert.throws(() => resolveBarkWeathering({ trees: { weathering: { mossUnderCanopy: 2 } } }), /mossUnderCanopy/);
});
