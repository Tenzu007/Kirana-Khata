/**
 * Kirana Khata - Daily Summary ("Aaj Ka Hisab"), Soft Credit Alerts & Lossless Backup
 * Pure browser-free JS functions so Node tests and browser share identical business logic.
 */

import {
  LEDGER_SCHEMA_VERSION,
  deriveCustomerBalance,
  deriveCustomerStatus,
  recomputeTransactions
} from './migration.js';

export const DEFAULT_SOFT_CREDIT_LIMIT = 2000;
export const BACKUP_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function isSameLocalDay(tsA, tsB) {
  const a = new Date(tsA);
  const b = new Date(tsB);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * Compute daily business metrics ("Aaj ka hisab"):
 * - todayUdhaarTotal / todayJamaTotal (for active transactions added today, excluding v2 migrations)
 * - newCustomersToday
 * - top3Overdue (overdue first, then highest pending balance)
 * - softLimitAlerts (overdue/pending customers above configured softCreditLimit)
 */
export function computeAajKaHisab(customers, { now = Date.now(), softCreditLimit = DEFAULT_SOFT_CREDIT_LIMIT } = {}) {
  const activeCustomers = (customers || []).filter((c) => !c.deletedAt);
  let todayUdhaarTotal = 0;
  let todayJamaTotal = 0;
  let newCustomersToday = 0;

  for (const cust of activeCustomers) {
    const isMigratedCust = String(cust.id).startsWith('cust-') && /^cust-(?:[1-9]|10)$/.test(String(cust.id));
    const hasOnlyMigratedTx =
      (cust.transactions || []).length > 0 &&
      (cust.transactions || []).every((tx) => String(tx.id).startsWith('tx-mig-'));

    if (!isMigratedCust && !hasOnlyMigratedTx && isSameLocalDay(cust.createdAt || 0, now)) {
      newCustomersToday++;
    }

    for (const tx of cust.transactions || []) {
      if (tx.deletedAt) continue;
      if (String(tx.id).startsWith('tx-mig-')) continue;
      if (isSameLocalDay(tx.ts, now)) {
        if (tx.type === 'udhaar') todayUdhaarTotal += tx.amount;
        else if (tx.type === 'jama') todayJamaTotal += tx.amount;
      }
    }
  }

  const pendingList = activeCustomers
    .map((cust) => {
      const balance = deriveCustomerBalance(cust);
      const status = deriveCustomerStatus(cust);
      return {
        id: cust.id,
        name: cust.name,
        area: cust.area,
        phone: cust.phone,
        status,
        daysOverdue: cust.daysOverdue || 0,
        balance
      };
    })
    .filter((c) => c.balance > 0)
    .sort((a, b) => {
      if (a.status === 'late' && b.status !== 'late') return -1;
      if (b.status === 'late' && a.status !== 'late') return 1;
      return b.balance - a.balance;
    });

  const topOverdue = pendingList.slice(0, 3);
  const limit = Math.max(100, Number(softCreditLimit) || DEFAULT_SOFT_CREDIT_LIMIT);
  const overLimitCustomers = pendingList.filter((c) => c.status === 'late' && c.balance >= limit);

  return {
    todayUdhaarTotal,
    todayJamaTotal,
    newCustomersToday,
    totalOutstanding: pendingList.reduce((sum, c) => sum + c.balance, 0),
    pendingCount: pendingList.length,
    topOverdue,
    overLimitCustomers
  };
}

/**
 * Evaluate non-blocking soft credit-limit alert for a customer (before or after an udhaar addition).
 */
export function checkSoftCreditAlert(customer, { upcomingUdhaar = 0, softCreditLimit = DEFAULT_SOFT_CREDIT_LIMIT } = {}) {
  const limit = Math.max(100, Number(softCreditLimit) || DEFAULT_SOFT_CREDIT_LIMIT);
  const currentBalance = deriveCustomerBalance(customer);
  const projectedBalance = currentBalance + Math.max(0, Number(upcomingUdhaar) || 0);
  const isOverdue = deriveCustomerStatus(customer) === 'late';
  const exceededNow = isOverdue && currentBalance >= limit;
  const exceededAfter = (isOverdue || projectedBalance >= limit) && projectedBalance >= limit && currentBalance > 0;

  return {
    limit,
    currentBalance,
    projectedBalance,
    isWarning: exceededNow || (upcomingUdhaar > 0 && projectedBalance >= limit && isOverdue) || currentBalance >= limit,
    exceededNow,
    exceededAfter
  };
}

/** Build a lossless JSON backup payload of the full v3 ledger & settings */
export function buildBackupJson(ledger, now = Date.now()) {
  const payload = {
    app: 'Kirana Khata',
    schemaVersion: LEDGER_SCHEMA_VERSION,
    exportedAt: now,
    settings: { ...(ledger.settings || {}) },
    customers: structuredClone(ledger.customers || [])
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Validate imported backup JSON and return either { ok: false, error }
 * or { ok: true, ledger, preview: { customerCount, activeCustomers, txCount, totalOutstanding, exportedAt } }.
 */
export function validateBackupJson(rawText) {
  let parsed;
  try {
    parsed = JSON.parse(String(rawText || ''));
  } catch {
    return { ok: false, error: 'INVALID_JSON' };
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.customers)) {
    return { ok: false, error: 'INVALID_SCHEMA' };
  }

  if (parsed.schemaVersion !== LEDGER_SCHEMA_VERSION) {
    return { ok: false, error: 'UNSUPPORTED_VERSION' };
  }

  let txCount = 0;
  let totalOutstanding = 0;
  let activeCustomers = 0;

  const validatedCustomers = [];
  for (const cust of parsed.customers) {
    if (!cust || typeof cust.id !== 'string' || typeof cust.name !== 'string') {
      return { ok: false, error: 'INVALID_CUSTOMER' };
    }
    const txs = Array.isArray(cust.transactions) ? cust.transactions : [];
    for (const tx of txs) {
      if (!tx || (tx.type !== 'udhaar' && tx.type !== 'jama') || typeof tx.amount !== 'number' || tx.amount < 0) {
        return { ok: false, error: 'INVALID_TRANSACTION' };
      }
    }

    const recomputed = recomputeTransactions(txs, { allowAdvance: true });
    const cleanCust = {
      ...cust,
      aliases: Array.isArray(cust.aliases) ? [...cust.aliases] : [],
      transactions: recomputed.transactions
    };
    if (!cleanCust.deletedAt) {
      activeCustomers++;
      const activeTxs = cleanCust.transactions.filter((t) => !t.deletedAt);
      txCount += activeTxs.length;
      totalOutstanding += Math.max(0, deriveCustomerBalance(cleanCust));
    }
    validatedCustomers.push(cleanCust);
  }

  return {
    ok: true,
    ledger: {
      schemaVersion: LEDGER_SCHEMA_VERSION,
      migratedAt: parsed.migratedAt || parsed.exportedAt || Date.now(),
      settings: {
        ownerName: parsed.settings?.ownerName || 'Ramesh Kirana',
        upiId: parsed.settings?.upiId || '',
        demoMode: Boolean(parsed.settings?.demoMode),
        softCreditLimit: Number(parsed.settings?.softCreditLimit) || DEFAULT_SOFT_CREDIT_LIMIT,
        lastBackupAt: parsed.settings?.lastBackupAt || parsed.exportedAt || null
      },
      customers: validatedCustomers
    },
    preview: {
      customerCount: validatedCustomers.length,
      activeCustomers,
      txCount,
      totalOutstanding,
      exportedAt: parsed.exportedAt || null
    }
  };
}

/** Check whether a weekly backup reminder should be shown */
export function shouldPromptWeeklyBackup(ledger, now = Date.now()) {
  const lastBackup = ledger?.settings?.lastBackupAt;
  const baseline = lastBackup || ledger?.migratedAt;
  if (!baseline) return false;
  return now - baseline >= BACKUP_WEEK_MS;
}

/** Build WhatsApp backup summary text */
export function buildBackupShareText(ledger, now = Date.now()) {
  const summary = computeAajKaHisab(ledger.customers, {
    now,
    softCreditLimit: ledger.settings?.softCreditLimit
  });
  const dateStr = new Date(now).toLocaleDateString('en-IN');
  return `Kirana Khata Backup (${dateStr})\nCustomers: ${summary.pendingCount} pending | Total Udhaar: ₹${summary.totalOutstanding.toLocaleString('en-IN')}\nToday Udhaar: ₹${summary.todayUdhaarTotal.toLocaleString('en-IN')} | Today Jama: ₹${summary.todayJamaTotal.toLocaleString('en-IN')}`;
}
