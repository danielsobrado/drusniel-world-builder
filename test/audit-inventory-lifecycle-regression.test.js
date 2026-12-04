import test from 'node:test';
import assert from 'node:assert/strict';
import { InventoryStore } from '../src/editor/inventory/InventoryStore.js';
import { InventoryUi } from '../src/editor/inventory/InventoryUi.js';
import { InventoryController } from '../src/editor/inventory/InventoryController.js';
import { EscapeStack } from '../src/editor/ui/EscapeStack.js';

const bag = index => ({ kind: 'bag', index });
const catalog = {
  has: key => key === 'ore',
  require: () => ({ stackLimit: 20 }),
  stackLimit: () => 20,
};

function inventory() {
  const store = new InventoryStore(catalog, null, { capacity: 4 });
  assert.equal(store.addItem('ore', 5).ok, true);
  return store;
}

test('invalid split destinations never mutate or lose inventory', () => {
  const store = inventory();
  const before = store.toDocument();
  for (const destination of [bag(NaN), bag(1.5), bag(-1), bag(4), bag('1'), { kind: 'equipment' }]) {
    assert.equal(store.splitStack(bag(0), 2, destination).ok, false);
    assert.deepEqual(store.toDocument(), before);
  }
  assert.equal(store.splitStack(bag(0), 2).ok, true);
  assert.equal(store.getState().bagSlots[0].quantity, 3);
  assert.equal(store.getState().bagSlots[1].quantity, 2);
});

test('legacy drop confirmation rejects invalid quantities without mutation', () => {
  const store = inventory();
  const before = store.toDocument();
  for (const quantity of [-1, 0, 1.5, NaN, Infinity, 6]) {
    assert.equal(store.confirmDrop(bag(0), quantity).ok, false);
    assert.deepEqual(store.toDocument(), before);
  }
  assert.equal(store.confirmDrop(bag(0), 2).ok, true);
  assert.equal(store.getState().bagSlots[0].quantity, 3);
});

test('a drop confirmation is cleared on close and refreshed after a stack changes', () => {
  const store = inventory();
  const location = bag(0);
  const ui = Object.create(InventoryUi.prototype);
  Object.assign(ui, {
    store,
    controller: { emit() {} },
    previousFocus: {},
    tooltip: { hide() {} },
    contextMenu: { hide() {} },
  });
  assert.equal(ui.dropItem(location).ok, true);
  const first = ui.pendingDrop;
  assert.throws(() => { first.location.index = 1; }, TypeError);
  ui.handleClosed();
  assert.equal(store.confirmDrop(first).code, 'stale_operation');
  assert.equal(ui.dropItem(location).ok, true);
  store.addItem('ore', 1);
  assert.equal(ui.dropItem(location).ok, true);
  assert.equal(store.getState().bagSlots[0].quantity, 6);
  assert.equal(ui.dropItem(location).ok, true);
  assert.equal(store.getState().bagSlots[0], null);
});

test('tap selection can move on from an empty slot and pick up an item', () => {
  const store = inventory();
  const controller = new InventoryController({ store });
  assert.equal(controller.activateLocation(bag(1)).ok, true);
  assert.equal(controller.activateLocation(bag(0)).ok, true);
  assert.deepEqual(controller.selectedLocation, bag(0));
  assert.equal(controller.activateLocation(bag(1)).ok, true);
  assert.equal(store.getState().bagSlots[1].quantity, 5);
  controller.dispose();
});

test('currency mutations and document loading reject unsafe balances', () => {
  const store = inventory();
  assert.equal(store.setGold(Number.MAX_SAFE_INTEGER).ok, true);
  assert.equal(store.addGold(1).ok, false);
  assert.equal(store.setGold(Number.MAX_SAFE_INTEGER + 1).ok, false);
  assert.equal(store.removeGold(Number.MAX_SAFE_INTEGER + 1).ok, false);
  assert.equal(store.getState().currency.gold, Number.MAX_SAFE_INTEGER);
  const invalid = store.toDocument();
  invalid.currency.gold = Number.MAX_SAFE_INTEGER + 1;
  assert.throws(() => new InventoryStore(catalog, invalid), /currency.gold/);
});

test('Escape stack survives cached navigation and consumes repeats', () => {
  const target = new EventTarget();
  const stack = new EscapeStack({ target });
  let calls = 0;
  stack.register(1, () => { calls++; return true; });
  const dispatch = (type, props) => {
    const event = Object.assign(new Event(type, { cancelable: true }), props);
    target.dispatchEvent(event);
    return event;
  };
  dispatch('pagehide', { persisted: true });
  assert.equal(stack.disposed, false);
  dispatch('keydown', { key: 'Escape', repeat: false });
  assert.equal(dispatch('keydown', { key: 'Escape', repeat: true }).defaultPrevented, true);
  assert.equal(calls, 1);
  dispatch('pagehide', { persisted: false });
  assert.equal(stack.disposed, true);
});
