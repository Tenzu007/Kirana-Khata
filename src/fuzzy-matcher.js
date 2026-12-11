/**
 * Kirana Khata - Generalized Indic Phonetic + Levenshtein Customer Matcher
 * Matches on first name, surname, landmark (`area`), and per-customer `aliases[]`
 * across English, Hindi/Marathi (Devanagari), Kannada, and Tamil scripts.
 * Never guesses on close ties — triggers disambiguation candidates instead.
 */

const INDIC_BLOCKS = [
  // Devanagari base 0x0900
  {
    base: 0x0900,
    vowels: {
      0x05: 'a', 0x06: 'aa', 0x07: 'i', 0x08: 'ii', 0x09: 'u', 0x0a: 'uu',
      0x0b: 'ri', 0x0f: 'e', 0x10: 'ai', 0x11: 'o', 0x13: 'o', 0x14: 'au'
    },
    matras: {
      0x3e: 'a', 0x3f: 'i', 0x40: 'i', 0x41: 'u', 0x42: 'u', 0x43: 'ri',
      0x45: 'e', 0x46: 'e', 0x47: 'e', 0x48: 'ai', 0x49: 'o', 0x4a: 'o', 0x4b: 'o', 0x4c: 'au'
    },
    virama: 0x4d,
    nasals: new Set([0x01, 0x02, 0x03]),
    nukta: 0x3c,
    consonants: {
      0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'n',
      0x1a: 'ch', 0x1b: 'chh', 0x1c: 'j', 0x1d: 'jh', 0x1e: 'n',
      0x1f: 't', 0x20: 'th', 0x21: 'd', 0x22: 'dh', 0x23: 'n',
      0x24: 't', 0x25: 'th', 0x26: 'd', 0x27: 'dh', 0x28: 'n', 0x29: 'n',
      0x2a: 'p', 0x2b: 'ph', 0x2c: 'b', 0x2d: 'bh', 0x2e: 'm',
      0x2f: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l', 0x33: 'l', 0x34: 'l', 0x35: 'v',
      0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h',
      0x58: 'k', 0x59: 'kh', 0x5a: 'g', 0x5b: 'z', 0x5c: 'd', 0x5d: 'dh', 0x5e: 'f', 0x5f: 'y'
    }
  },
  // Kannada base 0x0C80
  {
    base: 0x0c80,
    vowels: {
      0x05: 'a', 0x06: 'aa', 0x07: 'i', 0x08: 'ii', 0x09: 'u', 0x0a: 'uu',
      0x0b: 'ri', 0x0e: 'e', 0x0f: 'e', 0x10: 'ai', 0x12: 'o', 0x13: 'o', 0x14: 'au'
    },
    matras: {
      0x3e: 'a', 0x3f: 'i', 0x40: 'i', 0x41: 'u', 0x42: 'u', 0x43: 'ri',
      0x46: 'e', 0x47: 'e', 0x48: 'ai', 0x4a: 'o', 0x4b: 'o', 0x4c: 'au'
    },
    virama: 0x4d,
    nasals: new Set([0x02, 0x03]),
    nukta: 0x3c,
    consonants: {
      0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'n',
      0x1a: 'ch', 0x1b: 'chh', 0x1c: 'j', 0x1d: 'jh', 0x1e: 'n',
      0x1f: 't', 0x20: 'th', 0x21: 'd', 0x22: 'dh', 0x23: 'n',
      0x24: 't', 0x25: 'th', 0x26: 'd', 0x27: 'dh', 0x28: 'n',
      0x2a: 'p', 0x2b: 'ph', 0x2c: 'b', 0x2d: 'bh', 0x2e: 'm',
      0x2f: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l', 0x33: 'l', 0x35: 'v',
      0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h', 0x5e: 'f'
    }
  },
  // Tamil base 0x0B80
  {
    base: 0x0b80,
    vowels: {
      0x05: 'a', 0x06: 'aa', 0x07: 'i', 0x08: 'ii', 0x09: 'u', 0x0a: 'uu',
      0x0e: 'e', 0x0f: 'e', 0x10: 'ai', 0x12: 'o', 0x13: 'o', 0x14: 'au'
    },
    matras: {
      0x3e: 'a', 0x3f: 'i', 0x40: 'i', 0x41: 'u', 0x42: 'u',
      0x46: 'e', 0x47: 'e', 0x48: 'ai', 0x4a: 'o', 0x4b: 'o', 0x4c: 'au'
    },
    virama: 0x4d,
    nasals: new Set([0x02, 0x03]),
    nukta: 0x00,
    consonants: {
      0x15: 'k', 0x19: 'ng',
      0x1a: 's', 0x1c: 'j', 0x1e: 'nj',
      0x1f: 't', 0x23: 'n',
      0x24: 't', 0x28: 'n', 0x29: 'n',
      0x2a: 'p', 0x2e: 'm',
      0x2f: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l', 0x33: 'l', 0x34: 'zh', 0x35: 'v',
      0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h'
    }
  }
];

/** Transliterate Devanagari, Kannada, or Tamil text into a syllable-aware Latin string */
export function transliterateIndicToLatin(input) {
  const str = String(input ?? '').toLowerCase();
  let out = '';

  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    const block = INDIC_BLOCKS.find((b) => code >= b.base && code <= b.base + 0x7f);
    if (!block) {
      out += str[i];
      continue;
    }

    const offset = code - block.base;
    if (offset in block.vowels) {
      out += block.vowels[offset];
      continue;
    }

    if (block.nasals.has(offset)) {
      out += 'n';
      continue;
    }

    if (offset in block.consonants) {
      out += block.consonants[offset];
      let nextOffset = i + 1 < str.length ? str.charCodeAt(i + 1) - block.base : -1;
      if (nextOffset === block.nukta) {
        i++;
        nextOffset = i + 1 < str.length ? str.charCodeAt(i + 1) - block.base : -1;
      }

      if (nextOffset === block.virama) {
        i++; // Explicit halant drops inherent 'a'
      } else if (nextOffset in block.matras) {
        out += block.matras[nextOffset];
        i++;
      } else {
        // Add inherent 'a' only if followed by another Indic letter inside the word (prevents trailing schwa like 'ramesha')
        const isNextSameScript = nextOffset >= 0 && nextOffset <= 0x7f && !(nextOffset in block.matras);
        if (isNextSameScript) out += 'a';
      }
      continue;
    }

    if (offset in block.matras) {
      out += block.matras[offset];
    }
  }

  return out;
}

/** Canonicalize Indian spelling & acoustic variants (e.g., Suneeta/Sunitha -> sunit) */
export function indianPhoneticKey(word) {
  let s = transliterateIndicToLatin(word)
    .replace(/[^a-z]/g, '')
    .toLowerCase();
  if (!s) return '';

  // Map common Indian consonant/vowel variants
  s = s
    .replace(/ksh|x/g, 'ks')
    .replace(/ph/g, 'f')
    .replace(/bh/g, 'b')
    .replace(/dh/g, 'd')
    .replace(/th/g, 't')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/jh/g, 'j')
    .replace(/chh/g, 'ch')
    .replace(/sh/g, 's')
    .replace(/v/g, 'w')
    .replace(/q/g, 'k')
    .replace(/z/g, 'j')
    .replace(/ee|ii|ea|iy/g, 'i')
    .replace(/oo|uu/g, 'u')
    .replace(/au|ou/g, 'o')
    .replace(/ai|ae|ei/g, 'e')
    .replace(/aa/g, 'a')
    .replace(/(.)\1+/g, '$1'); // collapse repeated chars: mulla -> mula, pattil -> patil

  // Collapse schwa/y glide variations commonly seen in Indic <-> English phonetic spelling (e.g. डेयरी <-> dairy, Nayak <-> Naik)
  s = s.replace(/eya/g, 'e').replace(/iya/g, 'i').replace(/aya/g, 'ai').replace(/ayi/g, 'ai');

  // Optional trailing 'a' trimming for 5+ char words (sunita/sunit, irfana/irfan, naika/naik)
  if (s.length >= 5 && s.endsWith('a')) {
    s = s.slice(0, -1);
  }
  return s;
}

/** Classic Levenshtein edit distance */
export function levenshtein(a, b) {
  const s = String(a ?? '');
  const t = String(b ?? '');
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;

  const prev = new Array(t.length + 1);
  const curr = new Array(t.length + 1);
  for (let j = 0; j <= t.length; j++) prev[j] = j;

  for (let i = 1; i <= s.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= t.length; j++) prev[j] = curr[j];
  }
  return prev[t.length];
}

function similarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 0;
  return Math.max(0, 1 - levenshtein(a, b) / maxLen);
}

/** Command & filler words stripped before isolating entity/landmark tokens */
const COMMAND_STOP_WORDS = new Set([
  'ne', 'ko', 'ka', 'ke', 'ki', 'se', 'me', 'mein', 'pe', 'par', 'tak', 'aur', 'toh', 'to', 'hai', 'hain', 'tha', 'the',
  'udhaar', 'udhar', 'credit', 'jama', 'jam', 'paid', 'diye', 'diya', 'de', 'saaman', 'saman', 'samagri', 'mal', 'liya', 'liye',
  'rupaye', 'rupaiye', 'rupees', 'rupee', 'rs', 'inr', 'money', 'paisa', 'paise', 'baaki', 'baki', 'hisab', 'pichla', 'pichhla', 'batao',
  'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'ravivar', 'kal', 'parso', 'aaj', 'today', 'tomorrow',
  'yaad', 'dilao', 'remind', 'reminder', 'nenapisi', 'aathvan', 'karo', 'badal', 'badalke', 'change', 'edit', 'update', 'entry', 'aakhri', 'hatao', 'delete',
  'sau', 'hazaar', 'hazar', 'sava', 'paune', 'sadhe', 'dedh', 'dhai', 'do', 'ek', 'teen', 'char', 'paanch', 'panch',
  'avaru', 'avara', 'ge', 'inda', 'kodu', 'kottaru', 'hyacha', 'la', 'kade', 'dile', 'aale', 'kadan', 'varavu',
  'near', 'from', 'for', 'add', 'alias', 'upnaam', 'rakho', 'jodo', 'naam'
]);

const AREA_STOP_WORDS = new Set(['near', 'ke', 'ki', 'ka', 'paas', 'wali', 'wale', 'in', 'at', 'road', 'area']);

function extractCleanTokens(rawText) {
  const latin = transliterateIndicToLatin(rawText)
    .replace(/\d+/g, ' ')
    .replace(/[^\w\s]/g, ' ')
    .toLowerCase();

  return latin
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !COMMAND_STOP_WORDS.has(tok));
}

function tokenPairScore(queryTok, targetTok) {
  if (!queryTok || !targetTok) return 0;
  if (queryTok === targetTok) return 1.0;

  const pQuery = indianPhoneticKey(queryTok);
  const pTarget = indianPhoneticKey(targetTok);
  if (!pQuery || !pTarget) return 0;
  if (pQuery === pTarget) return 0.96;

  // Prefix boost for spoken abbreviations or slightly clipped endings
  if (pTarget.startsWith(pQuery) && pQuery.length >= 3) {
    return Math.max(0.84, pQuery.length / pTarget.length);
  }

  const simRaw = similarity(queryTok, targetTok);
  const simPhon = similarity(pQuery, pTarget);
  const best = Math.max(simRaw, simPhon);

  // Guard short tokens against noisy false positives while tolerating regional phonetic spelling shifts
  const minLen = Math.min(queryTok.length, targetTok.length);
  if (minLen <= 2) return best >= 0.9 ? best : 0;
  if (minLen <= 4) return best >= 0.74 ? best : 0;
  return best >= 0.68 ? best : 0;
}

/** Score a single customer against pre-extracted query tokens & normalized phrase */
export function scoreCustomer(rawQuery, customer) {
  const queryTokens = extractCleanTokens(rawQuery);
  const queryPhrasePhon = queryTokens.map(indianPhoneticKey).join(' ').trim();
  if (queryTokens.length === 0) return { score: 0, matchedField: null, details: {} };

  const nameTokens = transliterateIndicToLatin(customer.name).toLowerCase().split(/\s+/).filter(Boolean);
  const firstName = nameTokens[0] || '';
  const lastName = nameTokens.slice(1).join(' ');
  const areaTokens = transliterateIndicToLatin(customer.area || '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((tok) => tok.length >= 2 && !AREA_STOP_WORDS.has(tok));

  // 1. Score first name & surname independently
  let firstScore = 0;
  let lastScore = 0;
  for (const qt of queryTokens) {
    if (firstName) firstScore = Math.max(firstScore, tokenPairScore(qt, firstName));
    if (lastName) {
      for (const lt of lastName.split(/\s+/)) {
        lastScore = Math.max(lastScore, tokenPairScore(qt, lt));
      }
    }
  }

  // 2. Score landmark (`area`) tokens & overlap
  let areaScore = 0;
  let areaMatchedCount = 0;
  for (const at of areaTokens) {
    let bestForAreaTok = 0;
    for (const qt of queryTokens) {
      bestForAreaTok = Math.max(bestForAreaTok, tokenPairScore(qt, at));
    }
    if (bestForAreaTok >= 0.78) {
      areaMatchedCount++;
      areaScore += bestForAreaTok;
    }
  }
  const avgAreaScore = areaMatchedCount > 0 ? Math.min(0.95, areaScore / areaMatchedCount) : 0;

  // 3. Score per-customer aliases (both full-phrase and token overlap)
  let bestAliasScore = 0;
  for (const alias of customer.aliases || []) {
    const aliasTokens = extractCleanTokens(alias);
    if (aliasTokens.length === 0) continue;

    const aliasPhonPhrase = aliasTokens.map(indianPhoneticKey).join(' ');
    if (queryPhrasePhon && aliasPhonPhrase && queryPhrasePhon.includes(aliasPhonPhrase)) {
      bestAliasScore = Math.max(bestAliasScore, 1.08);
      continue;
    }

    const phraseSim = similarity(queryPhrasePhon, aliasPhonPhrase);
    let hits = 0;
    let sum = 0;
    for (const at of aliasTokens) {
      let best = 0;
      for (const qt of queryTokens) best = Math.max(best, tokenPairScore(qt, at));
      if (best >= 0.78) {
        hits++;
        sum += best;
      }
    }
    const coverage = hits / aliasTokens.length;
    const tokenBased = coverage >= 0.6 ? (sum / aliasTokens.length) * (0.75 + 0.3 * coverage) : 0;
    bestAliasScore = Math.max(bestAliasScore, phraseSim >= 0.75 ? phraseSim * 1.05 : 0, tokenBased);
  }

  // Combine signals: firstName + optional surname/area disambiguation boost, OR strong alias/area match
  let totalScore = 0;
  let matchedField = 'none';

  if (bestAliasScore >= 0.75) {
    totalScore = bestAliasScore;
    matchedField = 'alias';
  }

  // Primary name scoring: single matching firstName (~0.84), boosted up to 1.08 if surname OR landmark also matches!
  if (firstScore >= 0.74) {
    let nameComposite = firstScore * 0.86;
    if (lastScore >= 0.78) nameComposite += lastScore * 0.22;
    if (avgAreaScore >= 0.78) nameComposite += avgAreaScore * 0.16;
    if (nameComposite > totalScore) {
      totalScore = nameComposite;
      matchedField = lastScore >= 0.78 ? 'fullName' : avgAreaScore >= 0.78 ? 'name+area' : 'firstName';
    }
  } else if (lastScore >= 0.85) {
    const surOnly = lastScore * 0.82 + (avgAreaScore >= 0.78 ? avgAreaScore * 0.14 : 0);
    if (surOnly > totalScore) {
      totalScore = surOnly;
      matchedField = 'surname';
    }
  } else if (avgAreaScore >= 0.82) {
    const areaOnly = avgAreaScore * 0.84;
    if (areaOnly > totalScore) {
      totalScore = areaOnly;
      matchedField = 'area';
    }
  }

  return {
    score: Number(totalScore.toFixed(4)),
    matchedField,
    details: { firstScore, lastScore, avgAreaScore, bestAliasScore }
  };
}

/**
 * Find the best matching customer or return ambiguity candidates when top two tie closely.
 * Returns:
 * - null if no customer clears confidence threshold
 * - { isAmbiguous: false, customer, score, matchedField }
 * - { isAmbiguous: true, candidates: Customer[], scored }
 */
export function matchCustomerFuzzy(rawQuery, customers, { minScore = 0.68, tieMargin = 0.1 } = {}) {
  if (!rawQuery || !Array.isArray(customers) || customers.length === 0) return null;

  const scored = customers
    .map((customer) => ({
      customer,
      ...scoreCustomer(rawQuery, customer)
    }))
    .filter((entry) => entry.score >= minScore)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) return null;

  const top = scored[0];
  const closeContenders = scored.filter((entry) => top.score - entry.score < tieMargin);

  if (closeContenders.length > 1) {
    return {
      isAmbiguous: true,
      candidates: closeContenders.slice(0, 4).map((e) => e.customer),
      scored: closeContenders
    };
  }

  return {
    isAmbiguous: false,
    customer: top.customer,
    score: top.score,
    matchedField: top.matchedField
  };
}
