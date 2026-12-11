import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_CUSTOMERS_V2,
  LEDGER_SCHEMA_VERSION,
  LEDGER_V3_KEY,
  LEGACY_V2_KEY,
  SOFT_DELETE_RETENTION_MS,
  deriveCustomerBalance,
  migrateV2ToV3,
  purgeExpiredSoftDeletes,
  recomputeTransactions
} from '../src/migration.js';
import { KiranaKhataStore, UNDO_TIMEOUT_MS } from '../src/store.js';

class MemoryStorage {
  constructor(initial = {}) {
    this.map = new Map(Object.entries(initial));
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    this.map.set(key, String(value));
  }
}

test('v2 backup migrates cleanly to v3 with identical balances and untouched v2 backup', () => {
  const realV2 = structuredClone(DEFAULT_CUSTOMERS_V2);
  const rawV2Json = JSON.stringify(realV2);
  const storage = new MemoryStorage({ [LEGACY_V2_KEY]: rawV2Json });

  const store = new KiranaKhataStore(storage);
  const v3Raw = JSON.parse(storage.getItem(LEDGER_V3_KEY));

  assert.equal(v3Raw.schemaVersion, LEDGER_SCHEMA_VERSION);
  assert.equal(storage.getItem(LEGACY_V2_KEY), rawV2Json, 'v2 backup must remain intact');
  assert.equal(store.customers.length, realV2.length);

  for (const oldCust of realV2) {
    const migrated = store.getCustomerById(oldCust.id);
    assert.ok(migrated, `Missing migrated customer ${oldCust.id}`);
    assert.equal(deriveCustomerBalance(migrated), oldCust.amount);
    assert.equal(migrated.amount, oldCust.amount);
    assert.equal(migrated.status, oldCust.status);
    if (oldCust.amount > 0) {
      assert.equal(migrated.transactions.length, 1);
      assert.equal(migrated.transactions[0].note, 'Opening balance');
      assert.equal(migrated.transactions[0].balanceAfter, oldCust.amount);
    } else {
      assert.equal(migrated.transactions.length, 0);
    }
  }
});

test('append-only transactions derive balance accurately and drop Sunita from 340 to 140 on 200 jama', () => {
  const storage = new MemoryStorage({
    [LEGACY_V2_KEY]: JSON.stringify(DEFAULT_CUSTOMERS_V2)
  });
  const store = new KiranaKhataStore(storage);

  const res = store.addTransaction('cust-1', {
    type: 'jama',
    amount: 200,
    note: 'Sunita ne 200 diye'
  });

  assert.equal(res.ok, true);
  assert.equal(res.balance, 140);
  assert.equal(store.getCustomerById('cust-1').transactions.length, 2);
  assert.equal(store.getCustomerById('cust-1').transactions[1].balanceAfter, 140);
});

test('editing oldest transaction recomputes balanceAfter across every later entry and preserves original audit', () => {
  let clock = 1700000000000;
  const storage = new MemoryStorage({
    [LEGACY_V2_KEY]: JSON.stringify([
      { id: 'c1', name: 'Test User', phone: '9999999999', area: 'Tilakwadi', lang: 'hi-IN', amount: 500, status: 'soon' }
    ])
  });
  const store = new KiranaKhataStore(storage, { nowFn: () => (clock += 1000) });

  // Timeline: tx0 (+500 = 500) -> tx1 (+200 = 700) -> tx2 (-150 = 550)
  const r1 = store.addTransaction('c1', { type: 'udhaar', amount: 200, note: 'Rice' });
  const r2 = store.addTransaction('c1', { type: 'jama', amount: 150, note: 'Cash' });
  assert.equal(r1.balance, 700);
  assert.equal(r2.balance, 550);

  const cust = store.getCustomerById('c1');
  const oldestTxId = cust.transactions[0].id;

  // Edit oldest entry from 500 -> 400
  const editRes = store.editTransaction('c1', oldestTxId, { amount: 400, note: 'Corrected opening' });
  assert.equal(editRes.ok, true);

  const txs = store.getCustomerById('c1').transactions;
  assert.equal(txs[0].amount, 400);
  assert.equal(txs[0].balanceAfter, 400);
  assert.equal(txs[0].edited, true);
  assert.deepEqual(txs[0].original, { type: 'udhaar', amount: 500, note: 'Opening balance' });

  // Every later entry balanceAfter must be recomputed
  assert.equal(txs[1].balanceAfter, 600);
  assert.equal(txs[2].balanceAfter, 450);
  assert.equal(store.getCustomerById('c1').amount, 450);
});

test('blocks edit/jama causing negative balance unless allowAdvance is explicitly true', () => {
  let clock = 1700000000000;
  const storage = new MemoryStorage({
    [LEGACY_V2_KEY]: JSON.stringify([
      { id: 'c1', name: 'Kiran', phone: '', area: 'Vadgaon', lang: 'kn-IN', amount: 300, status: 'soon' }
    ])
  });
  const store = new KiranaKhataStore(storage, { nowFn: () => (clock += 1000) });
  store.addTransaction('c1', { type: 'jama', amount: 250, note: 'Paid 250' }); // bal = 50

  const oldestTxId = store.getCustomerById('c1').transactions[0].id;

  // Lowering opening udhaar 300 -> 100 causes second step (100 - 250 = -150)
  const blocked = store.editTransaction('c1', oldestTxId, { amount: 100 });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'NEGATIVE_BALANCE');
  assert.equal(blocked.advanceAmount, 150);
  assert.equal(store.getCustomerById('c1').amount, 50, 'Blocked edit must not mutate ledger');

  // Allowed when user explicitly confirms Advance
  const allowed = store.editTransaction('c1', oldestTxId, { amount: 100, allowAdvance: true });
  assert.equal(allowed.ok, true);
  assert.equal(allowed.balance, -150);
});

test('10-second Undo restores addTransaction, editTransaction, and addCustomer', () => {
  assert.equal(UNDO_TIMEOUT_MS, 10000);
  const storage = new MemoryStorage({ [LEGACY_V2_KEY]: JSON.stringify(DEFAULT_CUSTOMERS_V2) });
  const store = new KiranaKhataStore(storage);

  // Undo addTransaction
  store.addTransaction('cust-1', { type: 'udhaar', amount: 100, note: 'Sugar' });
  assert.equal(store.getCustomerById('cust-1').amount, 440);
  store.undoLastAction();
  assert.equal(store.getCustomerById('cust-1').amount, 340);
  assert.equal(store.getCustomerById('cust-1').transactions.length, 1);

  // Undo editTransaction
  const txId = store.getCustomerById('cust-1').transactions[0].id;
  store.editTransaction('cust-1', txId, { amount: 500 });
  assert.equal(store.getCustomerById('cust-1').amount, 500);
  store.undoLastAction();
  assert.equal(store.getCustomerById('cust-1').amount, 340);
  assert.equal(store.getCustomerById('cust-1').transactions[0].edited, false);

  // Undo addCustomer
  const initialCount = store.customers.length;
  store.addCustomer({ name: 'Kiran', area: 'Vadgaon', initialAmount: 200 });
  assert.equal(store.customers.length, initialCount + 1);
  store.undoLastAction();
  assert.equal(store.customers.length, initialCount);
});

test('dynamic customer creation supports missing phone, updates phone, and reads last 5 entries', () => {
  let clock = 1700000000000;
  const storage = new MemoryStorage({ [LEGACY_V2_KEY]: JSON.stringify([]) });
  const store = new KiranaKhataStore(storage, { nowFn: () => (clock += 1000) });

  const created = store.addCustomer({ name: 'Kiran', area: 'Vadgaon', phone: '', initialAmount: 200 });
  assert.equal(created.ok, true);
  assert.equal(created.customer.phone, '');
  assert.equal(created.customer.amount, 200);

  store.updateCustomerPhone(created.customer.id, '+91 9876543210');
  assert.equal(store.getCustomerById(created.customer.id).phone, '9876543210');

  for (let i = 1; i <= 6; i++) {
    store.addTransaction(created.customer.id, { type: 'udhaar', amount: i * 10, note: `Item ${i}` });
  }
  const lastFive = store.getLastTransactions(created.customer.id, 5);
  assert.equal(lastFive.length, 5);
  assert.equal(lastFive[0].note, 'Item 6');
  assert.equal(lastFive[4].note, 'Item 2');
});

test('soft delete stays recoverable for 30 days and recomputes balances on restore, purging >30d entries', () => {
  let clock = 1700000000000;
  const storage = new MemoryStorage({
    [LEGACY_V2_KEY]: JSON.stringify([
      { id: 'c1', name: 'Asha', phone: '9888888888', area: 'Angol', lang: 'kn-IN', amount: 300, status: 'soon' }
    ])
  });
  const store = new KiranaKhataStore(storage, { nowFn: () => clock });

  clock += 1000;
  const add2 = store.addTransaction('c1', { type: 'udhaar', amount: 150, note: 'Dal' }); // bal = 450
  const tx1Id = store.getCustomerById('c1').transactions[0].id;

  clock += 1000;
  const delRes = store.softDeleteTransaction('c1', tx1Id);
  assert.equal(delRes.ok, true);
  assert.equal(store.getCustomerById('c1').amount, 150);
  assert.equal(store.getRecoverableTrash().length, 1);

  // Within 29 days: still recoverable and restores chronological balance
  clock += 29 * 24 * 60 * 60 * 1000;
  assert.equal(store.getRecoverableTrash().length, 1);
  const restRes = store.restoreTransaction('c1', tx1Id);
  assert.equal(restRes.ok, true);
  assert.equal(restRes.balance, 450);
  assert.equal(store.getCustomerById('c1').transactions[1].id, add2.transaction.id);
  assert.equal(store.getCustomerById('c1').transactions[1].balanceAfter, 450);

  // Entry deleted > 30 days ago gets purged
  const oldDeletedLedger = migrateV2ToV3([], clock);
  oldDeletedLedger.customers.push({
    id: 'expired-c',
    name: 'Old',
    deletedAt: clock - SOFT_DELETE_RETENTION_MS - 1000,
    transactions: []
  });
  const purged = purgeExpiredSoftDeletes(oldDeletedLedger, clock);
  assert.equal(purged.customers.length, 0);
});

test('recomputeTransactions handles empty timelines safely', () => {
  const res = recomputeTransactions([]);
  assert.equal(res.ok, true);
  assert.equal(res.balance, 0);
});
