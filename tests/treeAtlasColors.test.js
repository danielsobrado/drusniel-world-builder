import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { load } from 'js-yaml';
import { treeAtlasColor } from '../src/editor/stylized/lod/treeAtlasColors.js';

const config = load(readFileSync(new URL('../editor.config.yaml', import.meta.url), 'utf8')).stylizedSurface;

test('every textured tree crown has a measured atlas colour for its proxy', () => {
  const crowns = [
    { scene: config.assets.scene, leafMaterial: config.assets.leafMaterial },
    ...config.assets.treeVariants,
  ];
  // The alpine conifers are vertex-painted: no leaf atlas, their proxy averages COLOR_0.
  const vertexPainted = new Set(['/assets/trees/alpine/tree10.glb', '/assets/trees/alpine/tree11.glb']);
  for (const { scene, leafMaterial } of crowns) {
    if (vertexPainted.has(scene)) continue;
    const color = treeAtlasColor(scene, leafMaterial);
    assert.ok(color, `${scene} ${leafMaterial}: run node scripts/generate-tree-atlas-colors.mjs`);
    assert.equal(color.length, 4);
    assert.ok(color.flat().every((value) => value >= 0 && value <= 1));
  }
});
