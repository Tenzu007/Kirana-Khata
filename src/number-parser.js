/**
 * Kirana Khata - Compositional Multilingual Indian Number Parser
 * Supports Hindi (hi), Kannada (kn), Marathi (mr), Tamil (ta), and English (en)
 * across native Indic scripts, Romanized transliterations, digits, and quarters.
 */

const DEVANAGARI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];
const KANNADA_DIGITS = ['೦', '೧', '೨', '೩', '೪', '೫', '೬', '೭', '೮', '೯'];
const TAMIL_DIGITS = ['௦', '௧', '௨', '௩', '௪', '௫', '௬', '௭', '௮', '௯'];

/** Convert Devanagari, Kannada, and Tamil script digits to ASCII 0-9 */
export function normalizeIndicDigits(text) {
  let out = String(text ?? '');
  for (let i = 0; i <= 9; i++) {
    out = out.split(DEVANAGARI_DIGITS[i]).join(String(i));
    out = out.split(KANNADA_DIGITS[i]).join(String(i));
    out = out.split(TAMIL_DIGITS[i]).join(String(i));
  }
  return out;
}

/** Values 0-99 across Hindi, Marathi, Kannada, Tamil, English (native + Romanized) */
const BASE_NUMBERS = {
  // 0-9
  zero: 0, shunya: 0, sonne: 0, 'शून्य': 0, 'ಸೊನ್ನೆ': 0, 'சுழியம்': 0,
  one: 1, ek: 1, ondu: 1, ondru: 1, onnu: 1, or: 1, oru: 1, 'एक': 1, 'ಒಂದು': 1, 'ಒಂದೂ': 1, 'ஒன்று': 1, 'ஒரு': 1,
  two: 2, do: 2, don: 2, eradu: 2, rendu: 2, irandu: 2, iru: 2, 'दो': 2, 'दोन': 2, 'ಎರಡು': 2, 'ಇನ್ನ': 2, 'இரண்டு': 2, 'ரெண்டு': 2,
  three: 3, teen: 3, tin: 3, muru: 3, mooru: 3, moondru: 3, moonu: 3, 'तीन': 3, 'ಮೂರು': 3, 'மூன்று': 3, 'மூணு': 3,
  four: 4, char: 4, chaar: 4, nalku: 4, naalku: 4, naangu: 4, naalu: 4, 'चार': 4, 'ನಾಲ್ಕು': 4, 'நான்கு': 4, 'நாலு': 4,
  five: 5, panch: 5, paanch: 5, pach: 5, aidu: 5, aindhu: 5, anju: 5, 'पांच': 5, 'पाँच': 5, 'पाच': 5, 'ಐದು': 5, 'ஐந்து': 5, 'அஞ்சு': 5,
  six: 6, chhah: 6, chhe: 6, che: 6, saha: 6, aru: 6, aaru: 6, 'छह': 6, 'छे': 6, 'सहा': 6, 'ಆರು': 6, 'ஆறு': 6,
  seven: 7, saat: 7, sat: 7, elu: 7, yelu: 7, ezhu: 7, 'सात': 7, 'ಏಳು': 7, 'ஏழு': 7,
  eight: 8, aath: 8, ath: 8, entu: 8, ettu: 8, 'आठ': 8, 'ಎಂಟು': 8, 'எட்டு': 8,
  nine: 9, nau: 9, nav: 9, noo: 9, ombattu: 9, onbadhu: 9, 'नौ': 9, 'नऊ': 9, 'ಒಂಬತ್ತು': 9, 'ஒன்பது': 9,

  // 10-19
  ten: 10, das: 10, daha: 10, dahaa: 10, hattu: 10, hatthu: 10, paththu: 10, pathu: 10, 'दस': 10, 'दहा': 10, 'ಹತ್ತು': 10, 'பத்து': 10,
  eleven: 11, gyarah: 11, akra: 11, hannondu: 11, padhinondu: 11, 'ग्यारह': 11, 'अकरा': 11, 'ಹನ್ನೊಂದು': 11, 'பதினொன்று': 11,
  twelve: 12, barah: 12, baara: 12, bara: 12, hanneradu: 12, pannirendu: 12, 'बारह': 12, 'बारा': 12, 'ಹನ್ನೆರಡು': 12, 'பன்னிரண்டு': 12,
  thirteen: 13, terah: 13, tera: 13, hadimuru: 13, padhinmoondru: 13, 'तेरह': 13, 'तेरा': 13, 'ಹದಿಮೂರು': 13, 'பதிமூன்று': 13,
  fourteen: 14, chaudah: 14, chauda: 14, hadinalku: 14, padhinaangu: 14, 'चौदह': 14, 'चौदा': 14, 'ಹದಿನಾಲ್ಕು': 14, 'பதினான்கு': 14,
  fifteen: 15, pandrah: 15, pandhra: 15, hadinaidu: 15, padhinaindhu: 15, 'पंद्रह': 15, 'पंधरा': 15, 'ಹದಿನೈದು': 15, 'பதினைந்து': 15,
  sixteen: 16, solah: 16, sola: 16, hadinaru: 16, padhinaaru: 16, 'सोलह': 16, 'सोळा': 16, 'ಹದಿನಾರು': 16, 'பதினாறு': 16,
  seventeen: 17, satrah: 17, satra: 17, hadinelu: 17, padhinezhu: 17, 'सत्रह': 17, 'सतरा': 17, 'ಹದಿನೇಳು': 17, 'பதினேழு': 17,
  eighteen: 18, atharah: 18, athra: 18, hadinentu: 18, padhinettu: 18, 'अठारह': 18, 'अठरा': 18, 'ಹದಿನೆಂಟು': 18, 'பதினெட்டு': 18,
  nineteen: 19, unnis: 19, unees: 19, ekonis: 19, hattombattu: 19, paththonbadhu: 19, 'उन्नीस': 19, 'एकोणीस': 19, 'ಹತ್ತೊಂಬತ್ತು': 19, 'பத்தொன்பது': 19,

  // 20-99 complete Hindi & Marathi + Kannada/Tamil tens compounds
  twenty: 20, bees: 20, bis: 20, vees: 20, vis: 20, ippattu: 20, irubadhu: 20, irupathu: 20, irubaththu: 20, irubaththi: 20, 'बीस': 20, 'वीस': 20, 'ಇಪ್ಪತ್ತು': 20, 'ಇಪ್ಪತ್ತ': 20, 'இருபது': 20, 'இருபத்தி': 20,
  ikkees: 21, ikkis: 21, ekvis: 21, ippattondu: 21, 'इक्कीस': 21, 'एकवीस': 21, 'ಇಪ್ಪತ್ತೊಂದು': 21, 'இருபத்தொன்று': 21,
  baees: 22, bais: 22, bavis: 22, ippatteradu: 22, 'बाईस': 22, 'बावीस': 22, 'ಇಪ್ಪತ್ತೆರಡು': 22, 'இருபத்திரண்டு': 22,
  teis: 23, tevis: 23, ippattamuru: 23, 'तेईस': 23, 'तेवीस': 23, 'ಇಪ್ಪತ್ತಮೂರು': 23,
  chaubis: 24, chovis: 24, ippatnalku: 24, 'चौबीस': 24, 'चोवीस': 24, 'ಇಪ್ಪತ್ತನಾಲ್ಕು': 24,
  pachees: 25, pachis: 25, pacchees: 25, panchvis: 25, panchvees: 25, ippattaidu: 25, ippattaydu: 25, irubaththenthu: 25, irupathaindhu: 25, irubaththaindhu: 25, 'पच्चीस': 25, 'पंचवीस': 25, 'ಇಪ್ಪತ್ತೈದು': 25, 'இருபத்தைந்து': 25,
  chhabbees: 26, chhabis: 26, savvis: 26, 'छब्बीस': 26, 'सव्वीस': 26,
  sattaees: 27, sattais: 27, sattavis: 27, 'सत्ताईस': 27, 'सत्तावीस': 27,
  atthaees: 28, atthais: 28, atthavis: 28, 'अट्ठाईस': 28, 'अठ्ठावीस': 28,
  untees: 29, ekontis: 29, 'उनतीस': 29, 'एकोणतीस': 29,

  thirty: 30, tees: 30, tis: 30, muvattu: 30, muppadu: 30, muppadhu: 30, muppaththu: 30, muppaththi: 30, 'तीस': 30, 'ಮೂವತ್ತು': 30, 'ಮೂವತ್ತ': 30, 'முப்பது': 30, 'முப்பத்தி': 30,
  iktees: 31, ektis: 31, battees: 32, battis: 32, taitees: 33, tetis: 33, chautees: 34, chautis: 34, paintees: 35, pastis: 35, chhattees: 36, saintees: 37, adtees: 38, untalis: 39,
  'इकतीस': 31, 'बत्तीस': 32, 'तैंतीस': 33, 'चौंतीस': 34, 'पैंतीस': 35, 'पस्तीस': 35, 'छत्तीस': 36, 'सैंतीस': 37, 'अड़तीस': 38, 'उनतालीस': 39,
  muvattaidu: 35, 'ಮೂವತ್ತೈದು': 35, 'முப்பத்தைந்து': 35,

  forty: 40, chalis: 40, chaalees: 40, nalavattu: 40, nalavathu: 40, naarpadhu: 40, naappadhu: 40, naappaththi: 40, 'चालीस': 40, 'चाळीस': 40, 'ನಲವತ್ತು': 40, 'ನಲವತ್ತ': 40, 'நாற்பது': 40, 'நாற்பத்தி': 40,
  iktalis: 41, bayalis: 42, taitalis: 43, chavalis: 44, paitalis: 45, paintalis: 45, panchechalis: 45, chhiyalis: 46, saintalis: 47, adtalis: 48, unchas: 49,
  'इकतालीस': 41, 'बयालीस': 42, 'तैंतालीस': 43, 'चवालीस': 44, 'पैंतालीस': 45, 'पंचेचाळीस': 45, 'छियालीस': 46, 'सैंतालीस': 47, 'अड़तालीस': 48, 'उनचास': 49,
  nalavattaidu: 45, 'ನಲವತ್ತೈದು': 45, 'நாற்பத்தைந்து': 45,

  fifty: 50, pachaas: 50, pachas: 50, pannas: 50, pannaas: 50, aivattu: 50, aivathu: 50, aimbadhu: 50, aimbathu: 50, aimbaththi: 50, 'पचास': 50, 'पन्नास': 50, 'ಐವತ್ತು': 50, 'ಐವತ್ತ': 50, 'ஐம்பது': 50, 'ஐம்பத்தி': 50,
  ikyavan: 51, bavan: 52, tirpan: 53, chauvan: 54, pachpan: 55, panchavan: 55, chhappan: 56, sattavan: 57, atthavan: 58, unsath: 59,
  'इक्यावन': 51, 'बावन': 52, 'तिरेपन': 53, 'चौवन': 54, 'पचपन': 55, 'पंचावन': 55, 'छप्पन': 56, 'सत्तावन': 57, 'अट्ठावन': 58, 'उनसठ': 59,
  aivattaidu: 55, 'ಐವತ್ತೈದು': 55, 'ஐம்பத்தைந்து': 55,

  sixty: 60, saath: 60, sath: 60, aravattu: 60, arubadhu: 60, arubathu: 60, aruvathu: 60, 'साठ': 60, 'ಅರವತ್ತು': 60, 'அறுபது': 60, 'அறுபத்தி': 60,
  iksath: 61, basath: 62, tirsath: 63, chausath: 64, painsath: 65, pasasht: 65, chhiyasath: 66, sadsath: 67, adsath: 68, unhattar: 69,
  'इकसठ': 61, 'बासठ': 62, 'तिरेसठ': 63, 'चौंसठ': 64, 'पैंसठ': 65, 'पासष्ट': 65, 'छियासठ': 66, 'सड़सठ': 67, 'अड़सठ': 68, 'उनहत्तर': 69,
  'ಅರವತ್ತೈದು': 65,

  seventy: 70, sattar: 70, eppattu: 70, ezhubadhu: 70, ezhubathu: 70, 'सत्तर': 70, 'ಎಪ್ಪತ್ತು': 70, 'எழுபது': 70, 'எழுபத்தி': 70,
  ikhattar: 71, bahattar: 72, tihattar: 73, chauhattar: 74, pichattar: 75, pachhattar: 75, panchyattar: 75, chhihattar: 76, satattar: 77, athattar: 78, unyasi: 79,
  'इकहत्तर': 71, 'बहत्तर': 72, 'तिहत्तर': 73, 'चौहत्तर': 74, 'पचहत्तर': 75, 'पंच्याहत्तर': 75, 'छिहत्तर': 76, 'सतहत्तर': 77, 'अठहत्तर': 78, 'उनासी': 79,
  eppattaidu: 75, ezhubaththaindhu: 75, 'ಎಪ್ಪತ್ತೈದು': 75, 'எழுபத்தைந்து': 75,

  eighty: 80, assi: 80, aishi: 80, ainshi: 80, embattu: 80, enbadhu: 80, enbathu: 80, enbaththi: 80, 'अस्सी': 80, 'ऐंशी': 80, 'ಎಂಬತ್ತು': 80, 'ಎಂಬತ್ತ': 80, 'எண்பது': 80, 'எண்பத்தி': 80,
  ikyasi: 81, bayasi: 82, tirasi: 83, chaurasi: 84, pachasi: 85, pichyasi: 85, pachyasi: 85, panchyashi: 85, chhiyasi: 86, satasi: 87, athasi: 88, navasi: 89,
  'इक्यासी': 81, 'बयासी': 82, 'तिरासी': 83, 'चौरासी': 84, 'पचासी': 85, 'पंच्याऐंशी': 85, 'छियासी': 86, 'सत्तासी': 87, 'अठासी': 88, 'नवासी': 89,
  embattaidu: 85, enbaththaindhu: 85, 'ಎಂಬತ್ತೈದು': 85, 'எண்பத்தைந்து': 85,

  ninety: 90, nabbe: 90, navvad: 90, tombattu: 90, thombattu: 90, thonnooru: 90, 'नब्बे': 90, 'नव्वद': 90, 'ತೊಂಬತ್ತು': 90, 'தொண்ணூறு': 90, 'தொண்ணூற்றி': 90,
  ikyanve: 91, banve: 92, tiranve: 93, chauranve: 94, panchanve: 95, panchanav: 95, chhiyanve: 96, satanve: 97, athanve: 98, ninyanve: 99,
  'इक्यानवे': 91, 'बानवे': 92, 'तिरानवे': 93, 'चौरानवे': 94, 'पचानवे': 95, 'पंच्याण्णव': 95, 'छियानवे': 96, 'सत्तानवे': 97, 'अट्ठानवे': 98, 'निन्यानवे': 99,
  tombattaidu: 95, 'ತೊಂಬತ್ತೈದು': 95,

  // Prefix forms for Hindi/Marathi compound numbers (e.g. "ippatt aidu", "ippattaidu")
  ippatta: 20, muvatta: 30, nalavatta: 40, aivatta: 50, aravatta: 60, eppatta: 70, embatta: 80, tombatta: 90
};

/** Pre-fused hundreds words in Marathi, Kannada, Tamil (100..900) */
const FUSED_HUNDREDS = {
  // Marathi -she
  shambhar: 100, 'शंभर': 100,
  donshe: 200, 'दोनशे': 200,
  teenshe: 300, 'तीनशे': 300,
  charshe: 400, 'चारशे': 400,
  pachshe: 500, paachshe: 500, pancheshe: 500, 'पाचशे': 500,
  sahashe: 600, 'सहाशे': 600,
  saatshe: 700, 'सातशे': 700,
  aathshe: 800, 'आठशे': 800,
  navshe: 900, 'नऊशे': 900,

  // Kannada -nuru / -nura
  innuru: 200, innura: 200, innooru: 200, 'ಇನ್ನೂರು': 200, 'ಇನ್ನೂರ': 200,
  munnuru: 300, munnura: 300, munnooru: 300, 'ಮುನ್ನೂರು': 300, 'ಮುನ್ನೂರ': 300,
  nanuru: 400, nanura: 400, nalnuru: 400, naanuru: 400, 'ನಾನೂರು': 400, 'ನಾನೂರ': 400,
  ainuru: 500, ainura: 500, ainooru: 500, 'ಐನೂರು': 500, 'ಐನೂರ': 500,
  arnuru: 600, arnura: 600, aaranuru: 600, 'ಆರನೂರು': 600, 'ಆರನೂರ': 600,
  elnuru: 700, elnura: 700, elunuru: 700, 'ಏಳುನೂರು': 700, 'ಏಳುನೂರ': 700,
  entnuru: 800, entnura: 800, entunuru: 800, 'ಎಂಟುನೂರು': 800, 'ಎಂಟುನೂರ': 800,
  ombainuru: 900, ombainura: 900, 'ಒಂಬೈನೂರು': 900, 'ಒಂಬೈನೂರ': 900,

  // Tamil -nooru / -nootru
  irunooru: 200, irunootru: 200, irunoortru: 200, 'இருநூறு': 200, 'இருநூற்று': 200,
  munnooru_ta: 300, munnootru: 300, 'முந்நூறு': 300, 'முந்நூற்று': 300,
  naanooru: 400, naanootru: 400, 'நானூறு': 400, 'நானூற்று': 400,
  ainooru: 500, ainoortru: 500, ainootru: 500, 'ஐந்நூறு': 500, 'ஐந்நூற்று': 500,
  aranooru: 600, aranootru: 600, 'அறுநூறு': 600, 'அறுநூற்று': 600,
  ezhunooru: 700, ezhunootru: 700, 'எழுநூறு': 700, 'எழுநூற்று': 700,
  ennooru: 800, ennootru: 800, 'எண்ணூறு': 800, 'எண்ணூற்று': 800,
  thollaayiram: 900, thollayiram: 900, 'தொள்ளாயிரம்': 900, 'தொள்ளாயிரத்து': 900,

  // Tamil 100+ connector & Kannada 100+ connector
  nootru: 100, 'நூற்று': 100,
  nura: 100, noora: 100, 'ನೂರ': 100
};

/** Scale multipliers */
const HUNDRED_WORDS = new Set(['hundred', 'sau', 'so', 'she', 'nuru', 'nooru', 'nooru', 'सौ', 'शे', 'ನೂರು', 'நூறு']);
const THOUSAND_WORDS = new Set([
  'thousand', 'hazaar', 'hazar', 'hajar',
  'savira', 'saavira', 'savirada', 'saavirada',
  'aayiram', 'aayiraththu', 'ayiram',
  'हजार', 'हज़ार', 'ಸಾವಿರ', 'ಸಾವಿರದ', 'ಆಯிரம்', 'ಆಯிரத்து', 'ஆயிரம்', 'ஆயிரத்து'
]);

/** Fused Tamil/Kannada thousand compounds like "rendayiram" = 2000 */
const FUSED_THOUSANDS = {
  oraayiram: 1000, 'ஓராயிரம்': 1000,
  rendayiram: 2000, irandaayiram: 2000, 'இரண்டாயிரம்': 2000,
  moonraayiram: 3000, 'மூன்றாயிரம்': 3000,
  naalaayiram: 4000, 'நாலாயிரம்': 4000,
  aindhaayiram: 5000, 'ஐந்தாயிரம்': 5000
};

/** Fractional / quarter markers */
const FRACTION_PREFIX = {
  sava: 0.25, sawwa: 0.25, savva: 0.25, 'सवा': 0.25, 'सव्वा': 0.25, 'ಸವಾ': 0.25,
  paune: -0.25, pawne: -0.25, pavne: -0.25, paavne: -0.25, 'पौने': -0.25, 'पावणे': -0.25,
  sadhe: 0.5, sade: 0.5, saadhe: 0.5, 'साढ़े': 0.5, 'साडे': 0.5
};

const STANDALONE_FRACTIONS = {
  dedh: 1.5, did: 1.5, didshe: 1.5, 'डेढ़': 1.5, 'दीड': 1.5, 'दीडशे': 1.5, ondovare: 1.5, 'ಒಂದೂವರೆ': 1.5, ondrai: 1.5, ondrarai: 1.5, 'ஒன்றரை': 1.5,
  dhai: 2.5, adich: 2.5, adichshe: 2.5, 'ढाई': 2.5, 'अडीच': 2.5, 'अडीचशे': 2.5, eraduvare: 2.5, 'ಎರಡೂವರೆ': 2.5, irandarai: 2.5, 'இரண்டரை': 2.5,
  muruvare: 3.5, 'ಮೂರುವರೆ': 3.5, moondrarai: 3.5, 'மூன்றரை': 3.5,
  nalkuvare: 4.5, 'ನಾಲ್ಕೂವರೆ': 4.5, aiduvare: 5.5, 'ಐದೂವರೆ': 5.5
};

const FIXED_COLLOQUIAL_PHRASES = [
  [/(?<![\p{L}\p{M}])(?:paune\s+sau|पाऊणशे|पौने\s+सौ|mukkaal\s+nooru)(?![\p{L}\p{M}])/iu, 75],
  [/(?<![\p{L}\p{M}])(?:sava\s+sau|sawwashe|सव्वाशे|सवा\s+सौ|ಸವಾ\s+ನೂರು)(?![\p{L}\p{M}])/iu, 125],
  [/(?<![\p{L}\p{M}])(?:dedh\s+sau|dedhsau|didshe|डेढ़\s+सौ|दीडशे)(?![\p{L}\p{M}])/iu, 150],
  [/(?<![\p{L}\p{M}])(?:paune\s+do\s+sau|pawne\s+don\s+she|पौने\s+दो\s+सौ|पावणे\s+दोनशे)(?![\p{L}\p{M}])/iu, 175],
  [/(?<![\p{L}\p{M}])(?:sava\s+do\s+sau|sawwa\s+do\s+sau|sawwa\s+don\s+she|सव्वा\s+दोनशे|सवा\s+दो\s+सौ|ಸವಾ\s+ಇನ್ನೂರು)(?![\p{L}\p{M}])/iu, 225],
  [/(?<![\p{L}\p{M}])(?:dhai\s+sau|dhaisau|adichshe|ढाई\s+सौ|अडीचशे)(?![\p{L}\p{M}])/iu, 250],
  [/(?<![\p{L}\p{M}])(?:paune\s+teen\s+sau|पौने\s+तीन\s+सौ|पावणे\s+तीनशे)(?![\p{L}\p{M}])/iu, 275],
  [/(?<![\p{L}\p{M}])(?:sava\s+teen\s+sau|सवा\s+तीन\s+सौ|सव्वा\s+तीनशे)(?![\p{L}\p{M}])/iu, 325],
  [/(?<![\p{L}\p{M}])(?:sadhe\s+teen\s+sau|साढ़े\s+तीन\s+सौ|साडे\s+तीनशे)(?![\p{L}\p{M}])/iu, 350],
  [/(?<![\p{L}\p{M}])(?:teen\s+sau\s+chalis|तीन\s+सौ\s+चालीस)(?![\p{L}\p{M}])/iu, 340],
  [/(?<![\p{L}\p{M}])(?:paune\s+char\s+sau|पौने\s+चार\s+सौ|पावणे\s+चारशे)(?![\p{L}\p{M}])/iu, 375],
  [/(?<![\p{L}\p{M}])(?:sava\s+char\s+sau|सवा\s+चार\s+सौ|सव्वा\s+चारशे)(?![\p{L}\p{M}])/iu, 425],
  [/(?<![\p{L}\p{M}])(?:sadhe\s+char\s+sau|साढ़े\s+चार\s+सौ|साडे\s+चारशे)(?![\p{L}\p{M}])/iu, 450],
  [/(?<![\p{L}\p{M}])(?:sadhe\s+(?:panch|paanch)\s+sau|साढ़े\s+पांच\s+सौ|साडे\s+पाचशे)(?![\p{L}\p{M}])/iu, 550]
];

const CONNECTOR_TOKENS = new Set(['and', 'da', 'ka', 'ke', 'rupaye', 'rupees', 'rupee', 'rs', 'inr']);

function tokenize(text) {
  return text
    .replace(/(\d),(?=\d{3}\b)/g, '$1') // 1,525 -> 1525
    .split(/[^\p{L}\p{M}\p{N}.]+/u)
    .filter(Boolean);
}

function isNumericLiteral(tok) {
  return /^\d+(?:\.\d+)?$/.test(tok);
}

function parseTokenRun(tokens) {
  if (!tokens.length) return 0;

  // Handle leading quarter modifiers cleanly (e.g. ["sava", "do", "sau"], ["dedh", "hazaar"], ["sadhe", "3", "sau"])
  const first = tokens[0];
  if (first in STANDALONE_FRACTIONS) {
    const frac = STANDALONE_FRACTIONS[first];
    const scaleTok = tokens[1];
    if (scaleTok && THOUSAND_WORDS.has(scaleTok)) return Math.round(frac * 1000);
    if (scaleTok && HUNDRED_WORDS.has(scaleTok)) return Math.round(frac * 100);
    // e.g. "adichshe" was already handled; plain "dedh" without unit defaults to 150 only if paired, else ignore tiny
    return Math.round(frac * 100);
  }

  if (first in FRACTION_PREFIX) {
    const mod = FRACTION_PREFIX[first];
    let baseCount = 1;
    let scaleIdx = 1;

    if (tokens[1]) {
      if (tokens[1] in FUSED_HUNDREDS) {
        // e.g. "sava innuru" -> (2 + 0.25) * 100 = 225
        const hundredsVal = FUSED_HUNDREDS[tokens[1]] / 100;
        return Math.round((hundredsVal + mod) * 100);
      }
      if (isNumericLiteral(tokens[1])) {
        baseCount = parseFloat(tokens[1]);
        scaleIdx = 2;
      } else if (tokens[1] in BASE_NUMBERS) {
        baseCount = BASE_NUMBERS[tokens[1]];
        scaleIdx = 2;
      }
    }

    const scaleTok = tokens[scaleIdx];
    const multiplier = scaleTok && THOUSAND_WORDS.has(scaleTok) ? 1000 : 100;
    return Math.round((baseCount + mod) * multiplier);
  }

  let total = 0;
  let current = 0;
  let hasDigitOrWord = false;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (CONNECTOR_TOKENS.has(tok)) continue;

    if (tok in FUSED_THOUSANDS) {
      total += FUSED_THOUSANDS[tok];
      hasDigitOrWord = true;
      continue;
    }

    if (tok in FUSED_HUNDREDS) {
      current += FUSED_HUNDREDS[tok];
      hasDigitOrWord = true;
      continue;
    }

    if (isNumericLiteral(tok)) {
      const val = parseFloat(tok);
      // Skip 10-digit phone numbers or 7+ digit IDs
      if (tok.replace(/\D/g, '').length >= 7) continue;
      current += val;
      hasDigitOrWord = true;
      continue;
    }

    if (tok in BASE_NUMBERS) {
      current += BASE_NUMBERS[tok];
      hasDigitOrWord = true;
      continue;
    }

    if (HUNDRED_WORDS.has(tok)) {
      current = (current || 1) * 100;
      hasDigitOrWord = true;
      continue;
    }

    if (THOUSAND_WORDS.has(tok)) {
      total += (current || 1) * 1000;
      current = 0;
      hasDigitOrWord = true;
    }
  }

  return hasDigitOrWord ? Math.round(total + current) : 0;
}

function isNumberToken(tok) {
  if (isNumericLiteral(tok)) {
    return tok.replace(/\D/g, '').length < 7;
  }
  return (
    tok in BASE_NUMBERS ||
    tok in FUSED_HUNDREDS ||
    tok in FUSED_THOUSANDS ||
    tok in FRACTION_PREFIX ||
    tok in STANDALONE_FRACTIONS ||
    HUNDRED_WORDS.has(tok) ||
    THOUSAND_WORDS.has(tok)
  );
}

/**
 * Extract spoken/written monetary amount from multilingual voice text.
 * Evaluates fixed colloquial idioms and compositional token runs before numeric fallback.
 */
export function parseSpokenAmount(rawText) {
  if (!rawText) return 0;
  const text = normalizeIndicDigits(String(rawText)).toLowerCase().trim();

  // 1. Check exact colloquial quarter expressions first
  for (const [pattern, value] of FIXED_COLLOQUIAL_PHRASES) {
    if (pattern.test(text)) return value;
  }

  // 2. Scan contiguous number-word/digit runs (preserving connectors like "and", "rupees" inside runs)
  const rawTokens = tokenize(text);
  const runs = [];
  let activeRun = [];

  for (let i = 0; i < rawTokens.length; i++) {
    const tok = rawTokens[i];
    if (isNumberToken(tok)) {
      activeRun.push(tok);
    } else if (
      activeRun.length > 0 &&
      CONNECTOR_TOKENS.has(tok) &&
      i + 1 < rawTokens.length &&
      isNumberToken(rawTokens[i + 1])
    ) {
      activeRun.push(tok);
    } else if (activeRun.length > 0) {
      runs.push(activeRun);
      activeRun = [];
    }
  }
  if (activeRun.length > 0) runs.push(activeRun);

  const temporalUnitNext = new Set(['din', 'day', 'days', 'tarikh', 'date', 'baje', 'hafte', 'week', 'weeks', 'mahine', 'month', 'saal', 'year']);
  for (let i = 0; i < runs.length; i++) {
    const val = parseTokenRun(runs[i]);
    if (val > 0) {
      // If small count (< 32) sits right before a temporal word and another amount run exists later, prefer the real amount
      const lastTok = runs[i][runs[i].length - 1];
      const tokIdx = rawTokens.indexOf(lastTok);
      const nextTok = tokIdx >= 0 ? rawTokens[tokIdx + 1] : '';
      if (val <= 31 && temporalUnitNext.has(nextTok) && i < runs.length - 1) {
        continue;
      }
      return val;
    }
  }

  return 0;
}
