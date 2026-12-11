/**
 * Kirana Khata - Voice-First Credit (Udhaar) Ledger (Phase 1: Data Foundation)
 * Designed for Ramesh, kirana store owner in Belagavi.
 * Zero typing required. Works offline with versioned v3 localStorage ledger.
 */

import { KiranaKhataStore } from './src/store.js';
import { I18N, escapeHtml, t } from './src/i18n.js';
import { deriveCustomerBalance, normalizePhone } from './src/migration.js';
import { normalizeIndicDigits, parseSpokenAmount } from './src/number-parser.js';
import { matchCustomerFuzzy } from './src/fuzzy-matcher.js';
import { buildUpiPayLink, generateQrSvg, isValidUpiId, parseUpiUri } from './src/qr.js';
import {
  buildBackupJson,
  buildBackupShareText,
  checkSoftCreditAlert,
  computeAajKaHisab,
  shouldPromptWeeklyBackup,
  validateBackupJson
} from './src/hisab.js';
import { PerLangGreetingStore } from './src/media-db.js';
import { OfflineVoiceQueue } from './src/offline-queue.js';

// ─── Accessible Live Region Helper ───────────────────────────────────────────
function announceLive(text, priority = 'polite') {
  const id = priority === 'assertive' ? 'confirmLiveRegion' : 'voiceLiveRegion';
  const el = document.getElementById(id);
  if (el) {
    el.textContent = '';
    setTimeout(() => {
      el.textContent = text;
    }, 20);
  }
}

// ─── Web Audio Tone Generator (Earcons for Busy Hands) ────────────────────────
const SoundManager = {
  ctx: null,
  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  },
  playStartListenTone() {
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.12);
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.15);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  },
  playSuccessTone() {
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.08);
      gain.gain.setValueAtTime(0.12, now + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.16);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.16);
    });
  },
  playErrorTone() {
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.linearRampToValueAtTime(180, now + 0.2);
    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }
};

// ─── Initialize Store with 10s Undo Callbacks ─────────────────────────────────
const store = new KiranaKhataStore(window.localStorage, {
  onUndoShow: (action) => renderUndoToast(action),
  onUndoHide: () => hideUndoToast()
});
window.store = store;

// ─── Multi-Language Speech Synthesis ──────────────────────────────────────────
const SpeechReplies = {
  cleanDateForSpeech(dueDate, lang) {
    const val = dueDate || '';
    const isSunday = /sunday|ravivar|bhanuvara|रवि|संडे|ஞாயிறு/i.test(val);
    const isMonday = /monday|somvar|सोम|ತಿಂಗಳ/i.test(val);
    const isTomorrow = /tomorrow|kal|nale|कल|ನಾಳೆ|उद्या|நாளை/i.test(val);

    if (lang === 'hi-IN') {
      if (isMonday) return 'सोमवार';
      if (isTomorrow) return 'कल';
      if (isSunday) return 'रविवार';
      return 'रविवार';
    }
    if (lang === 'kn-IN') {
      if (isMonday) return 'ಸೋಮವಾರ';
      if (isTomorrow) return 'ನಾಳೆ';
      if (isSunday) return 'ಭಾನುವಾರ';
      return 'ಭಾನುವಾರ';
    }
    if (lang === 'mr-IN') {
      if (isMonday) return 'सोमवार';
      if (isTomorrow) return 'उद्या';
      if (isSunday) return 'रविवार';
      return 'रविवार';
    }
    if (lang === 'ta-IN') {
      if (isMonday) return 'திங்கட்கிழமை';
      if (isTomorrow) return 'நாளை';
      if (isSunday) return 'ஞாயிற்றுக்கிழமை';
      return 'ஞாயிற்றுக்கிழமை';
    }
    return isTomorrow ? 'Tomorrow' : isMonday ? 'Monday' : 'Sunday';
  },

  speak(text, lang = store.currentLang, onEnd = null, rate = 0.95) {
    announceLive(text, 'polite');
    if (!('speechSynthesis' in window)) {
      if (onEnd) onEnd();
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = rate;
    utterance.pitch = 1.0;

    window._activeUtterance = utterance;

    const voices = window.speechSynthesis.getVoices();
    const match = voices.find((v) => v.lang.startsWith(lang.split('-')[0]));
    if (match) utterance.voice = match;

    let callbackCalled = false;
    const safeCallback = () => {
      if (callbackCalled) return;
      callbackCalled = true;
      if (onEnd) onEnd();
    };

    if (onEnd) {
      utterance.onend = safeCallback;
      utterance.onerror = safeCallback;
      setTimeout(safeCallback, 6000);
    }

    window.speechSynthesis.speak(utterance);
  },

  readbackForConfirmation(action, onEnd) {
    const lang = store.currentLang;
    const firstName = (action.customerName || action.customer?.name || 'Customer').split(' ')[0];
    const amount = action.amount || 0;
    const spokenDate = this.cleanDateForSpeech(action.dueDate, lang);

    let spokenText = '';
    if (action.kind === 'new_customer') {
      if (lang === 'hi-IN') {
        spokenText = amount > 0
          ? `नया ग्राहक ${action.customerName}, ${action.area || ''}, ${amount} रुपये उधार। क्या सेव करें? बोलिए 'हाँ'।`
          : `नया ग्राहक ${action.customerName} जोड़ें? बोलिए 'हाँ'।`;
      } else if (lang === 'kn-IN') {
        spokenText = amount > 0
          ? `ಹೊಸ ಗ್ರಾಹಕ ${action.customerName}, ${amount} ರೂಪಾಯಿ ಉದ್ಧಾರ. ಸೇರಿಸಬೇಕೆ? 'ಹೌದು' ಅನ್ನಿ.`
          : `ಹೊಸ ಗ್ರಾಹಕ ${action.customerName} ಸೇರಿಸಬೇಕೆ? 'ಹೌದು' ಅನ್ನಿ.`;
      } else if (lang === 'mr-IN') {
        spokenText = amount > 0
          ? `नवीन ग्राहक ${action.customerName}, ${amount} रुपये उधार. नोंदवायचे का? 'हो' म्हणा.`
          : `नवीन ग्राहक ${action.customerName} जोडायचे का? 'हो' म्हणा.`;
      } else if (lang === 'ta-IN') {
        spokenText = amount > 0
          ? `புதிய வாடிக்கையாளர் ${action.customerName}, ${amount} ரூபாய் கடன். சேர்க்கலாமா? 'ஆம்' சொல்லுங்கள்.`
          : `புதிய வாடிக்கையாளர் ${action.customerName} சேர்க்கலாமா? 'ஆம்' சொல்லுங்கள்.`;
      } else {
        spokenText = `Add new customer ${action.customerName} with ₹${amount} udhaar? Say 'Yes' or 'Haan'.`;
      }
    } else if (action.kind === 'add_alias') {
      if (lang === 'hi-IN') {
        spokenText = `${firstName} का उपनाम "${action.alias}" रखें? बोलिए 'हाँ'।`;
      } else if (lang === 'kn-IN') {
        spokenText = `${firstName} ಅವರಿಗೆ "${action.alias}" ಅಡ್ಡಹೆಸರು ಸೇರಿಸಬೇಕೆ? 'ಹೌದು' ಅನ್ನಿ.`;
      } else if (lang === 'mr-IN') {
        spokenText = `${firstName} चे टोपणनाव "${action.alias}" ठेवायचे का? 'हो' म्हणा.`;
      } else if (lang === 'ta-IN') {
        spokenText = `${firstName} புனைப்பெயர் "${action.alias}" சேர்க்கலாமா? 'ஆம்' சொல்லுங்கள்.`;
      } else {
        spokenText = `Save alias "${action.alias}" for ${firstName}? Say 'Yes' or 'Haan'.`;
      }
    } else if (action.kind === 'edit_tx') {
      if (lang === 'hi-IN') {
        spokenText = `${firstName} की एंट्री बदलकर ${amount} रुपये करें? बोलिए 'हाँ'।`;
      } else if (lang === 'kn-IN') {
        spokenText = `${firstName} ಅವರ ನಮೂದು ${amount} ರೂಪಾಯಿಗೆ ಬದಲಾಯಿಸಬೇಕೆ? 'ಹೌದು' ಅನ್ನಿ.`;
      } else if (lang === 'mr-IN') {
        spokenText = `${firstName} यांची नोंद ${amount} रुपये करायची का? 'हो' म्हणा.`;
      } else if (lang === 'ta-IN') {
        spokenText = `${firstName} பதிவை ${amount} ரூபாயாக மாற்றலாமா? 'ஆம்' சொல்லுங்கள்.`;
      } else {
        spokenText = `Edit ${firstName} entry to ₹${amount}? Say 'Yes' or 'Haan'.`;
      }
    } else if (action.kind === 'delete_tx') {
      if (lang === 'hi-IN') {
        spokenText = `${firstName} की ₹${amount} एंट्री हटाएं? यह 30 दिन तक वापस आ सकेगी। बोलिए 'हाँ'।`;
      } else if (lang === 'kn-IN') {
        spokenText = `${firstName} ಅವರ ₹${amount} ನಮೂದು ಅಳಿಸಬೇಕೆ? 'ಹೌದು' ಅನ್ನಿ.`;
      } else if (lang === 'mr-IN') {
        spokenText = `${firstName} यांची ₹${amount} नोंद काढायची का? 'हो' म्हणा.`;
      } else if (lang === 'ta-IN') {
        spokenText = `${firstName} ₹${amount} பதிவை நீக்கவா? 'ஆம்' சொல்லுங்கள்.`;
      } else {
        spokenText = `Delete ${firstName} entry of ₹${amount}? Recoverable for 30 days. Say 'Yes'.`;
      }
    } else if (action.type === 'jama') {
      if (lang === 'hi-IN') {
        spokenText = `${firstName}, ${amount} रुपये जमा। क्या सेव करें? बोलिए 'हाँ'।`;
      } else if (lang === 'kn-IN') {
        spokenText = `${firstName}, ${amount} ರೂಪಾಯಿ ಜಮಾ. ಸೇರಿಸಬೇಕೆ? 'ಹೌದು' ಅನ್ನಿ.`;
      } else if (lang === 'mr-IN') {
        spokenText = `${firstName}, ${amount} रुपये जमा. नोंदवायचे का? 'हो' म्हणा.`;
      } else if (lang === 'ta-IN') {
        spokenText = `${firstName}, ${amount} ரூபாய் வரவு. சேர்க்கலாமா? 'ஆம்' சொல்லுங்கள்.`;
      } else {
        spokenText = `${firstName}, ₹${amount} Jama payment. Save to khata? Say 'Haan' or 'Yes'.`;
      }
    } else {
      if (lang === 'hi-IN') {
        spokenText = `${firstName}, ${amount} रुपये, ${spokenDate} तक। क्या जोड़ दें? बोलिए 'हाँ'।`;
      } else if (lang === 'kn-IN') {
        spokenText = `${firstName}, ${amount} ರೂಪಾಯಿ, ${spokenDate} ತನಕ. ಖಾತೆಗೆ ಸೇರಿಸಬೇಕೆ? 'ಹೌದು' ಅಥವಾ 'ಹಾ' ಅನ್ನಿ.`;
      } else if (lang === 'mr-IN') {
        spokenText = `${firstName}, ${amount} रुपये, ${spokenDate} पर्यंत. उधारी जोडायची का? 'हो' किंवा 'हा' म्हणा.`;
      } else if (lang === 'ta-IN') {
        spokenText = `${firstName}, ${amount} ரூபாய், ${spokenDate} வரை. கணக்கில் சேர்க்கலாமா? 'ஆம்' சொல்லுங்கள்.`;
      } else {
        spokenText = `${firstName}, ₹${amount} udhaar due by ${spokenDate}. Add to khata? Say 'Haan' or 'Yes'.`;
      }
    }

    const spokenPromptEl = document.getElementById('confirmSpokenText');
    if (spokenPromptEl) spokenPromptEl.textContent = `"${spokenText}"`;
    announceLive(spokenText, 'assertive');

    this.speak(spokenText, lang, onEnd);
  },

  confirmUdhaar(name, amount) {
    const lang = store.currentLang;
    if (lang === 'kn-IN') {
      this.speak(`${name} ಅವರ ಖಾತೆಗೆ ${amount} ರೂಪಾಯಿ ಉದ್ಧಾರ ಸೇರಿಸಲಾಗಿದೆ.`, 'kn-IN');
    } else if (lang === 'mr-IN') {
      this.speak(`${name} यांच्या खात्यात ${amount} रुपये उधार जोडले गेले.`, 'mr-IN');
    } else if (lang === 'ta-IN') {
      this.speak(`${name} கணக்கில் ${amount} ரூபாய் கடன் சேர்க்கப்பட்டது.`, 'ta-IN');
    } else if (lang === 'en-IN') {
      this.speak(`Added ${amount} rupees credit for ${name}.`, 'en-IN');
    } else {
      this.speak(`${name} के खाते में ${amount} रुपये उधार जोड़ दिए गए।`, 'hi-IN');
    }
  },

  confirmJama(name, amount, remainingBalance = null) {
    const lang = store.currentLang;
    const firstName = name.split(' ')[0];

    if (lang === 'kn-IN') {
      if (remainingBalance !== null && remainingBalance > 0) {
        this.speak(`${firstName} ಅವರಿಂದ ${amount} ರೂಪಾಯಿ ಜಮಾ. ಈಗಿನ ಬಾಕಿ ${remainingBalance} ರೂಪಾಯಿ.`, 'kn-IN');
      } else if (remainingBalance === 0) {
        this.speak(`${firstName} ಅವರಿಂದ ${amount} ರೂಪಾಯಿ ಜಮಾ. ಪೂರ್ಣ ಖಾತೆ ಚುಕ್ತಾ ಆಗಿದೆ!`, 'kn-IN');
      } else if (remainingBalance !== null && remainingBalance < 0) {
        this.speak(`${firstName} ಅವರಿಂದ ${amount} ರೂಪಾಯಿ ಜಮಾ. ಮುಂಗಡ ${Math.abs(remainingBalance)} ರೂಪಾಯಿ.`, 'kn-IN');
      } else {
        this.speak(`${name} ಅವರಿಂದ ${amount} ರೂಪಾಯಿ ಜಮಾ ಮಾಡಲಾಗಿದೆ.`, 'kn-IN');
      }
    } else if (lang === 'mr-IN') {
      if (remainingBalance !== null && remainingBalance > 0) {
        this.speak(`${firstName} यांच्याकडून ${amount} रुपये जमा झाले. आता ${remainingBalance} रुपये बाकी आहेत.`, 'mr-IN');
      } else if (remainingBalance === 0) {
        this.speak(`${firstName} यांच्याकडून ${amount} रुपये जमा झाले. पूर्ण खातं चुकतं झालं!`, 'mr-IN');
      } else {
        this.speak(`${name} यांच्याकडून ${amount} रुपये जमा झाले.`, 'mr-IN');
      }
    } else if (lang === 'ta-IN') {
      if (remainingBalance !== null && remainingBalance > 0) {
        this.speak(`${firstName} அவரிடமிருந்து ${amount} ரூபாய் வரவு. மீதி ${remainingBalance} ரூபாய் உள்ளது.`, 'ta-IN');
      } else {
        this.speak(`${name} அவரிடமிருந்து ${amount} ரூபாய் வரவு வைக்கப்பட்டது.`, 'ta-IN');
      }
    } else if (lang === 'en-IN') {
      if (remainingBalance !== null && remainingBalance > 0) {
        this.speak(`Received ${amount} rupees from ${firstName}. Remaining balance is ${remainingBalance} rupees.`, 'en-IN');
      } else if (remainingBalance === 0) {
        this.speak(`Received ${amount} rupees from ${firstName}. Account settled!`, 'en-IN');
      } else {
        this.speak(`Received ${amount} rupees from ${firstName}.`, 'en-IN');
      }
    } else {
      if (remainingBalance !== null && remainingBalance > 0) {
        this.speak(`${firstName} से ${amount} रुपये जमा प्राप्त हुए। अब बाकी ${remainingBalance} रुपये है।`, 'hi-IN');
      } else if (remainingBalance === 0) {
        this.speak(`${firstName} से ${amount} रुपये जमा हुए। पूरा हिसाब चुकता हो गया!`, 'hi-IN');
      } else if (remainingBalance !== null && remainingBalance < 0) {
        this.speak(`${firstName} से ${amount} रुपये जमा हुए। ${Math.abs(remainingBalance)} रुपये एडवांस है।`, 'hi-IN');
      } else {
        this.speak(`${name} से ${amount} रुपये जमा प्राप्त हुए।`, 'hi-IN');
      }
    }
  },

  speakCustomerHistory(customer, lastFive) {
    const lang = store.currentLang;
    const bal = deriveCustomerBalance(customer);
    if (!lastFive || lastFive.length === 0) {
      this.speak(t(lang, 'historyNoTxSpeech', { name: customer.name }), lang);
      return;
    }
    const header = t(lang, 'historySpeechHeader', {
      name: customer.name.split(' ')[0],
      bal: bal.toLocaleString('en-IN'),
      count: lastFive.length
    });
    const parts = lastFive.map((tx) => {
      const label = tx.type === 'jama' ? t(lang, 'jamaShort') : t(lang, 'udhaarShort');
      return `${label} ₹${tx.amount}`;
    });
    this.speak(`${header}${parts.join(', ')}.`, lang);
  },

  speakNeighborReminder(customer) {
    const lang = customer.lang || store.currentLang;
    const firstName = customer.name.split(' ')[0];
    const amount = deriveCustomerBalance(customer);

    let text = '';
    if (lang === 'kn-IN') {
      text = `ನಮಸ್ಕಾರ ${firstName} ಅವರೇ, ನಾನು ನಿಮ್ಮ ರಮೇಶ್ ಕಿರಾಣಾ ಅಂಗಡಿಯಿಂದ. ನಿಮ್ಮ ಕಿರಾಣಾ ಉದ್ಧಾರ ₹${amount} ಆಗಿದೆ. ಬಿಡುವಾದಾಗ ಅಂಗಡಿಗೆ ಬಂದು ಕೊಡಿ, ಪರವಾಗಿಲ್ಲ. ಧನ್ಯವಾದಗಳು.`;
    } else if (lang === 'mr-IN') {
      text = `नमस्कार ${firstName} ताई, मी रमेश किराणा बेळगावमधून. आपली ₹${amount} उधारी बाकी आहे. जेव्हा सवड मिळेल तेव्हा येऊन द्या, काही घाई नाही. धन्यवाद.`;
    } else if (lang === 'ta-IN') {
      text = `வணக்கம் ${firstName} அவர்களே, ரமேஷ் கிரானா கடையிலிருந்து. தங்களின் மளிகை பாக்கி தொகை ₹${amount} உள்ளது. வசதிப்படும் போது செலுத்துமாறு கேட்டுக்கொள்கிறோம். நன்றி.`;
    } else if (lang === 'en-IN') {
      text = `Namaste ${firstName}, this is Ramesh Kirana in Belagavi. A gentle reminder that your grocery balance is ₹${amount}. Please pay whenever convenient. Thank you.`;
    } else {
      text = `नमस्ते ${firstName} जी, मैं रमेश किराना बेलगावी से बोल रहा हूँ। आपका ₹${amount} का हिसाब बाकी है। जब भी फुरसत मिले, आकर दे दीजिएगा। कोई जल्दी नहीं। धन्यवाद।`;
    }

    const scriptBody = document.getElementById('reminderScriptBody');
    if (scriptBody) scriptBody.textContent = `"${text}"`;
    this.speak(text, lang, null, 0.88);
  },

  speakCustomerReminder(customer) {
    const lang = customer.lang || store.currentLang;
    const name = customer.name;
    const amount = deriveCustomerBalance(customer);

    if (lang === 'kn-IN') {
      this.speak(`ನಮಸ್ಕಾರ ${name} ಅವರೇ, ರಮೇಶ್ ಕಿರಾಣಾ ಅಂಗಡಿಯಿಂದ. ನಿಮ್ಮ ಒಟ್ಟು ಕಿರಾಣಾ ಬಾಕಿ ${amount} ರೂಪಾಯಿ ಆಗಿದೆ. ದಯವಿಟ್ಟು ಬಿಡುವಾದಾಗ ಪಾವತಿಸಿ. ಧನ್ಯವಾದಗಳು.`, 'kn-IN');
    } else if (lang === 'mr-IN') {
      this.speak(`नमस्कार ${name} ताई, रमेश किराणा बेळगाव कडून. आपली उधारी ${amount} रुपये बाकी आहे. कृपया सोयीनुसार जमा करावी. धन्यवाद.`, 'mr-IN');
    } else if (lang === 'ta-IN') {
      this.speak(`வணக்கம் ${name} அவர்களே, ரமேஷ் கிரானா கடையிலிருந்து. தங்களின் மளிகை பாக்கி தொகை ${amount} ரூபாய் உள்ளது. வசதிப்படும் போது செலுத்துமாறு கேட்டுக்கொள்கிறோம். நன்றி.`, 'ta-IN');
    } else if (lang === 'en-IN') {
      this.speak(`Hello ${name}, from Ramesh Kirana Belagavi. Your grocery balance is ${amount} rupees. Please settle when convenient.`, 'en-IN');
    } else {
      this.speak(`नमस्ते ${name} जी, रमेश किराना बेलगावी से। आपका किराना उधार ${amount} रुपये बाकी है। कृपया जल्द जमा करें। धन्यवाद।`, 'hi-IN');
    }
  }
};

// ─── Active UI Context State ──────────────────────────────────────────────────
let activeModalCustomerId = null;
let activeReminderCustomerId = null;
let selectedModalAmount = 200;
let editingContext = null; // { customerId, txId, type, amount, note }
let phoneCaptureContext = null; // { digits, onSave, onSkip }
let pendingConfirmActionCallback = null;

const offlineQueue = new OfflineVoiceQueue();
window.offlineQueue = offlineQueue;
let activeProcessingMemoId = null;

// ─── Voice Recognition Engine (with Offline MediaRecorder Queue Fallback) ─────
class VoiceRecognitionEngine {
  constructor() {
    this.recognition = null;
    this.isListening = false;
    this.currentLang = store.currentLang;
    this.pendingAction = null;
    this.isAwaitingConfirmation = false;
    this.isAwaitingDisambiguation = false;
    this.pendingDisambig = null;
    this.captureTarget = null; // Optional: 'newCustName' | 'phoneDigits' | 'editAmount'
    this.setupRecognition();
  }

  setupRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    try {
      if (this.recognition) this.recognition.abort();
    } catch (_) {}

    this.recognition = new SpeechRecognition();
    this.recognition.continuous = false;
    this.recognition.interimResults = true;
    this.recognition.maxAlternatives = 3;
    this.recognition.lang = this.currentLang;

    this.latestTranscript = '';
    this.commandHandled = false;

    this.recognition.onstart = () => {
      this.isListening = true;
      this.commandHandled = false;
      this.latestTranscript = '';
      SoundManager.playStartListenTone();
      updateVoiceUIState(true, this.isAwaitingConfirmation ? 'बोलिए "हाँ" / "Yes"...' : 'ಮಾತನಾಡಿ / बोलिए (Listening)...');
    };

    this.recognition.onresult = (event) => {
      let interimTranscript = '';
      let finalTranscript = '';

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript;
        } else {
          interimTranscript += event.results[i][0].transcript;
        }
      }

      const text = (finalTranscript || interimTranscript).trim();
      this.latestTranscript = text;
      if (text) updateVoiceUIState(true, `"${text}"`);

      if (finalTranscript && !this.commandHandled) {
        this.commandHandled = true;
        this.processVoiceCommand(finalTranscript);
      }
    };

    this.recognition.onerror = (event) => {
      this.isListening = false;

      if (event.error === 'language-not-supported') {
        const nextLang = this.currentLang === 'kn-IN' || this.currentLang === 'mr-IN' ? 'hi-IN' : 'en-IN';
        this.currentLang = nextLang;
        store.setLang(nextLang);
        updateVoiceUIState(true, `Auto-switched to ${nextLang}. Speak now...`);
        setTimeout(() => {
          try {
            this.setupRecognition();
            this.recognition.start();
          } catch (_) {}
        }, 500);
        return;
      }

      SoundManager.playErrorTone();
      let errorMsg = 'ಮತ್ತೆ ಹೇಳಿ (Say again)';
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        errorMsg = t(store.currentLang, 'micBlockedMsg');
      } else if (event.error === 'no-speech') {
        errorMsg = 'No voice heard. Tap mic & speak clearly.';
      } else if (event.error === 'network') {
        this.captureTarget = null;
        this.startOfflineMemoRecording(true);
        return;
      } else if (event.error === 'audio-capture') {
        errorMsg = '⚠️ No microphone detected on this device.';
      }

      this.captureTarget = null;
      updateVoiceUIState(false, errorMsg);
      setTimeout(() => resetVoiceUI(), 3500);
    };

    this.recognition.onend = () => {
      this.isListening = false;
      if (!this.commandHandled && this.latestTranscript) {
        this.commandHandled = true;
        this.processVoiceCommand(this.latestTranscript);
      } else if (!this.isAwaitingConfirmation && !store.lastAction) {
        setTimeout(() => resetVoiceUI(), 2500);
      }
    };
  }

  setLanguage(lang) {
    this.currentLang = lang;
    this.setupRecognition();
  }

  startSingleFieldCapture(target) {
    this.captureTarget = target;
    this.toggle();
  }

  async toggle() {
    if (this.isOfflineRecording) {
      this.stopOfflineMemoRecording();
      return;
    }

    // If completely offline, immediately capture a local audio memo into IndexedDB Pending queue
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      await this.startOfflineMemoRecording(false);
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      updateVoiceUIState(false, t(store.currentLang, 'unsupportedBrowserMsg'));
      SoundManager.playErrorTone();
      return;
    }

    if (this.isListening) {
      try {
        this.recognition.stop();
      } catch (_) {}
      this.isListening = false;
      this.captureTarget = null;
      resetVoiceUI();
      return;
    }

    try {
      this.setupRecognition();
      this.recognition.start();
    } catch (_) {
      try {
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          await navigator.mediaDevices.getUserMedia({ audio: true });
          this.setupRecognition();
          this.recognition.start();
        }
      } catch (_) {
        SoundManager.playErrorTone();
        updateVoiceUIState(false, t(store.currentLang, 'micBlockedMsg'));
      }
    }
  }

  async startOfflineMemoRecording(triggeredByNetworkError = false) {
    if (this.isOfflineRecording) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      // Even if MediaRecorder is unavailable in headless/limited env, enqueue a manual placeholder memo so user isn't stuck
      await offlineQueue.enqueueMemo({
        lang: store.currentLang,
        audioDataUrl: '',
        note: triggeredByNetworkError ? 'Offline voice entry (tap to complete)' : 'Offline memo'
      });
      await refreshPendingQueueUi();
      updateVoiceUIState(false, t(store.currentLang, 'offlineMemoSaved'));
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.offlineRecorder = new MediaRecorder(stream);
      this.offlineChunks = [];
      this.offlineStartTs = Date.now();
      this.isOfflineRecording = true;

      this.offlineRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) this.offlineChunks.push(e.data);
      };

      this.offlineRecorder.onstop = () => {
        const durationMs = Date.now() - (this.offlineStartTs || Date.now());
        const blob = new Blob(this.offlineChunks, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.readAsDataURL(blob);
        reader.onloadend = async () => {
          await offlineQueue.enqueueMemo({
            lang: store.currentLang,
            audioDataUrl: reader.result,
            durationMs
          });
          await refreshPendingQueueUi();
          SoundManager.playSuccessTone();
          updateVoiceUIState(false, t(store.currentLang, 'offlineMemoSaved'));
        };
      };

      this.offlineRecorder.start();
      SoundManager.playStartListenTone();
      updateVoiceUIState(true, t(store.currentLang, 'offlineMemoRecording'));
    } catch (_) {
      this.isOfflineRecording = false;
      SoundManager.playErrorTone();
      updateVoiceUIState(false, t(store.currentLang, 'micBlockedMsg'));
    }
  }

  stopOfflineMemoRecording() {
    if (this.offlineRecorder && this.isOfflineRecording) {
      this.isOfflineRecording = false;
      this.offlineRecorder.stop();
      this.offlineRecorder.stream.getTracks().forEach((tr) => tr.stop());
    }
  }

  normalizeNumerals(text) {
    return normalizeIndicDigits(text);
  }

  parseDueDate(text) {
    if (/(sunday|ravivar|ravivara|bhanuvara|ravivari|रविवार|रवि|संडे|ಭಾನುವಾರ|ರವಿವಾರ|ஞாயிறு|ஞாயிற்றுக்கிழமை)/i.test(text)) {
      return 'Sunday (रविवार / ಭಾನುವಾರ)';
    }
    if (/(monday|somvar|somvara|सोमवार|ಸೋಮವಾರ|திங்கள்)/i.test(text)) return 'Monday (सोमवार / ಸೋಮವಾರ)';
    if (/(tuesday|mangalvar|mangalvara|मंगलवार|ಮಂಗಳವಾರ|செவ்வாய்)/i.test(text)) return 'Tuesday (मंगलवार / ಮಂಗಳವಾರ)';
    if (/(wednesday|budhvar|budhvara|बुधवार|ಬುಧವಾರ|புதன்)/i.test(text)) return 'Wednesday (बुधवार / ಬುಧವಾರ)';
    if (/(thursday|guruvar|guruvara|गुरुवार|ಗುರುವಾರ|வியாழன்)/i.test(text)) return 'Thursday (गुरुवार / ಗುರುವಾರ)';
    if (/(friday|shukravar|shukravara|शुक्रवार|ಶುಕ್ರವಾರ|வெள்ளி)/i.test(text)) return 'Friday (शुक्रवार / ಶುಕ್ರವಾರ)';
    if (/(saturday|shanivar|shanivara|शनिवार|ಶನಿವಾರ|சனி)/i.test(text)) return 'Saturday (शनिवार / ಶನಿವಾರ)';
    if (/(kal|tomorrow|nale|naale|udya|कल|ನಾಳೆ|उद्या|நாளை)/i.test(text)) return 'Tomorrow (कल / ನಾಳೆ)';
    if (/(parso|day after|nadaddu|parwa|परसों|ನಾಡದ್ದು|परवा)/i.test(text)) return 'In 2 Days (परसों / ನಾಡದ್ದು)';
    return 'Sunday (रविवार / ಭಾನುವಾರ)';
  }

  /** Parse new customer command: "Naya grahak jodo: Kiran, Vadgaon, 200 udhaar" */
  parseNewCustomerCommand(rawText, normalizedText) {
    const numNormalizedRaw = this.normalizeNumerals(rawText);
    const stripped = numNormalizedRaw
      .replace(/^(naya grahak jodo|naya grahak|new customer|add customer|add new customer|hosa grahaka|navin grahak|puthiya vaadikkaiyaalar|नया ग्राहक जोड़ो|नया ग्राहक|नवीन ग्राहक|ಹೊಸ ಗ್ರಾಹಕ|புதிய வாடிக்கையாளர்)[:\s-]*/i, '')
      .trim();

    const digitsOnly = normalizedText.replace(/\D/g, ' ').trim();
    let phone = '';
    const phoneMatch = digitsOnly.match(/\b(\d{10})\b/);
    if (phoneMatch) phone = phoneMatch[1];

    const cleanedWithoutPhone = phone ? stripped.replace(new RegExp(phone, 'g'), '') : stripped;
    const isJama = /(diye|diya|jama|paid|ಜಮಾ|जमा|வரவு)/i.test(normalizedText);
    const amount = this.parseAmount(normalizedText.replace(phone, ''));

    // Split on comma or space tokens
    const commaParts = cleanedWithoutPhone.split(/[,]+/).map((p) => p.trim()).filter(Boolean);
    let name = '';
    let area = '';

    if (commaParts.length >= 2) {
      name = commaParts[0].replace(/\d+/g, '').trim();
      const maybeArea = commaParts[1].replace(/\b(udhaar|udhar|jama|credit|paid|rs|rupees|ka|ke|ki)\b/gi, '').replace(/\d+/g, '').trim();
      area = maybeArea || 'Local';
    } else {
      const words = cleanedWithoutPhone
        .replace(/\b(udhaar|udhar|jama|credit|paid|ka|ke|ki|saaman|liya|rs|rupees|from|in)\b/gi, ' ')
        .replace(/\d+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      name = words[0] || '';
      if (words.length > 1) {
        area = words.slice(1).join(' ');
      }
    }

    if (!name) return null;
    const capName = name.charAt(0).toUpperCase() + name.slice(1);
    const capArea = area ? area.charAt(0).toUpperCase() + area.slice(1) : 'Local';

    return {
      name: capName,
      area: capArea,
      phone,
      amount,
      type: isJama ? 'jama' : 'udhaar'
    };
  }

  /** Confirmation Safety Gate for ALL voice money/add/edit/delete operations */
  promptForConfirmation(action) {
    this.isAwaitingConfirmation = true;
    this.pendingAction = action;

    const modal = document.getElementById('voiceConfirmModal');
    const titleEl = document.getElementById('confirmModalTitleText');
    const heardTextEl = document.getElementById('confirmHeardText');
    const nameEl = document.getElementById('confirmCustomerName');
    const amountEl = document.getElementById('confirmAmount');
    const dateEl = document.getElementById('confirmDueDate');
    const typeEl = document.getElementById('confirmActionType');
    const subHintEl = document.getElementById('confirmSubHint');

    if (titleEl) {
      titleEl.textContent =
        action.kind === 'new_customer'
          ? 'Confirm New Customer'
          : action.kind === 'add_alias'
          ? 'Confirm Customer Alias'
          : action.kind === 'edit_tx'
          ? 'Confirm Entry Edit'
          : action.kind === 'delete_tx'
          ? 'Confirm Delete Entry'
          : 'Voice Verification Gate';
    }

    if (heardTextEl) heardTextEl.textContent = `"${action.rawTranscript}"`;
    if (nameEl) nameEl.textContent = action.customerName || action.customer?.name || 'Customer';
    if (amountEl) {
      amountEl.textContent =
        action.kind === 'add_alias'
          ? `"${action.alias}"`
          : `₹${Number(action.amount || 0).toLocaleString('en-IN')}`;
    }
    if (dateEl) {
      dateEl.textContent =
        action.kind === 'new_customer'
          ? `${action.area || 'Local'} • ${action.phone || t(store.currentLang, 'noPhone')}`
          : action.dueDate || 'Today';
    }
    if (typeEl) {
      if (action.kind === 'delete_tx') {
        typeEl.textContent = '🗑️ Soft Delete (30d)';
        typeEl.style.color = 'var(--status-late)';
      } else if (action.kind === 'add_alias') {
        typeEl.textContent = '🏷️ Add Alias';
        typeEl.style.color = 'var(--primary-green)';
      } else if (action.kind === 'edit_tx') {
        typeEl.textContent = `✏️ Edit (${action.type === 'jama' ? 'Jama' : 'Udhaar'})`;
        typeEl.style.color = 'var(--primary-green)';
      } else if (action.kind === 'new_customer') {
        typeEl.textContent = action.amount > 0 ? '👤 New + Udhaar' : '👤 New Customer';
        typeEl.style.color = 'var(--primary-green)';
      } else if (action.type === 'jama') {
        typeEl.textContent = '🟢 Jama (Paid / ಜಮಾ)';
        typeEl.style.color = 'var(--primary-green)';
      } else {
        typeEl.textContent = '🔴 Udhaar (Credit / ಉದ್ಧಾರ)';
        typeEl.style.color = 'var(--status-late)';
      }
    }

    const hints = {
      'kn-IN': 'ಹೇಳಿ <strong>"ಹೌದು / ಹಾ"</strong> ಅಥವಾ ಕೆಳಗೆ ಟ್ಯಾಪ್ ಮಾಡಿ. ಇಲ್ಲವಾದರೆ ಏನೂ ಸೇವ್ ಆಗುವುದಿಲ್ಲ.',
      'hi-IN': 'बोलिए <strong>"हाँ"</strong> या नीचे टैप करें। नहीं तो कुछ भी सेव नहीं होगा।',
      'mr-IN': 'म्हणा <strong>"हो / हा"</strong> किंवा खाली टॅप करा. अन्यथा काहीही नोंद होणार नाही.',
      'ta-IN': 'சொல்லுங்கள் <strong>"ஆம்"</strong> அல்லது கீழே தட்டவும். இல்லையேல் சேமிக்கப்படாது.',
      'en-IN': 'Say <strong>"Haan"</strong> or <strong>"Yes"</strong> or tap below to save.'
    };
    if (subHintEl) subHintEl.innerHTML = hints[store.currentLang] || hints['hi-IN'];

    // Soft credit-limit warning (non-blocking) if adding Udhaar pushes overdue/pending past threshold
    const limitAlertEl = document.getElementById('confirmSoftLimitAlert');
    if (limitAlertEl) {
      if (action.customer && action.type === 'udhaar' && action.kind !== 'delete_tx') {
        const alertInfo = checkSoftCreditAlert(action.customer, {
          upcomingUdhaar: action.amount,
          softCreditLimit: store.settings.softCreditLimit
        });
        if (alertInfo.isWarning) {
          limitAlertEl.style.display = 'block';
          limitAlertEl.textContent = t(store.currentLang, 'softLimitWarning', {
            limit: alertInfo.limit.toLocaleString('en-IN'),
            proj: alertInfo.projectedBalance.toLocaleString('en-IN')
          });
        } else {
          limitAlertEl.style.display = 'none';
        }
      } else {
        limitAlertEl.style.display = 'none';
      }
    }

    if (modal) modal.classList.add('open');
    SoundManager.playStartListenTone();
    updateVoiceUIState(true, `Verify: ${action.customerName || action.customer?.name} ₹${action.amount}...`);

    SpeechReplies.readbackForConfirmation(action, () => {
      updateVoiceUIState(true, 'Ramesh, say "Haan" / "Yes" to confirm...');
      try {
        if (this.recognition && !this.isListening && this.isAwaitingConfirmation) {
          this.recognition.start();
        }
      } catch (_) {}
    });
  }

  confirmPendingAction() {
    if (!this.pendingAction) return;
    const action = this.pendingAction;
    this.isAwaitingConfirmation = false;
    this.pendingAction = null;
    closeVoiceConfirmModal();

    try {
      if (action.kind === 'new_customer') {
        const res = store.addCustomer({
          name: action.customerName,
          area: action.area,
          phone: action.phone,
          initialAmount: action.amount,
          initialType: action.type,
          dueDate: action.dueDate,
          note: action.rawTranscript
        });
        if (res.ok) {
          SpeechReplies.speak(t(store.currentLang, 'newCustAddedSpeech', { name: res.customer.name }), store.currentLang);
          SoundManager.playSuccessTone();
          updateVoiceUIState(false, `✓ Added ${res.customer.name} (₹${res.customer.amount})`);
          renderAll();
          highlightCustomerCard(res.customer.id);
          if (activeProcessingMemoId) {
            offlineQueue.markProcessed(activeProcessingMemoId, action.rawTranscript).then(() => refreshPendingQueueUi());
            activeProcessingMemoId = null;
          }
        }
        return;
      }

      if (action.kind === 'add_alias') {
        const res = store.addCustomerAlias(action.customer.id, action.alias);
        if (res.ok) {
          SpeechReplies.speak(
            t(store.currentLang, 'aliasAddedSpeech', { name: res.customer.name, alias: action.alias }),
            store.currentLang
          );
          SoundManager.playSuccessTone();
          updateVoiceUIState(false, `✓ Alias "${action.alias}" saved for ${res.customer.name}`);
          renderAll();
          if (activeModalCustomerId === res.customer.id) openActionSheet(res.customer.id);
        }
        return;
      }

      if (action.kind === 'edit_tx') {
        const applyEdit = (allowAdvance = false) => {
          const res = store.editTransaction(action.customer.id, action.txId, {
            amount: action.amount,
            type: action.type,
            allowAdvance
          });
          if (!res.ok && res.reason === 'NEGATIVE_BALANCE') {
            openConfirmDialog({
              title: 'Allow Advance Balance?',
              message: t(store.currentLang, 'confirmAdvanceMsg', { amt: res.advanceAmount }),
              confirmLabel: 'Yes, Save Advance',
              onConfirm: () => applyEdit(true)
            });
            return;
          }
          if (res.ok) {
            SpeechReplies.speak(
              t(store.currentLang, 'editedTxSpeech', {
                name: res.customer.name,
                amt: action.amount,
                bal: res.balance
              }),
              store.currentLang
            );
            SoundManager.playSuccessTone();
            updateVoiceUIState(false, `✓ Edited ${res.customer.name} → ₹${action.amount} (Bal ₹${res.balance})`);
            renderAll();
            if (activeModalCustomerId === res.customer.id) openActionSheet(res.customer.id);
            highlightCustomerCard(res.customer.id);
          }
        };
        applyEdit(false);
        return;
      }

      if (action.kind === 'delete_tx') {
        const applyDelete = (allowAdvance = false) => {
          const res = store.softDeleteTransaction(action.customer.id, action.txId, { allowAdvance });
          if (!res.ok && res.reason === 'NEGATIVE_BALANCE') {
            openConfirmDialog({
              title: 'Allow Advance Balance?',
              message: t(store.currentLang, 'confirmAdvanceMsg', { amt: res.advanceAmount }),
              confirmLabel: 'Yes, Delete & Keep Advance',
              onConfirm: () => applyDelete(true)
            });
            return;
          }
          if (res.ok) {
            SpeechReplies.speak(t(store.currentLang, 'deletedTxSpeech', { name: res.customer.name }), store.currentLang);
            SoundManager.playSuccessTone();
            updateVoiceUIState(false, `🗑️ Soft-deleted entry for ${res.customer.name} (30d trash)`);
            renderAll();
            if (activeModalCustomerId === res.customer.id) openActionSheet(res.customer.id);
          }
        };
        applyDelete(false);
        return;
      }

      // Standard Udhaar or Jama transaction
      const applyTx = (allowAdvance = false) => {
        const res = store.addTransaction(action.customer.id, {
          type: action.type,
          amount: action.amount,
          note: action.rawTranscript || (action.type === 'jama' ? 'Payment received' : 'Groceries on credit'),
          dueDate: action.dueDate,
          allowAdvance
        });
        if (!res.ok && res.reason === 'NEGATIVE_BALANCE') {
          openConfirmDialog({
            title: 'Allow Overpayment (Advance)?',
            message: t(store.currentLang, 'confirmAdvanceMsg', { amt: res.advanceAmount }),
            confirmLabel: 'Yes, Record Advance',
            onConfirm: () => applyTx(true)
          });
          return;
        }
        if (res.ok) {
          if (action.type === 'jama') {
            SpeechReplies.confirmJama(res.customer.name, action.amount, res.balance);
            updateVoiceUIState(false, `✓ ${res.customer.name}: ₹${action.amount} Jama • Balance ₹${res.balance}`);
          } else {
            SpeechReplies.confirmUdhaar(res.customer.name, action.amount);
            updateVoiceUIState(false, `✓ Saved: ${res.customer.name} +₹${action.amount} Udhaar`);
          }
          SoundManager.playSuccessTone();
          renderAll();
          highlightCustomerCard(res.customer.id);
          if (activeProcessingMemoId) {
            offlineQueue.markProcessed(activeProcessingMemoId, action.rawTranscript).then(() => refreshPendingQueueUi());
            activeProcessingMemoId = null;
          }
        }
      };
      applyTx(false);
    } catch (err) {
      if (err && err.message === 'STORAGE_FULL') {
        updateVoiceUIState(false, t(store.currentLang, 'storageFullMsg'));
        SoundManager.playErrorTone();
      }
    }
  }

  cancelPendingAction() {
    this.isAwaitingConfirmation = false;
    this.pendingAction = null;
    closeVoiceConfirmModal();
    SoundManager.playErrorTone();
    updateVoiceUIState(false, '✕ Discarded. Nothing saved to Khata.');
    SpeechReplies.speak(t(store.currentLang, 'cancelSpeech'), store.currentLang);
  }

  handleLedgerQuery() {
    const pendingCustomers = store.customers.filter((c) => deriveCustomerBalance(c) > 0);
    store.currentFilter = 'all';
    renderAll();

    const count = pendingCustomers.length;
    const total = pendingCustomers.reduce((sum, c) => sum + deriveCustomerBalance(c), 0);
    const names = pendingCustomers.slice(0, 3).map((c) => `${c.name.split(' ')[0]} (₹${deriveCustomerBalance(c)})`).join(', ');

    const pill = document.getElementById('voiceQueryPill');
    const pillText = document.getElementById('voiceQueryText');
    const msg =
      count === 0
        ? t(store.currentLang, 'noPendingQuery')
        : t(store.currentLang, 'querySummaryBanner', {
            count,
            total: total.toLocaleString('en-IN'),
            names
          });

    if (pill && pillText) {
      pill.style.display = 'flex';
      pillText.textContent = msg;
    }

    SoundManager.playSuccessTone();
    updateVoiceUIState(false, `📋 ${count} Pending: ₹${total.toLocaleString('en-IN')}`);

    const spokenMsg =
      count === 0
        ? t(store.currentLang, 'noPendingQuery')
        : t(store.currentLang, 'querySummarySpeech', {
            count,
            total: total.toLocaleString('en-IN'),
            names: pendingCustomers.slice(0, 3).map((c) => c.name.split(' ')[0]).join(', ')
          });
    SpeechReplies.speak(spokenMsg, store.currentLang);

    pendingCustomers.forEach((c) => {
      const card = document.getElementById(`card-${c.id}`);
      if (card) {
        card.style.transition = 'background-color 0.4s ease';
        card.style.backgroundColor = '#FCF6E9';
        setTimeout(() => {
          card.style.backgroundColor = '';
        }, 2500);
      }
    });
  }

  openNeighborReminder(customer) {
    const openReminderUI = (cust) => {
      activeReminderCustomerId = cust.id;
      const modal = document.getElementById('reminderPreviewModal');
      const subtitle = document.getElementById('reminderModalSubtitle');
      const badgeText = document.getElementById('reminderVoiceBadgeText');
      const waSub = document.getElementById('btnWaSubtext');

      if (subtitle) {
        const langNames = { 'kn-IN': 'ಕನ್ನಡ', 'hi-IN': 'हिंदी', 'mr-IN': 'मराठी', 'ta-IN': 'தமிழ்', 'en-IN': 'English' };
        subtitle.textContent = `${cust.name} • In her language (${langNames[cust.lang] || 'ಕನ್ನಡ'})`;
      }
      if (waSub) {
        waSub.textContent = cust.phone ? `Send to ${cust.name.split(' ')[0]}` : t(store.currentLang, 'noPhone');
      }

      const hasCustomGreeting = !!localStorage.getItem(store.greetingKey);
      if (badgeText) {
        badgeText.textContent = hasCustomGreeting
          ? "🎙️ Ramesh's Own Recorded Voice • Neighbor Friendly"
          : "🔊 Warm Neighbor Voice Preview • Gentle & Respectful";
      }

      // Render UPI QR or clear "Set up UPI" callout (never ship fake UPI ID)
      renderReminderUpiSection(cust);

      if (modal) modal.classList.add('open');
      SoundManager.playStartListenTone();
      updateVoiceUIState(false, `Playing reminder for ${cust.name}...`);
      greetingRecorder.playForReminder(cust);
    };

    if (!customer.phone) {
      openPhoneCaptureModal(customer, {
        onSave: (updatedCust) => openReminderUI(updatedCust),
        onSkip: () => openReminderUI(customer)
      });
      return;
    }

    openReminderUI(customer);
  }

  promptDisambiguation(candidates, rawTranscript, normalizedText, pendingData = {}) {
    this.isAwaitingDisambiguation = true;
    this.pendingDisambig = {
      candidates,
      rawTranscript,
      normalizedText,
      amount: pendingData.amount || this.parseAmount(normalizedText),
      isJama: pendingData.isJama || /(diye|diya|de diya|jama|jam|paid)/i.test(normalizedText),
      isReminder: pendingData.isReminder || /(yaad dilao|yad dilao|remind|reminder|nenapisi|aathvan)/i.test(normalizedText),
      isHistory: pendingData.isHistory || false,
      isEdit: pendingData.isEdit || false,
      isDelete: pendingData.isDelete || false
    };

    const modal = document.getElementById('disambiguationModal');
    const listEl = document.getElementById('disambigCandidatesList');
    const titleEl = document.getElementById('disambigTitle');
    const subEl = document.getElementById('disambigSubtitle');
    const baseName = (candidates[0]?.name || 'Customer').split(' ')[0];

    if (titleEl) titleEl.textContent = `👥 ${t(store.currentLang, 'disambigTitle', { name: baseName })}`;
    if (subEl) subEl.textContent = t(store.currentLang, 'disambigSubtitle', { names: candidates.map((c) => c.name).join(' / ') });

    if (listEl) {
      listEl.innerHTML = candidates
        .map((c) => {
          const bal = deriveCustomerBalance(c);
          return `
            <button type="button" class="disambig-candidate-card" data-disambig-id="${escapeHtml(c.id)}">
              <div>
                <div class="candidate-name">${escapeHtml(c.name)}</div>
                <div class="candidate-meta">${escapeHtml(c.area || 'Local')} • ${escapeHtml(c.phone || t(store.currentLang, 'noPhone'))}</div>
              </div>
              <div class="candidate-amount">₹${bal.toLocaleString('en-IN')}</div>
            </button>
          `;
        })
        .join('');
    }

    if (modal) modal.classList.add('open');
    SoundManager.playStartListenTone();

    const questionText = t(store.currentLang, 'disambigSpeech', { name: baseName });

    const disambigPromptEl = document.getElementById('disambigSpokenText');
    if (disambigPromptEl) disambigPromptEl.textContent = `"${questionText}"`;

    updateVoiceUIState(true, questionText);
    SpeechReplies.speak(questionText, store.currentLang, () => {
      updateVoiceUIState(true, 'Speak surname or tap candidate...');
      try {
        if (this.recognition && !this.isListening && this.isAwaitingDisambiguation) {
          this.setupRecognition();
          this.recognition.start();
        }
      } catch (_) {}
    });
  }

  resolveDisambiguation(customerId) {
    this.isAwaitingDisambiguation = false;
    const modal = document.getElementById('disambiguationModal');
    if (modal) modal.classList.remove('open');

    const cust = store.getCustomerById(customerId);
    if (!cust) return;

    const data = this.pendingDisambig;
    this.pendingDisambig = null;

    if (data?.isAlias && data.aliasText) {
      this.promptForConfirmation({
        kind: 'add_alias',
        customer: cust,
        customerName: cust.name,
        alias: data.aliasText,
        amount: 0,
        dueDate: 'Today',
        rawTranscript: data.rawTranscript
      });
      return;
    }
    if (data?.isHistory) {
      openCustomerHistoryFlow(cust);
      return;
    }
    if (data?.isReminder) {
      this.openNeighborReminder(cust);
      return;
    }
    if (data?.isEdit && data.amount > 0) {
      const timeline = store.getTimeline(cust.id);
      const lastTx = timeline[timeline.length - 1];
      if (lastTx) {
        this.promptForConfirmation({
          kind: 'edit_tx',
          txId: lastTx.id,
          customer: cust,
          customerName: cust.name,
          amount: data.amount,
          type: lastTx.type,
          dueDate: 'Today',
          rawTranscript: data.rawTranscript
        });
      }
      return;
    }
    if (data?.isDelete) {
      const timeline = store.getTimeline(cust.id);
      const lastTx = timeline[timeline.length - 1];
      if (lastTx) {
        this.promptForConfirmation({
          kind: 'delete_tx',
          txId: lastTx.id,
          customer: cust,
          customerName: cust.name,
          amount: lastTx.amount,
          type: lastTx.type,
          dueDate: 'Today',
          rawTranscript: data.rawTranscript
        });
      }
      return;
    }

    if (data && data.amount > 0) {
      const dueDate = this.parseDueDate(data.normalizedText || '');
      this.promptForConfirmation({
        kind: 'tx',
        customer: cust,
        customerName: cust.name,
        amount: data.amount,
        type: data.isJama ? 'jama' : 'udhaar',
        dueDate,
        rawTranscript: data.rawTranscript
      });
    } else {
      openActionSheet(cust.id);
    }
  }

  handleNoisyShopFallback(rawTranscript) {
    SoundManager.playErrorTone();
    updateVoiceUIState(false, 'ದೊಡ್ಡ ಬಟನ್ ಬಳಸಿ / बोलिए या बटन दबाएं');
    const banner = document.getElementById('noisyShopBanner');
    if (banner) banner.style.display = 'block';
    SpeechReplies.speak(t(store.currentLang, 'noisySpeech'), store.currentLang);
  }

  processVoiceCommand(rawTranscript) {
    const text = this.normalizeNumerals(rawTranscript.toLowerCase().trim());

    // Handle targeted single-field voice dictation inside open modals
    if (this.captureTarget) {
      const target = this.captureTarget;
      this.captureTarget = null;
      if (target === 'newCustName') {
        const input = document.getElementById('newCustNameInput');
        if (input) input.value = rawTranscript.trim();
        SoundManager.playSuccessTone();
        updateVoiceUIState(false, `Name: ${rawTranscript.trim()}`);
        return;
      }
      if (target === 'phoneDigits') {
        const digits = text.replace(/\D/g, '').slice(0, 10);
        if (digits && phoneCaptureContext) {
          phoneCaptureContext.digits = digits;
          renderPhoneDigits();
          SoundManager.playSuccessTone();
          updateVoiceUIState(false, `Phone: ${digits}`);
        }
        return;
      }
      if (target === 'editAmount') {
        const amt = this.parseAmount(text);
        if (amt > 0 && editingContext) {
          editingContext.amount = amt;
          renderEditAmount();
          SoundManager.playSuccessTone();
          updateVoiceUIState(false, `Amount: ₹${amt}`);
        }
        return;
      }
      if (target === 'addAlias' && activeModalCustomerId) {
        const aliasVal = rawTranscript.trim();
        if (aliasVal) {
          const cust = store.getCustomerById(activeModalCustomerId);
          if (cust) {
            this.promptForConfirmation({
              kind: 'add_alias',
              customer: cust,
              customerName: cust.name,
              alias: aliasVal,
              amount: 0,
              dueDate: 'Today',
              rawTranscript
            });
          }
        }
        return;
      }
    }

    // 0a. Active Disambiguation Resolution (generalized fuzzy matching across all candidates)
    if (this.isAwaitingDisambiguation && this.pendingDisambig?.candidates?.length) {
      const resolved = matchCustomerFuzzy(rawTranscript, this.pendingDisambig.candidates, {
        minScore: 0.62,
        tieMargin: 0.04
      });
      if (resolved && !resolved.isAmbiguous) {
        this.resolveDisambiguation(resolved.customer.id);
        return;
      }
    }

    // 0b. Active Verification Safety Gate
    if (this.isAwaitingConfirmation && this.pendingAction) {
      const isAffirmative = /(haan|ha|haa|yes|theek|sahi|kar do|jod do|save|houdu|howdu|sari|ho|aam|aama|seri|ಹಾ|ಹೌದು|ಸರಿ|हाँ|हां|सही|ठीक|जोड़|हो|होय|ஆம்|சரி)/i.test(text);
      const isNegative = /(nahi|na|no|mat|cancel|galat|beda|bedi|nako|venda|ಬೇಡ|ಇಲ್ಲ|नहीं|नको|गलत|இல்லை|வேண்டாம்)/i.test(text);
      if (isAffirmative) {
        this.confirmPendingAction();
        return;
      }
      if (isNegative) {
        this.cancelPendingAction();
        return;
      }
    }

    // 1. Add Per-Customer Alias Command ("Basavaraj ko Auto wale Anna naam se jodo" / "Add alias ... for ...")
    const aliasParsed = this.parseAliasCommand(rawTranscript);
    if (aliasParsed) {
      const matched = this.matchCustomer(aliasParsed.customerPart || rawTranscript);
      if (matched && matched.isAmbiguous) {
        this.promptDisambiguation(matched.candidates, rawTranscript, text, {
          isAlias: true,
          aliasText: aliasParsed.aliasText
        });
        return;
      }
      const target = matched || (activeModalCustomerId ? store.getCustomerById(activeModalCustomerId) : null);
      if (target && aliasParsed.aliasText) {
        this.promptForConfirmation({
          kind: 'add_alias',
          customer: target,
          customerName: target.name,
          alias: aliasParsed.aliasText,
          amount: 0,
          dueDate: 'Today',
          rawTranscript
        });
        return;
      }
    }

    // 1b. Add New Customer Command ("Naya grahak jodo: Kiran, Vadgaon, 200 udhaar")
    const isNewCustomerCmd = /(naya grahak|new customer|add customer|hosa grahaka|navin grahak|puthiya vaadikkaiyaalar|नया ग्राहक|नवीन ग्राहक|ಹೊಸ ಗ್ರಾಹಕ|புதிய வாடிக்கையாளர்)/i.test(text);
    if (isNewCustomerCmd) {
      const parsed = this.parseNewCustomerCommand(rawTranscript, text);
      if (parsed) {
        this.promptForConfirmation({
          kind: 'new_customer',
          customerName: parsed.name,
          area: parsed.area,
          phone: parsed.phone,
          amount: parsed.amount,
          type: parsed.type,
          dueDate: 'Today',
          rawTranscript
        });
        return;
      }
    }

    // 2. Customer Past History Command ("Sunita ka pichla hisab batao")
    const isHistoryCmd = /(pichla hisab|pichhla hisab|purana hisab|hisab batao|history|timeline|past entries|hinde|ಹಿಂದಿನ ಲೆಕ್ಕ|ಕಳೆದ ಲೆಕ್ಕ|मागील हिशोब|பழைய கணக்கு|पिछला हिसाब)/i.test(text);
    if (isHistoryCmd) {
      const matched = this.matchCustomer(text);
      if (matched && matched.isAmbiguous) {
        this.promptDisambiguation(matched.candidates, rawTranscript, text, { isHistory: true });
        return;
      }
      const target = matched || (activeModalCustomerId ? store.getCustomerById(activeModalCustomerId) : store.customers[0]);
      if (target) {
        openCustomerHistoryFlow(target);
        return;
      }
    }

    // 3. Edit Transaction Command ("Badal ke 250 karo")
    const isEditCmd = /(badal ke|badalke|change to|update to|edit|sudhar|बदल|सुधार|ತಿದ್ದು|ಬದಲಾಯಿಸು|மாற்று)/i.test(text);
    if (isEditCmd) {
      const amount = this.parseAmount(text);
      if (amount > 0) {
        const matched = this.matchCustomer(text);
        if (matched && matched.isAmbiguous) {
          this.promptDisambiguation(matched.candidates, rawTranscript, text, { amount, isEdit: true });
          return;
        }
        const targetCust = matched || (activeModalCustomerId ? store.getCustomerById(activeModalCustomerId) : null);
        if (targetCust) {
          const timeline = store.getTimeline(targetCust.id);
          const lastTx = timeline[timeline.length - 1];
          if (lastTx) {
            this.promptForConfirmation({
              kind: 'edit_tx',
              txId: lastTx.id,
              customer: targetCust,
              customerName: targetCust.name,
              amount,
              type: lastTx.type,
              dueDate: 'Today',
              rawTranscript
            });
            return;
          }
        }
      }
    }

    // 4. Delete Transaction Command ("Aakhri entry hatao")
    const isDeleteCmd = /(entry hatao|entry delete|hatao|delete entry|ಮೂಲ ಅಳಿಸು|अंतिम नोंद काढा|பதிவை நீக்கு)/i.test(text);
    if (isDeleteCmd) {
      const matched = this.matchCustomer(text);
      if (matched && matched.isAmbiguous) {
        this.promptDisambiguation(matched.candidates, rawTranscript, text, { isDelete: true });
        return;
      }
      const targetCust = matched || (activeModalCustomerId ? store.getCustomerById(activeModalCustomerId) : null);
      if (targetCust) {
        const timeline = store.getTimeline(targetCust.id);
        const lastTx = timeline[timeline.length - 1];
        if (lastTx) {
          this.promptForConfirmation({
            kind: 'delete_tx',
            txId: lastTx.id,
            customer: targetCust,
            customerName: targetCust.name,
            amount: lastTx.amount,
            type: lastTx.type,
            dueDate: 'Today',
            rawTranscript
          });
          return;
        }
      }
    }

    // 4b. Aaj Ka Hisab Voice Summary ("Aaj kitna udhaar gaya aur kitna vasool hua?")
    const isHisabCmd = /(aaj ka hisab|aaj kitna|kitna udhaar|kitna vasool|today summary|daily summary|ಇಂದಿನ ಲೆಕ್ಕ|आजचा हिशोब|இன்றைய கணக்கு)/i.test(text);
    if (isHisabCmd) {
      openHisabModal(true);
      return;
    }

    // 5. Ledger Voice Query ("Is hafte kiska paisa baaki hai?")
    const isLedgerQuery = /(is hafte kiska|kiska paisa|kiska baki|kiska baaki|kisko dena|kiske paise|baki khata|kon baaki|yaara baki|kiska udhaar|who owes|whose money|pending list|कोणाचे पैसे|कोणाची उधारी|किसका पैसा|किसका बाकी|ಯಾರ ಬಾಕಿ|ಯಾರ ದುಡ್ಡು|யார் பாக்கி)/i.test(text);
    if (isLedgerQuery) {
      this.handleLedgerQuery();
      return;
    }

    // 6. Polite Neighbor Reminder ("Sunita ko yaad dilao")
    const isReminderCmd = /(yaad dilao|yad dilao|remind|reminder|nenapisi|aathvan|aathvan kara|ninaivoottu|ನೆನಪಿಸಿ|याद दिलाओ|आठवण|நினைவூட்டு)/i.test(text);
    if (isReminderCmd) {
      const matched = this.matchCustomer(text);
      if (matched && matched.isAmbiguous) {
        this.promptDisambiguation(matched.candidates, rawTranscript, text, { isReminder: true });
        return;
      }
      const targetCustomer = matched || store.customers.find((c) => c.name.includes('Sunita')) || store.customers[0];
      if (targetCustomer) this.openNeighborReminder(targetCustomer);
      return;
    }

    // 7. Extract Amount & Action Type (Udhaar vs Jama)
    const amount = this.parseAmount(text);
    const isJama = /(diye|diya|de diya|jama|jam|paid|vapas|wapas|mil|aaya|bhedtu|credit|received|ಪಾವತಿ|ಜಮಾ|ವಾಪಸ್|जमा|दिए|दिया|चुका|आले|दिले|मिला|पे|पेड|पावती|वसूल|வரவு|ஜமா|செலுத்தினார்|கொடுத்தார்)/i.test(text);
    const matchedCustomer = this.matchCustomer(text);

    if (matchedCustomer && matchedCustomer.isAmbiguous) {
      this.promptDisambiguation(matchedCustomer.candidates, rawTranscript, text, { amount, isJama });
      return;
    }

    if (matchedCustomer && amount > 0) {
      // EVERY voice money command (udhaar AND jama) enters Haan/Yes confirmation gate!
      const dueDate = this.parseDueDate(text);
      this.promptForConfirmation({
        kind: 'tx',
        customer: matchedCustomer,
        customerName: matchedCustomer.name,
        amount,
        type: isJama ? 'jama' : 'udhaar',
        dueDate: isJama ? 'Today' : dueDate,
        rawTranscript
      });
    } else if (matchedCustomer && amount === 0) {
      openActionSheet(matchedCustomer.id);
      SoundManager.playSuccessTone();
      updateVoiceUIState(false, `Opening ${matchedCustomer.name}...`);
    } else if (!matchedCustomer && amount > 0) {
      SoundManager.playSuccessTone();
      updateVoiceUIState(false, `Heard ₹${amount} — tap customer or speak name + amount`);
      const banner = document.getElementById('noisyShopBanner');
      if (banner) banner.style.display = 'block';
    } else {
      this.handleNoisyShopFallback(rawTranscript);
    }
  }

  parseAliasCommand(rawText) {
    const clean = String(rawText || '').trim();
    // Pattern A: "<Cust> ka upnaam <Alias> rakho" / "<Cust> ko <Alias> naam se jodo" / native hi/kn/mr/ta equivalents
    let m = clean.match(/^(.+?)\s+(?:ka\s+upnaam|ko|ge|la|का\s+उपनाम|को|ಗೆ|ला)\s+(.+)$/i);
    if (m && /(upnaam|naam se jodo|addahesaru|topannav|alias|उपनाम|अಡ್ಡಹೆಸರು|अड्डहेसरु|टोपणनाव|पुனைப்பெயர்|ಸೇರಿಸು|रखो|ठेवा|जोड़ो)/i.test(clean)) {
      const cleanedAlias = m[2]
        .replace(/\b(naam se jodo|rakho|alias|upnaam|topannav|addahesaru)\b/gi, '')
        .replace(/(उपनाम|अಡ್ಡಹೆಸರು|अड्डहेसरु|टोपणनाव|पुனைப்பெயர்|ಸೇರಿಸು|रखो|ठेवा|जोड़ो|नाम से जोड़ो)/g, '')
        .trim();
      return {
        customerPart: m[1].trim(),
        aliasText: cleanedAlias
      };
    }
    // Pattern B: "Add alias <Alias> for <Cust>"
    m = clean.match(/^(?:add\s+alias|set\s+alias|alias)\s+(.+?)\s+(?:for|to|of)\s+(.+)$/i);
    if (m) {
      return { customerPart: m[2].trim(), aliasText: m[1].trim() };
    }
    // Pattern C: "<Cust> alias <Alias>"
    m = clean.match(/^(.+?)\s+(?:alias|upnaam|उपनाम|अಡ್ಡಹೆಸರು|अड्डहेसरु|टोपणनाव|புனைப்பெயர்)[:\s]+(.+)$/i);
    if (m) {
      return { customerPart: m[1].trim(), aliasText: m[2].trim() };
    }
    return null;
  }

  parseAmount(text) {
    return parseSpokenAmount(text);
  }

  matchCustomer(text) {
    const res = matchCustomerFuzzy(text, store.customers);
    if (!res) return null;
    if (res.isAmbiguous) return { isAmbiguous: true, candidates: res.candidates };
    return res.customer;
  }
}

const voiceEngine = new VoiceRecognitionEngine();
window.voiceEngine = voiceEngine;

// ─── Per-Language MediaRecorder for Ramesh's Owner Voice Greeting (IndexedDB) ─
const greetingDb = new PerLangGreetingStore();

class OwnerGreetingRecorder {
  constructor() {
    this.mediaRecorder = null;
    this.audioChunks = [];
    this.audioUrl = null;
    this.isRecording = false;
    this.recordingLang = 'kn-IN';
  }

  getActiveClipLang(customer = null) {
    return customer?.lang || store.currentLang || 'kn-IN';
  }

  async refreshUiForLang(lang) {
    const cleanLang = lang || store.currentLang || 'kn-IN';
    const tagEl = document.getElementById('greetingLangTag');
    if (tagEl) tagEl.textContent = `(${cleanLang})`;

    const res = await greetingDb.getGreetingClip(cleanLang);
    this.audioUrl = res.dataUrl;
    updateGreetingUI(Boolean(res.dataUrl), res.source, cleanLang);
  }

  async startRecording(lang) {
    this.recordingLang = lang || store.currentLang || 'kn-IN';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.mediaRecorder = new MediaRecorder(stream);
      this.audioChunks = [];

      this.mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) this.audioChunks.push(e.data);
      };

      this.mediaRecorder.onstop = () => {
        const blob = new Blob(this.audioChunks, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.readAsDataURL(blob);
        reader.onloadend = async () => {
          this.audioUrl = reader.result;
          const saved = await greetingDb.saveGreetingClip(this.recordingLang, this.audioUrl);
          if (saved.ok) {
            await this.refreshUiForLang(this.recordingLang);
            SpeechReplies.speak(
              t(store.currentLang, 'greetingSavedForLang', { lang: this.recordingLang }),
              store.currentLang
            );
          } else {
            updateVoiceUIState(false, t(store.currentLang, 'storageFullMsg'));
          }
        };
      };

      this.mediaRecorder.start();
      this.isRecording = true;
      SoundManager.playStartListenTone();
      updateGreetingRecordingUI(true);
    } catch (_) {
      updateVoiceUIState(false, t(store.currentLang, 'micBlockedMsg'));
      SoundManager.playErrorTone();
    }
  }

  stopRecording() {
    if (this.mediaRecorder && this.isRecording) {
      this.mediaRecorder.stop();
      this.isRecording = false;
      this.mediaRecorder.stream.getTracks().forEach((track) => track.stop());
      updateGreetingRecordingUI(false);
    }
  }

  async playGreeting(lang) {
    const targetLang = lang || store.currentLang || 'kn-IN';
    const { dataUrl } = await greetingDb.getGreetingClip(targetLang);
    if (dataUrl) {
      const audio = new Audio(dataUrl);
      audio.play().catch(() => {});
    } else {
      SpeechReplies.speak(
        'ನಮಸ್ಕಾರ, ನಾನು ರಮೇಶ್ ಕಿರಾಣಾ ಅಂಗಡಿಯಿಂದ ಮಾತನಾಡುತ್ತಿದ್ದೇನೆ. ನಿಮ್ಮ ಕಿರಾಣಾ ಲೆಕ್ಕ ವಿವರ ಇಲ್ಲಿದೆ.',
        targetLang
      );
    }
  }

  async playForReminder(customer) {
    const custLang = customer?.lang || store.currentLang || 'kn-IN';
    const { dataUrl } = await greetingDb.getGreetingClip(custLang);
    if (dataUrl) {
      const audio = new Audio(dataUrl);
      audio.onended = () => SpeechReplies.speakNeighborReminder(customer);
      audio.onerror = () => SpeechReplies.speakNeighborReminder(customer);
      audio.play().catch(() => SpeechReplies.speakNeighborReminder(customer));
    } else {
      SpeechReplies.speakNeighborReminder(customer);
    }
  }
}

const greetingRecorder = new OwnerGreetingRecorder();

// ─── Layout Helpers & Popover Control ────────────────────────────────────────
function isDesktopSplitLayout() {
  return typeof window !== 'undefined' && window.innerWidth >= 900;
}

function closeAllPopovers() {
  [
    ['langDropdownMenu', 'langMenuBtn'],
    ['toolsPopover', 'btnHeaderTools'],
    ['demoChipsPopover', 'btnDemoPopover']
  ].forEach(([menuId, btnId]) => {
    document.getElementById(menuId)?.classList.remove('open');
    document.getElementById(btnId)?.setAttribute('aria-expanded', 'false');
  });
}

function togglePopover(menuId, btnId) {
  const menu = document.getElementById(menuId);
  const btn = document.getElementById(btnId);
  if (!menu) return;
  const willOpen = !menu.classList.contains('open');
  closeAllPopovers();
  if (willOpen) {
    menu.classList.add('open');
    btn?.setAttribute('aria-expanded', 'true');
  }
}

function updateRowSelectionStyles() {
  document.querySelectorAll('.customer-card.selected-row').forEach((card) => {
    if (card.dataset.openCust !== activeModalCustomerId) {
      card.classList.remove('selected-row');
    }
  });
  if (activeModalCustomerId) {
    document.getElementById(`card-${activeModalCustomerId}`)?.classList.add('selected-row');
  }
}

// ─── Rendering Functions (XSS-Safe via escapeHtml + Delegated Events) ─────────
function renderAll() {
  syncDetailCanvasOnRender({ selectIdOnly: true });
  renderSummary();
  renderFilters();
  renderCustomerList();
  renderNoisyFallbackButtons();
  updateSimChips(store.currentLang);
  syncDetailCanvasOnRender();
}

function syncDetailCanvasOnRender({ selectIdOnly = false } = {}) {
  const target =
    (activeModalCustomerId && store.getCustomerById(activeModalCustomerId)) ||
    store.customers[0];
  if (!target) return;
  if (isDesktopSplitLayout() || document.getElementById('actionModal')?.classList.contains('open')) {
    if (selectIdOnly) {
      activeModalCustomerId = target.id;
    } else {
      populateDetailCanvas(target.id);
    }
  }
}

function renderSummary() {
  const customers = store.customers;
  const total = customers.reduce((acc, c) => acc + Math.max(0, deriveCustomerBalance(c)), 0);
  const totalEl = document.getElementById('totalUdhaarAmount');
  if (totalEl) totalEl.textContent = `₹${total.toLocaleString('en-IN')}`;

  const lblTotal = document.getElementById('lblTotalUdhaar');
  if (lblTotal) lblTotal.textContent = t(store.currentLang, 'totalUdhaar');

  const activeCount = customers.filter((c) => deriveCustomerBalance(c) > 0).length;
  const countEl = document.getElementById('totalCustomerCount');
  if (countEl) {
    countEl.textContent = t(store.currentLang, 'customersSummary', {
      total: customers.length,
      active: activeCount
    });
  }

  const trashBtn = document.getElementById('btnOpenTrash');
  if (trashBtn) {
    trashBtn.textContent = `🗑️ ${t(store.currentLang, 'trashBtn', { count: store.getRecoverableTrash().length })}`;
  }

  const newBtn = document.getElementById('btnOpenNewCustomer');
  if (newBtn) newBtn.textContent = t(store.currentLang, 'addCustomerBtn');

  const langTag = document.getElementById('activeLangTag');
  if (langTag) langTag.textContent = t(store.currentLang, 'langCodeBadge');
  const toolsLbl = document.getElementById('lblToolsMenuBtn');
  if (toolsLbl) toolsLbl.textContent = t(store.currentLang, 'toolsMenuBtn');

  // Update Daily Aaj Ka Hisab strip + Weekly Backup alert
  const hisab = computeAajKaHisab(customers, { softCreditLimit: store.settings.softCreditLimit });
  const hisabStrip = document.getElementById('dailyHisabStripText');
  if (hisabStrip) {
    hisabStrip.textContent = t(store.currentLang, 'hisabCardSummary', {
      udhaar: hisab.todayUdhaarTotal.toLocaleString('en-IN'),
      jama: hisab.todayJamaTotal.toLocaleString('en-IN')
    });
  }

  const backupBanner = document.getElementById('weeklyBackupBanner');
  if (backupBanner) {
    const showWeekly = shouldPromptWeeklyBackup(store.ledger);
    backupBanner.style.display = showWeekly ? 'flex' : 'none';
    const backupTxt = document.getElementById('weeklyBackupText');
    if (backupTxt) backupTxt.textContent = t(store.currentLang, 'weeklyBackupBanner');
  }

  document.getElementById('badgeAll').textContent = customers.length;
  document.getElementById('badgeLate').textContent = customers.filter((c) => c.status === 'late').length;
  document.getElementById('badgeSoon').textContent = customers.filter((c) => c.status === 'soon').length;
  document.getElementById('badgePaid').textContent = customers.filter((c) => c.status === 'paid').length;
}

function renderFilters() {
  const filterKeyMap = {
    all: 'filterAll',
    late: 'filterLate',
    soon: 'filterSoon',
    paid: 'filterPaid'
  };
  document.querySelectorAll('.filter-chip').forEach((chip) => {
    const isActive = chip.dataset.filter === store.currentFilter;
    chip.classList.toggle('active', isActive);
    chip.setAttribute('aria-selected', isActive ? 'true' : 'false');
    const txtEl = chip.querySelector('[data-i18n-filter]');
    if (txtEl && filterKeyMap[chip.dataset.filter]) {
      txtEl.textContent = t(store.currentLang, filterKeyMap[chip.dataset.filter]);
    }
  });
}

function buildCustomerCardHtml(cust) {
  const bal = deriveCustomerBalance(cust);
  let statusHtml = '';
  if (bal < 0) {
    statusHtml = `<span class="status-badge paid">${escapeHtml(t(store.currentLang, 'statusAdvance', { amt: Math.abs(bal) }))}</span>`;
  } else if (cust.status === 'late') {
    statusHtml = `<span class="status-badge late">${escapeHtml(t(store.currentLang, 'statusLate', { d: cust.daysOverdue || 14 }))}</span>`;
  } else if (cust.status === 'soon') {
    statusHtml = `<span class="status-badge soon">${escapeHtml(t(store.currentLang, 'statusSoon', { d: cust.dueInDays || 2 }))}</span>`;
  } else {
    statusHtml = `<span class="status-badge paid">${escapeHtml(t(store.currentLang, 'statusPaid'))}</span>`;
  }

  const phoneDisplay = cust.phone ? escapeHtml(cust.phone) : escapeHtml(t(store.currentLang, 'noPhone'));
  const amountDisplay = bal < 0 ? `-₹${Math.abs(bal).toLocaleString('en-IN')}` : `₹${bal.toLocaleString('en-IN')}`;
  const aliasHtml = (cust.aliases || []).length
    ? `<span class="card-alias-tag">🏷️ ${escapeHtml(cust.aliases.join(', '))}</span>`
    : '';
  const limitCheck = checkSoftCreditAlert(cust, { softCreditLimit: store.settings.softCreditLimit });
  const limitHtml = limitCheck.exceededNow
    ? `<span class="soft-limit-badge">${escapeHtml(t(store.currentLang, 'softLimitBadge', { limit: limitCheck.limit.toLocaleString('en-IN') }))}</span>`
    : '';
  const isSelected = cust.id === activeModalCustomerId ? ' selected-row' : '';

  return `
      <article class="customer-card${isSelected}" id="card-${escapeHtml(cust.id)}" data-open-cust="${escapeHtml(cust.id)}" tabindex="0" role="listitem">
        <div class="card-top">
          <div class="customer-info">
            <h2 class="customer-name">${escapeHtml(cust.name)}</h2>
            <div class="customer-meta">
              <span>${escapeHtml(cust.area || 'Local')}</span>
              <span>• ${escapeHtml(cust.lastUpdated || 'Today')}</span>
              <span class="meta-phone">• ${phoneDisplay}</span>
            </div>
            <div class="row-badges-line">${statusHtml}${limitHtml}${aliasHtml}</div>
          </div>
          <div class="row-right">
            <div class="row-amount-block">
              <div class="customer-amount">${amountDisplay}</div>
            </div>
            <span class="row-chevron" aria-hidden="true">›</span>
          </div>
        </div>

        <div class="card-actions">
          <button type="button" class="action-btn btn-add-udhaar" data-card-action="udhaar" data-cust-id="${escapeHtml(cust.id)}" title="Quick +100 Udhaar">
            + ₹100 Udhaar
          </button>
          <button type="button" class="action-btn btn-add-jama" data-card-action="jama" data-cust-id="${escapeHtml(cust.id)}" title="Quick 100 Jama">
            ✓ 100 Jama
          </button>
          <button type="button" class="action-btn btn-remind" data-card-action="remind" data-cust-id="${escapeHtml(cust.id)}" title="Play Voice Reminder" aria-label="Play voice reminder">
            🔊
          </button>
        </div>
      </article>`;
}

let renderBatchToken = 0;

function renderCustomerList() {
  const listEl = document.getElementById('customerList');
  if (!listEl) return;

  const filtered = store.customers.filter((c) => {
    if (store.currentFilter === 'all') return true;
    return c.status === store.currentFilter;
  });

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="empty-state">No customers in this category.</div>`;
    return;
  }

  // First-paint performance optimization for 500+ customers: render initial 45 immediately (<50ms), stream remainder cleanly
  const FIRST_BATCH = 45;
  const token = ++renderBatchToken;
  listEl.innerHTML = filtered.slice(0, FIRST_BATCH).map(buildCustomerCardHtml).join('');

  if (filtered.length > FIRST_BATCH) {
    let idx = FIRST_BATCH;
    const schedule =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (fn) => setTimeout(fn, 0);
    const appendChunk = () => {
      if (token !== renderBatchToken) return;
      const slice = filtered.slice(idx, idx + 80);
      if (slice.length === 0) return;
      listEl.insertAdjacentHTML('beforeend', slice.map(buildCustomerCardHtml).join(''));
      idx += 80;
      if (idx < filtered.length) schedule(appendChunk);
    };
    schedule(appendChunk);
  }
}

function renderCustomerTimeline(customerId) {
  const listEl = document.getElementById('customerTimelineList');
  if (!listEl) return;
  const titleEl = document.getElementById('lblTimelineTitle');
  if (titleEl) titleEl.textContent = t(store.currentLang, 'historyTitle');

  const timeline = store.getTimeline(customerId).slice().reverse();
  if (timeline.length === 0) {
    listEl.innerHTML = `<div class="tx-meta">${escapeHtml(t(store.currentLang, 'noHistory'))}</div>`;
    return;
  }

  listEl.innerHTML = timeline
    .map((tx) => {
      const dateStr = new Date(tx.ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      const typeLabel = tx.type === 'jama' ? t(store.currentLang, 'jamaShort') : t(store.currentLang, 'udhaarShort');
      const sign = tx.type === 'jama' ? '-' : '+';
      const editedHtml = tx.edited
        ? `<span class="tx-edited-badge">${escapeHtml(t(store.currentLang, 'editedBadge'))}</span>`
        : '';
      const origHtml = tx.edited && tx.original
        ? ` • ${escapeHtml(t(store.currentLang, 'originalNote', { type: tx.original.type, amt: tx.original.amount }))}`
        : '';

      return `
      <div class="timeline-item">
        <div class="tx-left">
          <div class="tx-title-row">
            <span class="tx-type-tag ${escapeHtml(tx.type)}">${escapeHtml(typeLabel)}</span>
            ${editedHtml}
            <span class="tx-meta">${escapeHtml(dateStr)}</span>
          </div>
          <div class="tx-meta">${escapeHtml(tx.note || '')}${origHtml}</div>
        </div>
        <div class="tx-right">
          <div class="tx-amount-col">
            <div class="tx-amt">${sign}₹${tx.amount.toLocaleString('en-IN')}</div>
            <div class="tx-bal-after">Bal ₹${tx.balanceAfter.toLocaleString('en-IN')}</div>
          </div>
          <button type="button" class="tx-mini-btn" data-tx-action="edit" data-cust-id="${escapeHtml(customerId)}" data-tx-id="${escapeHtml(tx.id)}" aria-label="Edit entry" title="Edit">✏️</button>
          <button type="button" class="tx-mini-btn danger" data-tx-action="delete" data-cust-id="${escapeHtml(customerId)}" data-tx-id="${escapeHtml(tx.id)}" aria-label="Delete entry" title="Delete">🗑️</button>
        </div>
      </div>`;
    })
    .join('');
}

function renderTrashList() {
  const listEl = document.getElementById('trashItemsList');
  if (!listEl) return;
  const items = store.getRecoverableTrash();
  if (items.length === 0) {
    listEl.innerHTML = `<div class="tx-meta" style="padding: 12px 0;">No deleted entries or customers in the last 30 days.</div>`;
    return;
  }

  listEl.innerHTML = items
    .map((item) => {
      const when = new Date(item.deletedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      const desc =
        item.kind === 'customer'
          ? `Customer • ₹${item.amount.toLocaleString('en-IN')}`
          : `${item.type === 'jama' ? 'Jama' : 'Udhaar'} ₹${item.amount.toLocaleString('en-IN')} • ${item.note || ''}`;

      return `
      <div class="timeline-item">
        <div class="tx-left">
          <strong style="font-size: 16px;">${escapeHtml(item.customerName)}</strong>
          <div class="tx-meta">${escapeHtml(desc)} • Deleted ${escapeHtml(when)}</div>
        </div>
        <button type="button" class="timeline-speak-btn" data-restore-kind="${escapeHtml(item.kind)}" data-cust-id="${escapeHtml(item.customerId)}" data-tx-id="${escapeHtml(item.txId || '')}">
          Restore
        </button>
      </div>`;
    })
    .join('');
}

function renderNoisyFallbackButtons() {
  const box = document.getElementById('noisyShopButtons');
  if (!box) return;
  const firstCust = store.customers[0];
  const custName = firstCust ? firstCust.name : 'Sunita Patil';
  const shortName = custName.split(' ')[0];

  box.innerHTML = `
    <button type="button" class="noisy-chip" data-noisy-type="udhaar" data-noisy-amt="100">${escapeHtml(shortName)} +₹100 Udhaar</button>
    <button type="button" class="noisy-chip" data-noisy-type="udhaar" data-noisy-amt="200">${escapeHtml(shortName)} +₹200 Udhaar</button>
    <button type="button" class="noisy-chip" data-noisy-type="jama" data-noisy-amt="100">${escapeHtml(shortName)} ✓ ₹100 Jama</button>
    <button type="button" class="noisy-chip" data-noisy-type="jama" data-noisy-amt="200">${escapeHtml(shortName)} ✓ ₹200 Jama</button>
    <button type="button" class="noisy-chip noisy-mic-retry" id="btnNoisyRetryMic">🎙️ Try Mic Again</button>
  `;
}

// ─── Modal & Detail Canvas Controllers ────────────────────────────────────────
function populateDetailCanvas(customerId) {
  activeModalCustomerId = customerId;
  const cust = store.getCustomerById(customerId);
  if (!cust) return;

  const bal = deriveCustomerBalance(cust);
  document.getElementById('modalCustomerName').textContent = cust.name;
  document.getElementById('modalCustomerMeta').textContent = `${cust.area || 'Local'} • ${cust.phone || t(store.currentLang, 'noPhone')}`;
  document.getElementById('modalCustomerBalance').textContent =
    bal < 0 ? `Advance ₹${Math.abs(bal).toLocaleString('en-IN')}` : `₹${bal.toLocaleString('en-IN')}`;

  const langNames = {
    'kn-IN': 'Kannada (ಕನ್ನಡ)',
    'hi-IN': 'Hindi (हिंदी)',
    'mr-IN': 'Marathi (मराठी)',
    'ta-IN': 'Tamil (தமிழ்)',
    'en-IN': 'English'
  };
  document.getElementById('customerLangBadge').textContent = langNames[cust.lang] || 'Kannada';
  document.getElementById('modalReminderCustLabel').textContent = `Reminder (${cust.name.split(' ')[0]})`;

  const limitAlert = document.getElementById('modalSoftLimitAlert');
  if (limitAlert) {
    const check = checkSoftCreditAlert(cust, { softCreditLimit: store.settings.softCreditLimit });
    if (check.exceededNow) {
      limitAlert.style.display = 'block';
      limitAlert.textContent = t(store.currentLang, 'softLimitWarning', {
        limit: check.limit.toLocaleString('en-IN'),
        proj: check.currentBalance.toLocaleString('en-IN')
      });
    } else {
      limitAlert.style.display = 'none';
    }
  }

  updateModalActionLabels();
  renderCustomerTimeline(customerId);
  renderCustomerAliases(customerId);
  renderUpiBoxInto(document.getElementById('detailUpiBox'), cust, {
    sizePx: 148,
    openButtonId: 'btnOpenUpiFromDetail'
  });
  greetingRecorder.refreshUiForLang(cust.lang);
  updateRowSelectionStyles();
}

function openActionSheet(customerId) {
  populateDetailCanvas(customerId);
  document.getElementById('actionModal')?.classList.add('open');
}

function renderCustomerAliases(customerId) {
  const cust = store.getCustomerById(customerId);
  const titleEl = document.getElementById('lblAliasTitle');
  const listEl = document.getElementById('customerAliasList');
  if (titleEl) titleEl.textContent = t(store.currentLang, 'aliasLabel');
  if (!listEl || !cust) return;

  const aliases = cust.aliases || [];
  if (aliases.length === 0) {
    listEl.innerHTML = `<span class="tx-meta">${escapeHtml(t(store.currentLang, 'aliasEmpty'))}</span>`;
    return;
  }

  listEl.innerHTML = aliases
    .map(
      (a) => `
      <span class="alias-pill">
        <span>🏷️ ${escapeHtml(a)}</span>
        <button type="button" class="alias-remove-btn" data-remove-alias="${escapeHtml(a)}" aria-label="Remove alias">✕</button>
      </span>
    `
    )
    .join('');
}

function updateModalActionLabels() {
  const uEl = document.getElementById('btnModalUdhaarText');
  const jEl = document.getElementById('btnModalJamaText');
  if (uEl) uEl.textContent = `+ ₹${selectedModalAmount} Udhaar`;
  if (jEl) jEl.textContent = `✓ ₹${selectedModalAmount} Jama`;
}

function closeActionSheet() {
  document.getElementById('actionModal')?.classList.remove('open');
  if (!isDesktopSplitLayout()) {
    activeModalCustomerId = null;
    updateRowSelectionStyles();
  }
}

function openCustomerHistoryFlow(cust) {
  const lastFive = store.getLastTransactions(cust.id, 5);
  openActionSheet(cust.id);
  SoundManager.playSuccessTone();
  updateVoiceUIState(false, `📜 ${cust.name}: showing last ${lastFive.length} entries`);
  SpeechReplies.speakCustomerHistory(cust, lastFive);
}

/** Explicit 1-tap Udhaar/Jama save (tap counts as confirmation; checks Advance before negative balance) */
function quickTapTransaction(customerId, type, amount) {
  const attempt = (allowAdvance = false) => {
    try {
      const res = store.addTransaction(customerId, {
        type,
        amount,
        note: type === 'jama' ? '1-Tap Jama' : '1-Tap Udhaar',
        allowAdvance
      });
      if (!res.ok && res.reason === 'NEGATIVE_BALANCE') {
        openConfirmDialog({
          title: 'Allow Advance Payment?',
          message: t(store.currentLang, 'confirmAdvanceMsg', { amt: res.advanceAmount }),
          confirmLabel: 'Yes, Record Advance',
          onConfirm: () => attempt(true)
        });
        return;
      }
      if (res.ok) {
        if (type === 'jama') {
          SpeechReplies.confirmJama(res.customer.name, amount, res.balance);
        } else {
          SpeechReplies.confirmUdhaar(res.customer.name, amount);
        }
        SoundManager.playSuccessTone();
        renderAll();
        if (activeModalCustomerId === customerId) openActionSheet(customerId);
        highlightCustomerCard(customerId);
      }
    } catch (err) {
      if (err && err.message === 'STORAGE_FULL') {
        updateVoiceUIState(false, t(store.currentLang, 'storageFullMsg'));
        SoundManager.playErrorTone();
      }
    }
  };
  attempt(false);
}

function openEditTransactionModal(customerId, txId) {
  const cust = store.getCustomerById(customerId);
  if (!cust) return;
  const tx = (cust.transactions || []).find((x) => x.id === txId && !x.deletedAt);
  if (!tx) return;

  editingContext = {
    customerId,
    txId,
    type: tx.type,
    amount: tx.amount,
    note: tx.note || ''
  };

  document.getElementById('editTxCustomerMeta').textContent = cust.name;
  document.getElementById('editTxNoteInput').value = editingContext.note;
  renderEditTypeButtons();
  renderEditAmount();
  document.getElementById('editTxModal').classList.add('open');
}

function renderEditTypeButtons() {
  if (!editingContext) return;
  document.getElementById('btnEditTypeUdhaar').classList.toggle('active', editingContext.type === 'udhaar');
  document.getElementById('btnEditTypeJama').classList.toggle('active', editingContext.type === 'jama');
}

function renderEditAmount() {
  if (!editingContext) return;
  document.getElementById('editAmountDisplay').textContent = `₹${editingContext.amount.toLocaleString('en-IN')}`;
  document.getElementById('editTxAmountInput').value = String(editingContext.amount);
}

function openPhoneCaptureModal(customerOrNull, { onSave, onSkip } = {}) {
  phoneCaptureContext = {
    customerId: customerOrNull ? customerOrNull.id : null,
    digits: customerOrNull ? customerOrNull.phone || '' : '',
    onSave,
    onSkip
  };
  document.getElementById('phoneModalSubtitle').textContent = customerOrNull
    ? `${customerOrNull.name} • Number bolo or tap digits`
    : 'Enter 10-digit phone or Skip';
  renderPhoneDigits();
  document.getElementById('phoneCaptureModal').classList.add('open');
}

function renderPhoneDigits() {
  const el = document.getElementById('phoneDigitsDisplay');
  if (!el || !phoneCaptureContext) return;
  const d = phoneCaptureContext.digits;
  el.textContent = d.length > 0 ? d : '_ _ _ _ _  _ _ _ _ _';
}

function openConfirmDialog({ title, message, confirmLabel, onConfirm }) {
  pendingConfirmActionCallback = onConfirm;
  document.getElementById('confirmActionTitle').textContent = title;
  document.getElementById('confirmActionMsg').textContent = message;
  document.getElementById('btnConfirmActionLabel').textContent = confirmLabel || 'Confirm';
  document.getElementById('confirmActionModal').classList.add('open');
}

function closeConfirmDialog() {
  document.getElementById('confirmActionModal').classList.remove('open');
  pendingConfirmActionCallback = null;
}

function sendWhatsAppReminder(customerId) {
  const cust = store.getCustomerById(customerId);
  if (!cust) return;

  if (!cust.phone) {
    openPhoneCaptureModal(cust, {
      onSave: (updatedCust) => sendWhatsAppReminder(updatedCust.id),
      onSkip: () => {
        updateVoiceUIState(false, 'WhatsApp skipped (no phone number saved).');
      }
    });
    return;
  }

  const amt = deriveCustomerBalance(cust);
  const pa = store.getEffectiveUpiId();
  const upiLink = pa && amt > 0 ? buildUpiPayLink({ pa, pn: store.settings.ownerName, am: amt }) : '';
  const upiSuffix = upiLink ? `\nPay ₹${amt} via UPI: ${upiLink}` : '';

  let msg = '';
  if (cust.lang === 'kn-IN') {
    msg = `ನಮಸ್ಕಾರ ${cust.name} ಅವರೇ, ರಮೇಶ್ ಕಿರಾಣಾ ಅಂಗಡಿ (ಬೆಳಗಾವಿ) ಯಿಂದ. ನಿಮ್ಮ ಕಿರಾಣಾ ಬಾಕಿ ₹${amt} ಆಗಿದೆ. ದಯವಿಟ್ಟು ಬಿಡುವಾದಾಗ ಪಾವತಿಸಿ. ಧನ್ಯವಾದಗಳು.${upiSuffix}`;
  } else if (cust.lang === 'mr-IN') {
    msg = `नमस्कार ${cust.name} ताई, रमेश किराणा बेळगाव कडून. आपली उधारी ₹${amt} बाकी आहे. कृपया सोयीनुसार जमा करावी. धन्यवाद.${upiSuffix}`;
  } else if (cust.lang === 'ta-IN') {
    msg = `வணக்கம் ${cust.name} அவர்களே, ரமேஷ் கிரானா கடையிலிருந்து. தங்களின் மளிகை பாக்கி தொகை ₹${amt} உள்ளது. வசதிப்படும் போது செலுத்துமாறு கேட்டுக்கொள்கிறோம். நன்றி.${upiSuffix}`;
  } else if (cust.lang === 'en-IN') {
    msg = `Hello ${cust.name}, from Ramesh Kirana (Belagavi). Your grocery balance is ₹${amt}. Please pay at your convenience. Thank you.${upiSuffix}`;
  } else {
    msg = `नमस्ते ${cust.name} जी, रमेश किराना बेलगावी से। आपका किराना उधार ₹${amt} बाकी है। कृपया जल्द जमा करें। धन्यवाद।${upiSuffix}`;
  }

  const cleanPhone = cust.phone.replace(/[^0-9]/g, '');
  window.open(`https://wa.me/91${cleanPhone}?text=${encodeURIComponent(msg)}`, '_blank');
}

function renderUpiBoxInto(box, customer, { sizePx = 180, openButtonId = 'btnOpenUpiFromReminder' } = {}) {
  if (!box || !customer) return;
  const pa = store.getEffectiveUpiId();
  const bal = Math.max(0, deriveCustomerBalance(customer));

  if (!pa) {
    box.innerHTML = `
      <div class="upi-setup-callout">
        <strong>🏦 ${escapeHtml(t(store.currentLang, 'setUpUpi'))}</strong>
        <span class="tx-meta">Add Ramesh's UPI ID once to attach a scannable payment QR.</span>
        <button type="button" class="tool-pill-btn tool-pill-primary" id="${escapeHtml(openButtonId)}">${escapeHtml(t(store.currentLang, 'setUpUpi'))}</button>
      </div>
    `;
    box.querySelector(`#${openButtonId}`)?.addEventListener('click', () => {
      document.getElementById('reminderPreviewModal')?.classList.remove('open');
      openSettingsBackupModal();
    });
    return;
  }

  const upiLink = buildUpiPayLink({ pa, pn: store.settings.ownerName, am: bal });
  const qrSvg = generateQrSvg(upiLink, { sizePx });
  const demoTag = !store.settings.upiId && store.settings.demoMode
    ? `<span class="tx-edited-badge">Demo Mode Preview</span>`
    : '';

  box.innerHTML = `
    <div style="display:flex; align-items:center; gap:6px; justify-content:center; flex-wrap:wrap;">
      <strong>Scan &amp; Pay ₹${bal.toLocaleString('en-IN')}</strong>
      ${demoTag}
    </div>
    <div class="upi-qr-frame">${qrSvg}</div>
    <span class="tx-meta">${escapeHtml(t(store.currentLang, 'upiPreviewLabel', { pa }))}</span>
    <a class="upi-pay-link" href="${escapeHtml(upiLink)}">Pay ₹${bal.toLocaleString('en-IN')} via UPI App</a>
  `;
}

function renderReminderUpiSection(customer) {
  renderUpiBoxInto(document.getElementById('reminderUpiBox'), customer, {
    sizePx: 180,
    openButtonId: 'btnOpenUpiFromReminder'
  });
}

let pendingBackupImport = null;
let qrScanStream = null;

function openHisabModal(speakAloud = false) {
  const summary = computeAajKaHisab(store.customers, { softCreditLimit: store.settings.softCreditLimit });
  document.getElementById('hisabModalTitle').textContent = t(store.currentLang, 'hisabTitle');
  document.getElementById('hisabDateMeta').textContent = new Date().toLocaleDateString('en-IN', {
    weekday: 'long', day: 'numeric', month: 'short'
  });
  document.getElementById('hisabTodayUdhaar').textContent = `₹${summary.todayUdhaarTotal.toLocaleString('en-IN')}`;
  document.getElementById('hisabTodayJama').textContent = `₹${summary.todayJamaTotal.toLocaleString('en-IN')}`;
  document.getElementById('hisabNewCusts').textContent = String(summary.newCustomersToday);
  document.getElementById('hisabTotalPending').textContent = `₹${summary.totalOutstanding.toLocaleString('en-IN')}`;

  const topListEl = document.getElementById('hisabTopOverdueList');
  if (topListEl) {
    if (summary.topOverdue.length === 0) {
      topListEl.innerHTML = `<div class="tx-meta">All accounts settled! Zero pending dues.</div>`;
    } else {
      topListEl.innerHTML = summary.topOverdue
        .map(
          (c, i) => `
          <div class="timeline-item">
            <div class="tx-left">
              <strong>${i + 1}. ${escapeHtml(c.name)}</strong>
              <div class="tx-meta">${escapeHtml(c.area || 'Local')} • ${c.status === 'late' ? '🔴 Late' : '🟡 Soon'}</div>
            </div>
            <div class="tx-right">
              <strong style="font-size:18px; color:var(--status-late);">₹${c.balance.toLocaleString('en-IN')}</strong>
              <button type="button" class="timeline-speak-btn" data-hisab-remind="${escapeHtml(c.id)}">Remind</button>
            </div>
          </div>`
        )
        .join('');
    }
  }

  document.getElementById('hisabModal').classList.add('open');

  if (speakAloud) {
    const msg = t(store.currentLang, 'hisabSpeech', {
      udhaar: summary.todayUdhaarTotal.toLocaleString('en-IN'),
      jama: summary.todayJamaTotal.toLocaleString('en-IN'),
      newCust: summary.newCustomersToday,
      total: summary.totalOutstanding.toLocaleString('en-IN')
    });
    SoundManager.playSuccessTone();
    updateVoiceUIState(false, `📊 Today Udhaar ₹${summary.todayUdhaarTotal} • Vasool ₹${summary.todayJamaTotal}`);
    SpeechReplies.speak(msg, store.currentLang);
  }
}

function openSettingsBackupModal() {
  const s = store.settings;
  document.getElementById('upiIdInput').value = s.upiId || '';
  document.getElementById('upiPayeeInput').value = s.ownerName || 'Ramesh Kirana';
  document.getElementById('toggleUpiDemoMode').checked = Boolean(s.demoMode);
  document.getElementById('creditLimitInput').value = String(s.softCreditLimit || 2000);

  document.querySelectorAll('#creditLimitPresets .preset-chip').forEach((chip) => {
    chip.classList.toggle('selected', parseInt(chip.dataset.limit, 10) === (s.softCreditLimit || 2000));
  });

  const lastEl = document.getElementById('lastBackupLabel');
  if (lastEl) {
    lastEl.textContent = s.lastBackupAt
      ? `Last: ${new Date(s.lastBackupAt).toLocaleDateString('en-IN')}`
      : 'Not backed up yet';
  }

  pendingBackupImport = null;
  document.getElementById('importPreviewBox').style.display = 'none';
  updateUpiConfigPreview();
  document.getElementById('settingsBackupModal').classList.add('open');
}

function updateUpiConfigPreview() {
  const box = document.getElementById('upiConfigPreviewBox');
  if (!box) return;
  const typedId = document.getElementById('upiIdInput').value.trim();
  const payee = document.getElementById('upiPayeeInput').value.trim() || 'Ramesh Kirana';
  const demoChecked = document.getElementById('toggleUpiDemoMode').checked;

  if (typedId) {
    if (isValidUpiId(typedId)) {
      box.innerHTML = `<strong style="color:var(--primary-green);">✓ Valid UPI Preview:</strong> Payee <strong>${escapeHtml(payee)}</strong> • <code>${escapeHtml(typedId)}</code>`;
    } else {
      box.innerHTML = `<strong style="color:var(--status-late);">✕ Invalid format:</strong> Use <code>name@handle</code> (e.g. rameshkirana@okaxis)`;
    }
  } else if (demoChecked) {
    box.innerHTML = `<strong style="color:#7A5300;">Demo Mode Active:</strong> Sample preview ID <code>rameshkirana.demo@upi</code> (not real)`;
  } else {
    box.innerHTML = `<span class="tx-meta">No UPI ID set — reminders will display a "Set up UPI" prompt instead of a QR.</span>`;
  }
}

function stopQrScanner() {
  if (qrScanStream) {
    qrScanStream.getTracks().forEach((track) => track.stop());
    qrScanStream = null;
  }
  const box = document.getElementById('qrScannerContainer');
  if (box) box.style.display = 'none';
}

async function startQrScanner() {
  const box = document.getElementById('qrScannerContainer');
  const video = document.getElementById('qrVideoPreview');
  const statusEl = document.getElementById('qrScanStatus');
  if (box) box.style.display = 'block';

  if (!('BarcodeDetector' in window)) {
    if (statusEl) statusEl.textContent = 'Live QR scanner unsupported here. Paste UPI ID below or upload QR image.';
    return;
  }

  try {
    qrScanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    video.srcObject = qrScanStream;
    await video.play();
    if (statusEl) statusEl.textContent = 'Point camera at your UPI QR code...';

    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    const scanLoop = async () => {
      if (!qrScanStream) return;
      try {
        const codes = await detector.detect(video);
        for (const code of codes) {
          const parsed = parseUpiUri(code.rawValue);
          if (parsed?.pa) {
            document.getElementById('upiIdInput').value = parsed.pa;
            if (parsed.pn) document.getElementById('upiPayeeInput').value = parsed.pn;
            updateUpiConfigPreview();
            SoundManager.playSuccessTone();
            stopQrScanner();
            return;
          }
        }
      } catch (_) {}
      if (qrScanStream) requestAnimationFrame(scanLoop);
    };
    requestAnimationFrame(scanLoop);
  } catch (_) {
    if (statusEl) statusEl.textContent = 'Camera blocked or unavailable. Paste UPI ID below or upload QR photo.';
  }
}

// ─── Voice & Undo UI Helpers (Slim Capsule + Centered Spotlight) ─────────────
function getLangDisplayPill(lang) {
  const map = {
    'kn-IN': '🌐 ಕನ್ನಡ',
    'hi-IN': '🌐 हिंदी',
    'mr-IN': '🌐 मराठी',
    'ta-IN': '🌐 தமிழ்',
    'en-IN': '🌐 English'
  };
  return map[lang] || '🌐 हिंदी';
}

function updateVoiceUIState(isRecording, text) {
  const bubble = document.getElementById('voiceFeedback');
  const wave = document.getElementById('voiceWave');
  const textEl = document.getElementById('voiceText');
  const micBtn = document.getElementById('micBtn');
  const spotlight = document.getElementById('voiceSpotlightOverlay');
  const spotTranscript = document.getElementById('spotlightTranscript');
  const spotBadge = document.getElementById('spotlightLangBadge');

  if (bubble) bubble.style.display = 'flex';
  if (textEl) textEl.textContent = text;
  announceLive(text, 'polite');

  if (isRecording) {
    micBtn?.classList.add('active');
    if (wave) wave.style.display = 'flex';
    bubble?.classList.add('recording');
    if (spotBadge) spotBadge.textContent = getLangDisplayPill(store.currentLang);
    if (spotTranscript) spotTranscript.textContent = text;
    // Show centered Spotlight overlay while actively listening (unless Confirm/Disambig took focus)
    const showSpotlight =
      typeof voiceEngine === 'undefined' ||
      (!voiceEngine.isAwaitingConfirmation && !voiceEngine.isAwaitingDisambiguation);
    if (spotlight && showSpotlight) spotlight.classList.add('open');
  } else {
    micBtn?.classList.remove('active');
    if (wave) wave.style.display = 'none';
    bubble?.classList.remove('recording');
    spotlight?.classList.remove('open');
  }
}

function resetVoiceUI() {
  const bubble = document.getElementById('voiceFeedback');
  const textEl = document.getElementById('voiceText');
  const wave = document.getElementById('voiceWave');
  const micBtn = document.getElementById('micBtn');
  if (bubble) {
    bubble.style.display = 'flex';
    bubble.classList.remove('recording');
  }
  if (wave) wave.style.display = 'none';
  if (textEl) textEl.textContent = t(store.currentLang, 'voiceHintShort');
  if (micBtn) micBtn.classList.remove('active');
  document.getElementById('voiceSpotlightOverlay')?.classList.remove('open');
}

function highlightCustomerCard(customerId) {
  activeModalCustomerId = customerId;
  updateRowSelectionStyles();
  if (isDesktopSplitLayout()) populateDetailCanvas(customerId);
  const card = document.getElementById(`card-${customerId}`);
  if (card) {
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.style.transition = 'background-color 0.4s ease';
    card.style.backgroundColor = '#EBF1ED';
    setTimeout(() => {
      card.style.backgroundColor = '';
    }, 1200);
  }
}

function renderUndoToast(action) {
  const toast = document.getElementById('undoToast');
  const toastText = document.getElementById('undoToastText');
  if (!toast || !toastText) return;
  const label =
    action.kind === 'add_customer'
      ? `Added ${action.customerName}${action.amount > 0 ? ` (₹${action.amount})` : ''}`
      : action.kind === 'edit_tx'
      ? `${action.customerName}: Edited to ₹${action.amount}`
      : `${action.customerName}: ₹${action.amount} ${action.type === 'jama' ? 'Jama' : 'Udhaar'}`;

  toastText.textContent = label;
  toast.classList.add('show');
}

function hideUndoToast() {
  document.getElementById('undoToast')?.classList.remove('show');
}

function updateGreetingUI(hasCustom, source = 'none', lang = 'kn-IN') {
  const statusEl = document.getElementById('greetingStatusText');
  if (statusEl) {
    if (source === 'per-lang') {
      statusEl.textContent = `✓ Saved personal greeting (${lang})`;
    } else if (hasCustom || source === 'legacy-fallback') {
      statusEl.textContent = `✓ Using global v1 greeting fallback`;
    } else {
      statusEl.textContent = `"Namaskara, naan Ramesh Kirana dinda..." (${lang} TTS)`;
    }
  }
}

function updateGreetingRecordingUI(isRecording) {
  const btn = document.getElementById('btnRecordGreeting');
  if (btn) {
    btn.textContent = isRecording ? '■ Stop' : '● Record';
    btn.style.backgroundColor = isRecording ? '#C0533F' : 'var(--primary-green-light)';
    btn.style.color = isRecording ? '#FFFFFF' : 'var(--primary-green)';
  }
}

function closeVoiceConfirmModal() {
  document.getElementById('voiceConfirmModal')?.classList.remove('open');
}

function updateSimChips(lang) {
  const container = document.getElementById('voiceSimChips');
  if (!container) return;

  const chips = [
    { text: 'Sunita ne 340 ka saaman liya, Sunday tak dega.', label: '🗣️ "Sunita ne 340..."' },
    { text: 'Sunita ne 200 diye.', label: '🗣️ "Sunita ne 200 diye"' },
    { text: 'Aaj kitna udhaar gaya aur kitna vasool hua?', label: '📊 "Aaj ka hisab?"' },
    { text: 'Suresh ek hazaar paanch sau pachees udhaar', label: '🗣️ "ek hazaar paanch sau pachees"' },
    { text: 'Mandir ke paas Sunita 250 udhaar', label: '🗣️ "Mandir ke paas Sunita"' },
    { text: 'Sunita ko yaad dilao', label: '🌸 "Yaad dilao + QR"' }
  ];

  container.innerHTML = chips
    .map((c, idx) => `<button type="button" class="sim-chip demo-chip" data-sim-idx="${idx}">${escapeHtml(c.label)}</button>`)
    .join('');

  container.querySelectorAll('[data-sim-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.simIdx, 10);
      closeAllPopovers();
      if (chips[idx]) voiceEngine.processVoiceCommand(chips[idx].text);
    });
  });

  const hintEl = document.getElementById('voiceHint');
  if (hintEl) hintEl.innerHTML = t(lang, 'voiceHint');
  const subEl = document.getElementById('brandSubLang');
  if (subEl) subEl.textContent = t(lang, 'brandSub');
  const demoBtnLbl = document.getElementById('lblDemoBtn');
  if (demoBtnLbl) demoBtnLbl.textContent = t(lang, 'demoBtn');
  const demoTitleLbl = document.getElementById('lblDemoPopoverTitle');
  if (demoTitleLbl) demoTitleLbl.textContent = t(lang, 'demoPopoverTitle');
  const spotStopBtn = document.getElementById('btnSpotlightStop');
  if (spotStopBtn) spotStopBtn.textContent = t(lang, 'stopBtn');
  const spotHintEl = document.getElementById('spotlightHintText');
  if (spotHintEl) spotHintEl.textContent = t(lang, 'spotlightTapStop');

  const voiceTextEl = document.getElementById('voiceText');
  if (voiceTextEl && !voiceEngine.isListening && !voiceEngine.isOfflineRecording) {
    voiceTextEl.textContent = t(lang, 'voiceHintShort');
  }
}

async function refreshPendingQueueUi() {
  const pending = await offlineQueue.listPending();
  const btn = document.getElementById('btnOpenPendingQueue');
  if (btn) {
    btn.textContent = `🎙️ ${t(store.currentLang, 'pendingBadge', { count: pending.length })}`;
    btn.classList.toggle('has-pending', pending.length > 0);
  }
  const dot = document.getElementById('toolsPendingDot');
  if (dot) dot.style.display = pending.length > 0 ? 'block' : 'none';

  const listEl = document.getElementById('pendingQueueList');
  if (!listEl) return;
  if (pending.length === 0) {
    listEl.innerHTML = `<div class="tx-meta" style="padding: 12px 0;">No pending offline voice memos.</div>`;
    return;
  }

  listEl.innerHTML = pending
    .map((memo) => {
      const timeStr = new Date(memo.ts).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      const sec = Math.max(1, Math.round((memo.durationMs || 1000) / 1000));
      return `
      <div class="pending-memo-card" data-memo-id="${escapeHtml(memo.id)}">
        <div class="tx-title-row">
          <span class="tx-type-tag udhaar">Pending</span>
          <strong style="font-size: 16px;">${escapeHtml(timeStr)} (${escapeHtml(memo.lang)})</strong>
          <span class="tx-meta">${memo.audioDataUrl ? `~${sec}s audio` : escapeHtml(memo.note || 'Memo')}</span>
        </div>
        <div class="voice-input-row">
          <input type="text" class="optional-input memo-cmd-input" data-memo-input="${escapeHtml(memo.id)}" value="${escapeHtml(memo.note || '')}" placeholder="Speak online or optional command (e.g. Sunita 200 udhaar)">
        </div>
        <div class="pending-memo-actions">
          ${memo.audioDataUrl ? `<button type="button" class="timeline-speak-btn" data-memo-play="${escapeHtml(memo.id)}">▶ Play</button>` : ''}
          <button type="button" class="timeline-speak-btn" data-memo-dictate="${escapeHtml(memo.id)}">🎙️ Re-Speak Online</button>
          <button type="button" class="tool-pill-btn tool-pill-primary" data-memo-process="${escapeHtml(memo.id)}">✓ Confirm Entry</button>
          <button type="button" class="tx-mini-btn danger" data-memo-del="${escapeHtml(memo.id)}" aria-label="Delete memo">🗑️</button>
        </div>
      </div>`;
    })
    .join('');
}

function updateNetworkStatusUi() {
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const banner = document.getElementById('offlineStatusBanner');
  const textEl = document.getElementById('offlineBannerText');
  if (banner && textEl) {
    banner.style.display = isOnline ? 'none' : 'block';
    textEl.textContent = t(store.currentLang, 'offlineBanner');
  }
}

// ─── DOM Boot & Event Wiring ──────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  renderAll();

  // Popovers: Language Menu ("🌐 भाषा ▾"), Shop Tools ("⋯"), and Quick Demo ("Demo ▾")
  document.getElementById('langMenuBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopover('langDropdownMenu', 'langMenuBtn');
  });
  document.getElementById('btnHeaderTools')?.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopover('toolsPopover', 'btnHeaderTools');
  });
  document.getElementById('btnDemoPopover')?.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopover('demoChipsPopover', 'btnDemoPopover');
  });
  document.getElementById('btnCloseDemoPopover')?.addEventListener('click', closeAllPopovers);

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.popover-anchor') && !e.target.closest('.bottom-voice-bar')) {
      closeAllPopovers();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllPopovers();
      if (voiceEngine.isListening || voiceEngine.isOfflineRecording) {
        voiceEngine.toggle();
      } else {
        document.getElementById('voiceSpotlightOverlay')?.classList.remove('open');
      }
    }
  });

  // Spotlight listening overlay stop / backdrop dismiss
  document.getElementById('btnSpotlightStop')?.addEventListener('click', () => {
    if (voiceEngine.isListening || voiceEngine.isOfflineRecording) {
      voiceEngine.toggle();
    } else {
      document.getElementById('voiceSpotlightOverlay')?.classList.remove('open');
    }
  });
  document.getElementById('voiceSpotlightOverlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'voiceSpotlightOverlay') {
      if (voiceEngine.isListening || voiceEngine.isOfflineRecording) voiceEngine.toggle();
      else e.currentTarget.classList.remove('open');
    }
  });

  // Responsive layout switch sync
  window.addEventListener('resize', syncDetailCanvasOnRender);

  const langBtns = document.querySelectorAll('.lang-btn');
  langBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lang === store.currentLang);
    btn.addEventListener('click', () => {
      langBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const chosen = btn.dataset.lang;
      closeAllPopovers();
      store.setLang(chosen);
      voiceEngine.setLanguage(chosen);
      renderAll();
      updateNetworkStatusUi();
      refreshPendingQueueUi();
      SpeechReplies.speak(t(chosen, 'langActivatedSpeech'), chosen);
    });
  });

  if (!(window.SpeechRecognition || window.webkitSpeechRecognition)) {
    const banner = document.getElementById('nonChromeBanner');
    if (banner) banner.style.display = 'block';
  }

  // Segmented Filter Control
  document.querySelectorAll('.filter-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      store.currentFilter = chip.dataset.filter;
      renderAll();
    });
  });

  // Delegated customer list interactions + touch swipe reveal
  const customerListEl = document.getElementById('customerList');
  let touchSwipeStartX = 0;
  let touchSwipeStartY = 0;
  let touchSwipeCard = null;
  let suppressNextCardClick = false;

  customerListEl?.addEventListener(
    'touchstart',
    (e) => {
      const card = e.target.closest('.customer-card');
      if (!card || !e.touches?.[0]) return;
      touchSwipeStartX = e.touches[0].clientX;
      touchSwipeStartY = e.touches[0].clientY;
      touchSwipeCard = card;
    },
    { passive: true }
  );

  customerListEl?.addEventListener(
    'touchend',
    (e) => {
      if (!touchSwipeCard || !e.changedTouches?.[0]) return;
      const dx = e.changedTouches[0].clientX - touchSwipeStartX;
      const dy = e.changedTouches[0].clientY - touchSwipeStartY;
      const targetCard = touchSwipeCard;
      touchSwipeCard = null;
      if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        suppressNextCardClick = true;
        setTimeout(() => {
          suppressNextCardClick = false;
        }, 250);
        const alreadyOpen = targetCard.classList.contains('actions-revealed');
        document.querySelectorAll('.customer-card.actions-revealed').forEach((el) => el.classList.remove('actions-revealed'));
        if (!alreadyOpen) targetCard.classList.add('actions-revealed');
      }
    },
    { passive: true }
  );

  customerListEl?.addEventListener('click', (e) => {
    if (suppressNextCardClick) return;
    const actionBtn = e.target.closest('[data-card-action]');
    if (actionBtn) {
      e.stopPropagation();
      const custId = actionBtn.dataset.custId;
      const act = actionBtn.dataset.cardAction;
      if (act === 'udhaar') quickTapTransaction(custId, 'udhaar', 100);
      if (act === 'jama') quickTapTransaction(custId, 'jama', 100);
      if (act === 'remind') {
        const cust = store.getCustomerById(custId);
        if (cust) voiceEngine.openNeighborReminder(cust);
      }
      return;
    }

    const card = e.target.closest('[data-open-cust]');
    if (card) openActionSheet(card.dataset.openCust);
  });

  // Delegated timeline edit / delete clicks
  document.getElementById('customerTimelineList')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tx-action]');
    if (!btn) return;
    const custId = btn.dataset.custId;
    const txId = btn.dataset.txId;
    const action = btn.dataset.txAction;

    if (action === 'edit') {
      openEditTransactionModal(custId, txId);
    } else if (action === 'delete') {
      openConfirmDialog({
        title: t(store.currentLang, 'confirmDeleteTitle'),
        message: t(store.currentLang, 'confirmDeleteMsg'),
        confirmLabel: t(store.currentLang, 'confirmDeleteWord'),
        onConfirm: () => {
          const runDelete = (allowAdvance = false) => {
            const res = store.softDeleteTransaction(custId, txId, { allowAdvance });
            if (!res.ok && res.reason === 'NEGATIVE_BALANCE') {
              openConfirmDialog({
                title: 'Allow Advance Balance?',
                message: t(store.currentLang, 'confirmAdvanceMsg', { amt: res.advanceAmount }),
                confirmLabel: 'Yes, Delete & Keep Advance',
                onConfirm: () => runDelete(true)
              });
              return;
            }
            if (res.ok) {
              SpeechReplies.speak(t(store.currentLang, 'deletedTxSpeech', { name: res.customer.name }), store.currentLang);
              renderAll();
              openActionSheet(custId);
            }
          };
          runDelete(false);
        }
      });
    }
  });

  // Delegated Disambiguation clicks
  document.getElementById('disambigCandidatesList')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-disambig-id]');
    if (btn) voiceEngine.resolveDisambiguation(btn.dataset.disambigId);
  });

  // Delegated Noisy Shop quick buttons
  document.getElementById('noisyShopButtons')?.addEventListener('click', (e) => {
    if (e.target.closest('#btnNoisyRetryMic')) {
      voiceEngine.toggle();
      return;
    }
    const chip = e.target.closest('[data-noisy-type]');
    if (chip && store.customers[0]) {
      const amt = parseInt(chip.dataset.noisyAmt, 10);
      quickTapTransaction(store.customers[0].id, chip.dataset.noisyType, amt);
      document.getElementById('noisyShopBanner').style.display = 'none';
    }
  });

  // Main Mic
  document.getElementById('micBtn')?.addEventListener('click', () => voiceEngine.toggle());

  // Action Modal Amount chips (fill only; save happens on Udhaar/Jama button tap)
  document.querySelectorAll('.amount-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.amount-chip').forEach((c) => c.classList.remove('selected'));
      chip.classList.add('selected');
      selectedModalAmount = parseInt(chip.dataset.amount, 10);
      updateModalActionLabels();
    });
  });

  document.getElementById('btnModalAddUdhaar')?.addEventListener('click', () => {
    if (activeModalCustomerId) {
      const targetId = activeModalCustomerId;
      if (!isDesktopSplitLayout()) closeActionSheet();
      quickTapTransaction(targetId, 'udhaar', selectedModalAmount);
    }
  });

  document.getElementById('btnModalAddJama')?.addEventListener('click', () => {
    if (activeModalCustomerId) {
      const targetId = activeModalCustomerId;
      if (!isDesktopSplitLayout()) closeActionSheet();
      quickTapTransaction(targetId, 'jama', selectedModalAmount);
    }
  });

  document.getElementById('btnSpeakHistory')?.addEventListener('click', () => {
    if (!activeModalCustomerId) return;
    const cust = store.getCustomerById(activeModalCustomerId);
    if (cust) SpeechReplies.speakCustomerHistory(cust, store.getLastTransactions(cust.id, 5));
  });

  // Per-Customer Aliases (Voice, 1-Tap Presets, Optional Typing, Remove)
  document.getElementById('btnVoiceAddAlias')?.addEventListener('click', () => {
    voiceEngine.startSingleFieldCapture('addAlias');
  });

  document.querySelectorAll('#aliasQuickPresets .preset-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      if (!activeModalCustomerId) return;
      const alias = chip.dataset.alias;
      const res = store.addCustomerAlias(activeModalCustomerId, alias);
      if (res.ok) {
        renderAll();
        renderCustomerAliases(activeModalCustomerId);
        SoundManager.playSuccessTone();
        SpeechReplies.speak(t(store.currentLang, 'aliasAddedSpeech', { name: res.customer.name, alias }), store.currentLang);
      }
    });
  });

  document.getElementById('btnAddCustomAlias')?.addEventListener('click', () => {
    if (!activeModalCustomerId) return;
    const input = document.getElementById('customAliasInput');
    const alias = input?.value.trim();
    if (!alias) return;
    const res = store.addCustomerAlias(activeModalCustomerId, alias);
    if (res.ok) {
      input.value = '';
      renderAll();
      renderCustomerAliases(activeModalCustomerId);
      SoundManager.playSuccessTone();
      SpeechReplies.speak(t(store.currentLang, 'aliasAddedSpeech', { name: res.customer.name, alias }), store.currentLang);
    }
  });

  document.getElementById('customerAliasList')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove-alias]');
    if (!btn || !activeModalCustomerId) return;
    store.removeCustomerAlias(activeModalCustomerId, btn.dataset.removeAlias);
    renderAll();
    renderCustomerAliases(activeModalCustomerId);
  });

  document.getElementById('btnSoftDeleteCustomer')?.addEventListener('click', () => {
    if (!activeModalCustomerId) return;
    const cust = store.getCustomerById(activeModalCustomerId);
    if (!cust) return;
    openConfirmDialog({
      title: `Delete ${cust.name}?`,
      message: 'Customer stays recoverable for 30 days in Deleted.',
      confirmLabel: t(store.currentLang, 'confirmDeleteWord'),
      onConfirm: () => {
        store.softDeleteCustomer(cust.id);
        closeActionSheet();
        renderAll();
        SpeechReplies.speak(t(store.currentLang, 'deletedTxSpeech', { name: cust.name }), store.currentLang);
      }
    });
  });

  document.getElementById('modalCloseBtn')?.addEventListener('click', closeActionSheet);
  document.getElementById('actionModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'actionModal') closeActionSheet();
  });

  // New Customer Sheet
  let newCustSelectedLang = store.currentLang;
  document.getElementById('btnOpenNewCustomer')?.addEventListener('click', () => {
    document.getElementById('newCustNameInput').value = '';
    document.getElementById('newCustAreaInput').value = '';
    document.getElementById('newCustPhoneInput').value = '';
    document.getElementById('newCustAmountInput').value = '0';
    newCustSelectedLang = store.currentLang;
    document.querySelectorAll('#newCustLangPresets .preset-chip').forEach((c) => {
      c.classList.toggle('selected', c.dataset.lang === newCustSelectedLang);
    });
    document.getElementById('newCustomerModal').classList.add('open');
  });

  document.getElementById('newCustCloseBtn')?.addEventListener('click', () => {
    document.getElementById('newCustomerModal').classList.remove('open');
  });

  document.getElementById('btnVoiceNewCustName')?.addEventListener('click', () => {
    voiceEngine.startSingleFieldCapture('newCustName');
  });

  document.querySelectorAll('#newCustAreaPresets .preset-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#newCustAreaPresets .preset-chip').forEach((c) => c.classList.remove('selected'));
      chip.classList.add('selected');
      document.getElementById('newCustAreaInput').value = chip.dataset.area;
    });
  });

  document.querySelectorAll('#newCustLangPresets .preset-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#newCustLangPresets .preset-chip').forEach((c) => c.classList.remove('selected'));
      chip.classList.add('selected');
      newCustSelectedLang = chip.dataset.lang;
    });
  });

  document.querySelectorAll('.new-amt-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.new-amt-chip').forEach((c) => c.classList.remove('selected'));
      chip.classList.add('selected');
      document.getElementById('newCustAmountInput').value = chip.dataset.amount;
    });
  });

  document.getElementById('btnOpenPadForNewCust')?.addEventListener('click', () => {
    openPhoneCaptureModal(null, {
      onSave: (_unused, digits) => {
        document.getElementById('newCustPhoneInput').value = digits;
      },
      onSkip: () => {}
    });
  });

  document.getElementById('btnSaveNewCustomer')?.addEventListener('click', () => {
    const name = document.getElementById('newCustNameInput').value.trim();
    if (!name) {
      updateVoiceUIState(false, 'Please speak or enter customer name');
      SoundManager.playErrorTone();
      return;
    }
    const area = document.getElementById('newCustAreaInput').value.trim() || 'Local';
    const phone = normalizePhone(document.getElementById('newCustPhoneInput').value);
    const initialAmount = Math.max(0, Math.round(Number(document.getElementById('newCustAmountInput').value) || 0));

    const res = store.addCustomer({
      name,
      area,
      phone,
      lang: newCustSelectedLang,
      initialAmount,
      initialType: 'udhaar',
      note: 'Opening balance'
    });

    if (res.ok) {
      document.getElementById('newCustomerModal').classList.remove('open');
      renderAll();
      SoundManager.playSuccessTone();
      SpeechReplies.speak(t(store.currentLang, 'newCustAddedSpeech', { name: res.customer.name }), store.currentLang);
      highlightCustomerCard(res.customer.id);
    }
  });

  // Edit Transaction Sheet Listeners
  document.getElementById('editTxCloseBtn')?.addEventListener('click', () => {
    document.getElementById('editTxModal').classList.remove('open');
    editingContext = null;
  });

  document.querySelectorAll('#btnEditTypeUdhaar, #btnEditTypeJama').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!editingContext) return;
      editingContext.type = btn.dataset.type;
      renderEditTypeButtons();
    });
  });

  document.querySelectorAll('.step-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!editingContext) return;
      const delta = parseInt(btn.dataset.delta, 10);
      editingContext.amount = Math.max(1, editingContext.amount + delta);
      renderEditAmount();
    });
  });

  document.getElementById('editTxAmountInput')?.addEventListener('input', (e) => {
    if (!editingContext) return;
    const val = Math.max(0, Math.round(Number(e.target.value) || 0));
    editingContext.amount = val;
    document.getElementById('editAmountDisplay').textContent = `₹${val.toLocaleString('en-IN')}`;
  });

  document.getElementById('btnVoiceEditAmount')?.addEventListener('click', () => {
    voiceEngine.startSingleFieldCapture('editAmount');
  });

  document.getElementById('btnSaveEditedTx')?.addEventListener('click', () => {
    if (!editingContext || editingContext.amount <= 0) return;
    const note = document.getElementById('editTxNoteInput').value.trim();

    const commitEdit = (allowAdvance = false) => {
      const res = store.editTransaction(editingContext.customerId, editingContext.txId, {
        type: editingContext.type,
        amount: editingContext.amount,
        note,
        allowAdvance
      });

      if (!res.ok && res.reason === 'NEGATIVE_BALANCE') {
        openConfirmDialog({
          title: 'Allow Advance Balance?',
          message: t(store.currentLang, 'confirmAdvanceMsg', { amt: res.advanceAmount }),
          confirmLabel: 'Yes, Allow Advance',
          onConfirm: () => commitEdit(true)
        });
        return;
      }

      if (res.ok) {
        const custId = editingContext.customerId;
        document.getElementById('editTxModal').classList.remove('open');
        editingContext = null;
        SoundManager.playSuccessTone();
        SpeechReplies.speak(
          t(store.currentLang, 'editedTxSpeech', {
            name: res.customer.name,
            amt: res.transaction.amount,
            bal: res.balance
          }),
          store.currentLang
        );
        renderAll();
        if (activeModalCustomerId === custId) openActionSheet(custId);
      }
    };
    commitEdit(false);
  });

  // Phone Capture Sheet Listeners
  document.getElementById('phoneKeypad')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-key]');
    if (!btn || !phoneCaptureContext) return;
    const k = btn.dataset.key;
    if (k === 'clear') {
      phoneCaptureContext.digits = '';
    } else if (k === 'back') {
      phoneCaptureContext.digits = phoneCaptureContext.digits.slice(0, -1);
    } else if (phoneCaptureContext.digits.length < 10) {
      phoneCaptureContext.digits += k;
    }
    renderPhoneDigits();
  });

  document.getElementById('btnVoicePhoneNumber')?.addEventListener('click', () => {
    voiceEngine.startSingleFieldCapture('phoneDigits');
  });

  document.getElementById('btnSavePhone')?.addEventListener('click', () => {
    if (!phoneCaptureContext) return;
    const digits = normalizePhone(phoneCaptureContext.digits);
    if (!digits) {
      updateVoiceUIState(false, 'Enter 10 digits or tap Skip');
      SoundManager.playErrorTone();
      return;
    }
    const ctx = phoneCaptureContext;
    phoneCaptureContext = null;
    document.getElementById('phoneCaptureModal').classList.remove('open');

    if (ctx.customerId) {
      const res = store.updateCustomerPhone(ctx.customerId, digits);
      if (res.ok) {
        renderAll();
        SpeechReplies.speak(t(store.currentLang, 'phoneSavedSpeech', { name: res.customer.name }), store.currentLang);
        if (typeof ctx.onSave === 'function') ctx.onSave(res.customer, digits);
      }
    } else if (typeof ctx.onSave === 'function') {
      ctx.onSave(null, digits);
    }
  });

  document.getElementById('btnSkipPhone')?.addEventListener('click', () => {
    const ctx = phoneCaptureContext;
    phoneCaptureContext = null;
    document.getElementById('phoneCaptureModal').classList.remove('open');
    if (ctx && typeof ctx.onSkip === 'function') ctx.onSkip();
  });

  document.getElementById('phoneModalCloseBtn')?.addEventListener('click', () => {
    phoneCaptureContext = null;
    document.getElementById('phoneCaptureModal').classList.remove('open');
  });

  // Confirmation Dialog Listeners
  document.getElementById('btnConfirmActionProceed')?.addEventListener('click', () => {
    const cb = pendingConfirmActionCallback;
    closeConfirmDialog();
    if (typeof cb === 'function') cb();
  });
  document.getElementById('btnConfirmActionCancel')?.addEventListener('click', closeConfirmDialog);
  document.getElementById('confirmActionCloseBtn')?.addEventListener('click', closeConfirmDialog);

  // Trash (30d Recovery) Modal Listeners
  document.getElementById('btnOpenTrash')?.addEventListener('click', () => {
    closeAllPopovers();
    renderTrashList();
    document.getElementById('trashModal').classList.add('open');
  });
  document.getElementById('trashCloseBtn')?.addEventListener('click', () => {
    document.getElementById('trashModal').classList.remove('open');
  });
  document.getElementById('trashItemsList')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-restore-kind]');
    if (!btn) return;
    const kind = btn.dataset.restoreKind;
    const custId = btn.dataset.custId;
    const txId = btn.dataset.txId;
    const res =
      kind === 'customer' ? store.restoreCustomer(custId) : store.restoreTransaction(custId, txId);
    if (res.ok) {
      SpeechReplies.speak(t(store.currentLang, 'restoredSpeech', { name: res.customer.name }), store.currentLang);
      SoundManager.playSuccessTone();
      renderAll();
      renderTrashList();
    }
  });

  document.getElementById('btnClearAllSoft')?.addEventListener('click', () => {
    openConfirmDialog({
      title: 'Clear Entire Khata?',
      message: 'All customers will move to 30-day Deleted recovery. Confirm?',
      confirmLabel: 'Yes, Clear All',
      onConfirm: () => {
        store.clearAllSoft();
        renderAll();
        renderTrashList();
      }
    });
  });

  // Verification Safety Gate Modal
  document.getElementById('btnConfirmYes')?.addEventListener('click', () => voiceEngine.confirmPendingAction());
  document.getElementById('btnConfirmNo')?.addEventListener('click', () => voiceEngine.cancelPendingAction());
  document.getElementById('confirmCloseBtn')?.addEventListener('click', () => voiceEngine.cancelPendingAction());
  document.getElementById('voiceConfirmModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'voiceConfirmModal') voiceEngine.cancelPendingAction();
  });

  // Disambiguation Modal Close
  document.getElementById('disambigCloseBtn')?.addEventListener('click', () => {
    document.getElementById('disambiguationModal').classList.remove('open');
    voiceEngine.isAwaitingDisambiguation = false;
  });
  document.getElementById('disambiguationModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'disambiguationModal') {
      document.getElementById('disambiguationModal').classList.remove('open');
      voiceEngine.isAwaitingDisambiguation = false;
    }
  });

  // Reminder Preview Modal
  document.getElementById('reminderPreviewCloseBtn')?.addEventListener('click', () => {
    document.getElementById('reminderPreviewModal').classList.remove('open');
  });
  document.getElementById('reminderPreviewModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'reminderPreviewModal') document.getElementById('reminderPreviewModal').classList.remove('open');
  });
  document.getElementById('btnPlayPoliteReminder')?.addEventListener('click', () => {
    const cust = (activeReminderCustomerId && store.getCustomerById(activeReminderCustomerId)) || store.customers[0];
    if (cust) greetingRecorder.playForReminder(cust);
  });
  document.getElementById('btnSendWhatsAppPolite')?.addEventListener('click', () => {
    const cust = (activeReminderCustomerId && store.getCustomerById(activeReminderCustomerId)) || store.customers[0];
    if (cust) sendWhatsAppReminder(cust.id);
  });

  // Daily Aaj Ka Hisab Modal Listeners
  document.getElementById('btnOpenHisab')?.addEventListener('click', () => {
    closeAllPopovers();
    openHisabModal(false);
  });
  document.getElementById('dailyHisabStrip')?.addEventListener('click', () => openHisabModal(false));
  document.getElementById('hisabCloseBtn')?.addEventListener('click', () => {
    document.getElementById('hisabModal').classList.remove('open');
  });
  document.getElementById('btnSpeakHisab')?.addEventListener('click', () => openHisabModal(true));
  document.getElementById('hisabTopOverdueList')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-hisab-remind]');
    if (!btn) return;
    const cust = store.getCustomerById(btn.dataset.hisabRemind);
    document.getElementById('hisabModal').classList.remove('open');
    if (cust) voiceEngine.openNeighborReminder(cust);
  });

  // Shop UPI, Soft Credit Limit & Backup Modal Listeners
  document.getElementById('btnOpenSettings')?.addEventListener('click', () => {
    closeAllPopovers();
    openSettingsBackupModal();
  });
  document.getElementById('btnWeeklyBackupNow')?.addEventListener('click', openSettingsBackupModal);
  document.getElementById('settingsCloseBtn')?.addEventListener('click', () => {
    stopQrScanner();
    document.getElementById('settingsBackupModal').classList.remove('open');
  });

  document.getElementById('upiIdInput')?.addEventListener('input', updateUpiConfigPreview);
  document.getElementById('upiPayeeInput')?.addEventListener('input', updateUpiConfigPreview);
  document.getElementById('toggleUpiDemoMode')?.addEventListener('change', updateUpiConfigPreview);

  document.getElementById('btnScanUpiQr')?.addEventListener('click', startQrScanner);
  document.getElementById('btnStopQrScan')?.addEventListener('click', stopQrScanner);
  document.getElementById('qrImageUpload')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    const statusEl = document.getElementById('qrScanStatus');
    if (!file) return;
    if (!('BarcodeDetector' in window)) {
      if (statusEl) statusEl.textContent = 'QR decoding unsupported in this browser. Paste UPI ID manually.';
      return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      const codes = await detector.detect(bitmap);
      const parsed = codes.map((c) => parseUpiUri(c.rawValue)).find(Boolean);
      if (parsed?.pa) {
        document.getElementById('upiIdInput').value = parsed.pa;
        if (parsed.pn) document.getElementById('upiPayeeInput').value = parsed.pn;
        updateUpiConfigPreview();
        SoundManager.playSuccessTone();
        stopQrScanner();
      } else if (statusEl) {
        statusEl.textContent = 'No UPI QR found in image.';
      }
    } catch (_) {
      if (statusEl) statusEl.textContent = 'Could not read QR photo.';
    }
  });

  document.getElementById('btnSaveUpiSettings')?.addEventListener('click', () => {
    const typedId = document.getElementById('upiIdInput').value.trim();
    const payee = document.getElementById('upiPayeeInput').value.trim() || 'Ramesh Kirana';
    const demoMode = document.getElementById('toggleUpiDemoMode').checked;

    if (typedId && !isValidUpiId(typedId)) {
      updateVoiceUIState(false, '⚠️ Invalid UPI format. Use name@handle');
      SoundManager.playErrorTone();
      return;
    }
    store.updateSettings({ upiId: typedId, ownerName: payee, demoMode });
    SoundManager.playSuccessTone();
    updateVoiceUIState(false, typedId ? `✓ UPI saved (${typedId})` : demoMode ? '✓ Demo UPI mode enabled' : '✓ UPI cleared');
    updateUpiConfigPreview();
  });

  document.querySelectorAll('#creditLimitPresets .preset-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#creditLimitPresets .preset-chip').forEach((c) => c.classList.remove('selected'));
      chip.classList.add('selected');
      document.getElementById('creditLimitInput').value = chip.dataset.limit;
    });
  });

  document.getElementById('btnSaveCreditLimit')?.addEventListener('click', () => {
    const limit = Math.max(100, Math.round(Number(document.getElementById('creditLimitInput').value) || 2000));
    store.updateSettings({ softCreditLimit: limit });
    SoundManager.playSuccessTone();
    renderAll();
    updateVoiceUIState(false, `✓ Soft credit limit set to ₹${limit.toLocaleString('en-IN')}`);
  });

  document.getElementById('btnExportBackup')?.addEventListener('click', () => {
    const json = buildBackupJson(store.ledger);
    store.markBackupExported();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kirana-khata-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    SoundManager.playSuccessTone();
    renderAll();
    document.getElementById('lastBackupLabel').textContent = `Last: Today`;
    updateVoiceUIState(false, '✓ Backup JSON exported cleanly');
  });

  document.getElementById('btnShareBackupWa')?.addEventListener('click', () => {
    const text = buildBackupShareText(store.ledger);
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  });

  document.getElementById('importBackupFile')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const raw = await file.text();
    const res = validateBackupJson(raw);
    const box = document.getElementById('importPreviewBox');
    const txt = document.getElementById('importPreviewText');
    if (!box || !txt) return;
    box.style.display = 'block';
    if (!res.ok) {
      pendingBackupImport = null;
      txt.textContent = `✕ Invalid backup file (${res.error}). Nothing changed.`;
      document.getElementById('btnConfirmImportBackup').style.display = 'none';
      return;
    }
    pendingBackupImport = res.ledger;
    document.getElementById('btnConfirmImportBackup').style.display = 'inline-flex';
    txt.textContent = `✓ Verified Backup: ${res.preview.activeCustomers} active customers, ${res.preview.txCount} entries, Total ₹${res.preview.totalOutstanding.toLocaleString('en-IN')}`;
  });

  document.getElementById('btnConfirmImportBackup')?.addEventListener('click', () => {
    if (!pendingBackupImport) return;
    store.replaceFromBackup(pendingBackupImport);
    pendingBackupImport = null;
    document.getElementById('importPreviewBox').style.display = 'none';
    document.getElementById('settingsBackupModal').classList.remove('open');
    SoundManager.playSuccessTone();
    renderAll();
    updateVoiceUIState(false, '✓ Backup restored cleanly');
  });

  document.getElementById('btnCancelImportBackup')?.addEventListener('click', () => {
    pendingBackupImport = null;
    document.getElementById('importPreviewBox').style.display = 'none';
  });

  // Query & Noisy banners
  document.getElementById('queryCloseBtn')?.addEventListener('click', () => {
    document.getElementById('voiceQueryPill').style.display = 'none';
  });
  document.getElementById('noisyCloseBtn')?.addEventListener('click', () => {
    document.getElementById('noisyShopBanner').style.display = 'none';
  });

  // Modal Reminder & Greeting
  document.getElementById('btnSpeakReminder')?.addEventListener('click', () => {
    if (!activeModalCustomerId) return;
    const cust = store.getCustomerById(activeModalCustomerId);
    if (cust) voiceEngine.openNeighborReminder(cust);
  });
  document.getElementById('btnWhatsAppReminder')?.addEventListener('click', () => {
    if (activeModalCustomerId) sendWhatsAppReminder(activeModalCustomerId);
  });
  document.getElementById('btnPlayGreeting')?.addEventListener('click', () => {
    const cust = activeModalCustomerId ? store.getCustomerById(activeModalCustomerId) : null;
    greetingRecorder.playGreeting(cust?.lang || store.currentLang);
  });
  document.getElementById('btnRecordGreeting')?.addEventListener('click', () => {
    const cust = activeModalCustomerId ? store.getCustomerById(activeModalCustomerId) : null;
    if (greetingRecorder.isRecording) greetingRecorder.stopRecording();
    else greetingRecorder.startRecording(cust?.lang || store.currentLang);
  });

  // 10-Second Undo Button
  document.getElementById('undoBtn')?.addEventListener('click', () => {
    const reverted = store.undoLastAction();
    if (reverted) {
      SpeechReplies.speak(t(store.currentLang, 'confirmUndoSpeech', { name: reverted.customerName }), store.currentLang);
      SoundManager.playSuccessTone();
      renderAll();
    }
  });

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    let waitingWorker = null;
    navigator.serviceWorker
      .register('./service-worker.js')
      .then((reg) => {
        if (reg.waiting) {
          waitingWorker = reg.waiting;
          const swBanner = document.getElementById('swUpdateBanner');
          const swText = document.getElementById('swUpdateText');
          if (swText) swText.textContent = t(store.currentLang, 'swUpdateBanner');
          if (swBanner) swBanner.style.display = 'flex';
        }
        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              waitingWorker = newWorker;
              const swBanner = document.getElementById('swUpdateBanner');
              const swText = document.getElementById('swUpdateText');
              if (swText) swText.textContent = t(store.currentLang, 'swUpdateBanner');
              if (swBanner) swBanner.style.display = 'flex';
            }
          });
        });
      })
      .catch(() => {});

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      window.location.reload();
    });

    document.getElementById('btnApplySwUpdate')?.addEventListener('click', () => {
      if (waitingWorker) waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    });
  }

  // Offline / Online listeners + Pending Voice Queue UI wiring
  updateNetworkStatusUi();
  refreshPendingQueueUi();

  window.addEventListener('online', async () => {
    updateNetworkStatusUi();
    const pending = await offlineQueue.listPending();
    if (pending.length > 0) {
      const msg = t(store.currentLang, 'backOnlineBanner', { count: pending.length });
      updateVoiceUIState(false, msg);
      SoundManager.playSuccessTone();
    }
  });
  window.addEventListener('offline', () => {
    updateNetworkStatusUi();
    updateVoiceUIState(false, t(store.currentLang, 'offlineBanner'));
  });

  document.getElementById('btnOpenPendingQueue')?.addEventListener('click', async () => {
    closeAllPopovers();
    await refreshPendingQueueUi();
    document.getElementById('pendingQueueModal').classList.add('open');
  });
  document.getElementById('pendingQueueCloseBtn')?.addEventListener('click', () => {
    document.getElementById('pendingQueueModal').classList.remove('open');
  });

  document.getElementById('pendingQueueList')?.addEventListener('click', async (e) => {
    const playBtn = e.target.closest('[data-memo-play]');
    if (playBtn) {
      const list = await offlineQueue.listPending();
      const memo = list.find((m) => m.id === playBtn.dataset.memoPlay);
      if (memo?.audioDataUrl) new Audio(memo.audioDataUrl).play().catch(() => {});
      return;
    }

    const dictateBtn = e.target.closest('[data-memo-dictate]');
    if (dictateBtn) {
      activeProcessingMemoId = dictateBtn.dataset.memoDictate;
      document.getElementById('pendingQueueModal').classList.remove('open');
      voiceEngine.toggle();
      return;
    }

    const procBtn = e.target.closest('[data-memo-process]');
    if (procBtn) {
      const id = procBtn.dataset.memoProcess;
      const inputEl = document.querySelector(`[data-memo-input="${id}"]`);
      const text = inputEl?.value.trim();
      if (!text) {
        updateVoiceUIState(false, 'Speak online or enter command to confirm');
        return;
      }
      activeProcessingMemoId = id;
      document.getElementById('pendingQueueModal').classList.remove('open');
      voiceEngine.processVoiceCommand(text);
      return;
    }

    const delBtn = e.target.closest('[data-memo-del]');
    if (delBtn) {
      const id = delBtn.dataset.memoDel;
      openConfirmDialog({
        title: 'Delete Offline Memo?',
        message: 'Remove this queued voice memo?',
        confirmLabel: 'Yes, Delete',
        onConfirm: async () => {
          await offlineQueue.deleteMemo(id);
          await refreshPendingQueueUi();
        }
      });
    }
  });
});
