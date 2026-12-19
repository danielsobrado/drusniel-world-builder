import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from 'js-yaml';
import { readFileSync } from 'node:fs';
import { convert } from '../../scripts/lib/close-foliage/convert.mjs';
import { pack, verifyPack } from '../../scripts/lib/close-foliage/packing.mjs';

test('curved cards keep UV corners and deterministic integrity-checked geometry', () => {
  const cfg = load(readFileSync('config/close-foliage.yaml', 'utf8'));
  const source = { tier: 'tree', key: 'oak', hash: 'fixture', mapped: true, lobes: [], fit: [], index: [0,1,2,2,3,0],
    attributes: { position: { size: 3, values: [0,0,0, 1,0,0, 1,1,0, 0,1,0] },
      normal: { size: 3, values: Array(4).fill([0,0,1]).flat() }, uv: { size: 2, values: [0,0,1,0,1,1,0,1] } } };
  const run = () => pack(convert(source, cfg, 0, 10), source, 0);
  const { bytes, record } = run();
  assert.equal(record.triangles, 12);
  assert.deepEqual(run().bytes, bytes);
  const g = verifyPack(bytes, record);
  assert.equal(g.attributes.uv.getX(11), 1);
  assert.equal(g.attributes.uv.getY(11), 1);
  g.dispose();
  bytes[0] ^= 1;
  assert.throws(() => verifyPack(bytes, record));
});
