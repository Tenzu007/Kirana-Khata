/**
 * Kirana Khata - Offline Voice Memo Queue (IndexedDB with In-Memory Test Adapter)
 * Captures spoken ledger memos when Chrome SpeechRecognition fails offline (`network`),
 * persists them safely on device, and lets Ramesh process & confirm them once back online.
 */

import { STORE_OFFLINE_QUEUE, openMediaDatabase } from './media-db.js';

function createMemoId() {
  return `memo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export class OfflineVoiceQueue {
  constructor({ idb = globalThis.indexedDB, nowFn = () => Date.now() } = {}) {
    this.idb = idb;
    this.nowFn = nowFn;
    this.memoryStore = new Map();
    this._dbPromise = null;
  }

  _openDb() {
    if (!this.idb) return Promise.resolve(null);
    if (!this._dbPromise) {
      this._dbPromise = openMediaDatabase(this.idb);
    }
    return this._dbPromise;
  }

  async enqueueMemo({ lang = 'hi-IN', audioDataUrl = '', mimeType = 'audio/webm', durationMs = 0, note = '' }) {
    const item = {
      id: createMemoId(),
      ts: this.nowFn(),
      lang,
      audioDataUrl,
      mimeType,
      durationMs,
      note,
      status: 'pending'
    };

    this.memoryStore.set(item.id, item);
    const db = await this._openDb();
    if (!db) return { ok: true, item, backend: 'memory' };

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_OFFLINE_QUEUE, 'readwrite');
        tx.objectStore(STORE_OFFLINE_QUEUE).put(item);
        tx.oncomplete = () => resolve({ ok: true, item, backend: 'indexeddb' });
        tx.onerror = () => resolve({ ok: false, error: 'IDB_WRITE_FAILED' });
      } catch {
        resolve({ ok: false, error: 'IDB_ERROR' });
      }
    });
  }

  async listPending() {
    const db = await this._openDb();
    let all = Array.from(this.memoryStore.values());

    if (db) {
      const fromDb = await new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_OFFLINE_QUEUE, 'readonly');
          const req = tx.objectStore(STORE_OFFLINE_QUEUE).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => resolve([]);
        } catch {
          resolve([]);
        }
      });
      all = fromDb;
    }

    return all.filter((m) => m.status === 'pending').sort((a, b) => b.ts - a.ts);
  }

  async markProcessed(id, transcript = '') {
    const memItem = this.memoryStore.get(id);
    if (memItem) {
      memItem.status = 'processed';
      memItem.processedAt = this.nowFn();
      if (transcript) memItem.transcript = transcript;
    }

    const db = await this._openDb();
    if (!db) return { ok: Boolean(memItem) };

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_OFFLINE_QUEUE, 'readwrite');
        const store = tx.objectStore(STORE_OFFLINE_QUEUE);
        const getReq = store.get(id);
        getReq.onsuccess = () => {
          const existing = getReq.result;
          if (!existing) {
            resolve({ ok: false, reason: 'NOT_FOUND' });
            return;
          }
          existing.status = 'processed';
          existing.processedAt = this.nowFn();
          if (transcript) existing.transcript = transcript;
          store.put(existing);
        };
        tx.oncomplete = () => resolve({ ok: true });
        tx.onerror = () => resolve({ ok: false });
      } catch {
        resolve({ ok: false });
      }
    });
  }

  async deleteMemo(id) {
    this.memoryStore.delete(id);
    const db = await this._openDb();
    if (!db) return { ok: true };

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_OFFLINE_QUEUE, 'readwrite');
        tx.objectStore(STORE_OFFLINE_QUEUE).delete(id);
        tx.oncomplete = () => resolve({ ok: true });
        tx.onerror = () => resolve({ ok: false });
      } catch {
        resolve({ ok: false });
      }
    });
  }
}
