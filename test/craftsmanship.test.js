import test from 'node:test';
import assert from 'node:assert/strict';
import { craft } from '../src/editor/craft/settings.generated.js';
import { buildPrototype, families, PrototypeCache } from '../src/editor/craft/Prototype.js';
import { startCraftRoom, drawCraftPiece, craftStats, wax } from '../src/editor/craft/RoomCraft.js';
import { finishFor } from '../src/editor/craft/finish.js';
import { drape } from '../src/editor/craft/Fabric.js';
import { wornCap, plinthSkin } from '../src/editor/craft/Masonry.js';
import { deckBoard } from '../src/editor/craft/BridgeCraft.js';
import { BridgeMeshBuilder } from '../src/editor/stylized/path/bridgeMeshBuilder.js';
import { InteriorBuilder } from '../src/editor/world/settlements/view/interior/InteriorBuilder.js';
import { drawPiece } from '../src/editor/world/settlements/view/interior/RoomFurnitureMesh.js';
import { craftBuilding } from '../src/editor/world/settlements/view/interior/InteriorFinish.js';
import { addCooperage, addForgeAnvil, addValance } from '../src/editor/workshop/CraftGeometry.js';

function validateMesh({ positions:p, normals:n, indices:i, tones, uvs }, label) {
  assert.equal(p.length, n.length);
  assert.equal(p.length, tones.length*3);
  assert.equal(uvs.length, tones.length*2);
  assert.equal(i.length%3, 0);
  for (const array of [p,n,tones,uvs]) assert.ok(array.every(Number.isFinite), label);
  for (let k=0; k<p.length; k+=3) assert.ok(Math.abs(Math.hypot(n[k],n[k+1],n[k+2])-1)<1e-5, label);
  assert.ok(i.every(index => index < tones.length));
  for (let j=0; j<i.length; j+=3) {
    const a=3*i[j], b=3*i[j+1], c=3*i[j+2];
    const x=p[b]-p[a], y=p[b+1]-p[a+1], z=p[b+2]-p[a+2];
    const u=p[c]-p[a], v=p[c+1]-p[a+1], w=p[c+2]-p[a+2];
    const normal = k => n[a+k]+n[b+k]+n[c+k];
    const dot = (y*w-z*v)*normal(0)+(z*u-x*w)*normal(1)+(x*v-y*u)*normal(2);
    assert.ok(dot > 1e-12, label+' triangle '+j/3+' dot '+dot);
  }
}

test('all craft variants have finite, outward triangles within the piece budget', () => {
  for (const type of Object.keys(families)) for (let seed=0; seed<craft.limits.variants; seed++) {
    for (const near of [false,true]) {
      const piece = buildPrototype(type,{seed,near,fur:seed%2===1,links:near ? 11 : 3});
      assert.ok(piece.triangles <= craft.limits.pieceTriangles);
      for (const part of piece.parts) validateMesh(part,[type,part.color,seed,near].join('/'));
      if (!['banner','rug','chain'].includes(type)) {
        assert.ok(Math.abs(Math.min(...piece.parts.map(p => p.minY)))<1e-6,type);
      }
    }
  }
});

test('LRU reuses prototypes, evicts by bytes and never retains an oversized entry', () => {
  const size = buildPrototype('rug',{seed:0}).bytes;
  const cache = new PrototypeCache({...craft.limits,cpuBytes:size});
  const first = cache.get('rug',0);
  assert.equal(first,cache.get('rug',craft.limits.variants));
  cache.get('rug',1);
  assert.equal(cache.evictions,1);
  assert.deepEqual(cache.get('rug',0),first);
  assert.equal(cache.hits,1);
  cache.get('bed',1,true);
  assert.equal(cache.bytes,size);
  assert.equal(cache.entries.size,1);
});

const building = {kind:'smithy',x:3,z:-5,yaw:0.87,grammar:{maintenance:0.2}};
test('room tint and variant come from persistent inputs and survive worker cloning', () => {
  const sample = temperature => craftBuilding({roomIndex:{context:{
    rank:3,cultureSeed:19,sample:() => ({temperature,moisture:0.82}),
  }}},building);
  const wet = sample(10);
  assert.deepEqual(wet,structuredClone(sample(10)));
  assert.ok(wet.craftFinish.damp > sample(-18).craftFinish.damp);
  assert.ok(wet.craftFinish.soot > finishFor({...building,kind:'house'}).soot);
  assert.equal(building.craftFinish,undefined);
});

test('actual room batches keep shared geometry byte-identical across frame swaps', () => {
  const room = near => {
    const b = new InteriorBuilder();
    b.enter(building);
    startCraftRoom(b,building,near);
    for (const type of ['bed','chest','firewood','sack','cask','banner','rug','anvil','tableware','bucket','crate','bench','basket','stool','candle','chandelier']) {
      drawPiece(b,{type,x:0,z:0,y:0.8,back:true,length:1.75,width:1.2,depth:2,hue:1,facing:[1,0]},1,3);
    }
    const groups = b.arrays();
    for (const g of groups) assert.ok(g.positions.every(Number.isFinite),g.materialKey);
    return Object.fromEntries(groups.map(g => [g.materialKey,g]));
  };
  const low = room(false), high = room(true);
  assert.ok(high.wood.positions.length > low.wood.positions.length);
  for (const slot of ['cloth','plain','flame']) {
    assert.ok(low[slot]?.indices.length,slot);
    assert.deepEqual(low[slot],high[slot]);
  }
});

test('fixtures and loose pieces share the same bounded room budget', () => {
  const b = new InteriorBuilder();
  b.enter(building);
  startCraftRoom(b,building,true);
  for (let i=0; i<craft.limits.detailedPieces; i++) wax(b,i,0,1,1.18);
  assert.equal(b.craftRoom.remaining,0);
  assert.equal(drawCraftPiece(b,{type:'bed',x:2,z:5},0),false);
  assert.ok(craftStats().peakRoomTriangles <= craft.limits.detailedPieces*craft.limits.pieceTriangles);
});

test('static cloth pins keep the heading and edges attached', () => {
  const at = drape(2,1,8,true);
  assert.deepEqual(at(0,1).slice(0,2),[0,1]);
  assert.deepEqual(at(1,1).slice(0,2),[2,1]);
  assert.deepEqual(at(0.5,0).slice(0,2),[1,0]);
  assert.deepEqual(at(0.5,1),drape(2,1,8,true)(0.5,1));
});

test('treads preserve bearing height, plinths stay bounded and bridge detail falls back', () => {
  const finish = finishFor(building), color = craft.profiles.oak;
  const corner = (x,y,z) => ({x,y,z,fh:y});
  for (const [w,d] of [[1.8,0.28],[0.28,1.8]]) {
    const faces = [];
    wornCap(corner,q=>faces.push(q),[0,w,0,d,1],finish,color,true);
    assert.equal(faces.length,9);
    assert.ok(faces.slice(4).flat().every(p=>p.y===1 && p.x>=0 && p.x<=w && p.z>=0 && p.z<=d));
  }
  let quads = 0;
  plinthSkin(corner,()=>quads++,[0,100,0,20,0,10],finish,color);
  assert.ok(quads>0 && quads<=4*5*craft.limits.wallCourses*(craft.limits.wallBlocks+1));
  const board = (dry,index) => {
    const b = new BridgeMeshBuilder();
    deckBoard(b,{dry,startX:0,startZ:0,dirX:1,dirZ:0,perpX:0,perpZ:1},1,0.15,0,0.12,2,color,index);
    assert.ok(b.normals.every(Number.isFinite));
    assert.equal(b.groups[1].length,0);
    return b.groups[0].length;
  };
  assert.ok(board(false,0)>board(true,0));
  assert.equal(board(false,craft.limits.bridgeBoards),board(true,0));
});

test('workshop meshes use existing material sets and rest at the requested elevation', () => {
  let min;
  const kit = {recipe:{seed:15,detail:3},add(slot,g) {
    assert.ok(['metal','wood','recess'].includes(slot));
    assert.equal(g.index,null);
    for (const key of ['position','normal','uv']) assert.ok(g.attributes[key].array.every(Number.isFinite));
    g.computeBoundingBox();
    min = Math.min(min,g.boundingBox.min.y);
    g.dispose();
  }};
  for (const lying of [false,true]) {
    min = Infinity;
    addCooperage(kit,2,1.5,4,0.3,0.8,lying,0.37);
    assert.ok(Math.abs(min-1.5)<1e-6);
  }
  addForgeAnvil(kit,[0,0,0],0.7);
  addValance(kit,2.4,2.1,0.9);
});
