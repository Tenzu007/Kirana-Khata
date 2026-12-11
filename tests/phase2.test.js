import test from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_CUSTOMERS_V2, LEGACY_V2_KEY } from '../src/migration.js';
import { KiranaKhataStore } from '../src/store.js';
import { parseSpokenAmount } from '../src/number-parser.js';
import { matchCustomerFuzzy } from '../src/fuzzy-matcher.js';

export const PARSER_TEST_MATRIX = [
  // Existing Fixed Colloquial Regressions
  { lang: 'hi-reg', input: 'Sava do sau', expected: 225 },
  { lang: 'hi-reg', input: 'Dhai sau', expected: 250 },
  { lang: 'hi-reg', input: 'Dedh sau', expected: 150 },
  { lang: 'hi-reg', input: 'Paune do sau', expected: 175 },
  { lang: 'hi-reg', input: 'Sadhe teen sau', expected: 350 },
  { lang: 'hi-reg', input: 'Teen sau chalis', expected: 340 },
  { lang: 'hi-reg', input: 'Sunita ne 340 ka saaman liya, Sunday tak dega.', expected: 340 },
  { lang: 'hi-reg', input: 'Sunita ne 200 diye.', expected: 200 },

  // Hindi (Devanagari & Romanized Compositional)
  { lang: 'hi', input: 'ek hazaar paanch sau pachees', expected: 1525 },
  { lang: 'hi', input: 'एक हजार पांच सौ पच्चीस', expected: 1525 },
  { lang: 'hi', input: 'दो सौ पचासी', expected: 285 },
  { lang: 'hi', input: 'पचास रुपये', expected: 50 },
  { lang: 'hi', input: 'sava do hazaar', expected: 2250 },
  { lang: 'hi', input: 'paune teen hazaar', expected: 2750 },
  { lang: 'hi', input: 'sadhe char sau', expected: 450 },
  { lang: 'hi', input: 'Sava sau', expected: 125 },
  { lang: 'hi', input: 'Paune sau', expected: 75 },
  { lang: 'hi', input: '₹२२५ उधार', expected: 225 },

  // Kannada (Kannada script, Romanized & Indic digits)
  { lang: 'kn', input: 'ಒಂದು ಸಾವಿರದ ಐನೂರ ಇಪ್ಪತ್ತೈದು', expected: 1525 },
  { lang: 'kn', input: 'ondu savira ainura ippattaidu', expected: 1525 },
  { lang: 'kn', input: 'ಮುನ್ನೂರ ನಲವತ್ತು', expected: 340 },
  { lang: 'kn', input: 'ಇನ್ನೂರ ಐವತ್ತು', expected: 250 },
  { lang: 'kn', input: 'ಐದು ನೂರು', expected: 500 },
  { lang: 'kn', input: 'ಎಂಬತ್ತೈದು', expected: 85 },
  { lang: 'kn', input: 'ಸವಾ ಇನ್ನೂರು', expected: 225 },
  { lang: 'kn', input: 'ಒಂದೂವರೆ ಸಾವಿರ', expected: 1500 },
  { lang: 'kn', input: 'ಎರಡೂವರೆ ನೂರು', expected: 250 },
  { lang: 'kn', input: 'ಆರು ನೂರು ಐವತ್ತು', expected: 650 },
  { lang: 'kn', input: '೧,೫೨೫ ರೂಪಾಯಿ', expected: 1525 },

  // Marathi (Devanagari & Romanized fused -she forms)
  { lang: 'mr', input: 'एक हजार दोनशे पंधरा', expected: 1215 },
  { lang: 'mr', input: 'दोनशे पन्नास', expected: 250 },
  { lang: 'mr', input: 'तीनशे चाळीस', expected: 340 },
  { lang: 'mr', input: 'पाचशे सत्तावन', expected: 557 },
  { lang: 'mr', input: 'शंभर रुपये', expected: 100 },
  { lang: 'mr', input: 'सव्वा दोनशे', expected: 225 },
  { lang: 'mr', input: 'अडीचशे रुपये', expected: 250 },
  { lang: 'mr', input: 'दीडशे रुपये', expected: 150 },
  { lang: 'mr', input: 'पावणे तीनशे', expected: 275 },
  { lang: 'mr', input: 'साडे चारशे', expected: 450 },

  // Tamil (Tamil script, Romanized & Tamil digits)
  { lang: 'ta', input: 'ஆயிரத்து ஐந்நூற்று இருபத்தைந்து', expected: 1525 },
  { lang: 'ta', input: 'இருநூற்று ஐம்பது', expected: 250 },
  { lang: 'ta', input: 'முந்நூற்று நாற்பது', expected: 340 },
  { lang: 'ta', input: 'ஐந்நூறு ரூபாய்', expected: 500 },
  { lang: 'ta', input: 'எண்பத்தைந்து', expected: 85 },
  { lang: 'ta', input: 'நானூற்று இருபது', expected: 420 },
  { lang: 'ta', input: 'எழுநூறு', expected: 700 },
  { lang: 'ta', input: 'இரண்டாயிரம்', expected: 2000 },
  { lang: 'ta', input: '௩௪௦ ரூபாய்', expected: 340 },

  // English & Mixed Digits / Phone-number Guard
  { lang: 'en', input: '85 rupees', expected: 85 },
  { lang: 'en', input: 'one thousand five hundred twenty five', expected: 1525 },
  { lang: 'en', input: 'two hundred and fifty', expected: 250 },
  { lang: 'mix', input: 'Naya grahak Kiran 9845012345 200 udhaar', expected: 200 },
  { lang: 'mix', input: '1,525 rupees udhaar', expected: 1525 }
];

test('compositional parser passes full 53-case test matrix across hi/kn/mr/ta/en', () => {
  assert.ok(PARSER_TEST_MATRIX.length >= 40, 'Matrix must contain at least 40 cases');
  for (const row of PARSER_TEST_MATRIX) {
    const actual = parseSpokenAmount(row.input);
    assert.equal(actual, row.expected, `[${row.lang}] "${row.input}" expected ${row.expected}, got ${actual}`);
  }
});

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

test('fuzzy matcher resolves phonetic variants across all scripts and triggers disambiguation on ties', () => {
  const storage = new MemoryStorage({ [LEGACY_V2_KEY]: JSON.stringify(DEFAULT_CUSTOMERS_V2) });
  const store = new KiranaKhataStore(storage);

  // 1. Ambiguous Sunita -> returns both candidates
  const sunitaTie = matchCustomerFuzzy('Sunita 500', store.customers);
  assert.equal(sunitaTie.isAmbiguous, true);
  assert.equal(sunitaTie.candidates.length, 2);

  // 2. Landmark disambiguation -> "Mandir ke paas Sunita" resolves unambiguously to Sunita Patil
  const mandirSunita = matchCustomerFuzzy('Mandir ke paas Sunita 250 udhaar', store.customers);
  assert.equal(mandirSunita.isAmbiguous, false);
  assert.equal(mandirSunita.customer.id, 'cust-1');

  // 3. Vadgaon Sunita -> resolves to Sunita Naik
  const vadgaonSunita = matchCustomerFuzzy('Vadgaon Sunita 100 jama', store.customers);
  assert.equal(vadgaonSunita.isAmbiguous, false);
  assert.equal(vadgaonSunita.customer.id, 'cust-10');

  // 4. Multi-script phonetic & minor spelling shifts
  const sureshKn = matchCustomerFuzzy('ಸುರೇಶ್ 200', store.customers);
  assert.equal(sureshKn.isAmbiguous, false);
  assert.equal(sureshKn.customer.id, 'cust-2');

  const laxmiPhonetic = matchCustomerFuzzy('Lakshmi 150', store.customers);
  assert.equal(laxmiPhonetic.isAmbiguous, false);
  assert.equal(laxmiPhonetic.customer.id, 'cust-8');

  const muruganTa = matchCustomerFuzzy('முருகன் 100', store.customers);
  assert.equal(muruganTa.isAmbiguous, false);
  assert.equal(muruganTa.customer.id, 'cust-9');

  // 5. Generic tie detection for ANY new duplicate names (two Sureshs, or close spelling Kiran vs Karan)
  store.addCustomer({ name: 'Suresh Jadhav', area: 'Angol', initialAmount: 100 });
  const sureshTie = matchCustomerFuzzy('Suresh 200', store.customers);
  assert.equal(sureshTie.isAmbiguous, true);
  assert.equal(sureshTie.candidates.length, 2);

  const sureshResolvedByArea = matchCustomerFuzzy('Suresh Tilakwadi 200', store.customers);
  assert.equal(sureshResolvedByArea.isAmbiguous, false);
  assert.equal(sureshResolvedByArea.customer.id, 'cust-2');
});

test('per-customer aliases stored in v3 match cleanly in voice queries across scripts', () => {
  const storage = new MemoryStorage({ [LEGACY_V2_KEY]: JSON.stringify(DEFAULT_CUSTOMERS_V2) });
  const store = new KiranaKhataStore(storage);

  store.addCustomerAlias('cust-9', 'Auto wale Anna');
  const found = matchCustomerFuzzy('Auto wale Anna 300 udhaar', store.customers);
  assert.equal(found.isAmbiguous, false);
  assert.equal(found.customer.id, 'cust-9');

  // Also test Hindi Devanagari spoken alias
  store.addCustomerAlias('cust-5', 'डेयरी भैया');
  const dairyFound = matchCustomerFuzzy('Dairy bhaiya 200', store.customers);
  assert.equal(dairyFound.isAmbiguous, false);
  assert.equal(dairyFound.customer.id, 'cust-5');
});
