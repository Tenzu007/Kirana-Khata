/**
 * Kirana Khata - Pure v2 -> v3 Migration, Balance Recomputation & Soft-Delete Logic
 * Runs identically in browser ES modules and Node.js without any browser globals.
 */

export const LEDGER_SCHEMA_VERSION = 3;
export const LEGACY_V2_KEY = 'kirana_khata_customers_v2';
export const LEDGER_V3_KEY = 'kirana_khata_ledger_v3';
export const LANG_KEY = 'kirana_khata_preferred_lang_v1';
export const GREETING_V1_KEY = 'kirana_khata_owner_greeting_v1';
export const SOFT_DELETE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/** Default Belagavi seed records (v2 shape) used only on brand-new installs */
export const DEFAULT_CUSTOMERS_V2 = [
  {
    id: 'cust-1',
    name: 'Sunita Patil',
    phone: '9845012345',
    area: 'Near Ganapati Mandir',
    lang: 'kn-IN',
    amount: 340,
    status: 'soon',
    dueInDays: 3,
    lastUpdated: 'Today'
  },
  {
    id: 'cust-10',
    name: 'Sunita Naik',
    phone: '9845987654',
    area: 'Shahapur / Vadgaon',
    lang: 'kn-IN',
    amount: 620,
    status: 'late',
    daysOverdue: 12,
    lastUpdated: 'Yesterday'
  },
  {
    id: 'cust-2',
    name: 'Suresh Kulkarni',
    phone: '9448123456',
    area: 'Tilakwadi',
    lang: 'mr-IN',
    amount: 1200,
    status: 'late',
    daysOverdue: 19,
    lastUpdated: 'Yesterday'
  },
  {
    id: 'cust-3',
    name: 'Anand Kamat',
    phone: '9900234567',
    area: 'Camp Area',
    lang: 'kn-IN',
    amount: 850,
    status: 'soon',
    dueInDays: 2,
    lastUpdated: '2 days ago'
  },
  {
    id: 'cust-4',
    name: 'Renuka Hiremath',
    phone: '9731345678',
    area: 'Shahapur',
    lang: 'kn-IN',
    amount: 350,
    status: 'soon',
    dueInDays: 3,
    lastUpdated: '3 days ago'
  },
  {
    id: 'cust-5',
    name: 'Basavaraj Bellad',
    phone: '9880456789',
    area: 'Vadgaon',
    lang: 'kn-IN',
    amount: 2100,
    status: 'late',
    daysOverdue: 25,
    lastUpdated: '5 days ago'
  },
  {
    id: 'cust-6',
    name: 'Irfan Mulla',
    phone: '9611567890',
    area: 'Khade Bazar',
    lang: 'hi-IN',
    amount: 180,
    status: 'soon',
    dueInDays: 1,
    lastUpdated: 'Yesterday'
  },
  {
    id: 'cust-7',
    name: 'Deepak Shinde',
    phone: '9844678901',
    area: 'Maratha Colony',
    lang: 'mr-IN',
    amount: 0,
    status: 'paid',
    lastUpdated: 'Paid this morning'
  },
  {
    id: 'cust-8',
    name: 'Laxmi Pujari',
    phone: '9972789012',
    area: 'Angol',
    lang: 'kn-IN',
    amount: 0,
    status: 'paid',
    lastUpdated: 'Paid yesterday'
  },
  {
    id: 'cust-9',
    name: 'Murugan Selvam',
    phone: '9840123456',
    area: 'Station Road',
    lang: 'ta-IN',
    amount: 550,
    status: 'soon',
    dueInDays: 4,
    lastUpdated: 'Today'
  }
];

/**
 * Clean a phone number into 10 digits or empty string when missing/invalid.
 */
export function normalizePhone(rawPhone) {
  if (!rawPhone) return '';
  const digits = String(rawPhone).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits.length === 10 ? digits : '';
}

/**
 * Recompute `balanceAfter` sequentially for every active transaction in a customer's timeline.
 * Returns { ok, transactions, balance, minBalance, negativeAtTxId }.
 *
 * When `allowAdvance` is false, any point where the running balance drops below 0
 * returns `ok: false` so the caller can ask Ramesh before saving an explicit overpayment.
 */
export function recomputeTransactions(transactions, { allowAdvance = false } = {}) {
  const list = Array.isArray(transactions) ? transactions : [];
  let running = 0;
  let minBalance = 0;
  let negativeAtTxId = null;

  const updated = list.map((tx) => {
    const copy = { ...tx };
    if (copy.deletedAt) {
      return copy;
    }

    const amt = Math.max(0, Math.round(Number(copy.amount) || 0));
    copy.amount = amt;
    if (copy.type === 'jama') {
      running -= amt;
    } else {
      running += amt;
    }

    if (running < minBalance) {
      minBalance = running;
      if (!negativeAtTxId) negativeAtTxId = copy.id;
    }
    copy.balanceAfter = running;
    return copy;
  });

  if (minBalance < 0 && !allowAdvance) {
    return {
      ok: false,
      reason: 'NEGATIVE_BALANCE',
      minBalance,
      advanceAmount: Math.abs(minBalance),
      negativeAtTxId,
      transactions: updated,
      balance: running
    };
  }

  return {
    ok: true,
    reason: null,
    minBalance,
    advanceAmount: running < 0 ? Math.abs(running) : 0,
    negativeAtTxId,
    transactions: updated,
    balance: running
  };
}

/**
 * Derive current balance from active transactions.
 */
export function deriveCustomerBalance(customer) {
  const active = (customer?.transactions || []).filter((tx) => !tx.deletedAt);
  if (active.length === 0) return 0;
  return active[active.length - 1].balanceAfter;
}

/**
 * Compute status ('late' | 'soon' | 'paid') cleanly from current balance and due metadata.
 */
export function deriveCustomerStatus(customer) {
  const bal = deriveCustomerBalance(customer);
  if (bal <= 0) return 'paid';
  if (customer.baseStatus === 'late' || (customer.daysOverdue && customer.daysOverdue > 0)) {
    return 'late';
  }
  return 'soon';
}

/**
 * Migrate a v2 customers array into the versioned v3 ledger payload.
 * Never mutates the input array; creates one opening-balance transaction when amount > 0.
 */
export function migrateV2ToV3(v2Customers, now = Date.now()) {
  const source = Array.isArray(v2Customers) ? v2Customers : [];
  const customers = source.map((c, idx) => {
    const rawAmt = Math.max(0, Math.round(Number(c.amount) || 0));
    const txId = `tx-mig-${c.id || idx + 1}`;
    const transactions =
      rawAmt > 0
        ? [
            {
              id: txId,
              ts: now - (source.length - idx) * 1000,
              type: 'udhaar',
              amount: rawAmt,
              note: 'Opening balance',
              dueDate: c.lastDueDate || null,
              balanceAfter: rawAmt,
              edited: false,
              editedAt: null,
              original: null,
              deletedAt: null
            }
          ]
        : [];

    const migrated = {
      id: String(c.id || `cust-mig-${idx + 1}`),
      name: String(c.name || 'Customer').trim(),
      phone: normalizePhone(c.phone),
      area: String(c.area || '').trim(),
      lang: c.lang || 'kn-IN',
      aliases: Array.isArray(c.aliases) ? [...c.aliases] : [],
      baseStatus: c.status === 'late' ? 'late' : c.status === 'paid' ? 'paid' : 'soon',
      daysOverdue: Number(c.daysOverdue) || 0,
      dueInDays: Number(c.dueInDays) || 0,
      lastDueDate: c.lastDueDate || null,
      lastUpdated: c.lastUpdated || 'Migrated',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      transactions
    };
    migrated.status = deriveCustomerStatus(migrated);
    return migrated;
  });

  return {
    schemaVersion: LEDGER_SCHEMA_VERSION,
    migratedAt: now,
    settings: {
      ownerName: 'Ramesh Kirana',
      upiId: '',
      demoMode: false,
      softCreditLimit: 2000,
      lastBackupAt: null
    },
    customers
  };
}

/**
 * Filter soft-deleted entries still within the 30-day recovery window.
 */
export function getRecoverableDeletedItems(ledger, now = Date.now()) {
  const cutoff = now - SOFT_DELETE_RETENTION_MS;
  const items = [];

  for (const cust of ledger?.customers || []) {
    if (cust.deletedAt && cust.deletedAt >= cutoff) {
      items.push({
        kind: 'customer',
        customerId: cust.id,
        customerName: cust.name,
        deletedAt: cust.deletedAt,
        amount: deriveCustomerBalance(cust)
      });
    }
    for (const tx of cust.transactions || []) {
      if (tx.deletedAt && tx.deletedAt >= cutoff) {
        items.push({
          kind: 'transaction',
          customerId: cust.id,
          customerName: cust.name,
          txId: tx.id,
          type: tx.type,
          amount: tx.amount,
          note: tx.note,
          ts: tx.ts,
          deletedAt: tx.deletedAt
        });
      }
    }
  }

  return items.sort((a, b) => b.deletedAt - a.deletedAt);
}

/**
 * Permanently purge soft-deleted records older than 30 days.
 */
export function purgeExpiredSoftDeletes(ledger, now = Date.now()) {
  const cutoff = now - SOFT_DELETE_RETENTION_MS;
  const customers = (ledger?.customers || [])
    .filter((cust) => !cust.deletedAt || cust.deletedAt >= cutoff)
    .map((cust) => ({
      ...cust,
      transactions: (cust.transactions || []).filter((tx) => !tx.deletedAt || tx.deletedAt >= cutoff)
    }));

  return {
    ...ledger,
    customers
  };
}
