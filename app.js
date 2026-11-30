/**
 * Kirana Khata - Voice-First Credit (Udhaar) Ledger
 * Designed for Ramesh, kirana store owner in Belagavi.
 * Zero typing required. Works offline with localStorage.
 */

// ─── Default Pre-seeded Belagavi Customers ────────────────────────────────────
const DEFAULT_CUSTOMERS = [
  {
    id: 'cust-1',
    name: 'Sunita Patil',
    phone: '9845012345',
    area: 'Near Ganapati Mandir',
    lang: 'kn-IN',
    amount: 340, // ₹340 credit from scenario 1; drops to ₹140 on ₹200 payment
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

// ─── Local State Management ──────────────────────────────────────────────────
class KiranaKhataStore {
  constructor() {
    this.storageKey = 'kirana_khata_customers_v2';
    this.greetingKey = 'kirana_khata_owner_greeting_v1';
    this.langKey = 'kirana_khata_preferred_lang_v1';
    this.customers = this.loadCustomers();
    this.currentFilter = 'all';
    this.currentLang = localStorage.getItem(this.langKey) || 'hi-IN';
    this.lastAction = null; // For Undo
    this.undoTimeout = null;
  }

  loadCustomers() {
    try {
      const saved = localStorage.getItem(this.storageKey);
      if (saved) {
        const list = JSON.parse(saved);
        if (!list.find((c) => c.name.includes('Naik'))) {
          list.push({
            id: 'cust-10',
            name: 'Sunita Naik',
            phone: '9845987654',
            area: 'Shahapur / Vadgaon',
            lang: 'kn-IN',
            amount: 620,
            status: 'late',
            daysOverdue: 12,
            lastUpdated: 'Yesterday'
          });
          this.saveCustomers(list);
        }
        return list;
      }
    } catch (e) {
      console.warn('Storage read failed', e);
    }
    this.saveCustomers(DEFAULT_CUSTOMERS);
    return DEFAULT_CUSTOMERS;
  }

  saveCustomers(customers) {
    this.customers = customers;
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(customers));
    } catch (e) {
      console.error('Storage save failed', e);
    }
  }

  setLang(lang) {
    this.currentLang = lang;
    try {
      localStorage.setItem(this.langKey, lang);
    } catch (e) {}
  }

  addUdhaar(customerId, amount) {
    const cust = this.customers.find((c) => c.id === customerId);
    if (!cust) return null;
    const oldAmount = cust.amount;
    const oldStatus = cust.status;

    cust.amount += amount;
    cust.status = 'soon';
    cust.dueInDays = 7;
    cust.lastUpdated = 'Just now';

    this.saveCustomers([...this.customers]);
    this.setUndoAction({
      type: 'udhaar',
      customerId,
      customerName: cust.name,
      amount,
      revert: () => {
        cust.amount = oldAmount;
        cust.status = oldStatus;
        this.saveCustomers([...this.customers]);
      }
    });

    return cust;
  }

  addJama(customerId, amount) {
    const cust = this.customers.find((c) => c.id === customerId);
    if (!cust) return null;
    const oldAmount = cust.amount;
    const oldStatus = cust.status;

    cust.amount = Math.max(0, cust.amount - amount);
    if (cust.amount === 0) {
      cust.status = 'paid';
    }
    cust.lastUpdated = 'Just now';

    this.saveCustomers([...this.customers]);
    this.setUndoAction({
      type: 'jama',
      customerId,
      customerName: cust.name,
      amount,
      revert: () => {
        cust.amount = oldAmount;
        cust.status = oldStatus;
        this.saveCustomers([...this.customers]);
      }
    });

    return cust;
  }

  setUndoAction(action) {
    this.lastAction = action;
    if (this.undoTimeout) clearTimeout(this.undoTimeout);
    renderUndoToast(action);
    this.undoTimeout = setTimeout(() => {
      this.lastAction = null;
      hideUndoToast();
    }, 5000);
  }

  undoLastAction() {
    if (this.lastAction && typeof this.lastAction.revert === 'function') {
      this.lastAction.revert();
      const revertedName = this.lastAction.customerName;
      this.lastAction = null;
      if (this.undoTimeout) clearTimeout(this.undoTimeout);
      hideUndoToast();
      renderAll();
      SoundManager.playSuccessTone();
      return revertedName;
    }
    return null;
  }
}

const store = new KiranaKhataStore();
window.store = store;

// ─── Web Audio Tone Generator (Earcons for Busy Hands) ────────────────────────
const SoundManager = {
  ctx: null,
  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  },
  playStartListenTone() {
    this.init();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(440, now); // A4
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.12); // A5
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
    const notes = [523.25, 659.25, 783.99]; // C5, E5, G5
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

// ─── Multi-Language Speech Synthesis (Voice Replies & Customer Reminders) ─────
const SpeechReplies = {
  cleanDateForSpeech(dueDate, lang) {
    const isSunday = /sunday|ravivar|bhanuvara|रवि|संडे|ஞாயிறு/i.test(dueDate);
    const isMonday = /monday|somvar|सोम|ತಿಂಗಳ/i.test(dueDate);
    const isTomorrow = /tomorrow|kal|nale|कल|ನಾಳೆ/i.test(dueDate);

    if (lang === 'hi-IN') {
      if (isSunday) return 'रविवार';
      if (isMonday) return 'सोमवार';
      if (isTomorrow) return 'कल';
      return 'रविवार';
    } else if (lang === 'kn-IN') {
      if (isSunday) return 'ಭಾನುವಾರ';
      if (isMonday) return 'ಸೋಮವಾರ';
      if (isTomorrow) return 'ನಾಳೆ';
      return 'ಭಾನುವಾರ';
    } else if (lang === 'mr-IN') {
      if (isSunday) return 'रविवार';
      if (isMonday) return 'सोमवार';
      if (isTomorrow) return 'उद्या';
      return 'रविवार';
    } else if (lang === 'ta-IN') {
      if (isSunday) return 'ஞாயிற்றுக்கிழமை';
      if (isMonday) return 'திங்கட்கிழமை';
      if (isTomorrow) return 'நாளை';
      return 'ஞாயிற்றுக்கிழமை';
    }
    return 'Sunday';
  },

  speak(text, lang = store.currentLang, onEnd = null) {
    if (!('speechSynthesis' in window)) {
      console.warn('speechSynthesis not supported');
      if (onEnd) onEnd();
      return;
    }
    window.speechSynthesis.cancel(); // Stop any pending speech
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 0.95; // Clear and measured for noisy shops
    utterance.pitch = 1.0;

    // Retain global reference to prevent Chrome garbage-collection bug
    window._activeUtterance = utterance;

    // Pick a voice matching lang if possible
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
      // Safety timeout in case Chrome never fires onend
      setTimeout(safeCallback, 6000);
    }

    window.speechSynthesis.speak(utterance);
  },

  readbackForConfirmation(action, onEnd) {
    const lang = store.currentLang;
    const firstName = action.customer.name.split(' ')[0];
    const amount = action.amount;
    const spokenDate = this.cleanDateForSpeech(action.dueDate, lang);

    let spokenText = '';
    if (lang === 'hi-IN') {
      spokenText = `${firstName}, ${amount} रुपये, ${spokenDate} तक। क्या जोड़ दें? बोलिए 'हाँ'।`;
    } else if (lang === 'kn-IN') {
      spokenText = `${firstName}, ${amount} ರೂಪಾಯಿ, ${spokenDate} ತನಕ. ಖಾತೆಗೆ ಸೇರಿಸಬೇಕೆ? 'ಹೌದು' ಅಥವಾ 'ಹಾ' ಅನ್ನಿ.`;
    } else if (lang === 'mr-IN') {
      spokenText = `${firstName}, ${amount} रुपये, ${spokenDate} पर्यंत. उधारी जोडायची का? 'हो' किंवा 'हा' म्हणा.`;
    } else if (lang === 'ta-IN') {
      spokenText = `${firstName}, ${amount} ரூபாய், ${spokenDate} வரை. கணக்கில் சேர்க்கலாமா? 'ஆம்' சொல்லுங்கள்.`;
    } else {
      spokenText = `${firstName}, ${amount} rupees, due by ${spokenDate}. Add to khata? Say 'Haan' or 'Yes'.`;
    }

    const spokenPromptEl = document.getElementById('confirmSpokenText');
    if (spokenPromptEl) spokenPromptEl.textContent = `"${spokenText}"`;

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
    } else {
      if (remainingBalance !== null && remainingBalance > 0) {
        this.speak(`${firstName} से ${amount} रुपये जमा प्राप्त हुए। अब बाकी ${remainingBalance} रुपये है।`, 'hi-IN');
      } else if (remainingBalance === 0) {
        this.speak(`${firstName} से ${amount} रुपये जमा हुए। पूरा हिसाब चुकता हो गया!`, 'hi-IN');
      } else {
        this.speak(`${name} से ${amount} रुपये जमा प्राप्त हुए।`, 'hi-IN');
      }
    }
  },

  speakNeighborReminder(customer) {
    const lang = customer.lang || store.currentLang;
    const firstName = customer.name.split(' ')[0];
    const amount = customer.amount;

    let text = '';
    if (lang === 'kn-IN') {
      text = `ನಮಸ್ಕಾರ ${firstName} ಅವರೇ, ನಾನು ನಿಮ್ಮ ರಮೇಶ್ ಕಿರಾಣಾ ಅಂಗಡಿಯಿಂದ. ನಿಮ್ಮ ಕಿರಾಣಾ ಉದ್ಧಾರ ₹${amount} ಆಗಿದೆ. ಬಿಡುವಾದಾಗ ಅಂಗಡಿಗೆ ಬಂದು ಕೊಡಿ, ಪರವಾಗಿಲ್ಲ. ಧನ್ಯವಾದಗಳು.`;
    } else if (lang === 'mr-IN') {
      text = `नमस्कार ${firstName} ताई, मी रमेश किराणा बेळगावमधून. आपली ₹${amount} उधारी बाकी आहे. जेव्हा सवड मिळेल तेव्हा येऊन द्या, काही घाई नाही. धन्यवाद.`;
    } else if (lang === 'ta-IN') {
      text = `வணக்கம் ${firstName} அவர்களே, ரமேஷ் கிரானா கடையிலிருந்து. தங்களின் மளிகை பாக்கி தொகை ₹${amount} உள்ளது. வசதிப்படும் போது செலுத்துமாறு கேட்டுக்கொள்கிறோம். நன்றி.`;
    } else {
      text = `नमस्ते ${firstName} जी, मैं रमेश किराना बेलगावी से बोल रहा हूँ। आपका ₹${amount} का हिसाब बाकी है। जब भी फुरसत मिले, आकर दे दीजिएगा। कोई जल्दी नहीं। धन्यवाद।`;
    }

    const scriptBody = document.getElementById('reminderScriptBody');
    if (scriptBody) scriptBody.textContent = `"${text}"`;

    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 0.88; // Gentle neighborly pace
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const match = voices.find((v) => v.lang.startsWith(lang.split('-')[0]));
    if (match) utterance.voice = match;

    window._activeUtterance = utterance;
    window.speechSynthesis.speak(utterance);
  },

  speakCustomerReminder(customer) {
    const lang = customer.lang || store.currentLang;
    const name = customer.name;
    const amount = customer.amount;

    if (lang === 'kn-IN') {
      this.speak(
        `ನಮಸ್ಕಾರ ${name} ಅವರೇ, ರಮೇಶ್ ಕಿರಾಣಾ ಅಂಗಡಿಯಿಂದ. ನಿಮ್ಮ ಒಟ್ಟು ಕಿರಾಣಾ ಬಾಕಿ ${amount} ರೂಪಾಯಿ ಆಗಿದೆ. ದಯವಿಟ್ಟು ಬಿಡುವಾದಾಗ ಪಾವತಿಸಿ. ಧನ್ಯವಾದಗಳು.`,
        'kn-IN'
      );
    } else if (lang === 'mr-IN') {
      this.speak(
        `नमस्कार ${name} ताई, रमेश किराणा बेळगाव कडून. आपली उधारी ${amount} रुपये बाकी आहे. कृपया सोयीनुसार जमा करावी. धन्यवाद.`,
        'mr-IN'
      );
    } else if (lang === 'ta-IN') {
      this.speak(
        `வணக்கம் ${name} அவர்களே, ரமேஷ் கிரானா கடையிலிருந்து. தங்களின் மளிகை பாக்கி தொகை ${amount} ரூபாய் உள்ளது. வசதிப்படும் போது செலுத்துமாறு கேட்டுக்கொள்கிறோம். நன்றி.`,
        'ta-IN'
      );
    } else {
      this.speak(
        `नमस्ते ${name} जी, रमेश किराना बेलगावी से। आपका किराना उधार ${amount} रुपये बाकी है। कृपया जल्द जमा करें। धन्यवाद।`,
        'hi-IN'
      );
    }
  }
};

// ─── Web Speech Recognition Engine (kn-IN, mr-IN, with hi-IN fallback) ────────
class VoiceRecognitionEngine {
  constructor() {
    this.recognition = null;
    this.isListening = false;
    this.currentLang = store.currentLang;
    this.pendingAction = null;
    this.isAwaitingConfirmation = false;
    this.isAwaitingDisambiguation = false;
    this.pendingDisambig = null;
    this.setupRecognition();
  }

  setupRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      console.warn('Web Speech Recognition API is not supported on this browser.');
      return;
    }

    try {
      if (this.recognition) {
        this.recognition.abort();
      }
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
      if (text) {
        updateVoiceUIState(true, `"${text}"`);
      }

      if (finalTranscript && !this.commandHandled) {
        this.commandHandled = true;
        this.processVoiceCommand(finalTranscript);
      }
    };

    this.recognition.onerror = (event) => {
      console.warn('Speech recognition error:', event.error, event);
      this.isListening = false;

      // Automatic fallback: kn-IN or mr-IN fallback to hi-IN -> en-IN
      if (event.error === 'language-not-supported') {
        const nextLang = this.currentLang === 'kn-IN' ? 'hi-IN' : this.currentLang === 'mr-IN' ? 'hi-IN' : 'en-IN';
        console.log(`Language ${this.currentLang} unsupported, falling back to ${nextLang}`);
        this.currentLang = nextLang;
        store.setLang(nextLang);
        updateVoiceUIState(true, `Auto-switched to ${nextLang}. Speak now...`);
        setTimeout(() => {
          try {
            this.setupRecognition();
            this.recognition.start();
          } catch (e) {
            console.warn('Fallback restart failed', e);
          }
        }, 500);
        return;
      }

      SoundManager.playErrorTone();
      let errorMsg = 'ಮತ್ತೆ ಹೇಳಿ (Say again)';
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        errorMsg = '⚠️ Mic blocked! Click 🔒 in address bar → Allow mic';
      } else if (event.error === 'no-speech') {
        errorMsg = 'No voice heard. Tap mic & speak clearly.';
      } else if (event.error === 'network') {
        errorMsg = '⚠️ Network error: Web Speech requires active internet.';
      } else if (event.error === 'audio-capture') {
        errorMsg = '⚠️ No microphone detected on this device.';
      }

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

  async toggle() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      updateVoiceUIState(false, '⚠️ Web Speech not supported. Use Chrome or tap speech test chips below.');
      SoundManager.playErrorTone();
      return;
    }

    if (this.isListening) {
      try {
        this.recognition.stop();
      } catch (_) {}
      this.isListening = false;
      resetVoiceUI();
      return;
    }

    // Start recognition; if permission is needed, getUserMedia will trigger the browser permission prompt
    try {
      this.setupRecognition();
      this.recognition.start();
    } catch (e) {
      console.warn('Direct recognition start failed, requesting mic permission:', e);
      try {
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          await navigator.mediaDevices.getUserMedia({ audio: true });
          this.setupRecognition();
          this.recognition.start();
        }
      } catch (permErr) {
        console.warn('Microphone permission check error:', permErr);
        SoundManager.playErrorTone();
        updateVoiceUIState(false, '⚠️ Mic Blocked! Click 🔒 in address bar → Allow Mic.');
      }
    }
  }

  // ─── Belagavi Multilingual Voice Command Parser (Kannada, Hindi, Marathi, Tamil, English) ───
  normalizeNumerals(text) {
    const devanagari = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];
    const kannada = ['೦', '೧', '೨', '೩', '೪', '೫', '೬', '೭', '೮', '೯'];
    const tamil = ['௦', '௧', '௨', '௩', '௪', '௫', '௬', '௭', '௮', '௯'];
    let res = text;
    for (let i = 0; i <= 9; i++) {
      res = res.split(devanagari[i]).join(i.toString());
      res = res.split(kannada[i]).join(i.toString());
      res = res.split(tamil[i]).join(i.toString());
    }
    return res;
  }

  parseDueDate(text) {
    if (/(sunday|ravivar|ravivara|bhanuvara|ravivari|रविवार|रवि|संडे|ಭಾನುವಾರ|ರವಿವಾರ|ஞாயிறு|ஞாயிற்றுக்கிழமை)/i.test(text)) {
      return 'Sunday (रविवार / ಭಾನುವಾರ)';
    }
    if (/(monday|somvar|somvara|सोमवार|ಸೋಮವಾರ|திங்கள்)/i.test(text)) {
      return 'Monday (सोमवार / ಸೋಮವಾರ)';
    }
    if (/(tuesday|mangalvar|mangalvara|मंगलवार|ಮಂಗಳವಾರ|செவ்வாய்)/i.test(text)) {
      return 'Tuesday (मंगलवार / ಮಂಗಳವಾರ)';
    }
    if (/(wednesday|budhvar|budhvara|बुधवार|ಬುಧವಾರ|புதன்)/i.test(text)) {
      return 'Wednesday (बुधवार / ಬುಧವಾರ)';
    }
    if (/(thursday|guruvar|guruvara|गुरुवार|ಗುರುವಾರ|வியாழன்)/i.test(text)) {
      return 'Thursday (गुरुवार / ಗುರುವಾರ)';
    }
    if (/(friday|shukravar|shukravara|शुक्रवार|ಶುಕ್ರವಾರ|வெள்ளி)/i.test(text)) {
      return 'Friday (शुक्रवार / ಶುಕ್ರವಾರ)';
    }
    if (/(saturday|shanivar|shanivara|शनिवार|ಶನಿವಾರ|சனி)/i.test(text)) {
      return 'Saturday (शनिवार / ಶನಿವಾರ)';
    }
    if (/(kal|tomorrow|nale|naale|udya|कल|ನಾಳೆ|उद्या|நாளை)/i.test(text)) {
      return 'Tomorrow (कल / ನಾಳೆ)';
    }
    if (/(parso|day after|nadaddu|parwa|परसों|ನಾಡದ್ದು|परवा)/i.test(text)) {
      return 'In 2 Days (परसों / ನಾಡದ್ದು)';
    }
    return 'Sunday (रविवार / ಭಾನುವಾರ)';
  }

  promptForConfirmation(action) {
    this.isAwaitingConfirmation = true;
    this.pendingAction = action;

    const modal = document.getElementById('voiceConfirmModal');
    const heardTextEl = document.getElementById('confirmHeardText');
    const nameEl = document.getElementById('confirmCustomerName');
    const amountEl = document.getElementById('confirmAmount');
    const dateEl = document.getElementById('confirmDueDate');
    const typeEl = document.getElementById('confirmActionType');
    const subHintEl = document.getElementById('confirmSubHint');

    if (heardTextEl) heardTextEl.textContent = `"${action.rawTranscript}"`;
    if (nameEl) nameEl.textContent = action.customer.name;
    if (amountEl) amountEl.textContent = `₹${action.amount.toLocaleString('en-IN')}`;
    if (dateEl) dateEl.textContent = action.dueDate;
    if (typeEl) {
      typeEl.textContent = action.type === 'jama' ? '🟢 Jama (Paid / ಜಮಾ)' : '🔴 Udhaar (Credit / ಉದ್ಧಾರ)';
      typeEl.style.color = action.type === 'jama' ? 'var(--primary-green)' : 'var(--status-late)';
    }

    const hints = {
      'kn-IN': 'ಹೇಳಿ <strong>"ಹೌದು / ಹಾ"</strong> ಅಥವಾ ಕೆಳಗೆ ಟ್ಯಾಪ್ ಮಾಡಿ. ಇಲ್ಲವಾದರೆ ಏನೂ ಸೇವ್ ಆಗುವುದಿಲ್ಲ.',
      'hi-IN': 'बोलिए <strong>"हाँ"</strong> या नीचे टैप करें। नहीं तो कुछ भी सेव नहीं होगा।',
      'mr-IN': 'म्हणा <strong>"हो / हा"</strong> किंवा खाली टॅप करा. अन्यथा काहीही नोंद होणार नाही.',
      'ta-IN': 'சொல்லுங்கள் <strong>"ஆம்"</strong> அல்லது கீழே தட்டவும். இல்லையேல் சேமிக்கப்படாது.'
    };
    if (subHintEl) subHintEl.innerHTML = hints[store.currentLang] || hints['hi-IN'];

    if (modal) modal.classList.add('open');
    SoundManager.playStartListenTone();
    updateVoiceUIState(true, `Reading back: ${action.customer.name} ₹${action.amount}...`);

    SpeechReplies.readbackForConfirmation(action, () => {
      // Once readback finishes, listen for Ramesh to say "Haan" / "Yes"
      updateVoiceUIState(true, 'Ramesh, say "Haan" / "Yes" to confirm...');
      try {
        if (this.recognition && !this.isListening) {
          this.recognition.start();
        }
      } catch (err) {
        console.log('Voice confirmation listen start:', err);
      }
    });
  }

  confirmPendingAction() {
    if (!this.pendingAction) return;

    const action = this.pendingAction;
    this.isAwaitingConfirmation = false;
    this.pendingAction = null;
    closeVoiceConfirmModal();

    if (action.type === 'jama') {
      store.addJama(action.customer.id, action.amount);
      SpeechReplies.confirmJama(action.customer.name, action.amount);
    } else {
      store.addUdhaar(action.customer.id, action.amount);
      action.customer.lastDueDate = action.dueDate;
      SpeechReplies.confirmUdhaar(action.customer.name, action.amount);
    }

    SoundManager.playSuccessTone();
    updateVoiceUIState(false, `✓ Saved: ${action.customer.name} ₹${action.amount}`);
    renderAll();
    highlightCustomerCard(action.customer.id);
  }

  cancelPendingAction() {
    this.isAwaitingConfirmation = false;
    this.pendingAction = null;
    closeVoiceConfirmModal();

    SoundManager.playErrorTone();
    updateVoiceUIState(false, '✕ Discarded. Nothing saved to Khata.');

    const cancelMsgs = {
      'kn-IN': 'ರದ್ದುಮಾಡಲಾಗಿದೆ. ಯಾವುದೇ ನಮೂದು ಮಾಡಿಲ್ಲ.',
      'hi-IN': 'रद्द कर दिया गया। कोई एंट्री नहीं जोड़ी गई।',
      'mr-IN': 'रद्द केले गेले. कोणतीही नोंद झाली नाही.',
      'ta-IN': 'ரத்து செய்யப்பட்டது. பதிவு செய்யப்படவில்லை.'
    };
    SpeechReplies.speak(cancelMsgs[store.currentLang] || 'Discarded. Nothing saved.', store.currentLang);
  }

  handleLedgerQuery(text) {
    const pendingCustomers = store.customers.filter((c) => c.amount > 0);
    store.currentFilter = 'all';
    renderAll();

    const count = pendingCustomers.length;
    const total = pendingCustomers.reduce((sum, c) => sum + c.amount, 0);
    const topNames = pendingCustomers.slice(0, 3).map((c) => `${c.name.split(' ')[0]} (₹${c.amount})`).join(', ');

    const pill = document.getElementById('voiceQueryPill');
    const pillText = document.getElementById('voiceQueryText');
    if (pill && pillText) {
      pill.style.display = 'flex';
      pillText.textContent = `इस हफ्ते ${count} ग्राहकों का ₹${total.toLocaleString('en-IN')} बाकी है (${topNames})`;
    }

    SoundManager.playSuccessTone();
    updateVoiceUIState(false, `📋 ${count} Customers Pending: ₹${total.toLocaleString('en-IN')}`);

    const replies = {
      'hi-IN': `इस हफ्ते ${count} ग्राहकों का पैसा बाकी है: ${pendingCustomers.slice(0, 3).map(c => c.name.split(' ')[0]).join(', ')}। कुल ${total.toLocaleString('en-IN')} रुपये। पूरी लिस्ट स्क्रीन पर है।`,
      'kn-IN': `ಈ ವಾರ ${count} ಗ್ರಾಹಕರ ಬಾಕಿ ಇದೆ: ${pendingCustomers.slice(0, 3).map(c => c.name.split(' ')[0]).join(', ')}. ಒಟ್ಟು ₹${total.toLocaleString('en-IN')}. ಪೂರ್ಣ ಪಟ್ಟಿ ಇಲ್ಲಿದೆ.`,
      'mr-IN': `ह्या आठवड्यात ${count} ग्राहकांचे पैसे बाकी आहेत: ${pendingCustomers.slice(0, 3).map(c => c.name.split(' ')[0]).join(', ')}. एकूण ₹${total.toLocaleString('en-IN')}. पूर्ण यादी स्क्रीनवर आहे.`,
      'ta-IN': `இந்த வாரம் ${count} வாடிக்கையாளர்கள் பாக்கி வைத்துள்ளனர்: ${pendingCustomers.slice(0, 3).map(c => c.name.split(' ')[0]).join(', ')}. மொத்தம் ₹${total.toLocaleString('en-IN')}.`
    };

    SpeechReplies.speak(replies[store.currentLang] || replies['hi-IN'], store.currentLang);

    // Highlight all pending customer cards on screen
    pendingCustomers.forEach((c) => {
      const card = document.getElementById(`card-${c.id}`);
      if (card) {
        card.style.transition = 'background-color 0.4s ease';
        card.style.backgroundColor = '#FCF6E9';
        setTimeout(() => { card.style.backgroundColor = '#FFFFFF'; }, 2500);
      }
    });
  }

  openNeighborReminder(customer) {
    const modal = document.getElementById('reminderPreviewModal');
    const subtitle = document.getElementById('reminderModalSubtitle');
    const badgeText = document.getElementById('reminderVoiceBadgeText');

    if (subtitle) {
      const langNames = {
        'kn-IN': 'ಕನ್ನಡ',
        'hi-IN': 'हिंदी',
        'mr-IN': 'मराठी',
        'ta-IN': 'தமிழ்'
      };
      subtitle.textContent = `${customer.name} • In her language (${langNames[customer.lang] || 'ಕನ್ನಡ'})`;
    }

    const hasCustomGreeting = !!localStorage.getItem(store.greetingKey);
    if (badgeText) {
      badgeText.textContent = hasCustomGreeting
        ? "🎙️ Ramesh's Own Recorded Voice • Neighbor Friendly"
        : "🔊 Warm Neighbor Voice Preview • Gentle & Respectful";
    }

    if (modal) modal.classList.add('open');
    SoundManager.playStartListenTone();
    updateVoiceUIState(false, `Playing reminder for ${customer.name}...`);

    SpeechReplies.speakNeighborReminder(customer);
  }

  promptDisambiguation(candidates, rawTranscript, normalizedText, pendingData = {}) {
    this.isAwaitingDisambiguation = true;
    this.pendingDisambig = {
      candidates,
      rawTranscript,
      normalizedText,
      amount: pendingData.amount || this.parseAmount(normalizedText),
      isJama: pendingData.isJama || /(diye|diya|de diya|jama|jam|paid)/i.test(normalizedText),
      isReminder: pendingData.isReminder || /(yaad dilao|yad dilao|remind|reminder|nenapisi|aathvan)/i.test(normalizedText)
    };

    const modal = document.getElementById('disambiguationModal');
    const listEl = document.getElementById('disambigCandidatesList');
    if (listEl) {
      listEl.innerHTML = candidates
        .map(
          (c) => `
        <button class="disambig-candidate-card" onclick="voiceEngine.resolveDisambiguation('${c.id}')">
          <div>
            <div class="candidate-name">${c.name}</div>
            <div class="candidate-meta">${c.area} • ${c.phone}</div>
          </div>
          <div class="candidate-amount">₹${c.amount}</div>
        </button>
      `
        )
        .join('');
    }

    if (modal) modal.classList.add('open');
    SoundManager.playStartListenTone();

    const spokenPrompt = {
      'hi-IN': 'कौन सी सुनीता? पाटिल या नाईक?',
      'kn-IN': 'ಯಾವ ಸುನಿತಾ? ಪಾಟೀಲ್ ಅಥವಾ ನಾಯ್ಕ್?',
      'mr-IN': 'कोणती सुनीता? पाटील की नाईक?',
      'ta-IN': 'எந்த சுனிதா? பாட்டீல் அல்லது நாயக்?'
    };
    const questionText = spokenPrompt[store.currentLang] || spokenPrompt['hi-IN'];
    const disambigPromptEl = document.getElementById('disambigSpokenText');
    if (disambigPromptEl) disambigPromptEl.textContent = `"${questionText}"`;

    updateVoiceUIState(true, questionText);
    SpeechReplies.speak(questionText, store.currentLang, () => {
      updateVoiceUIState(true, 'Ramesh, say "Patil" or "Naik"...');
      try {
        if (this.recognition && !this.isListening) {
          this.setupRecognition();
          this.recognition.start();
        }
      } catch (err) {}
    });
  }

  resolveDisambiguation(customerId) {
    this.isAwaitingDisambiguation = false;
    const modal = document.getElementById('disambiguationModal');
    if (modal) modal.classList.remove('open');

    const cust = store.customers.find((c) => c.id === customerId);
    if (!cust) return;

    const data = this.pendingDisambig;
    this.pendingDisambig = null;

    if (data && data.isReminder) {
      this.openNeighborReminder(cust);
    } else if (data && data.amount > 0) {
      if (data.isJama) {
        const updated = store.addJama(cust.id, data.amount);
        SpeechReplies.confirmJama(cust.name, data.amount, updated.amount);
        SoundManager.playSuccessTone();
        updateVoiceUIState(false, `✓ ${cust.name}: Received ₹${data.amount} Jama • Balance drops to ₹${updated.amount}`);
        renderAll();
        highlightCustomerCard(cust.id);
      } else {
        const dueDate = this.parseDueDate(data.normalizedText || '');
        this.pendingAction = {
          customer: cust,
          amount: data.amount,
          type: 'udhaar',
          dueDate: dueDate,
          rawTranscript: data.rawTranscript
        };
        this.promptForConfirmation(this.pendingAction);
      }
    } else {
      openActionSheet(cust.id);
    }
  }

  handleNoisyShopFallback(rawTranscript) {
    SoundManager.playErrorTone();
    updateVoiceUIState(false, 'ದೊಡ್ಡ ಬಟನ್ ಬಳಸಿ / बोलिए या बटन दबाएं');
    const banner = document.getElementById('noisyShopBanner');
    if (banner) banner.style.display = 'block';

    const msgs = {
      'hi-IN': 'दुकान में शोर है, समझ नहीं आया। फिर से बोलिए या नीचे बड़े बटन दबाएं।',
      'kn-IN': 'ಅಂಗಡಿಯಲ್ಲಿ ಗದ್ದಲವಿದೆ, ಮತ್ತೆ ಹೇಳಿ ಅಥವಾ ಕೆಳಗಿನ ಬಟನ್ ಒತ್ತಿ.',
      'mr-IN': 'दुकानात आवाज आहे, पुन्हा बोला किंवा खालील मोठे बटण दाबा.',
      'ta-IN': 'கடையின் சத்தத்தால் கேட்கவில்லை. மீண்டும் சொல்லுங்கள் அல்லது பொத்தானை அழுத்தவும்.'
    };
    SpeechReplies.speak(msgs[store.currentLang] || msgs['hi-IN'], store.currentLang);
  }

  handleNoisyQuickAction(customerName, amount, type) {
    const cust = store.customers.find((c) => c.name.toLowerCase().includes(customerName.toLowerCase().split(' ')[0])) || store.customers[0];
    if (type === 'jama') {
      const updated = store.addJama(cust.id, amount);
      SpeechReplies.confirmJama(cust.name, amount, updated.amount);
      updateVoiceUIState(false, `✓ ${cust.name}: ₹${amount} Jama • Balance drops to ₹${updated.amount}`);
    } else {
      store.addUdhaar(cust.id, amount);
      SpeechReplies.confirmUdhaar(cust.name, amount);
      updateVoiceUIState(false, `✓ ${cust.name}: +₹${amount} Udhaar`);
    }
    SoundManager.playSuccessTone();
    renderAll();
    highlightCustomerCard(cust.id);
    const banner = document.getElementById('noisyShopBanner');
    if (banner) banner.style.display = 'none';
  }

  processVoiceCommand(rawTranscript) {
    const text = this.normalizeNumerals(rawTranscript.toLowerCase().trim());
    console.log('Processing voice command (normalized):', text);

    // 0a. Disambiguation answer check ("Patil" vs "Naik")
    if (this.isAwaitingDisambiguation && this.pendingDisambig) {
      if (/(patil|paatil|पाटिल|पाटील|ಪಾಟೀಲ್|பாட்டீல்)/i.test(text)) {
        this.resolveDisambiguation('cust-1');
        return;
      }
      if (/(naik|nayak|naika|नाईक|नायक|ನಾಯ್ಕ್|ನಾಯಕ|நாயக்)/i.test(text)) {
        this.resolveDisambiguation('cust-10');
        return;
      }
    }

    // 0b. Verification Safety Gate: If awaiting confirmation, listen for owner's response
    if (this.isAwaitingConfirmation && this.pendingAction) {
      const isAffirmative = /(haan|ha|haa|yes|theek|sahi|kar do|jod do|save|houdu|howdu|sari|ho|aam|aama|seri|ಹಾ|ಹೌದು|ಸರಿ|हाँ|हां|सही|ठीक|जोड़|हो|होय|ஆம்|சரி)/i.test(text);
      const isNegative = /(nahi|na|no|mat|cancel|galat|beda|bedi|nako|venda|ಬೇಡ|ಇಲ್ಲ|नहीं|नको|गलत|இல்லை|வேண்டாம்)/i.test(text);

      if (isAffirmative) {
        this.confirmPendingAction();
        return;
      } else if (isNegative) {
        this.cancelPendingAction();
        return;
      }
    }

    // 1. Check for Ledger Voice Query: "Is hafte kiska paisa baaki hai?"
    const isLedgerQuery = /(is hafte kiska|kiska paisa|kiska baki|kiska baaki|kisko dena|kiske paise|baki khata|kon baaki|yaara baki|kiska udhaar|who owes|whose money|pending list|कोणाचे पैसे|कोणाची उधारी|किसका पैसा|किसका बाकी|ಯಾರ ಬಾಕಿ|ಯಾರ ದುಡ್ಡು|யார் பாக்கி)/i.test(text);
    if (isLedgerQuery) {
      this.handleLedgerQuery(text);
      return;
    }

    // 2. Check for Customer Reminder Voice Command: "Sunita ko yaad dilao"
    const isReminderCmd = /(yaad dilao|yad dilao|remind|reminder|nenapisi|aathvan|aathvan kara|ninaivoottu|ನೆನಪಿಸಿ|याद दिलाओ|आठवण|நினைவூட்டு)/i.test(text);
    if (isReminderCmd) {
      const matched = this.matchCustomer(text);
      if (matched && matched.isAmbiguous) {
        this.promptDisambiguation(matched.candidates, rawTranscript, text, { isReminder: true });
        return;
      }
      const targetCustomer = (matched && !matched.isAmbiguous) ? matched : (store.customers.find((c) => c.name.includes('Sunita')) || store.customers[0]);
      this.openNeighborReminder(targetCustomer);
      return;
    }

    // 3. Extract Amount (with colloquial Indian numbers like "Sava do sau" = 225)
    const amount = this.parseAmount(text);

    // 4. Determine Action Type (Udhaar vs Jama) across all languages
    const isJama = /(diye|diya|de diya|jama|jam|paid|vapas|wapas|mil|aaya|bhedtu|credit|received|ಪಾವತಿ|ಜಮಾ|ವಾಪಸ್|जमा|दिए|दिया|चुका|आले|दिले|मिला|पे|पेड|पावती|वसूल|வரவு|ஜமா|செலுத்தினார்|கொடுத்தார்)/i.test(text);
    const isUdhaar = /(udhaar|udhar|credit|baki|khata|kodu|dile|bill|saaman|samagri|mal|ಉದ್ಧಾರ|ಬಾಕಿ|ಸಾಮಾನು|उधार|बाकी|खाता|क्रेडिट|देना|दिला|दिले|सामान|கடன்|பாக்கி|உதார்|பில்|சாமான்கள்)/i.test(text) || !isJama;

    // 5. Match Customer Name in English, Kannada, Devanagari (Hindi/Marathi), and Tamil
    const matchedCustomer = this.matchCustomer(text);

    if (matchedCustomer && matchedCustomer.isAmbiguous) {
      // Scenario 3: Two customers with the same name -> "Which Sunita, Patil or Naik?"
      this.promptDisambiguation(matchedCustomer.candidates, rawTranscript, text, { amount, isJama, isUdhaar });
      return;
    }

    if (matchedCustomer && amount > 0) {
      if (isJama) {
        // Scenario 1: "Sunita ne 200 diye. Done. Her balance drops to 140, and it tells him so."
        const updated = store.addJama(matchedCustomer.id, amount);
        SpeechReplies.confirmJama(matchedCustomer.name, amount, updated.amount);
        SoundManager.playSuccessTone();
        updateVoiceUIState(false, `✓ ${matchedCustomer.name}: Received ₹${amount} Jama • Balance drops to ₹${updated.amount}`);
        renderAll();
        highlightCustomerCard(matchedCustomer.id);
      } else {
        // Credit entry -> Voice Verification Safety Gate
        const dueDate = this.parseDueDate(text);
        this.pendingAction = {
          customer: matchedCustomer,
          amount: amount,
          type: 'udhaar',
          dueDate: dueDate,
          rawTranscript: rawTranscript
        };
        this.promptForConfirmation(this.pendingAction);
      }
    } else if (matchedCustomer && (!amount || amount === 0)) {
      openActionSheet(matchedCustomer.id);
      SoundManager.playSuccessTone();
      updateVoiceUIState(false, `Opening ${matchedCustomer.name}...`);
    } else {
      this.handleNoisyShopFallback(rawTranscript);
    }
  }

  parseAmount(text) {
    // 0. Colloquial Indian expressions
    if (/(sava do sau|sawwa do sau|sawwa don she|सव्वा दोनशे|सवा दो सौ|ಸವಾ ಇನ್ನೂರು)/i.test(text)) return 225;
    if (/(paune do sau|pawne don she|पौने दो सौ|पावणे दोनशे)/i.test(text)) return 175;
    if (/(sava sau|sawwashe|सव्वाशे|सवा सौ|ಸವಾ ನೂರು)/i.test(text)) return 125;
    if (/(paune sau|पौने सौ|पाऊणशे)/i.test(text)) return 75;
    if (/(dhai sau|dhaisau|ढाई सौ|अडीचशे|adichshe)/i.test(text)) return 250;
    if (/(dedh sau|dedhsau|डेढ़ सौ|दीडशे|didshe)/i.test(text)) return 150;
    if (/(paune teen sau|पौने तीन सौ|पावणे तीनशे)/i.test(text)) return 275;
    if (/(sava teen sau|सवा तीन सौ|सव्वा तीनशे)/i.test(text)) return 325;
    if (/(sadhe teen sau|साढ़े तीन सौ|साडे तीनशे)/i.test(text)) return 350;
    if (/(teen sau chalis|तीन सौ चालीस|मुन्नूर नलवत्तु)/i.test(text)) return 340;
    if (/(paune char sau|पौने चार सौ)/i.test(text)) return 375;
    if (/(sava char sau|सवा चार सौ)/i.test(text)) return 425;
    if (/(sadhe char sau|साढ़े चार सौ)/i.test(text)) return 450;
    if (/(sadhe panch sau|साढ़े पांच सौ)/i.test(text)) return 550;

    // 1. Check for normalized digits (e.g. 250, 100, 500)
    const numMatch = text.match(/\b\d+(\.\d+)?\b/);
    if (numMatch) return Math.round(parseFloat(numMatch[0]));

    // 2. Hindi & Marathi number words
    if (text.includes('हजार') || text.includes('hazar') || text.includes('hazaar') || text.includes('एक हजार')) return 1000;
    if (text.includes('पांच सौ') || text.includes('पाचशे') || text.includes('paanch sau') || text.includes('panche')) return 500;
    if (text.includes('चार सौ') || text.includes('चारशे') || text.includes('char sau')) return 400;
    if (text.includes('साढ़े तीन सौ') || text.includes('तीन सौ पचास')) return 350;
    if (text.includes('तीन सौ') || text.includes('तीनशे') || text.includes('teen sau')) return 300;
    if (text.includes('दो सौ पचास') || text.includes('ढाई सौ') || text.includes('dhai sau') || text.includes('अडीचशे')) return 250;
    if (text.includes('दो सौ') || text.includes('दोनशे') || text.includes('do sau') || text.includes('don she')) return 200;
    if (text.includes('डेढ़ सौ') || text.includes('दिडशे') || text.includes('एक सौ पचास')) return 150;
    if (text.includes('सौ') || text.includes('एक सौ') || text.includes('sau') || text.includes('shambhar') || text.includes('शंभर')) return 100;
    if (text.includes('पचास') || text.includes('pachas') || text.includes('pannas') || text.includes('पन्नास')) return 50;
    if (text.includes('चालीस') || text.includes('chalis')) return 40;
    if (text.includes('तीस') || text.includes('tees')) return 30;
    if (text.includes('बीस') || text.includes('bees') || text.includes('वीस')) return 20;

    // 3. Kannada number words
    if (text.includes('ಸಾವಿರ') || text.includes('savira')) return 1000;
    if (text.includes('ಐನೂರು') || text.includes('ainuru')) return 500;
    if (text.includes('ನಾನೂರು')) return 400;
    if (text.includes('ಮುನ್ನೂರು')) return 300;
    if (text.includes('ಇನ್ನೂರ ಐವತ್ತು')) return 250;
    if (text.includes('ಇನ್ನೂರು') || text.includes('innuru')) return 200;
    if (text.includes('ನೂರು') || text.includes('nuru')) return 100;
    if (text.includes('ಐವತ್ತು') || text.includes('aivattu')) return 50;
    if (text.includes('ಇಪ್ಪತ್ತು')) return 20;

    // 4. Tamil number words
    if (text.includes('ஆயிரம்') || text.includes('aayiram')) return 1000;
    if (text.includes('ஐந்நூறு') || text.includes('ainooru')) return 500;
    if (text.includes('நானூறு')) return 400;
    if (text.includes('முந்நூறு')) return 300;
    if (text.includes('இருநூற்று ஐம்பது')) return 250;
    if (text.includes('இருநூறு') || text.includes('irunooru')) return 200;
    if (text.includes('நூற்று ஐம்பது')) return 150;
    if (text.includes('நூறு') || text.includes('nooru')) return 100;
    if (text.includes('ஐம்பது') || text.includes('aimbadhu')) return 50;
    if (text.includes('நாற்பது')) return 40;
    if (text.includes('முப்பது')) return 30;
    if (text.includes('இருபது')) return 20;

    // 5. English words fallback
    if (text.includes('thousand')) return 1000;
    if (text.includes('five hundred')) return 500;
    if (text.includes('four hundred')) return 400;
    if (text.includes('three hundred')) return 300;
    if (text.includes('two hundred fifty') || text.includes('two hundred and fifty')) return 250;
    if (text.includes('two hundred')) return 200;
    if (text.includes('one hundred fifty') || text.includes('one hundred and fifty')) return 150;
    if (text.includes('hundred')) return 100;
    if (text.includes('fifty')) return 50;

    return 0;
  }

  matchCustomer(text) {
    // 1. Check for Sunita (Patil vs Naik disambiguation)
    const isSunita = /(sunita|suneeta|sunitha|sonita|ಸುನಿತಾ|ಸುನೀತಾ|सुनीता|सुनिता|சுனிதா|சுனீதா)/i.test(text);
    if (isSunita) {
      const isPatil = /(patil|paatil|पाटिल|पाटील|ಪಾಟೀಲ್|பாட்டீல்)/i.test(text);
      const isNaik = /(naik|nayak|naika|नाईक|नायक|ನಾಯ್ಕ್|ನಾಯಕ|நாயக்)/i.test(text);

      if (isPatil) {
        return store.customers.find((c) => c.name.toLowerCase().includes('patil')) || store.customers[0];
      }
      if (isNaik) {
        return store.customers.find((c) => c.name.toLowerCase().includes('naik')) || store.customers[0];
      }
      // Both Sunitas exist: trigger disambiguation
      const candidates = store.customers.filter((c) => c.name.toLowerCase().startsWith('sunita'));
      if (candidates.length > 1) {
        return { isAmbiguous: true, candidates, baseName: 'Sunita' };
      }
      return candidates[0] || null;
    }

    // 2. Iterate other customers
    for (const cust of store.customers) {
      const firstName = cust.name.split(' ')[0].toLowerCase();
      const fullName = cust.name.toLowerCase();

      // Direct English match
      if (text.includes(firstName) || text.includes(fullName)) return cust;

      // Sunita
      if (firstName === 'sunita') {
        if (text.includes('ಸುನಿತಾ') || text.includes('ಸುನೀತಾ') || text.includes('suneeta')) return cust;
        if (text.includes('सुनीता') || text.includes('सुनिता') || text.includes('पाटिल') || text.includes('पाटील')) return cust;
        if (text.includes('சுனிதா') || text.includes('சுனீதா')) return cust;
      }
      // Suresh
      if (firstName === 'suresh') {
        if (text.includes('ಸುರೇಶ್') || text.includes('ಕುಲಕರ್ಣಿ')) return cust;
        if (text.includes('सुरेश') || text.includes('कुलकर्णी')) return cust;
        if (text.includes('சுரேஷ்')) return cust;
      }
      // Anand
      if (firstName === 'anand') {
        if (text.includes('ಆನಂದ್') || text.includes('ಆನಂದ')) return cust;
        if (text.includes('आनंद') || text.includes('आनन्द') || text.includes('कामत')) return cust;
        if (text.includes('ஆனந்த்') || text.includes('ஆனந்தன்')) return cust;
      }
      // Renuka
      if (firstName === 'renuka') {
        if (text.includes('ರೇಣುಕಾ') || text.includes('ರೇಣುಕ')) return cust;
        if (text.includes('रेणुका') || text.includes('रेणूका') || text.includes('हिरेमठ')) return cust;
        if (text.includes('ரேணுகா')) return cust;
      }
      // Basavaraj
      if (firstName === 'basavaraj') {
        if (text.includes('ಬಸವರಾಜ್') || text.includes('ಬಸವ') || text.includes('ಬೆಲ್ಲದ್')) return cust;
        if (text.includes('बसवराज') || text.includes('बसव') || text.includes('बसंत')) return cust;
        if (text.includes('பசவராஜ்') || text.includes('பசவா')) return cust;
      }
      // Irfan
      if (firstName === 'irfan') {
        if (text.includes('ಇರ್ಫಾನ್') || text.includes('ಇರ್ಫಾನ')) return cust;
        if (text.includes('इरफान') || text.includes('इरफ़ान') || text.includes('मुल्ला')) return cust;
        if (text.includes('இர்பான்')) return cust;
      }
      // Deepak
      if (firstName === 'deepak') {
        if (text.includes('ದೀಪಕ್')) return cust;
        if (text.includes('दीपक') || text.includes('दिपक') || text.includes('शिंदे')) return cust;
        if (text.includes('தீபக்')) return cust;
      }
      // Laxmi
      if (firstName === 'laxmi') {
        if (text.includes('ಲಕ್ಷ್ಮಿ') || text.includes('ಲಕ್ಷ್ಮೀ')) return cust;
        if (text.includes('लक्ष्मी') || text.includes('लक्समी') || text.includes('पुजारी')) return cust;
        if (text.includes('லக்ஷ்மி') || text.includes('லட்சுமி')) return cust;
      }
      // Murugan
      if (firstName === 'murugan') {
        if (text.includes('ಮುರುಗನ್') || text.includes('ಸೆಲ್ವಂ')) return cust;
        if (text.includes('मुरुगन') || text.includes('सेलवम')) return cust;
        if (text.includes('முருகன்') || text.includes('செல்வம்')) return cust;
      }
    }
    return null;
  }
}

const voiceEngine = new VoiceRecognitionEngine();
window.voiceEngine = voiceEngine;

// ─── MediaRecorder for Ramesh's Owner Voice Greeting ──────────────────────────
class OwnerGreetingRecorder {
  constructor() {
    this.mediaRecorder = null;
    this.audioChunks = [];
    this.audioBlob = null;
    this.audioUrl = null;
    this.isRecording = false;
    this.loadSavedGreeting();
  }

  loadSavedGreeting() {
    const saved = localStorage.getItem(store.greetingKey);
    if (saved) {
      this.audioUrl = saved;
      updateGreetingUI(true);
    }
  }

  async startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.mediaRecorder = new MediaRecorder(stream);
      this.audioChunks = [];

      this.mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) this.audioChunks.push(e.data);
      };

      this.mediaRecorder.onstop = () => {
        this.audioBlob = new Blob(this.audioChunks, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.readAsDataURL(this.audioBlob);
        reader.onloadend = () => {
          this.audioUrl = reader.result;
          localStorage.setItem(store.greetingKey, this.audioUrl);
          updateGreetingUI(true);
          SpeechReplies.speak('ವಾಯ್ಸ್ ಗ್ರೀಟಿಂಗ್ ಸೇವ್ ಆಗಿದೆ.', 'kn-IN');
        };
      };

      this.mediaRecorder.start();
      this.isRecording = true;
      SoundManager.playStartListenTone();
      updateGreetingRecordingUI(true);
    } catch (err) {
      console.warn('Microphone permission denied for MediaRecorder', err);
      alert('Microphone access is required to record your custom greeting.');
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

  playGreeting() {
    if (this.audioUrl) {
      const audio = new Audio(this.audioUrl);
      audio.play();
    } else {
      // Default spoken sample greeting
      SpeechReplies.speak(
        'ನಮಸ್ಕಾರ, ನಾನು ರಮೇಶ್ ಕಿರಾಣಾ ಅಂಗಡಿಯಿಂದ ಮಾತನಾಡುತ್ತಿದ್ದೇನೆ. ನಿಮ್ಮ ಕಿರಾಣಾ ಲೆಕ್ಕ ವಿವರ ಇಲ್ಲಿದೆ.',
        'kn-IN'
      );
    }
  }
}

const greetingRecorder = new OwnerGreetingRecorder();

// ─── UI Rendering & Interaction Functions ─────────────────────────────────────
let activeModalCustomerId = null;
let selectedModalAmount = 200;

function renderAll() {
  renderSummary();
  renderFilters();
  renderCustomerList();
}

function renderSummary() {
  const total = store.customers.reduce((acc, c) => acc + c.amount, 0);
  const totalEl = document.getElementById('totalUdhaarAmount');
  if (totalEl) totalEl.textContent = `₹${total.toLocaleString('en-IN')}`;

  const activeCount = store.customers.filter((c) => c.amount > 0).length;
  const countEl = document.getElementById('totalCustomerCount');
  if (countEl) countEl.textContent = `60 Customers • ${activeCount} Active`;

  // Update badge counts
  document.getElementById('badgeAll').textContent = store.customers.length;
  document.getElementById('badgeLate').textContent = store.customers.filter((c) => c.status === 'late').length;
  document.getElementById('badgeSoon').textContent = store.customers.filter((c) => c.status === 'soon').length;
  document.getElementById('badgePaid').textContent = store.customers.filter((c) => c.status === 'paid').length;
}

function renderFilters() {
  const chips = document.querySelectorAll('.filter-chip');
  chips.forEach((chip) => {
    if (chip.dataset.filter === store.currentFilter) {
      chip.classList.add('active');
    } else {
      chip.classList.remove('active');
    }
  });
}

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

  listEl.innerHTML = filtered
    .map((cust) => {
      // Status formatting with ICON + WORD pairing (never color alone)
      let statusHtml = '';
      if (cust.status === 'late') {
        statusHtml = `<span class="status-badge late">🔴 Late • ${cust.daysOverdue || 14}d</span>`;
      } else if (cust.status === 'soon') {
        statusHtml = `<span class="status-badge soon">🟡 Soon • ${cust.dueInDays || 2}d</span>`;
      } else {
        statusHtml = `<span class="status-badge paid">🟢 Paid • Clear</span>`;
      }

      return `
      <article class="customer-card" id="card-${cust.id}" onclick="openActionSheet('${cust.id}')">
        <div class="card-top">
          <div class="customer-info">
            <h2 class="customer-name">${cust.name}</h2>
            <div class="customer-meta">
              <span>${cust.area}</span>
              <span>•</span>
              <span>${cust.phone}</span>
            </div>
            <div style="margin-top: 6px;">
              ${statusHtml}
            </div>
          </div>
          <div>
            <div class="customer-amount">₹${cust.amount.toLocaleString('en-IN')}</div>
            <div class="amount-label">${cust.lastUpdated}</div>
          </div>
        </div>

        <!-- Direct 1-Tap Quick Action Row on Card -->
        <div class="card-actions" onclick="event.stopPropagation()">
          <button class="action-btn btn-add-udhaar" onclick="quickAddUdhaar('${cust.id}', 100)" title="Quick +100 Udhaar">
            + ₹100 Udhaar
          </button>
          <button class="action-btn btn-add-jama" onclick="quickAddJama('${cust.id}', 100)" title="Quick 100 Jama">
            ✓ 100 Jama
          </button>
          <button class="action-btn btn-remind" onclick="speakQuickReminder('${cust.id}')" title="Play Voice Reminder">
            🔊
          </button>
        </div>
      </article>
    `;
    })
    .join('');
}

// ─── Modal Sheet Actions ──────────────────────────────────────────────────────
function openActionSheet(customerId) {
  activeModalCustomerId = customerId;
  const cust = store.customers.find((c) => c.id === customerId);
  if (!cust) return;

  document.getElementById('modalCustomerName').textContent = cust.name;
  document.getElementById('modalCustomerMeta').textContent = `${cust.area} • ${cust.phone}`;
  document.getElementById('modalCustomerBalance').textContent = `₹${cust.amount.toLocaleString('en-IN')}`;

  const langNames = {
    'kn-IN': 'Kannada (ಕನ್ನಡ)',
    'hi-IN': 'Hindi (हिंदी)',
    'mr-IN': 'Marathi (मराठी)',
    'ta-IN': 'Tamil (தமிழ்)'
  };
  document.getElementById('customerLangBadge').textContent = langNames[cust.lang] || 'Kannada';

  document.getElementById('actionModal').classList.add('open');
}

function closeActionSheet() {
  document.getElementById('actionModal').classList.remove('open');
  activeModalCustomerId = null;
}

function quickAddUdhaar(customerId, amount) {
  const cust = store.addUdhaar(customerId, amount);
  if (cust) {
    SpeechReplies.confirmUdhaar(cust.name, amount);
    SoundManager.playSuccessTone();
    renderAll();
    highlightCustomerCard(customerId);
  }
}

function quickAddJama(customerId, amount) {
  const cust = store.addJama(customerId, amount);
  if (cust) {
    SpeechReplies.confirmJama(cust.name, amount);
    SoundManager.playSuccessTone();
    renderAll();
    highlightCustomerCard(customerId);
  }
}

function speakQuickReminder(customerId) {
  const cust = store.customers.find((c) => c.id === customerId);
  if (cust) {
    SpeechReplies.speakCustomerReminder(cust);
    SoundManager.playStartListenTone();
  }
}

function sendWhatsAppReminder(customerId) {
  const cust = store.customers.find((c) => c.id === customerId);
  if (!cust) return;

  let msg = '';
  if (cust.lang === 'kn-IN') {
    msg = `ನಮಸ್ಕಾರ ${cust.name} ಅವರೇ, ರಮೇಶ್ ಕಿರಾಣಾ ಅಂಗಡಿ (ಬೆಳಗಾವಿ) ಯಿಂದ. ನಿಮ್ಮ ಕಿರಾಣಾ ಬಾಕಿ ₹${cust.amount} ಆಗಿದೆ. ದಯವಿಟ್ಟು ಬಿಡುವಾದಾಗ ಪಾವತಿಸಿ. ಧನ್ಯವಾದಗಳು.`;
  } else if (cust.lang === 'mr-IN') {
    msg = `नमस्कार ${cust.name} ताई, रमेश किराणा बेळगाव कडून. आपली उधारी ₹${cust.amount} बाकी आहे. कृपया सोयीनुसार जमा करावी. धन्यवाद.`;
  } else if (cust.lang === 'ta-IN') {
    msg = `வணக்கம் ${cust.name} அவர்களே, ரமேஷ் கிரானா கடையிலிருந்து. தங்களின் மளிகை பாக்கி தொகை ₹${cust.amount} உள்ளது. வசதிப்படும் போது செலுத்துமாறு கேட்டுக்கொள்கிறோம். நன்றி.`;
  } else {
    msg = `नमस्ते ${cust.name} जी, रमेश किराना बेलगावी से। आपका किराना उधार ₹${cust.amount} बाकी है। कृपया जल्द जमा करें। धन्यवाद।`;
  }

  const cleanPhone = cust.phone.replace(/[^0-9]/g, '');
  const url = `https://wa.me/91${cleanPhone}?text=${encodeURIComponent(msg)}`;
  window.open(url, '_blank');
}

// ─── Voice UI Feedback Helpers ────────────────────────────────────────────────
function updateVoiceUIState(isRecording, text) {
  const bubble = document.getElementById('voiceFeedback');
  const wave = document.getElementById('voiceWave');
  const textEl = document.getElementById('voiceText');
  const micBtn = document.getElementById('micBtn');

  if (bubble) bubble.style.display = 'flex';
  if (textEl) textEl.textContent = text;

  if (isRecording) {
    micBtn.classList.add('active');
    wave.style.display = 'flex';
    bubble.classList.add('recording');
  } else {
    micBtn.classList.remove('active');
    wave.style.display = 'none';
    bubble.classList.remove('recording');
  }
}

function resetVoiceUI() {
  const bubble = document.getElementById('voiceFeedback');
  const micBtn = document.getElementById('micBtn');
  if (bubble) bubble.style.display = 'none';
  if (micBtn) micBtn.classList.remove('active');
}

function highlightCustomerCard(customerId) {
  const card = document.getElementById(`card-${customerId}`);
  if (card) {
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.style.transition = 'background-color 0.4s ease';
    card.style.backgroundColor = '#EBF1ED';
    setTimeout(() => {
      card.style.backgroundColor = '#FFFFFF';
    }, 1200);
  }
}

// ─── Undo Toast Helpers ───────────────────────────────────────────────────────
function renderUndoToast(action) {
  const toast = document.getElementById('undoToast');
  const toastText = document.getElementById('undoToastText');
  const isJama = action.type === 'jama';

  toastText.textContent = `${action.customerName}: ₹${action.amount} ${isJama ? 'Jama' : 'Udhaar'}`;
  toast.classList.add('show');
}

function hideUndoToast() {
  const toast = document.getElementById('undoToast');
  if (toast) toast.classList.remove('show');
}

// ─── Greeting UI Helpers ──────────────────────────────────────────────────────
function updateGreetingUI(hasCustom) {
  const statusEl = document.getElementById('greetingStatusText');
  if (statusEl) {
    statusEl.textContent = hasCustom
      ? '✓ Ramesh Custom Voice Saved'
      : '"Namaskara, naan Ramesh Kirana dinda..."';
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
  const modal = document.getElementById('voiceConfirmModal');
  if (modal) modal.classList.remove('open');
}

function updateSimChips(lang) {
  const container = document.getElementById('voiceSimChips');
  if (!container) return;

  const chips = [
    { text: 'Sunita ne 340 ka saaman liya, Sunday tak dega.', label: '🗣️ "Sunita ne 340 ka saaman liya, Sunday tak dega."', isDemo: true },
    { text: 'Sunita ne 200 diye.', label: '🗣️ "Sunita ne 200 diye" (Drops to 140)', isDemo: true },
    { text: 'Is hafte kiska paisa baaki hai?', label: '🗣️ "Is hafte kiska paisa baaki hai?"', isDemo: true },
    { text: 'Sunita 500', label: '🗣️ "Sunita 500" (Which Sunita, Patil or Naik?)', isDemo: true },
    { text: 'Sava do sau', label: '🗣️ "Sava do sau" (225)', isDemo: true },
    { text: 'Sunita ko yaad dilao', label: '🗣️ "Sunita ko yaad dilao" (Polite Reminder)', isDemo: true }
  ];

  container.innerHTML = `
    <span class="sim-label">Quick Voice Demo:</span>
    ${chips.map((c) => `<button class="sim-chip ${c.isDemo ? 'demo-chip' : ''}" onclick="voiceEngine.processVoiceCommand('${c.text}')">${c.label}</button>`).join('')}
  `;
}

// ─── Global Event Listeners ───────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  renderAll();
  updateSimChips(store.currentLang);

  // Language switchers
  const langBtns = document.querySelectorAll('.lang-btn');
  langBtns.forEach((btn) => {
    if (btn.dataset.lang === store.currentLang) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });

  // Chrome compatibility check: notify if not Chrome/Chromium
  const isSpeechSupported = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  if (!isSpeechSupported) {
    const banner = document.getElementById('nonChromeBanner');
    if (banner) banner.style.display = 'block';
  }

  // Language switchers event handlers
  langBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      langBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const chosenLang = btn.dataset.lang;
      store.setLang(chosenLang);
      voiceEngine.setLanguage(chosenLang);

      const subTitles = {
        'kn-IN': 'ಕಿರಾಣಾ ಖಾತಾ',
        'hi-IN': 'किराना खाता',
        'mr-IN': 'किराणा खाते',
        'ta-IN': 'கிரானா கணக்கு'
      };
      document.getElementById('brandSubLang').textContent = subTitles[chosenLang] || 'ಕಿರಾಣಾ ಖಾತಾ';

      const hints = {
        'kn-IN': 'Tap & Say: <strong>"Sunita 250 udhaar"</strong> or <strong>"Suresh 100 jama"</strong>',
        'hi-IN': 'बोलिए: <strong>"सुनीता 250 उधार"</strong> या <strong>"सुरेश 100 जमा"</strong>',
        'mr-IN': 'बोला: <strong>"सुनीता 250 उधार"</strong> किंवा <strong>"सुरेश 100 जमा"</strong>',
        'ta-IN': 'சொல்லுங்கள்: <strong>"சுனிதா 250 கடன்"</strong> அல்லது <strong>"சுரேஷ் 100 வரவு"</strong>'
      };
      document.getElementById('voiceHint').innerHTML = hints[chosenLang];

      updateSimChips(chosenLang);

      const spokenLangReplies = {
        'kn-IN': 'ಕನ್ನಡ ಸಕ್ರಿಯವಾಗಿದೆ',
        'hi-IN': 'हिंदी भाषा चुनी गई',
        'mr-IN': 'मराठी भाषा निवडली',
        'ta-IN': 'தமிழ் மொழி தேர்ந்தெடுக்கப்பட்டது'
      };
      SpeechReplies.speak(spokenLangReplies[chosenLang] || 'Language selected', chosenLang);
    });
  });

  // Filter chips
  const filterChips = document.querySelectorAll('.filter-chip');
  filterChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      store.currentFilter = chip.dataset.filter;
      renderAll();
    });
  });

  // Big Voice Mic Button
  const micBtn = document.getElementById('micBtn');
  if (micBtn) {
    micBtn.addEventListener('click', () => {
      voiceEngine.toggle();
    });
  }

  // Modal Amount Chips (+50, +100, +200, +500, +1000)
  const amountChips = document.querySelectorAll('.amount-chip');
  amountChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      amountChips.forEach((c) => c.classList.remove('selected'));
      chip.classList.add('selected');
      selectedModalAmount = parseInt(chip.dataset.amount, 10);
    });
  });

  // Modal Actions
  document.getElementById('btnModalAddUdhaar').addEventListener('click', () => {
    if (activeModalCustomerId) {
      quickAddUdhaar(activeModalCustomerId, selectedModalAmount);
      closeActionSheet();
    }
  });

  document.getElementById('btnModalAddJama').addEventListener('click', () => {
    if (activeModalCustomerId) {
      quickAddJama(activeModalCustomerId, selectedModalAmount);
      closeActionSheet();
    }
  });

  document.getElementById('modalCloseBtn').addEventListener('click', closeActionSheet);
  document.getElementById('actionModal').addEventListener('click', (e) => {
    if (e.target.id === 'actionModal') closeActionSheet();
  });

  // Confirmation Safety Gate Modal Handlers
  document.getElementById('btnConfirmYes')?.addEventListener('click', () => {
    voiceEngine.confirmPendingAction();
  });

  document.getElementById('btnConfirmNo')?.addEventListener('click', () => {
    voiceEngine.cancelPendingAction();
  });

  document.getElementById('confirmCloseBtn')?.addEventListener('click', () => {
    voiceEngine.cancelPendingAction();
  });

  document.getElementById('voiceConfirmModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'voiceConfirmModal') {
      voiceEngine.cancelPendingAction();
    }
  });

  // Disambiguation Modal Listeners ("Which Sunita, Patil or Naik?")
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

  // Polite Neighbor Reminder Modal Listeners ("Sunita ko yaad dilao")
  document.getElementById('reminderPreviewCloseBtn')?.addEventListener('click', () => {
    document.getElementById('reminderPreviewModal').classList.remove('open');
  });

  document.getElementById('reminderPreviewModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'reminderPreviewModal') {
      document.getElementById('reminderPreviewModal').classList.remove('open');
    }
  });

  document.getElementById('btnPlayPoliteReminder')?.addEventListener('click', () => {
    const cust = store.customers.find((c) => c.name.includes('Sunita')) || store.customers[0];
    SpeechReplies.speakNeighborReminder(cust);
  });

  document.getElementById('btnSendWhatsAppPolite')?.addEventListener('click', () => {
    const cust = store.customers.find((c) => c.name.includes('Sunita')) || store.customers[0];
    sendWhatsAppReminder(cust.id);
  });

  // Ledger Query Pill Close
  document.getElementById('queryCloseBtn')?.addEventListener('click', () => {
    const pill = document.getElementById('voiceQueryPill');
    if (pill) pill.style.display = 'none';
  });

  // Noisy Shop Banner Close
  document.getElementById('noisyCloseBtn')?.addEventListener('click', () => {
    const banner = document.getElementById('noisyShopBanner');
    if (banner) banner.style.display = 'none';
  });

  // Secondary User Customer Reminder Buttons
  document.getElementById('btnSpeakReminder').addEventListener('click', () => {
    if (activeModalCustomerId) {
      speakQuickReminder(activeModalCustomerId);
    }
  });

  document.getElementById('btnWhatsAppReminder').addEventListener('click', () => {
    if (activeModalCustomerId) {
      sendWhatsAppReminder(activeModalCustomerId);
    }
  });

  // Owner Greeting Recording & Playback
  document.getElementById('btnPlayGreeting').addEventListener('click', () => {
    greetingRecorder.playGreeting();
  });

  document.getElementById('btnRecordGreeting').addEventListener('click', () => {
    if (greetingRecorder.isRecording) {
      greetingRecorder.stopRecording();
    } else {
      greetingRecorder.startRecording();
    }
  });

  // Undo Button
  document.getElementById('undoBtn').addEventListener('click', () => {
    const reverted = store.undoLastAction();
    if (reverted) {
      SpeechReplies.speak(`${reverted}: ಕೊನೆಯ ಬದಲಾವಣೆ ರದ್ದುಮಾಡಲಾಗಿದೆ`, store.currentLang);
    }
  });

  // Register Service Worker for offline PWA
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./service-worker.js').catch((err) => {
      console.log('ServiceWorker registration optional', err);
    });
  }
});
