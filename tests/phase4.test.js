import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { LEGACY_V2_KEY } from '../src/migration.js';
import { KiranaKhataStore } from '../src/store.js';
import { OfflineVoiceQueue } from '../src/offline-queue.js';
import { parseSpokenAmount } from '../src/number-parser.js';
import { matchCustomerFuzzy } from '../src/fuzzy-matcher.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');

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
}

test('offline voice queue enqueues memos offline, lists pending, marks processed, and deletes', async () => {
  let clock = 1765500000000;
  const queue = new OfflineVoiceQueue({ idb: null, nowFn: () => (clock += 500) });

  const r1 = await queue.enqueueMemo({ lang: 'hi-IN', audioDataUrl: 'data:audio/webm;base64,AAA', durationMs: 2200 });
  const r2 = await queue.enqueueMemo({ lang: 'kn-IN', audioDataUrl: 'data:audio/webm;base64,BBB', durationMs: 1800 });
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);

  let pending = await queue.listPending();
  assert.equal(pending.length, 2);
  assert.equal(pending[0].id, r2.item.id); // newest first

  await queue.markProcessed(r1.item.id, 'Sunita ne 200 diye');
  pending = await queue.listPending();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].id, r2.item.id);

  await queue.deleteMemo(r2.item.id);
  pending = await queue.listPending();
  assert.equal(pending.length, 0);
});

test('service worker precache shell includes every local module and index.html no longer unregisters SW', () => {
  const html = fs.readFileSync(path.join(APP_ROOT, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(APP_ROOT, 'service-worker.js'), 'utf8');

  assert.equal(html.includes('reg.unregister()'), false, 'index.html must NOT unregister SW on boot');
  assert.equal(html.includes('caches.delete'), false, 'index.html must NOT wipe caches on boot');
  assert.match(sw, /kirana-khata-shell-v\d+/);
  assert.ok(sw.includes('SKIP_WAITING'));

  // Extract APP_SHELL_ASSETS and confirm every file exists on disk
  const match = sw.match(/const APP_SHELL_ASSETS = \[([\s\S]*?)\];/);
  assert.ok(match, 'APP_SHELL_ASSETS array must exist');
  const assets = [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(assets.includes('./src/offline-queue.js'));
  assert.ok(assets.includes('./src/qr.js'));

  for (const rel of assets) {
    if (rel === './') continue;
    const diskPath = path.join(APP_ROOT, rel.replace(/^\.\//, ''));
    assert.equal(fs.existsSync(diskPath), true, `Precache asset missing on disk: ${rel}`);
  }
});

test('500-customer load + voice parse/fuzzy lookup completes cleanly under performance budget', () => {
  const sample = [];
  for (let i = 1; i <= 500; i++) {
    sample.push({
      id: `cust-${i}`,
      name: i === 250 ? 'Murugan Selvam' : `Customer${i} Patil`,
      phone: `98450${String(10000 + i).slice(-5)}`,
      area: i % 2 === 0 ? 'Vadgaon' : 'Tilakwadi',
      lang: 'hi-IN',
      amount: (i % 5) * 150,
      status: i % 3 === 0 ? 'late' : i % 3 === 1 ? 'soon' : 'paid'
    });
  }

  const t0 = performance.now();
  const storage = new MemoryStorage({ [LEGACY_V2_KEY]: JSON.stringify(sample) });
  const store = new KiranaKhataStore(storage);
  const tMigration = performance.now() - t0;

  const tVoice0 = performance.now();
  const amt = parseSpokenAmount('Murugan ek hazaar paanch sau pachees udhaar');
  const matched = matchCustomerFuzzy('Murugan ek hazaar paanch sau pachees udhaar', store.customers);
  const tVoice = performance.now() - tVoice0;

  assert.equal(store.customers.length, 500);
  assert.equal(amt, 1525);
  assert.equal(matched.customer.id, 'cust-250');
  assert.ok(tMigration < 500, `500-customer load took ${tMigration.toFixed(1)}ms (> 500ms)`);
  assert.ok(tVoice < 1000, `500-customer voice match took ${tVoice.toFixed(1)}ms (> 1000ms)`);
});
