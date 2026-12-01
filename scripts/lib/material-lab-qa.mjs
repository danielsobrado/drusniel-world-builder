import assert from 'node:assert/strict';
import path from 'node:path';

export async function captureMaterialLab(page, out) {
  await page.locator('.loading-overlay').waitFor({ state: 'hidden', timeout: 120000 });
  await page.locator('.workspace-menu summary').filter({ hasText: /^View$/ }).click();
  await page.getByRole('button', { name: 'Visual Lab', exact: true }).click();

  const lab = page.locator('.environment-graph');
  const canvas = lab.locator('canvas');
  const status = lab.getByRole('status');
  await lab.getByRole('button', { name: 'Load basalt demo' }).click();
  await status.filter({ hasText: /compiled in .*2 texture samples/ }).waitFor();
  const compilation = await status.textContent();
  assert.equal(await lab.locator('.react-flow__edge').count(), 7);
  assert.ok(await lab.getByRole('button', { name: 'Apply to world' }).isDisabled());

  const dry = await canvas.screenshot({ path: path.join(out, 'material-lab-basalt-dry.png') });
  const wetness = lab.getByRole('slider', { name: 'Wetness' });
  await wetness.press('End');
  assert.equal(await wetness.inputValue(), '1');
  const wet = await canvas.screenshot({ path: path.join(out, 'material-lab-basalt-wet.png') });
  assert.notDeepEqual(wet, dry, 'Wetness should change the fixture render.');
  await lab.getByRole('button', { name: 'Compare baseline' }).click();
  const baseline = await canvas.screenshot({ path: path.join(out, 'material-lab-baseline-wet.png') });
  assert.notDeepEqual(baseline, wet, 'The demo should differ from the baseline under the same conditions.');
  await lab.getByRole('button', { name: 'Cancel' }).click();
  return { compilation, passed: true };
}
