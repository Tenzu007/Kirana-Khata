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
    amount: 450,
    status: 'late',
    daysOverdue: 14,
    lastUpdated: 'Today, 9:15 AM'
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
  }
];

// ─── Local State Management ──────────────────────────────────────────────────
class KiranaKhataStore {
  constructor() {
    this.storageKey = 'kirana_khata_customers_v1';
    this.greetingKey = 'kirana_khata_owner_greeting_v1';
    this.langKey = 'kirana_khata_preferred_lang_v1';
    this.customers = this.loadCustomers();
    this.currentFilter = 'all';
    this.currentLang = localStorage.getItem(this.langKey) || 'kn-IN';
    this.lastAction = null; // For Undo
    this.undoTimeout = null;
  }

  loadCustomers() {
    try {
      const saved = localStorage.getItem(this.storageKey);
      if (saved) return JSON.parse(saved);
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
  speak(text, lang = store.currentLang) {
    if (!('speechSynthesis' in window)) {
      console.warn('speechSynthesis not supported');
      return;
    }
    window.speechSynthesis.cancel(); // Stop any pending speech
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 0.95; // Clear and measured for noisy shops
    utterance.pitch = 1.0;

    // Pick a voice matching lang if possible
    const voices = window.speechSynthesis.getVoices();
    const match = voices.find((v) => v.lang.startsWith(lang.split('-')[0]));
    if (match) utterance.voice = match;

    window.speechSynthesis.speak(utterance);
  },

  confirmUdhaar(name, amount) {
    const lang = store.currentLang;
    if (lang === 'kn-IN') {
      this.speak(`${name} ಅವರ ಖಾತೆಗೆ ${amount} ರೂಪಾಯಿ ಉದ್ಧಾರ ಸೇರಿಸಲಾಗಿದೆ.`, 'kn-IN');
    } else if (lang === 'mr-IN') {
      this.speak(`${name} यांच्या खात्यात ${amount} रुपये उधार जोडले गेले.`, 'mr-IN');
    } else {
      this.speak(`${name} के खाते में ${amount} रुपये उधार जोड़ दिए गए।`, 'hi-IN');
    }
  },

  confirmJama(name, amount) {
    const lang = store.currentLang;
    if (lang === 'kn-IN') {
      this.speak(`${name} ಅವರಿಂದ ${amount} ರೂಪಾಯಿ ಜಮಾ ಮಾಡಲಾಗಿದೆ.`, 'kn-IN');
    } else if (lang === 'mr-IN') {
      this.speak(`${name} यांच्याकडून ${amount} रुपये जमा झाले.`, 'mr-IN');
    } else {
      this.speak(`${name} से ${amount} रुपये जमा प्राप्त हुए।`, 'hi-IN');
    }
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
    this.setupRecognition();
  }

  setupRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      console.warn('Web Speech Recognition API is not supported on this browser.');
      return;
    }

    this.recognition = new SpeechRecognition();
    this.recognition.continuous = false;
    this.recognition.interimResults = true;
    this.recognition.maxAlternatives = 3;
    this.recognition.lang = this.currentLang;

    this.recognition.onstart = () => {
      this.isListening = true;
      SoundManager.playStartListenTone();
      updateVoiceUIState(true, 'ಮಾತನಾಡಿ / बोलिए...');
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

      const display = finalTranscript || interimTranscript;
      if (display) {
        updateVoiceUIState(true, `"${display}"`);
      }

      if (finalTranscript) {
        this.processVoiceCommand(finalTranscript);
      }
    };

    this.recognition.onerror = (event) => {
      console.warn('Speech recognition error:', event.error);
      this.isListening = false;

      // Automatic fallback: kn-IN or mr-IN fallback to hi-IN if unsupported
      if (event.error === 'language-not-supported' && this.currentLang !== 'hi-IN') {
        console.log(`Language ${this.currentLang} unsupported, falling back to hi-IN`);
        this.currentLang = 'hi-IN';
        this.recognition.lang = 'hi-IN';
        updateVoiceUIState(false, 'Language fallback: Hindi (hi-IN)');
        return;
      }

      SoundManager.playErrorTone();
      updateVoiceUIState(false, 'ಮತ್ತೆ ಹೇಳಿ (Say again)');
      setTimeout(() => resetVoiceUI(), 2000);
    };

    this.recognition.onend = () => {
      this.isListening = false;
      if (!store.lastAction) {
        setTimeout(() => resetVoiceUI(), 2500);
      }
    };
  }

  setLanguage(lang) {
    this.currentLang = lang;
    if (this.recognition) {
      this.recognition.lang = lang;
    }
  }

  toggle() {
    if (!this.recognition) {
      alert('Speech Recognition is not available. Please test on Google Chrome for Android/Desktop.');
      return;
    }

    if (this.isListening) {
      this.recognition.stop();
      this.isListening = false;
      resetVoiceUI();
    } else {
      try {
        this.recognition.start();
      } catch (e) {
        console.warn('Speech recognition start failed', e);
      }
    }
  }

  // ─── Belagavi Kannada-Hindi-Marathi Voice Command Parser ──────────────────────
  processVoiceCommand(rawTranscript) {
    const text = rawTranscript.toLowerCase().trim();
    console.log('Processing voice command:', text);

    // 1. Extract Amount
    const amount = this.parseAmount(text);

    // 2. Determine Action Type (Udhaar vs Jama)
    const isJama = /(jama|jam|paid|vapas|wapas|mil|aaya|diya|de diya|bhedtu|ಪಾವತಿ|ಜಮಾ|ವಾಪಸ್|जमा|चुका)/i.test(text);
    const isUdhaar = /(udhaar|udhar|credit|baki|khata|kodu|dile|ಉದ್ಧಾರ|ಬಾಕಿ|उधार)/i.test(text) || !isJama;

    // 3. Match Customer Name
    const matchedCustomer = this.matchCustomer(text);

    if (matchedCustomer && amount > 0) {
      if (isJama) {
        store.addJama(matchedCustomer.id, amount);
        SpeechReplies.confirmJama(matchedCustomer.name, amount);
      } else {
        store.addUdhaar(matchedCustomer.id, amount);
        SpeechReplies.confirmUdhaar(matchedCustomer.name, amount);
      }
      SoundManager.playSuccessTone();
      updateVoiceUIState(false, `✓ ${matchedCustomer.name}: ₹${amount} ${isJama ? 'Jama' : 'Udhaar'}`);
      renderAll();
      highlightCustomerCard(matchedCustomer.id);
    } else if (matchedCustomer && (!amount || amount === 0)) {
      // If owner only says the customer's name, e.g. "Sunita" -> Open 1-tap sheet immediately!
      openActionSheet(matchedCustomer.id);
      SoundManager.playSuccessTone();
      updateVoiceUIState(false, `Opening ${matchedCustomer.name}`);
    } else {
      SoundManager.playErrorTone();
      updateVoiceUIState(false, `ಗುರುತಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ: "${rawTranscript}"`);
      setTimeout(() => resetVoiceUI(), 3000);
    }
  }

  parseAmount(text) {
    // Check for direct numbers (e.g. 250, 100, 500)
    const numMatch = text.match(/\b\d+\b/);
    if (numMatch) return parseInt(numMatch[0], 10);

    // Kannada number words
    if (text.includes('ಸಾವಿರ') || text.includes('savira')) return 1000;
    if (text.includes('ಐನೂರು') || text.includes('ainuru')) return 500;
    if (text.includes('ಇನ್ನೂರು') || text.includes('innuru')) return 200;
    if (text.includes('ನೂರು') || text.includes('nuru')) return 100;
    if (text.includes('ಐವತ್ತು') || text.includes('aivattu')) return 50;

    // Hindi/Marathi number words
    if (text.includes('हजार') || text.includes('hazar') || text.includes('hazaar')) return 1000;
    if (text.includes('पांच सौ') || text.includes('paanch sau') || text.includes('panche')) return 500;
    if (text.includes('ढाई सौ') || text.includes('dhai sau')) return 250;
    if (text.includes('दो सौ') || text.includes('do sau') || text.includes('don she')) return 200;
    if (text.includes('सौ') || text.includes('sau') || text.includes('shambhar')) return 100;
    if (text.includes('पचास') || text.includes('pachas') || text.includes('pannas')) return 50;

    return 0;
  }

  matchCustomer(text) {
    // Compare against store.customers
    for (const cust of store.customers) {
      const firstName = cust.name.split(' ')[0].toLowerCase();
      const fullName = cust.name.toLowerCase();

      if (text.includes(firstName) || text.includes(fullName)) {
        return cust;
      }

      // Kannada transliterations
      if (firstName === 'sunita' && (text.includes('ಸುನಿತಾ') || text.includes('ಸುನೀತಾ'))) return cust;
      if (firstName === 'suresh' && text.includes('ಸುರೇಶ್')) return cust;
      if (firstName === 'anand' && text.includes('ಆನಂದ್')) return cust;
      if (firstName === 'renuka' && text.includes('ರೇಣುಕಾ')) return cust;
      if (firstName === 'basavaraj' && text.includes('ಬಸವರಾಜ್')) return cust;
      if (firstName === 'irfan' && text.includes('ಇರ್ಫಾನ್')) return cust;
      if (firstName === 'deepak' && text.includes('ದೀಪಕ್')) return cust;
      if (firstName === 'laxmi' && text.includes('ಲಕ್ಷ್ಮಿ')) return cust;
    }
    return null;
  }
}

const voiceEngine = new VoiceRecognitionEngine();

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

  const langNames = { 'kn-IN': 'Kannada (ಕನ್ನಡ)', 'hi-IN': 'Hindi (हिंदी)', 'mr-IN': 'Marathi (मराठी)' };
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

// ─── Global Event Listeners ───────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  renderAll();

  // Language switchers
  const langBtns = document.querySelectorAll('.lang-btn');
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
        'mr-IN': 'किराणा खाते'
      };
      document.getElementById('brandSubLang').textContent = subTitles[chosenLang] || 'ಕಿರಾಣಾ ಖಾತಾ';

      const hints = {
        'kn-IN': 'Tap & Say: "Sunita 250 udhaar" or "Suresh 100 jama"',
        'hi-IN': 'बोलिए: "सुनीता 250 उधार" या "सुरेश 100 जमा"',
        'mr-IN': 'बोला: "सुनीता 250 उधार" किंवा "सुरेश 100 जमा"'
      };
      document.getElementById('voiceHint').innerHTML = hints[chosenLang];

      SpeechReplies.speak(
        chosenLang === 'kn-IN' ? 'ಕನ್ನಡ ಸಕ್ರಿಯವಾಗಿದೆ' : chosenLang === 'mr-IN' ? 'मराठी भाषा निवडली' : 'हिंदी भाषा चुनी गई',
        chosenLang
      );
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
