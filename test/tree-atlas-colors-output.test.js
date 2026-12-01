import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { formatTreeAtlasColors, publishTreeAtlasColors } from '../scripts/lib/tree-atlas-colors-output.mjs';

test('atlas color output preserves all committed table values and exact generated format',async()=>{
  const {TREE_ATLAS_COLORS,BARK_PROFILE_COLORS}=await import('../src/editor/stylized/lod/treeAtlasColors.js');
  const committed=(await readFile(new URL('../src/editor/stylized/lod/treeAtlasColors.js',import.meta.url),'utf8')).replaceAll('\r\n','\n');
  assert.equal(formatTreeAtlasColors(TREE_ATLAS_COLORS,BARK_PROFILE_COLORS),committed);
});

test('check mode rejects stale data without rewriting and accepts Windows line endings',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'tree-atlas-colors-'));
  const file=path.join(dir,'colors.js');
  const colors={'/assets/tree.glb':{'leaf':[[0.1,0.2,0.3]]}};
  try{
    await publishTreeAtlasColors(file,colors,{});
    const expected=await readFile(file,'utf8');
    await publishTreeAtlasColors(file,colors,{},{check:true});
    await writeFile(file,expected.replaceAll('\n','\r\n'));
    await publishTreeAtlasColors(file,colors,{},{check:true});
    await writeFile(file,'stale');
    await assert.rejects(publishTreeAtlasColors(file,colors,{},{check:true}),/stale/);
    assert.equal(await readFile(file,'utf8'),'stale');
  }finally{await rm(dir,{recursive:true,force:true});}
});
