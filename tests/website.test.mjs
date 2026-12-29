import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [page, index, privacy, styles, themeScript] = await Promise.all([
  readFile(new URL('../website/cofretabs.html', import.meta.url), 'utf8'),
  readFile(new URL('../website/index.html', import.meta.url), 'utf8'),
  readFile(new URL('../website/privacy.html', import.meta.url), 'utf8'),
  readFile(new URL('../website/styles.css', import.meta.url), 'utf8'),
  readFile(new URL('../website/theme.js', import.meta.url), 'utf8'),
]);

test('the public CofreTabs page has a canonical URL and four app themes', () => {
  assert.match(page, /rel="canonical" href="https:\/\/madwolfstudios\.com\/cofretabs"/);
  for (const theme of ['dark', 'light', 'blush', 'obsidian']) {
    assert.match(page, new RegExp(`<option value="${theme}">`));
    if (theme === 'dark') assert.match(styles, /:root\s*\{/);
    else assert.match(styles, new RegExp(`:root\\[data-theme='${theme}'\\]`));
  }
  assert.ok(page.indexOf('theme.js') < page.indexOf('styles.css'));
  assert.match(themeScript, /cofretabs\.theme/);
  assert.match(themeScript, /localStorage\.setItem/);
});

test('the website theme selector sits beside the primary navigation', () => {
  const headerStart = page.indexOf('<header');
  const headerEnd = page.indexOf('</header>');
  const header = page.slice(headerStart, headerEnd);
  assert.ok(header.indexOf('site-theme-picker') < header.indexOf('<nav aria-label="Primary">'));
  assert.match(index, /id="site-theme"/);
  assert.match(privacy, /id="site-theme"/);
});

test('website pages keep current and previous release downloads active', () => {
  for (const html of [page, index]) {
    assert.match(html, /releases\/tag\/v1\.3\.0/);
    assert.match(html, /releases\/tag\/v1\.2\.0/);
    assert.match(html, /releases\/tag\/v1\.1\.0/);
    assert.match(html, /releases\/tag\/v1\.0\.0/);
  }
  assert.match(page, /CofreTabs-v1\.3\.0\.zip/);
});

test('website files contain no remote scripts, fonts or analytics', () => {
  for (const html of [page, index, privacy]) {
    assert.doesNotMatch(html, /<script[^>]+src="(https?:)?\/\//i);
    assert.doesNotMatch(html, /googleapis|googletagmanager|google-analytics|facebook|hotjar/i);
  }
  assert.doesNotMatch(styles, /@import\s+url\(\s*['"]?https?:/i);
});
