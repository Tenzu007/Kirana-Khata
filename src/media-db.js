/**
 * Kirana Khata - Shared IndexedDB Media & Offline Queue Opener + Per-Language Greeting Store
 * Uses DB_VERSION = 2 so both `greetings` and `offline_voice_queue` stores exist seamlessly.
 */

import { GREETING_V1_KEY } from './migration.js';

export const MEDIA_DB_NAME = 'kirana_khata_media';
export const MEDIA_DB_VERSION = 2;
export const STORE_GREETINGS = 'greetings';
export const STORE_OFFLINE_QUEUE = 'offline_voice_queue';

export function openMediaDatabase(idb = globalThis.indexedDB) {
  if (!idb) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = idb.open(MEDIA_DB_NAME, MEDIA_DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_GREETINGS)) {
          db.createObjectStore(STORE_GREETINGS, { keyPath: 'lang' });
        }
        if (!db.objectStoreNames.contains(STORE_OFFLINE_QUEUE)) {
          db.createObjectStore(STORE_OFFLINE_QUEUE, { keyPath: 'id' });
        }
      };
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export class PerLangGreetingStore {
  constructor({ idb = globalThis.indexedDB, localStorageRef = globalThis.localStorage } = {}) {
    this.idb = idb;
    this.localStorage = localStorageRef;
    this.memoryFallback = new Map();
    this._dbPromise = null;
  }

  _openDb() {
    if (!this.idb) return Promise.resolve(null);
    if (!this._dbPromise) {
      this._dbPromise = openMediaDatabase(this.idb);
    }
    return this._dbPromise;
  }

  async saveGreetingClip(lang, dataUrl) {
    const cleanLang = lang || 'kn-IN';
    this.memoryFallback.set(cleanLang, dataUrl);
    const db = await this._openDb();
    if (!db) return { ok: true, backend: 'memory' };

    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_GREETINGS, 'readwrite');
        tx.objectStore(STORE_GREETINGS).put({ lang: cleanLang, dataUrl, updatedAt: Date.now() });
        tx.oncomplete = () => resolve({ ok: true, backend: 'indexeddb' });
        tx.onerror = () => resolve({ ok: false, error: 'IDB_WRITE_FAILED' });
      } catch {
        resolve({ ok: false, error: 'IDB_ERROR' });
      }
    });
  }

  async getGreetingClip(lang) {
    const cleanLang = lang || 'kn-IN';
    const db = await this._openDb();

    if (db) {
      const record = await new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_GREETINGS, 'readonly');
          const req = tx.objectStore(STORE_GREETINGS).get(cleanLang);
          req.onsuccess = () => resolve(req.result?.dataUrl || null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      if (record) return { dataUrl: record, source: 'per-lang' };
    }

    if (this.memoryFallback.has(cleanLang)) {
      return { dataUrl: this.memoryFallback.get(cleanLang), source: 'per-lang' };
    }

    try {
      const legacy = this.localStorage?.getItem(GREETING_V1_KEY);
      if (legacy) return { dataUrl: legacy, source: 'legacy-fallback' };
    } catch {}

    return { dataUrl: null, source: 'none' };
  }

  async getAllSavedLangs() {
    const db = await this._openDb();
    if (!db) return Array.from(this.memoryFallback.keys());
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_GREETINGS, 'readonly');
        const req = tx.objectStore(STORE_GREETINGS).getAllKeys();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }
}
