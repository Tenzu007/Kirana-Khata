import test from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_CUSTOMERS_V2, LEDGER_V3_KEY, LEGACY_V2_KEY, GREETING_V1_KEY, deriveCustomerBalance } from '../src/migration.js';
import { KiranaKhataStore } from '../src/store.js';
import { buildUpiPayLink, generateQrMatrix, generateQrSvg, isValidUpiId, parseUpiUri } from '../src/qr.js';
import {
  BACKUP_WEEK_MS,
  buildBackupJson,
  buildBackupShareText,
  checkSoftCreditAlert,
  computeAajKaHisab,
  shouldPromptWeeklyBackup,
  validateBackupJson
} from '../src/hisab.js';
import { PerLangGreetingStore } from '../src/media-db.js';

class MemoryStorage {
  constructor(initial = {}) {
    this.map = new Map(Object.entries(initial));
  }
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    this.map.set(k, String(v));
  }
  removeItem(k) {
    this.map.delete(k);
  }
}

test('UPI validation, QR scan uri parser, and ISO 18004 QR matrix/SVG generation', () => {
  assert.equal(isValidUpiId('rameshkirana@okaxis'), true);
  assert.equal(isValidUpiId('9845012345@ybl'), true);
  assert.equal(isValidUpiId('invalid-upi'), false);
  assert.equal(isValidUpiId('bad id@upi'), false);

  const decoded = parseUpiUri('upi://pay?pa=ramesh.shop@okicici&pn=Ramesh%20Kirana&cu=INR');
  assert.deepEqual(decoded, { pa: 'ramesh.shop@okicici', pn: 'Ramesh Kirana' });

  const link = buildUpiPayLink({ pa: 'ramesh.shop@okicici', pn: 'Ramesh Kirana', am: 140 });
  assert.ok(link.startsWith('upi://pay?'));
  assert.ok(link.includes('pa=ramesh.shop@okicici'));
  assert.ok(link.includes('am=140'));
  assert.ok(link.includes('cu=INR'));

  const qr = generateQrMatrix(link);
  const n = qr.size;
  assert.ok(qr.version >= 4 && qr.version <= 8);

  // Verify 3 finder patterns + timing patterns + dark module + valid BCH(15,5) format bits on Strip A & B
  assert.equal(qr.matrix[0][0], 1);
  assert.equal(qr.matrix[3][3], 1);
  assert.equal(qr.matrix[1][1], 0);
  assert.equal(qr.matrix[0][n - 1], 1);
  assert.equal(qr.matrix[n - 1][0], 1);
  assert.equal(qr.matrix[n - 8][8], 1); // ISO mandatory dark module
  assert.equal(qr.matrix[6][8], 1);
  assert.equal(qr.matrix[6][9], 0); // Alternating timing row
  assert.equal(qr.matrix[8][6], 1); // Timing col untouched by Strip A format bits
  assert.equal(qr.matrix[9][6], 0);

  // Verify Strip A and Strip B format bits match identically (no corruption)
  for (let i = 0; i < 15; i++) {
    const bitA = i < 6 ? qr.matrix[i][8] : i < 8 ? qr.matrix[i + 1][8] : i === 8 ? qr.matrix[8][7] : qr.matrix[8][14 - i];
    const bitB = i < 8 ? qr.matrix[8][n - 1 - i] : qr.matrix[n - 15 + i][8];
    assert.equal(bitA, bitB, `Format bit ${i} mismatch between Strip A and Strip B`);
  }

  const svg = generateQrSvg(link);
  assert.ok(svg.startsWith('<svg ') && svg.includes('viewBox="0 0 ') && svg.includes('<path '));
});

test('never ships fake/demo UPI ID in normal mode unless Demo Mode is enabled', () => {
  const storage = new MemoryStorage({ [LEGACY_V2_KEY]: JSON.stringify(DEFAULT_CUSTOMERS_V2) });
  const store = new KiranaKhataStore(storage);

  assert.equal(store.settings.upiId, '');
  assert.equal(store.settings.demoMode, false);
  assert.equal(store.getEffectiveUpiId(), '');

  store.updateSettings({ demoMode: true });
  assert.equal(store.getEffectiveUpiId(), 'rameshkirana.demo@upi');

  store.updateSettings({ upiId: 'ramesh@sbi', demoMode: false });
  assert.equal(store.getEffectiveUpiId(), 'ramesh@sbi');
});

test('Aaj ka hisab aggregates today udhaar/jama/new customers and top 3 overdue accurately', () => {
  let clock = 1765500000000;
  const storage = new MemoryStorage({ [LEGACY_V2_KEY]: JSON.stringify(DEFAULT_CUSTOMERS_V2) });
  const store = new KiranaKhataStore(storage, { nowFn: () => clock });

  // Right after migration: today's new sales are 0, top 3 overdue reflects existing late accounts
  const initialHisab = computeAajKaHisab(store.customers, { now: clock });
  assert.equal(initialHisab.todayUdhaarTotal, 0);
  assert.equal(initialHisab.todayJamaTotal, 0);
  assert.equal(initialHisab.topOverdue.length, 3);
  assert.equal(initialHisab.topOverdue[0].id, 'cust-5'); // Basavaraj 2100 late

  // Add today transactions & new customer
  clock += 5000;
  store.addTransaction('cust-1', { type: 'jama', amount: 200, note: 'Paid today' });
  store.addTransaction('cust-3', { type: 'udhaar', amount: 300, note: 'Groceries' });
  store.addCustomer({ name: 'Kiran', area: 'Vadgaon', initialAmount: 250 });

  const updatedHisab = computeAajKaHisab(store.customers, { now: clock });
  assert.equal(updatedHisab.todayJamaTotal, 200);
  assert.equal(updatedHisab.todayUdhaarTotal, 550); // 300 + 250 new customer opening
  assert.equal(updatedHisab.newCustomersToday, 1);
});

test('soft credit-limit alerts warn without blocking transactions', () => {
  const storage = new MemoryStorage({ [LEGACY_V2_KEY]: JSON.stringify(DEFAULT_CUSTOMERS_V2) });
  const store = new KiranaKhataStore(storage);

  // Basavaraj has ₹2,100 late -> exceeds default ₹2,000 limit
  const basavaraj = store.getCustomerById('cust-5');
  const alert = checkSoftCreditAlert(basavaraj, { upcomingUdhaar: 150, softCreditLimit: 2000 });
  assert.equal(alert.exceededNow, true);
  assert.equal(alert.projectedBalance, 2250);

  // Must NOT block adding transaction
  const res = store.addTransaction('cust-5', { type: 'udhaar', amount: 150, note: 'Extra' });
  assert.equal(res.ok, true);
  assert.equal(res.balance, 2250);
});

test('lossless backup export -> clear -> validation -> import round trip and weekly reminder', () => {
  let clock = 1765500000000;
  const storage = new MemoryStorage({ [LEGACY_V2_KEY]: JSON.stringify(DEFAULT_CUSTOMERS_V2) });
  const store = new KiranaKhataStore(storage, { nowFn: () => clock });

  store.updateSettings({ upiId: 'ramesh@ybl', softCreditLimit: 3000 });
  store.addCustomerAlias('cust-9', 'Auto wale Anna');
  store.addTransaction('cust-1', { type: 'jama', amount: 200, note: 'Partial pay' });
  store.addCustomer({ name: 'Geeta', area: 'Tilakwadi', initialAmount: 420 });

  const snapshotBefore = JSON.stringify(store.customers);
  const exportedJson = buildBackupJson(store.ledger, clock);
  store.markBackupExported();
  assert.equal(shouldPromptWeeklyBackup(store.ledger, clock + 2 * 24 * 60 * 60 * 1000), false);
  assert.equal(shouldPromptWeeklyBackup(store.ledger, clock + BACKUP_WEEK_MS + 1000), true);

  const shareTxt = buildBackupShareText(store.ledger, clock);
  assert.ok(shareTxt.includes('Kirana Khata Backup'));

  // Clear entire khata
  store.clearAllSoft();
  assert.equal(store.customers.length, 0);

  // Corrupt JSON fails validation cleanly
  const badCheck = validateBackupJson('{bad json');
  assert.equal(badCheck.ok, false);

  // Valid JSON produces accurate preview & lossless restore
  const validCheck = validateBackupJson(exportedJson);
  assert.equal(validCheck.ok, true);
  assert.equal(validCheck.preview.activeCustomers, 11);

  store.replaceFromBackup(validCheck.ledger);
  assert.equal(store.customers.length, 11);
  assert.equal(store.getCustomerById('cust-1').amount, 140);
  assert.deepEqual(store.getCustomerById('cust-9').aliases, ['Auto wale Anna']);
  assert.equal(store.settings.upiId, 'ramesh@ybl');
  assert.equal(store.settings.softCreditLimit, 3000);
  assert.equal(JSON.stringify(store.customers), snapshotBefore);
});

test('per-language greeting store saves distinct clips and preserves v1 fallback', async () => {
  const storage = new MemoryStorage({ [GREETING_V1_KEY]: 'data:audio/webm;base64,LEGACYV1' });
  const greetingStore = new PerLangGreetingStore({ idb: null, localStorageRef: storage });

  // Before saving kn-IN clip, falls back to legacy v1 clip
  const fb = await greetingStore.getGreetingClip('kn-IN');
  assert.equal(fb.dataUrl, 'data:audio/webm;base64,LEGACYV1');
  assert.equal(fb.source, 'legacy-fallback');

  // Save separate clips for hi-IN and ta-IN
  await greetingStore.saveGreetingClip('hi-IN', 'data:audio/webm;base64,HINDICLIP');
  await greetingStore.saveGreetingClip('ta-IN', 'data:audio/webm;base64,TAMILCLIP');

  const hiRes = await greetingStore.getGreetingClip('hi-IN');
  const taRes = await greetingStore.getGreetingClip('ta-IN');
  const mrRes = await greetingStore.getGreetingClip('mr-IN');

  assert.equal(hiRes.dataUrl, 'data:audio/webm;base64,HINDICLIP');
  assert.equal(hiRes.source, 'per-lang');
  assert.equal(taRes.dataUrl, 'data:audio/webm;base64,TAMILCLIP');
  assert.equal(mrRes.source, 'legacy-fallback');
});
