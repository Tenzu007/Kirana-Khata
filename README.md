# Kirana Khata 🛒
> Voice-First Credit (Udhaar) Ledger for Small Indian Kirana Shopkeepers. Never type.

Built for kirana owners like **Ramesh in Belagavi**, navigating shop noise, busy hands, and a mix of Kannada, Hindi, and Marathi.

---

## ⚡ Key Features

- **Voice-First Interaction**: Web Speech API supporting `kn-IN` (Kannada), `mr-IN` (Marathi), and automatic fallback to `hi-IN` (Hindi).
  - Example commands:
    - *"Sunita 250 udhaar"* / *"ಸುನಿತಾ 250 ಉದ್ಧಾರ"*
    - *"Suresh 100 jama"* / *"ಸುರೇಶ್ 100 ಜಮಾ"*
    - Customer name lookup: *"Sunita"*
- **Zero-Typing UI**: 1-tap quick amount chips (`+₹50`, `+₹100`, `+₹200`, `+₹500`, `+₹1K`) for noisy shop moments.
- **5-Second Safety Undo**: Quick audio-backed undo toast in case of mishearing.
- **Auditory Feedback & Earcons**: Built-in Web Audio API synth tones for start listening, success chimes, and speech synthesis voice replies.
- **Secondary User (Customer Reminders)**:
  - **Bolo Reminder**: Speaks polite voice reminders aloud in customer's mother tongue.
  - **WhatsApp Reminder**: 1-tap pre-composed WhatsApp message in Kannada, Hindi, or Marathi.
  - **Owner Greeting (MediaRecorder)**: Ramesh can record and play back his personal store greeting.
- **Offline-First PWA**: Runs on low-end Android Chrome using `localStorage` and Service Worker.

---

## 🎨 Design Principles

- **One Screen**: No dashboards, menus, or settings pages. Act in under 10 seconds.
- **Palette**: Warm off-white (`#FAF7F0`), deep green primary (`#2F4A3A`), soft red overdue (`#C0533F`), amber due-soon (`#D9A441`), green paid (`#2F4A3A`).
- **Status Pairing**: Always pairs icon and word (🔴 Late • 14d, 🟡 Soon • 2d, 🟢 Paid • Clear).
- **Typography**: Clean sans-serif at 18px minimum, amounts at 28px bold, serif only for "Kirana Khata".
- **Touch Targets**: 56px minimum.

---

## 🚀 Quickstart

Run any local static server:

```bash
# Using Python
python3 -m http.server 3300

# Or using Node / npx
npx serve . -p 3300
```

Open [http://localhost:3300](http://localhost:3300) in Chrome on Android or desktop.

## 🧪 How to Run Tests

Run all automated tests with a single command (Node.js ≥ 18, zero npm dependencies):

```bash
node --test "Kirana Khata/tests"
```
