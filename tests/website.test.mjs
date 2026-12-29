import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const NEW_CANONICAL = 'https://madwolfstudios.com/projects/cofretabs';
const ALL_THEMES = ['dark', 'light', 'blush', 'obsidian', 'porcelain', 'lavender', 'midnight'];

const [page, indexStub, oldStub, cofretabsStub, privacy, styles, themeScript] = await Promise.all([
  readFile(new URL('../website/projects/cofretabs/index.html', import.meta.url), 'utf8'),
  readFile(new URL('../website/index.html', import.meta.url), 'utf8'),
  readFile(new URL('../website/cofretabs.html', import.meta.url), 'utf8'),
  readFile(new URL('../website/cofretabs/index.html', import.meta.url), 'utf8'),
  readFile(new URL('../website/privacy.html', import.meta.url), 'utf8'),
  readFile(new URL('../website/styles.css', import.meta.url), 'utf8'),
  readFile(new URL('../website/theme.js', import.meta.url), 'utf8'),
]);

test('the canonical CofreTabs page lives at /projects/cofretabs', () => {
  assert.match(page, new RegExp(`rel="canonical" href="${NEW_CANONICAL}"`));
  assert.match(page, new RegExp(`property="og:url" content="${NEW_CANONICAL}"`));
  assert.ok(page.indexOf('theme.js') < page.indexOf('styles.css'), 'theme bootstrap runs before CSS');
});

test('the page offers all seven selectable themes, mirrored in CSS and JS', () => {
  for (const theme of ALL_THEMES) {
    assert.match(page, new RegExp(`<option value="${theme}">`), `page option ${theme}`);
    if (theme === 'dark') assert.match(styles, /:root\s*\{/);
    else assert.match(styles, new RegExp(`:root\\[data-theme='${theme}'\\]`), `styles block ${theme}`);
    assert.match(themeScript, new RegExp(`'${theme}'`), `theme.js knows ${theme}`);
  }
  assert.match(themeScript, /cofretabs\.theme/);
  assert.match(themeScript, /localStorage\.setItem/);
  assert.match(privacy, new RegExp(`<option value="midnight">`), 'privacy page picker also has seven themes');
});

test('the theme selector sits beside the primary navigation', () => {
  const headerStart = page.indexOf('<header');
  const headerEnd = page.indexOf('</header>');
  const header = page.slice(headerStart, headerEnd);
  assert.ok(header.indexOf('site-theme-picker') < header.indexOf('<nav aria-label="Primary">'));
  assert.match(page, /id="site-theme"/);
});

test('old entry points redirect to the new canonical page', () => {
  for (const [name, html, target] of [
    ['website/index.html', indexStub, 'projects/cofretabs/index.html'],
    ['website/cofretabs.html', oldStub, 'projects/cofretabs/index.html'],
    ['website/cofretabs/index.html', cofretabsStub, '../projects/cofretabs/index.html'],
  ]) {
    assert.match(html, new RegExp(`http-equiv="refresh" content="0; url=${target.replace(/\//g, '\\/')}"`), name);
    assert.match(html, new RegExp(`rel="canonical" href="${NEW_CANONICAL}"`), name);
    assert.match(html, /name="robots" content="noindex"/, name);
    assert.match(html, new RegExp(target.replace(/[./]/g, '\\$&')), `${name} keeps a manual link`);
  }
});

test('the page keeps current and previous release downloads active', () => {
  for (const version of ['v2.0.0', 'v1.4.0', 'v1.3.0', 'v1.2.0', 'v1.1.0', 'v1.0.0']) {
    assert.match(page, new RegExp(`releases\\/tag\\/${version.replace('.', '\\.')}`), version);
  }
  assert.match(page, /CofreTabs-v2\.0\.0\.zip/);
  assert.match(page, /258\/258 passing/);
});

test('the gallery references many local, varied screenshots that exist on disk', () => {
  const sources = [...page.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(sources.length >= 12, `gallery images: ${sources.length}`);
  for (const src of sources) {
    assert.ok(!/^https?:\/\//.test(src), `no remote images: ${src}`);
  }
  const gallery = sources.filter((s) => !s.startsWith('../'));
  assert.ok(gallery.length >= 12, `gallery images: ${gallery.length}`);
  for (const src of gallery) {
    assert.ok(src.startsWith('assets/'), `relative assets only: ${src}`);
  }
  // Varied captures: theme showcase set + productivity set.
  assert.ok(gallery.some((s) => s.includes('library-v1.3.0')), 'dark library shot');
  assert.ok(gallery.some((s) => s.includes('folders-nested-v1.3.0')), 'light folders shot');
  assert.ok(gallery.some((s) => s.includes('smart-builder-v1.3.0')), 'porcelain smart builder shot');
  assert.ok(gallery.some((s) => s.includes('folder-icons-v1.3.0')), 'midnight folder icons shot');
  assert.ok(gallery.some((s) => s.includes('01-save-close-panel')), 'save & close shot');
  assert.ok(gallery.some((s) => s.includes('17-spanish-interface')), 'spanish shot');
});

test('every referenced website asset exists', async () => {
  const base = fileURLToPath(new URL('../website/projects/cofretabs/', import.meta.url));
  const sources = [...page.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1]);
  for (const src of sources) {
    const info = await stat(base + src);
    assert.ok(info.isFile(), `${src} exists`);
    if (!src.startsWith('../')) assert.ok(info.size > 1000, `${src} is a real screenshot`);
  }
  const shared = ['../../assets/favicon.svg', '../../assets/icon128.png', '../../styles.css', '../../theme.js'];
  for (const path of shared) {
    const info = await stat(base + path);
    assert.ok(info.isFile(), `${path} exists`);
  }
});

test('the page documents the dev log from v1.0.0 to v2.0.0', () => {
  for (const version of ['v2.0.0', 'v1.4.0', 'v1.3.0', 'v1.2.0', 'v1.1.0', 'v1.0.0']) {
    assert.match(page, new RegExp(`timeline-version">${version.replace('.', '\\.')}`), version);
  }
  assert.match(page, /id="devlog"/);
  assert.match(page, /id="new"/, "what's new section");
  assert.match(page, /id="faq"/);
});

test('website files contain no remote scripts, fonts or analytics', () => {
  for (const html of [page, indexStub, oldStub, cofretabsStub, privacy]) {
    assert.doesNotMatch(html, /<script[^>]+src="(https?:)?\/\//i);
    assert.doesNotMatch(html, /googleapis|googletagmanager|google-analytics|facebook|hotjar/i);
  }
  assert.doesNotMatch(styles, /@import\s+url\(\s*['"]?https?:/i);
  assert.doesNotMatch(themeScript, /fetch\(|XMLHttpRequest|navigator\.sendBeacon/);
});
