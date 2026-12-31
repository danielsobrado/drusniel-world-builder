import test from 'node:test';
import assert from 'node:assert/strict';
import { InventoryStore } from '../src/editor/inventory/InventoryStore.js';
import { ItemCatalog } from '../src/editor/inventory/ItemCatalog.js';
import { bedWing } from '../src/editor/world/settlements/view/interior/RoomWing.js';
import { bakeVisibility, MAX_BOXES } from '../src/editor/world/settlements/view/interior/RoomVisibilityBake.js';

const bag = index => ({ kind: 'bag', index });
const hand = { kind: 'weapon', set: 1, slot: 'offHand' };
function start(capacity) {
  const store = new InventoryStore(new ItemCatalog(new Map([
    ['light', { stackLimit: 20, equipmentSlots: ['offHand'], hands: 1 }],
    ['shield', { stackLimit: 1, equipmentSlots: ['offHand'], hands: 1 }],
    ['sword', { stackLimit: 1, equipmentSlots: ['mainHand'], hands: 2 }],
  ])));
  store.applyStartingLoadout({ capacity, items: [{ itemKey: 'light', quantity: 5 }] });
  return store;
}

test('a full bag can equip and recover a single torch, including after save and set changes', () => {
  const store = start(1);
  assert.ok(store.equipItem(bag(0)).ok);
  assert.equal(store.getState().bagSlots[0].quantity, 4);
  assert.equal(store.getState().equipment.weaponSets.set1.offHand.quantity, 1);
  store.switchWeaponSet(2);
  store.replaceDocument(store.toDocument());
  assert.equal(store.getState().equipment.weaponSets.set2.offHand, null);
  assert.ok(store.unequipItem(hand).ok);
  assert.equal(store.getState().bagSlots[0].quantity, 5);
});

test('shield displacement and two-handed conflicts cannot lose or duplicate items', () => {
  const store = start(2);
  store.addItem('shield');
  assert.ok(store.equipItem(bag(1)).ok);
  store.addItem('sword');
  const before = store.toDocument();
  assert.equal(store.moveItem(bag(0), hand).ok, false);
  assert.deepEqual(store.toDocument(), before);
  assert.ok(store.equipItem(bag(1)).ok);
  assert.equal(store.equipItem(bag(0)).ok, false);
  assert.equal(store.getState().bagSlots[0].quantity, 5);
  assert.equal(store.getState().bagSlots[1].itemKey, 'shield');
});

test('only a clear sleeping aisle receives a divider, retained ahead of dense props', () => {
  const room = { width: 10, depth: 6, middleX: 0, back: -3, ceiling: 3 };
  const bed = { type: 'bed', x: -4.94, solid: [-4.94, -3.94, -2.8, -0.8, 0.6] };
  const footprint = p => p.solid;
  const wing = bedWing(room, [bed], footprint);
  assert.ok(wing);
  assert.equal(bedWing(room, [bed, { solid: [-3, -2, -2, -1, 1] }], footprint), null);
  const data = bakeVisibility({ pieces: Array(MAX_BOXES + 1).fill(bed), wing }, {}, 11);
  assert.deepEqual([...data.slice(0, 2)], [1, MAX_BOXES]);
  assert.equal(data[3], 0);
  assert.equal(data[6], 3);
});

test('divider faces leave their opening clear and table surfaces retain space below', () => {
  const divider = { positions: [0, 5, 0, 0, 7, 0, 0, 5, 1, 0, 5, 2, 0, 7, 2, 0, 5, 3], indices: [0, 1, 2, 3, 4, 5] };
  const pieces = [{ solid: [1, 2, 1, 2, 0.8] }];
  const data = bakeVisibility({ pieces }, { divider, transportBoxes: [[1, 2, 1, 2, 5.7, 5.8]] }, 5);
  assert.deepEqual([...data.slice(0, 2)], [2, 3]);
  assert.equal(data[7], 1);
  assert.equal(data[10], 2);
  assert.ok(data[15] > 0.65);
});
