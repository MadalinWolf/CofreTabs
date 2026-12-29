import test from 'node:test';
import assert from 'node:assert/strict';

import { ACCENT_PRESETS, ACCENT_VAR_KEYS, DENSITIES, VIEW_MODES, THEME_BG, accentFor, clearAccent, contrast, deriveAccentVars, hasPref, normalizeAccentMap, normalizeHex, planAppearanceSync, readAccents, readDensity, readViewMode, readableOn, sanitizeAccentVars, writeAccent, writeDensity, writeViewMode, inkOn, appearanceVarsFor } from '../src/lib/appearance.js';
import { FOLDER_COLOR_PRESETS, FOLDER_EMOJI_PRESETS, normalizeFolderColor, normalizeFolderEmoji } from '../src/lib/folders.js';

/** Minimal localStorage stand-in so tests never touch real storage. */
function fakeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    dump: () => Object.fromEntries(map),
  };
}

test('normalizeHex validates and normalizes user color input', () => {
  assert.equal(normalizeHex('#64A9FF'), '#64a9ff');
  assert.equal(normalizeHex('64a9ff'), '#64a9ff');
  assert.equal(normalizeHex('  #abc  '), '#aabbcc');
  assert.equal(normalizeHex('#12'), null);
  assert.equal(normalizeHex('#zzzzzz'), null);
  assert.equal(normalizeHex('javascript:alert(1)'), null);
  assert.equal(normalizeHex(''), null);
  assert.equal(normalizeHex(null), null);
  assert.equal(normalizeHex(123456), null);
});

test('accent presets and folder presets are all valid colors', () => {
  for (const preset of ACCENT_PRESETS) {
    assert.equal(normalizeHex(preset.hex), preset.hex, preset.name);
  }
  for (const preset of FOLDER_COLOR_PRESETS) {
    assert.equal(normalizeFolderColor(preset.hex), preset.hex, preset.id);
  }
  assert.ok(ACCENT_PRESETS.length >= 8);
  assert.ok(FOLDER_COLOR_PRESETS.length >= 9);
  assert.ok(FOLDER_EMOJI_PRESETS.length >= 19);
  for (const entry of FOLDER_EMOJI_PRESETS) {
    assert.ok(entry.emoji.length >= 1, entry.id);
    assert.ok(!/[<>]/.test(entry.emoji), entry.id);
  }
});

test('per-theme accents persist independently and reset per theme', () => {
  const storage = fakeStorage();
  writeAccent('obsidian', '#64A9FF', storage);
  writeAccent('blush', '#b69aff', storage);
  assert.equal(accentFor('obsidian', storage), '#64a9ff');
  assert.equal(accentFor('blush', storage), '#b69aff');
  assert.equal(accentFor('dark', storage), null);

  clearAccent('obsidian', storage);
  assert.equal(accentFor('obsidian', storage), null);
  assert.equal(accentFor('blush', storage), '#b69aff', 'other themes keep their accent');

  assert.equal(writeAccent('dark', 'not-a-color', storage), null);
  assert.equal(accentFor('dark', storage), null);
});

test('stored accents survive corrupt or invalid persisted values', () => {
  assert.deepEqual(readAccents(fakeStorage({ 'cofretabs.accents': '{oops' })), {});
  assert.deepEqual(readAccents(fakeStorage({ 'cofretabs.accents': '[1,2]' })), {});
  assert.deepEqual(
    readAccents(fakeStorage({ 'cofretabs.accents': JSON.stringify({ dark: '#39ff88', blush: 'zzz', light: '#fff' }) })),
    { dark: '#39ff88', light: '#ffffff' },
    'invalid entries are dropped, valid 3-digit entries are expanded',
  );
  assert.deepEqual(normalizeAccentMap('["x"]'), {});
  assert.deepEqual(normalizeAccentMap(undefined), {});
});

test('derived accent vars keep WCAG AA contrast on every theme background', () => {
  const samples = ['#f5f5f5', '#000000', '#ff6262', '#64a9ff', '#39ff88', '#ffaa55', '#43d9cf'];
  for (const theme of Object.keys(THEME_BG)) {
    for (const accent of samples) {
      const vars = deriveAccentVars(accent, theme);
      assert.ok(vars, `${theme} ${accent}`);
      assert.ok(contrast(vars['--green'], THEME_BG[theme]) >= 4.5, `${theme} ${accent} green vs bg`);
      assert.ok(contrast(vars['--btn-primary-text'], vars['--btn-primary-bg']) >= 4.5, `${theme} ${accent} button label`);
      for (const key of Object.keys(vars)) {
        assert.ok(ACCENT_VAR_KEYS.includes(key), `unexpected derived key ${key}`);
        assert.match(vars[key], /^#[0-9a-f]{6}$|rgba\(/, `${key} value shape`);
      }
    }
  }
});

test('sanitizeAccentVars only passes whitelisted keys with safe values', () => {
  assert.equal(sanitizeAccentVars(null), null);
  assert.equal(sanitizeAccentVars({ '--green': 'red; } body { display:none' }), null);
  assert.equal(sanitizeAccentVars({ '--not-an-accent': '#39ff88' }), null);
  const clean = sanitizeAccentVars({ '--green': '#64a9ff', '--btn-primary-bg': 'rgba(1, 2, 3, 0.5)', evil: '#000000' });
  assert.deepEqual(Object.keys(clean).sort(), ['--btn-primary-bg', '--green']);
  assert.equal(sanitizeAccentVars({ '--green': '#64a9ff', '--bogus': '#ffffff' })['--bogus'], undefined);
});

test('readableOn always reaches readable contrast against the theme background', () => {
  for (const theme of Object.keys(THEME_BG)) {
    for (const raw of ['#ffffff', '#000000', '#f5f5f5', '#0c1426']) {
      const readable = readableOn(raw, THEME_BG[theme]);
      assert.ok(contrast(readable, THEME_BG[theme]) >= 4.5, `${raw} on ${theme}`);
    }
  }
});

test('density and layout view preferences validate and fall back safely', () => {
  const storage = fakeStorage();
  assert.equal(readDensity(storage), 'comfortable');
  assert.equal(writeDensity('compact', storage), 'compact');
  assert.equal(readDensity(storage), 'compact');
  assert.equal(writeDensity('tiny', storage), 'comfortable', 'invalid value falls back');
  assert.equal(readViewMode(storage), 'list');
  assert.equal(writeViewMode('grid', storage), 'grid');
  assert.equal(readViewMode(storage), 'grid');
  assert.equal(readViewMode(fakeStorage({ 'cofretabs.view': 'mosaic' })), 'list');
  assert.equal(readDensity(fakeStorage({ 'cofretabs.density': 'micro' })), 'comfortable');
  assert.ok(hasPref('cofretabs.view', storage));
  assert.ok(!hasPref('cofretabs.missing', storage));
  assert.deepEqual([...DENSITIES], ['comfortable', 'compact']);
  assert.deepEqual([...VIEW_MODES], ['list', 'grid']);
});

test('startup reconciliation: local preferences win and stale mirrors are repaired', () => {
  // The reported divergence: the page had chosen obsidian but the mirror said
  // dark. The fresh local value must be pushed — never the stale state.
  const stale = planAppearanceSync({
    localTheme: 'obsidian',
    localDensity: 'compact',
    localAccents: { obsidian: '#64a9ff' },
    metaTheme: 'dark',
    metaDensity: 'comfortable',
    metaAccents: {},
  });
  assert.equal(stale.push, true);
  assert.equal(stale.appearance.theme, 'obsidian');
  assert.equal(stale.appearance.density, 'compact');
  assert.deepEqual(stale.appearance.accents, { obsidian: '#64a9ff' });

  // Nothing stored locally: restore from the mirror instead of pushing defaults.
  const restored = planAppearanceSync({
    localTheme: null,
    localDensity: null,
    localAccents: null,
    metaTheme: 'blush',
    metaDensity: 'compact',
    metaAccents: { blush: '#b69aff' },
  });
  assert.equal(restored.restore.theme, 'blush');
  assert.equal(restored.restore.density, 'compact');
  assert.deepEqual(restored.restore.accents, { blush: '#b69aff' });

  // In agreement: no write, no broadcast.
  const agreed = planAppearanceSync({
    localTheme: 'midnight',
    localDensity: 'comfortable',
    localAccents: {},
    metaTheme: 'midnight',
    metaDensity: 'comfortable',
    metaAccents: {},
  });
  assert.equal(agreed.push, false);

  // Explicitly cleared accents beat a stale non-empty mirror.
  const cleared = planAppearanceSync({
    localTheme: 'dark',
    localDensity: 'comfortable',
    localAccents: {},
    metaTheme: 'dark',
    metaDensity: 'comfortable',
    metaAccents: { dark: '#39ff88' },
  });
  assert.equal(cleared.push, true);
  assert.deepEqual(cleared.appearance.accents, {});
});

// ------------------------------------------------- FIX 002 contrast (ink)

test('inkOn picks the WCAG-maximising foreground for accent fills', () => {
  const cases = [
    ['#ff004c', '#000000'], // bright pink/red → black
    ['#ffffff', '#000000'], // white → black
    ['#000000', '#ffffff'], // black → white
    ['#00ff88', '#000000'], // bright green → black
    ['#ffd700', '#000000'], // gold → black
    ['#1261d8', '#ffffff'], // dark blue → white
    ['#8863c7', '#000000'], // medium violet: measured black (4.65:1) beats white (4.51:1)
    ['#123456', '#ffffff'], // very dark → white
    ['#ffffcc', '#000000'], // very light → black
  ];
  for (const [accent, expected] of cases) {
    assert.equal(inkOn(accent), expected, `${accent} → ${expected}`);
    const chosen = inkOn(accent);
    const ratio = contrast(accent, chosen);
    assert.ok(ratio >= 4.5, `${accent} on ${chosen} must reach AA (got ${ratio.toFixed(2)}:1)`);
    // And it must be the BETTER of the two candidates.
    const other = chosen === '#000000' ? '#ffffff' : '#000000';
    assert.ok(ratio >= contrast(accent, other), `${accent}: chosen beats the alternative`);
  }
});

test('black/white ink always reaches AA on any solid color (mathematical bound)', () => {
  // Sweep hues, saturations and lightnesses: max(contrast vs black,
  // contrast vs white) is minimized at the black/white crossover (~4.58:1),
  // so the pick can never fall below WCAG AA for normal text.
  let min = Infinity;
  for (let r = 0; r <= 255; r += 17) {
    for (let g = 0; g <= 255; g += 17) {
      for (let b = 0; b <= 255; b += 17) {
        const hex = `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
        const best = Math.max(contrast(hex, '#000000'), contrast(hex, '#ffffff'));
        if (best < min) min = best;
      }
    }
  }
  assert.ok(min >= 4.5, `worst-case ink contrast ${min.toFixed(2)}:1 must still be AA`);
});

test('deriveAccentVars emits the ink token for custom accents (library fix)', () => {
  // The reported defect: Obsidian + #FF004C produced pink-on-pink keycaps.
  const vars = deriveAccentVars('#ff004c', 'obsidian');
  assert.ok(vars, 'custom accent derives vars');
  assert.equal(vars['--btn-primary-text'], inkOn(vars['--btn-primary-bg']));
  assert.ok(contrast(vars['--btn-primary-bg'], vars['--btn-primary-text']) >= 4.5, 'fill vs ink is AA');
  // The accent fill itself remains readable against the theme background.
  assert.ok(contrast(vars['--green'], '#101010') >= 4.5, 'accent text on obsidian bg is AA');
  // Default (no custom accent) emits nothing — historical colors apply.
  assert.equal(appearanceVarsFor('obsidian', null), null);
});
