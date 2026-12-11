/**
 * Kirana Khata - Versioned Offline Ledger Store (v3)
 * Pure JS state container with pluggable storage so it runs in browser and Node tests.
 */

import {
  DEFAULT_CUSTOMERS_V2,
  GREETING_V1_KEY,
  LANG_KEY,
  LEDGER_SCHEMA_VERSION,
  LEDGER_V3_KEY,
  LEGACY_V2_KEY,
  deriveCustomerBalance,
  deriveCustomerStatus,
  getRecoverableDeletedItems,
  migrateV2ToV3,
  normalizePhone,
  purgeExpiredSoftDeletes,
  recomputeTransactions
} from './migration.js';

export const UNDO_TIMEOUT_MS = 10000; // 10 seconds per Phase 1 spec

function createId(prefix) {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${Date.now()}-${rand}`;
}

export class KiranaKhataStore {
  constructor(storage = globalThis.localStorage, { onUndoShow = null, onUndoHide = null, nowFn = () => Date.now() } = {}) {
    this.storage = storage;
    this.onUndoShow = onUndoShow;
    this.onUndoHide = onUndoHide;
    this.nowFn = nowFn;

    this.currentFilter = 'all';
    this.currentLang = this._readRaw(LANG_KEY) || 'hi-IN';
    this.greetingKey = GREETING_V1_KEY;
    this.lastAction = null;
    this.undoTimeout = null;

    this.ledger = this._loadOrMigrateLedger();
    this._syncDerivedFields();
  }

  _readRaw(key) {
    try {
      return this.storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  _writeRaw(key, value) {
    try {
      this.storage?.setItem(key, value);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err };
    }
  }

  _loadOrMigrateLedger() {
    const now = this.nowFn();
    const rawV3 = this._readRaw(LEDGER_V3_KEY);

    if (rawV3) {
      try {
        const parsed = JSON.parse(rawV3);
        if (parsed && parsed.schemaVersion === LEDGER_SCHEMA_VERSION && Array.isArray(parsed.customers)) {
          const cleaned = purgeExpiredSoftDeletes(parsed, now);
          cleaned.settings = {
            ownerName: cleaned.settings?.ownerName || 'Ramesh Kirana',
            upiId: cleaned.settings?.upiId || '',
            demoMode: Boolean(cleaned.settings?.demoMode),
            softCreditLimit: Number(cleaned.settings?.softCreditLimit) || 2000,
            lastBackupAt: cleaned.settings?.lastBackupAt || null
          };
          return cleaned;
        }
      } catch (e) {
        console.warn('Corrupt v3 ledger payload, checking v2 fallback:', e);
      }
    }

    const rawV2 = this._readRaw(LEGACY_V2_KEY);
    if (rawV2) {
      try {
        const v2List = JSON.parse(rawV2);
        if (Array.isArray(v2List)) {
          // Keep kirana_khata_customers_v2 intact as backup, write migrated v3 separately
          const migrated = migrateV2ToV3(v2List, now);
          this._writeRaw(LEDGER_V3_KEY, JSON.stringify(migrated));
          return migrated;
        }
      } catch (e) {
        console.warn('Corrupt v2 backup payload, seeding defaults:', e);
      }
    }

    const seeded = migrateV2ToV3(DEFAULT_CUSTOMERS_V2, now);
    this._writeRaw(LEDGER_V3_KEY, JSON.stringify(seeded));
    return seeded;
  }

  _syncDerivedFields() {
    for (const cust of this.ledger.customers) {
      const res = recomputeTransactions(cust.transactions || [], { allowAdvance: true });
      cust.transactions = res.transactions;
      cust.amount = deriveCustomerBalance(cust);
      cust.status = deriveCustomerStatus(cust);
    }
  }

  saveLedger() {
    this._syncDerivedFields();
    const result = this._writeRaw(LEDGER_V3_KEY, JSON.stringify(this.ledger));
    if (!result.ok) {
      throw new Error('STORAGE_FULL');
    }
  }

  /** All active (non-soft-deleted) customers */
  get customers() {
    return (this.ledger?.customers || []).filter((c) => !c.deletedAt);
  }

  getCustomerById(customerId) {
    return this.customers.find((c) => c.id === customerId) || null;
  }

  setLang(lang) {
    this.currentLang = lang;
    this._writeRaw(LANG_KEY, lang);
  }

  /** Return active transactions for a customer, newest first */
  getLastTransactions(customerId, limit = 5) {
    const cust = this.getCustomerById(customerId);
    if (!cust) return [];
    const active = (cust.transactions || []).filter((tx) => !tx.deletedAt);
    return active.slice(-limit).reverse();
  }

  /** Return all active transactions for a customer in chronological order */
  getTimeline(customerId) {
    const cust = this.getCustomerById(customerId);
    if (!cust) return [];
    return (cust.transactions || []).filter((tx) => !tx.deletedAt);
  }

  /** Add udhaar or jama transaction, enforcing non-negative checks unless allowAdvance=true */
  addTransaction(customerId, { type = 'udhaar', amount, note = '', dueDate = null, allowAdvance = false } = {}) {
    const cust = this.getCustomerById(customerId);
    const cleanAmt = Math.round(Number(amount) || 0);
    if (!cust || cleanAmt <= 0) {
      return { ok: false, reason: 'INVALID_INPUT' };
    }

    const now = this.nowFn();
    const prevSnapshot = {
      baseStatus: cust.baseStatus,
      daysOverdue: cust.daysOverdue,
      dueInDays: cust.dueInDays,
      lastDueDate: cust.lastDueDate,
      lastUpdated: cust.lastUpdated
    };

    const newTx = {
      id: createId('tx'),
      ts: now,
      type: type === 'jama' ? 'jama' : 'udhaar',
      amount: cleanAmt,
      note: String(note || (type === 'jama' ? 'Payment received' : 'Groceries on credit')).trim(),
      dueDate: dueDate || null,
      balanceAfter: 0,
      edited: false,
      editedAt: null,
      original: null,
      deletedAt: null
    };

    const candidateTxs = [...(cust.transactions || []), newTx];
    const check = recomputeTransactions(candidateTxs, { allowAdvance });
    if (!check.ok) {
      return {
        ok: false,
        reason: check.reason,
        advanceAmount: check.advanceAmount,
        minBalance: check.minBalance
      };
    }

    cust.transactions = check.transactions;
    if (newTx.type === 'udhaar') {
      cust.baseStatus = 'soon';
      cust.daysOverdue = 0;
      cust.dueInDays = 7;
      if (dueDate) cust.lastDueDate = dueDate;
    } else if (check.balance <= 0) {
      cust.baseStatus = 'paid';
      cust.daysOverdue = 0;
      cust.dueInDays = 0;
    }
    cust.lastUpdated = 'Just now';
    cust.updatedAt = now;

    this.saveLedger();

    const addedTx = cust.transactions[cust.transactions.length - 1];
    this._registerUndo({
      kind: 'add_tx',
      type: newTx.type,
      customerId: cust.id,
      customerName: cust.name,
      amount: cleanAmt,
      revert: () => {
        const target = this.getCustomerById(cust.id);
        if (!target) return;
        target.transactions = target.transactions.filter((t) => t.id !== addedTx.id);
        Object.assign(target, prevSnapshot);
        target.updatedAt = this.nowFn();
        this.saveLedger();
      }
    });

    return {
      ok: true,
      customer: cust,
      transaction: addedTx,
      balance: cust.amount
    };
  }

  addUdhaar(customerId, amount, opts = {}) {
    const res = this.addTransaction(customerId, { ...opts, type: 'udhaar', amount });
    return res.ok ? res.customer : null;
  }

  addJama(customerId, amount, opts = {}) {
    const res = this.addTransaction(customerId, { ...opts, type: 'jama', amount });
    return res.ok ? res.customer : null;
  }

  /**
   * Edit an existing transaction and cascade-recompute `balanceAfter` for every later entry.
   * Blocks edits causing a negative balance unless `allowAdvance: true`.
   */
  editTransaction(customerId, txId, { type, amount, note, allowAdvance = false } = {}) {
    const cust = this.getCustomerById(customerId);
    if (!cust) return { ok: false, reason: 'NOT_FOUND' };

    const idx = (cust.transactions || []).findIndex((t) => t.id === txId && !t.deletedAt);
    if (idx === -1) return { ok: false, reason: 'TX_NOT_FOUND' };

    const prevTx = { ...cust.transactions[idx] };
    const cleanAmt = Math.round(Number(amount ?? prevTx.amount) || 0);
    if (cleanAmt <= 0) return { ok: false, reason: 'INVALID_AMOUNT' };

    const now = this.nowFn();
    const nextType = type === 'jama' || type === 'udhaar' ? type : prevTx.type;
    const nextNote = note !== undefined ? String(note).trim() : prevTx.note;

    const candidateTxs = cust.transactions.map((t, i) => {
      if (i !== idx) return t;
      return {
        ...t,
        type: nextType,
        amount: cleanAmt,
        note: nextNote,
        edited: true,
        editedAt: now,
        original: t.original || {
          type: prevTx.type,
          amount: prevTx.amount,
          note: prevTx.note
        }
      };
    });

    const check = recomputeTransactions(candidateTxs, { allowAdvance });
    if (!check.ok) {
      return {
        ok: false,
        reason: check.reason,
        advanceAmount: check.advanceAmount,
        minBalance: check.minBalance
      };
    }

    const prevStatusSnapshot = {
      baseStatus: cust.baseStatus,
      lastUpdated: cust.lastUpdated
    };

    cust.transactions = check.transactions;
    if (check.balance > 0 && cust.baseStatus === 'paid') {
      cust.baseStatus = 'soon';
    } else if (check.balance <= 0) {
      cust.baseStatus = 'paid';
    }
    cust.lastUpdated = 'Edited just now';
    cust.updatedAt = now;

    this.saveLedger();

    this._registerUndo({
      kind: 'edit_tx',
      type: nextType,
      customerId: cust.id,
      customerName: cust.name,
      amount: cleanAmt,
      revert: () => {
        const target = this.getCustomerById(cust.id);
        if (!target) return;
        target.transactions = target.transactions.map((t) => (t.id === txId ? prevTx : t));
        Object.assign(target, prevStatusSnapshot);
        target.updatedAt = this.nowFn();
        this.saveLedger();
      }
    });

    return {
      ok: true,
      customer: cust,
      transaction: cust.transactions[idx],
      balance: cust.amount
    };
  }

  /**
   * Soft-delete a transaction (recoverable for 30 days). Recomputes subsequent balances.
   */
  softDeleteTransaction(customerId, txId, { allowAdvance = false } = {}) {
    const cust = this.getCustomerById(customerId);
    if (!cust) return { ok: false, reason: 'NOT_FOUND' };

    const idx = (cust.transactions || []).findIndex((t) => t.id === txId && !t.deletedAt);
    if (idx === -1) return { ok: false, reason: 'TX_NOT_FOUND' };

    const now = this.nowFn();
    const candidateTxs = cust.transactions.map((t, i) =>
      i === idx ? { ...t, deletedAt: now } : t
    );

    const check = recomputeTransactions(candidateTxs, { allowAdvance });
    if (!check.ok) {
      return {
        ok: false,
        reason: check.reason,
        advanceAmount: check.advanceAmount,
        minBalance: check.minBalance
      };
    }

    const removedAmt = cust.transactions[idx].amount;
    cust.transactions = check.transactions;
    cust.lastUpdated = 'Entry deleted';
    cust.updatedAt = now;
    this.saveLedger();

    return {
      ok: true,
      customer: cust,
      deletedTxId: txId,
      removedAmount: removedAmt,
      balance: cust.amount
    };
  }

  /** Restore a soft-deleted transaction within the 30-day window and recompute timeline */
  restoreTransaction(customerId, txId) {
    const cust = (this.ledger.customers || []).find((c) => c.id === customerId);
    if (!cust) return { ok: false, reason: 'NOT_FOUND' };

    const idx = (cust.transactions || []).findIndex((t) => t.id === txId && t.deletedAt);
    if (idx === -1) return { ok: false, reason: 'TX_NOT_FOUND' };

    const now = this.nowFn();
    cust.transactions = cust.transactions.map((t, i) =>
      i === idx ? { ...t, deletedAt: null } : t
    );
    if (cust.deletedAt) cust.deletedAt = null;
    cust.transactions.sort((a, b) => a.ts - b.ts);
    cust.lastUpdated = 'Restored entry';
    cust.updatedAt = now;
    this.saveLedger();

    return { ok: true, customer: cust, balance: cust.amount };
  }

  /** Dynamically add a new customer with optional phone and optional opening balance */
  addCustomer({
    name,
    phone = '',
    area = '',
    lang = this.currentLang,
    initialAmount = 0,
    initialType = 'udhaar',
    note = 'Opening entry',
    dueDate = null
  }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) return { ok: false, reason: 'NAME_REQUIRED' };

    const now = this.nowFn();
    const cleanAmt = Math.max(0, Math.round(Number(initialAmount) || 0));
    const txType = initialType === 'jama' ? 'jama' : 'udhaar';

    const transactions =
      cleanAmt > 0
        ? [
            {
              id: createId('tx'),
              ts: now,
              type: txType,
              amount: cleanAmt,
              note: String(note || 'Opening entry').trim(),
              dueDate: dueDate || null,
              balanceAfter: txType === 'udhaar' ? cleanAmt : -cleanAmt,
              edited: false,
              editedAt: null,
              original: null,
              deletedAt: null
            }
          ]
        : [];

    const newCustomer = {
      id: createId('cust'),
      name: cleanName,
      phone: normalizePhone(phone),
      area: String(area || 'Local').trim(),
      lang: lang || this.currentLang || 'hi-IN',
      aliases: [],
      baseStatus: cleanAmt > 0 && txType === 'udhaar' ? 'soon' : 'paid',
      daysOverdue: 0,
      dueInDays: cleanAmt > 0 && txType === 'udhaar' ? 7 : 0,
      lastDueDate: dueDate || null,
      lastUpdated: cleanAmt > 0 ? 'Just added' : 'Added today',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      transactions
    };

    this.ledger.customers.unshift(newCustomer);
    this.saveLedger();

    this._registerUndo({
      kind: 'add_customer',
      type: txType,
      customerId: newCustomer.id,
      customerName: newCustomer.name,
      amount: cleanAmt,
      revert: () => {
        this.ledger.customers = this.ledger.customers.filter((c) => c.id !== newCustomer.id);
        this.saveLedger();
      }
    });

    return { ok: true, customer: newCustomer };
  }

  updateCustomerPhone(customerId, rawPhone) {
    const cust = this.getCustomerById(customerId);
    if (!cust) return { ok: false, reason: 'NOT_FOUND' };
    const clean = normalizePhone(rawPhone);
    if (!clean) return { ok: false, reason: 'INVALID_PHONE' };
    cust.phone = clean;
    cust.updatedAt = this.nowFn();
    this.saveLedger();
    return { ok: true, customer: cust };
  }

  /** Add a spoken/quick alias (e.g. "Auto wale Anna") to a customer */
  addCustomerAlias(customerId, rawAlias) {
    const cust = this.getCustomerById(customerId);
    if (!cust) return { ok: false, reason: 'NOT_FOUND' };
    const alias = String(rawAlias || '').trim();
    if (!alias) return { ok: false, reason: 'EMPTY_ALIAS' };
    if (!Array.isArray(cust.aliases)) cust.aliases = [];
    const exists = cust.aliases.some((a) => a.toLowerCase() === alias.toLowerCase());
    if (!exists) {
      cust.aliases.push(alias);
      cust.updatedAt = this.nowFn();
      this.saveLedger();
    }
    return { ok: true, customer: cust, alias };
  }

  /** Remove an alias from a customer */
  removeCustomerAlias(customerId, rawAlias) {
    const cust = this.getCustomerById(customerId);
    if (!cust) return { ok: false, reason: 'NOT_FOUND' };
    cust.aliases = (cust.aliases || []).filter((a) => a.toLowerCase() !== String(rawAlias).toLowerCase());
    cust.updatedAt = this.nowFn();
    this.saveLedger();
    return { ok: true, customer: cust };
  }

  /** Soft-delete a customer (recoverable for 30 days) */
  softDeleteCustomer(customerId) {
    const cust = this.getCustomerById(customerId);
    if (!cust) return { ok: false, reason: 'NOT_FOUND' };
    cust.deletedAt = this.nowFn();
    this.saveLedger();
    return { ok: true, customer: cust };
  }

  restoreCustomer(customerId) {
    const cust = (this.ledger.customers || []).find((c) => c.id === customerId && c.deletedAt);
    if (!cust) return { ok: false, reason: 'NOT_FOUND' };
    cust.deletedAt = null;
    cust.updatedAt = this.nowFn();
    this.saveLedger();
    return { ok: true, customer: cust };
  }

  /** Update shop settings (UPI ID, demo mode, credit limit threshold, backup timestamp) */
  get settings() {
    if (!this.ledger.settings) {
      this.ledger.settings = {
        ownerName: 'Ramesh Kirana',
        upiId: '',
        demoMode: false,
        softCreditLimit: 2000,
        lastBackupAt: null
      };
    }
    return this.ledger.settings;
  }

  getEffectiveUpiId() {
    const s = this.settings;
    if (s.upiId) return s.upiId;
    return s.demoMode ? 'rameshkirana.demo@upi' : '';
  }

  updateSettings(partial = {}) {
    this.ledger.settings = { ...this.settings, ...partial };
    this.saveLedger();
    return this.ledger.settings;
  }

  markBackupExported() {
    this.ledger.settings = { ...this.settings, lastBackupAt: this.nowFn() };
    this.saveLedger();
    return this.ledger.settings.lastBackupAt;
  }

  /** Replace ledger state cleanly from a validated JSON backup payload */
  replaceFromBackup(validatedLedger) {
    this.ledger = structuredClone(validatedLedger);
    this.saveLedger();
    return { ok: true, count: this.customers.length };
  }

  /** Soft-delete all active customers (always requires explicit confirmation in UI) */
  clearAllSoft() {
    const now = this.nowFn();
    let count = 0;
    for (const c of this.ledger.customers) {
      if (!c.deletedAt) {
        c.deletedAt = now;
        count++;
      }
    }
    this.saveLedger();
    return { ok: true, clearedCount: count };
  }

  getRecoverableTrash() {
    return getRecoverableDeletedItems(this.ledger, this.nowFn());
  }

  _registerUndo(action) {
    this.lastAction = action;
    if (this.undoTimeout) clearTimeout(this.undoTimeout);
    if (typeof this.onUndoShow === 'function') this.onUndoShow(action);
    this.undoTimeout = setTimeout(() => {
      this.lastAction = null;
      if (typeof this.onUndoHide === 'function') this.onUndoHide();
    }, UNDO_TIMEOUT_MS);
    if (typeof this.undoTimeout?.unref === 'function') this.undoTimeout.unref();
  }

  undoLastAction() {
    if (this.lastAction && typeof this.lastAction.revert === 'function') {
      const action = this.lastAction;
      this.lastAction = null;
      if (this.undoTimeout) clearTimeout(this.undoTimeout);
      if (typeof this.onUndoHide === 'function') this.onUndoHide();
      action.revert();
      return action;
    }
    return null;
  }
}
