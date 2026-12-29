import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [libraryHtml, privacyHtml, libraryCss, panelCss, themesCss, panelSource, workerSource, manifestText] =
  await Promise.all([
    readFile(new URL('../src/library/library.html', import.meta.url), 'utf8'),
    readFile(new URL('../src/library/privacy.html', import.meta.url), 'utf8'),
    readFile(new URL('../src/styles/library.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/styles/panel.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/styles/themes.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/content/panel.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/background/service-worker.js', import.meta.url), 'utf8'),
    readFile(new URL('../manifest.json', import.meta.url), 'utf8'),
  ]);

function themeTokens(theme) {
  const selector = `:root[data-theme='${theme}'],`;
  const start = themesCss.indexOf(selector);
  assert.notEqual(start, -1, `missing ${theme} token block`);
  const end = themesCss.indexOf('\n}', start);
  assert.notEqual(end, -1, `unclosed ${theme} token block`);
  const block = themesCss.slice(start, end);
  return (name) => {
    const match = block.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`));
    assert.ok(match, `missing hex token --${name} for ${theme}`);
    return match[1];
  };
}

function luminance(hex) {
  const channels = [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(a, b) {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

test('all themes are selectable in the library and loaded before first paint', () => {
  for (const theme of ['dark', 'light', 'blush', 'obsidian', 'porcelain', 'lavender', 'midnight']) {
    assert.match(libraryHtml, new RegExp(`<option value="${theme}">`));
    assert.match(libraryCss, new RegExp(`\\.theme-preview\\[data-theme='${theme}'\\]`));
  }
  for (const html of [libraryHtml, privacyHtml]) {
    assert.ok(html.indexOf('theme-bootstrap.js') < html.indexOf('library.css'));
    assert.ok(html.indexOf('library.css') < html.indexOf('themes.css'));
  }
  for (const theme of ['blush', 'obsidian', 'porcelain', 'lavender', 'midnight']) {
    assert.match(themesCss, new RegExp(`\\.ct-panel\\[data-theme='${theme}'\\]`));
  }
});

test('new theme palettes meet WCAG AA contrast for text and primary buttons', () => {
  for (const theme of ['blush', 'obsidian', 'porcelain', 'lavender', 'midnight']) {
    const token = themeTokens(theme);
    for (const [foreground, background] of [
      ['text', 'bg'],
      ['text-dim', 'bg-2'],
      ['muted', 'bg'],
      ['green', 'bg'],
      ['error', 'bg'],
      ['btn-primary-text', 'btn-primary-bg'],
    ]) {
      const ratio = contrast(token(foreground), token(background));
      assert.ok(ratio >= 4.5, `${theme} --${foreground} on --${background} is ${ratio.toFixed(2)}:1`);
    }
    assert.ok(contrast(token('green'), token('bg')) >= 3, `${theme} focus indicator contrast`);
  }
});

test('new themes remove terminal scanlines and neon accent leakage', () => {
  assert.doesNotMatch(themesCss, /57,\s*255,\s*114|#39ff72/i);
  for (const theme of ['blush', 'obsidian', 'porcelain', 'lavender', 'midnight']) {
    const start = themesCss.indexOf(`:root[data-theme='${theme}'],`);
    const end = themesCss.indexOf('\n}', start);
    const block = themesCss.slice(start, end);
    assert.match(block, /--scanline:\s*transparent/);
    assert.match(block, /--ct-scanline:\s*transparent/);
  }
});

test('theme changes use local extension messaging without new permissions', () => {
  const manifest = JSON.parse(manifestText);
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'scripting']);
  assert.ok(manifest.web_accessible_resources[0].resources.includes('src/styles/themes.css'));
  assert.match(panelSource, /THEME_CHANGED:\s*'cofre:theme-changed'/);
  assert.match(workerSource, /case MSG\.THEME_CHANGED:/);
  assert.match(workerSource, /chrome\.tabs\.sendMessage\(tab\.id, message\)/);
  assert.match(workerSource, /type: MSG\.THEME_CHANGED,\s*theme,/);
  assert.match(workerSource, /setMeta\(DENSITY_META_KEY/);
  assert.match(workerSource, /setMeta\(ACCENTS_META_KEY/);
});

test('both interfaces retain reduced-motion and keyboard focus rules', () => {
  for (const css of [libraryCss, panelCss]) {
    assert.match(css, /prefers-reduced-motion:\s*reduce/);
    assert.match(css, /:focus-visible/);
  }
  assert.match(themesCss, /pointer-events:\s*none/);
});
