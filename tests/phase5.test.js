import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { I18N, SUPPORTED_LANGS } from '../src/i18n.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');

test('Phase 5 i18n includes all new macOS UI keys across hi/kn/mr/ta/en', () => {
  const requiredKeys = [
    'langCodeBadge',
    'toolsMenuBtn',
    'demoBtn',
    'demoPopoverTitle',
    'voiceHintShort',
    'filterAll',
    'filterLate',
    'filterSoon',
    'filterPaid',
    'spotlightTapStop',
    'stopBtn',
    'selectCustomerHint'
  ];

  for (const lang of SUPPORTED_LANGS) {
    assert.ok(I18N[lang], `Missing dictionary for ${lang}`);
    for (const key of requiredKeys) {
      assert.equal(typeof I18N[lang][key], 'string', `Missing key ${key} in ${lang}`);
      assert.ok(I18N[lang][key].trim().length > 0, `Empty key ${key} in ${lang}`);
    }
  }
});

test('Phase 5 HTML & CSS structure meets macOS redesign & fallback invariants', () => {
  const html = fs.readFileSync(path.join(APP_ROOT, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(APP_ROOT, 'style.css'), 'utf8');

  // Collapsed language menu, segmented filters, tools popover, demo popover, Spotlight overlay
  assert.ok(html.includes('id="langMenuBtn"') && html.includes('भाषा'));
  assert.ok(html.includes('id="langDropdownMenu"'));
  assert.ok(html.includes('segmented-control'));
  assert.ok(html.includes('id="btnHeaderTools"') && html.includes('id="toolsPopover"'));
  assert.ok(html.includes('id="btnDemoPopover"') && html.includes('id="demoChipsPopover"'));
  assert.ok(html.includes('id="voiceSpotlightOverlay"'));
  assert.ok(html.includes('spotlight-modal'));
  assert.ok(html.includes('id="detailUpiBox"'));

  // No 480px desktop cap on .app-container, >= 900px 340px sidebar split view, >= 21px / >= 28px typography, >= 56px touch target
  assert.equal(/\.app-container\s*\{[^}]*max-width:\s*480px/.test(css), false, '.app-container must not be locked to 480px');
  assert.ok(css.includes('@media (min-width: 900px)'));
  assert.ok(css.includes('grid-template-columns: 340px minmax(0, 1fr)'));
  assert.ok(css.includes('backdrop-filter: saturate(180%) blur(20px)'));
  assert.ok(css.includes('@supports not ((backdrop-filter: blur(1px))'));
  assert.ok(css.includes('prefers-reduced-motion: reduce'));
});
