import { readFile, readdir } from 'node:fs/promises';
import { resolve, join, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { NodeIO } from '@gltf-transform/core';
import validator from 'gltf-validator';

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

export async function validateCandidateDirectory(directory, config) {
  directory = resolve(directory);
  const root = resolve('tmp/ez-tree-candidates');
  if (directory !== join(root, basename(directory)) || !/^[a-f0-9]{64}$/.test(basename(directory))) {
    throw new Error('Expected tmp/ez-tree-candidates/<manifest hash>.');
  }
  const manifestBytes = await readFile(join(directory, 'manifest.json'));
  if (sha256(manifestBytes) !== basename(directory)) throw new Error('Manifest hash mismatch.');
  const manifest = JSON.parse(manifestBytes);
  if (manifest.version !== 1 || manifest.upstream !== config.upstream || manifest.configHash !== sha256(JSON.stringify(config))) {
    throw new Error('Candidate manifest does not match configuration.');
  }
  const expected = new Map(config.recipes.flatMap(r => r.seeds.map(seed => [`${r.id}-${seed}`, { recipe: r, seed }])));
  if (!Array.isArray(manifest.records) || manifest.records.length !== expected.size) throw new Error('Unexpected prototype count.');
  const seen = new Set();
  const io = new NodeIO();
  const results = [];
  for (const record of manifest.records) {
    const entry = expected.get(record.id);
    if (!entry || seen.has(record.id) || record.seed !== entry.seed || record.species !== entry.recipe.species ||
        record.height !== entry.recipe.height || record.outputs?.length !== config.lods.length) throw new Error('Invalid prototype record.');
    const expectedBark = sha256(await readFile(entry.recipe.bark));
    const expectedLeaf = entry.recipe.leafTexture
      ? config.upstreamTextures[entry.recipe.leafTexture].sha256
      : sha256(await readFile(entry.recipe.leaf));
    if (record.textureHashes?.bark !== expectedBark || record.textureHashes?.leaf !== expectedLeaf) {
      throw new Error('Candidate source texture changed: ' + record.id);
    }
    seen.add(record.id);
    let previous = Infinity;
    for (const [i, output] of record.outputs.entries()) {
      const lod = config.lods[i];
      if (output.id !== lod.id || output.file !== `${record.id}/${lod.id}.glb`) throw new Error('Unexpected output path.');
      const bytes = await readFile(join(directory, output.file));
      if (bytes.length !== output.bytes || sha256(bytes) !== output.sha256) throw new Error(`Corrupt output: ${output.file}`);
      const report = await validator.validateBytes(new Uint8Array(bytes), { uri: output.file, maxIssues: 100 });
      if (report.issues.numErrors) throw new Error(`${output.file}: ${JSON.stringify(report.issues.messages)}`);
      const doc = await io.readBinary(bytes);
      const shrub = entry.recipe.species === 'shrub';
      const nodes = doc.getRoot().getDefaultScene()?.listChildren() ?? [];
      const parts = nodes[0]?.listChildren() ?? [];
      if (nodes.length !== 1 || nodes[0].getName() !== entry.recipe.id || parts.length !== (shrub ? 1 : 2)) throw new Error('Missing shared prototype root.');
      const names = new Set();
      let triangles = 0, low = Infinity, high = -Infinity;
      for (const part of parts) {
        const primitives = part.getMesh()?.listPrimitives();
        if (primitives?.length !== 1) throw new Error('Expected one primitive per part.');
        const p = primitives[0];
        const material = p.getMaterial();
        names.add(material?.getName());
        if (!material?.getBaseColorTexture()?.getImage()?.length || !p.getIndices() ||
            !p.getAttribute('NORMAL') || !p.getAttribute('TEXCOORD_0')) throw new Error('Missing material or geometry attributes.');
        if (['EZ leaves', 'EZ shrub'].includes(material.getName()) && (material.getAlphaMode() !== 'MASK' || !material.getDoubleSided() || Math.abs(material.getAlphaCutoff() - (entry.recipe.alphaCutoff ?? 0.5)) > 1e-5)) {
          throw new Error('Invalid leaf material.');
        }
        const position = p.getAttribute('POSITION').getArray();
        for (let j = 1; j < position.length; j += 3) {
          high = Math.max(high, position[j]);
          if (shrub || material.getName() === 'EZ bark') low = Math.min(low, position[j]);
        }
        triangles += p.getIndices().getCount() / 3;
      }
      const materialContract = shrub ? names.size === 1 && names.has('EZ shrub') : names.has('EZ bark') && names.has('EZ leaves');
      if (!materialContract || triangles !== output.triangles ||
          triangles > lod.maxTriangles || triangles >= previous || ((!shrub || i === 0) && Math.abs(low) > 0.02) ||
          (i === 0 && Math.abs(high - record.height) > 0.02)) throw new Error(`Geometry contract failed: ${output.file}`);
      previous = triangles;
      results.push({file: output.file, triangles, warnings: report.issues.numWarnings});
    }
    const actual = (await readdir(join(directory, record.id))).sort();
    if (JSON.stringify(actual) !== JSON.stringify(config.lods.map(l => l.id + '.glb').sort())) throw new Error('Unexpected candidate files.');
  }
  return { manifest, results };
}
