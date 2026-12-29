import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

import {
  errorMessage,
  formatDateFor,
  formatNumberFor,
  getDictionary,
  resolveLanguage,
  translate,
  translatePlural,
} from '../src/lib/i18n.js';

const EN = getDictionary('en');
const ES = getDictionary('es');
const libraryJs = await readFile(new URL('../src/library/library.js', import.meta.url), 'utf8');
const panelJs = await readFile(new URL('../src/content/panel.js', import.meta.url), 'utf8');
const libraryHtml = await readFile(new URL('../src/library/library.html', import.meta.url), 'utf8');
const vaultSrc = await readFile(new URL('../src/storage/vault.js', import.meta.url), 'utf8');
const swSrc = await readFile(new URL('../src/background/service-worker.js', import.meta.url), 'utf8');
const backupSrc = await readFile(new URL('../src/lib/backup.js', import.meta.url), 'utf8');

test('English and Spanish dictionaries have exact key parity', () => {
  const enKeys = Object.keys(EN).sort();
  const esKeys = Object.keys(ES).sort();
  const missingInEs = enKeys.filter((key) => !(key in ES));
  const missingInEn = esKeys.filter((key) => !(key in EN));
  assert.deepEqual(missingInEs, [], 'every English key has a Spanish translation');
  assert.deepEqual(missingInEn, [], 'no orphan Spanish entries');
  assert.ok(enKeys.length > 300, `dictionary is substantial (${enKeys.length} keys)`);
});

test('every literal translation key used in code exists in the dictionary', () => {
  const keys = new Set();
  const decode = (lit) =>
    lit
      .replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\n/g, ' ')
      .replace(/\\(.)/g, '$1');
  for (const src of [libraryJs, panelJs]) {
    for (const m of src.matchAll(/(?<![\w.])(?:t|tr)\('((?:[^'\\]|\\.)*)'\s*[,)]/g)) {
      keys.add(decode(m[1]));
    }
  }
  // Decorative wraps (symbols, glyphs) fall back to identity by design.
  const meaningful = [...keys].filter((key) => /[A-Za-z]/.test(key));
  const brands = new Set(['CofreTabs', 'COFRETABS', 'MadalinWolf']);
  const missing = meaningful.filter((key) => !(key in EN) && !brands.has(key));
  assert.deepEqual(missing, [], `untranslated code keys: ${missing.join(', ')}`);
  assert.ok(meaningful.length > 150, `code references many keys (${meaningful.length})`);
});

test('every VaultError/BackupError code has a translated message', () => {
  const codes = new Set();
  for (const src of [vaultSrc, swSrc, backupSrc, libraryJs]) {
    for (const m of src.matchAll(/(?:VaultError|BackupError)\('([A-Z_]+)'/g)) codes.add(m[1]);
  }
  const missing = [...codes].filter((code) => !(code in EN));
  assert.deepEqual(missing, [], `untranslated error codes: ${missing.join(', ')}`);
  assert.ok(codes.size > 30);
});

test('static markup strings are covered by the dictionary', () => {
  const dom = new JSDOM(libraryHtml);
  const doc = dom.window.document;

  // Explicitly annotated elements must reference real stable keys.
  const annotated = [...doc.querySelectorAll('[data-i18n]')].map((el) => el.getAttribute('data-i18n'));
  const badAnnotated = annotated.filter((key) => !(key in EN));
  assert.deepEqual(badAnnotated, [], `data-i18n keys missing from en: ${badAnnotated.join(', ')}`);
  assert.ok(annotated.length >= 10, `annotated elements: ${annotated.length}`);

  const skipTags = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'OPTION']);
  const walker = doc.createTreeWalker(doc.body, 4);
  const uncovered = [];
  let checked = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const parent = node.parentElement;
    if (!parent || skipTags.has(parent.tagName)) continue;
    if (parent.closest('[data-i18n]')) continue;
    const text = node.textContent.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    // Skip live counters, version labels, brands, symbols and theme names.
    if (!/[A-Za-z]/.test(text) && !/[ÁÉÍÓÚÑáéíóúñü]/.test(text)) continue;
    if (/^\d/.test(text)) continue;
    if (/^v?\d+\.\d+\.\d+$/.test(text)) continue;
    if (
      ['CofreTabs', 'COFRETABS', 'MadalinWolf', 'GITHUB', 'MADALINWOLF', 'Development',
        'Dark', 'Light', 'Blush', 'Lavender', 'Midnight', 'Obsidian', 'Porcelain',
        'Lavender Dream'].includes(text)
    ) {
      continue;
    }
    checked += 1;
    if (!(text in EN)) uncovered.push(text);
  }
  assert.deepEqual(uncovered, [], `static strings without entries: ${uncovered.join(' | ')}`);
  assert.ok(checked > 80, `checked ${checked} static strings`);
});

test('translate falls back safely and never produces markup', () => {
  assert.equal(resolveLanguage('es', 'en-US'), 'es');
  assert.equal(resolveLanguage('auto', 'es-MX'), 'es');
  assert.equal(resolveLanguage('auto', 'fr-FR'), 'en');
  assert.equal(resolveLanguage('xx', 'en'), 'en');

  assert.equal(translate('es', 'lang_auto'), ES.lang_auto);
  assert.equal(translate('xx', 'lang_auto'), EN.lang_auto, 'unknown language falls back to English');
  assert.equal(translate('es', 'no_such_key_anywhere'), 'no_such_key_anywhere');
  assert.equal(translate('es', 'toast_opened', { n: 5 }), ES.toast_opened.replace('{n}', '5'));

  const hostile = Object.entries(EN).find(([, value]) => String(value).includes('<script'));
  assert.equal(hostile, undefined, 'no dictionary value contains script tags');

  assert.match(translatePlural('en', 'x', 1), /x/);
  assert.equal(formatNumberFor('es', 1234).includes('1'), true);
  assert.ok(formatDateFor('en', Date.now()).length > 4);
  assert.equal(formatDateFor('en', 'not-a-number'), '');
});

test('errorMessage maps codes and falls back to the developer message', () => {
  assert.equal(errorMessage('es', 'FOLDER_NOT_FOUND'), ES.FOLDER_NOT_FOUND);
  assert.equal(errorMessage('es', 'WEIRD_CODE', 'boom'), 'boom');
  assert.equal(errorMessage('es', null, ''), '');
});

test('dictionary values for user-facing keys are non-empty in both languages', () => {
  const critical = [
    'save_this_tab', 'save_close', 'close_tab', 'multi_title', 'workspace_section',
    'nav_sessions', 'nav_stats', 'palette_title', 'kb_section', 'bm_title',
    'session_restore_title', 'stats_activity', 'language_section', 'cancel', 'save',
  ];
  for (const key of critical) {
    assert.ok(EN[key], `en missing ${key}`);
    assert.ok(ES[key], `es missing ${key}`);
    assert.notEqual(ES[key].trim(), '', `es ${key} is empty`);
  }
});
