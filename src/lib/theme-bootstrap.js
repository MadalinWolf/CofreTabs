/*
 * Applies the locally saved theme before the first paint. This classic script
 * is intentionally tiny and dependency-free so it can run in the document
 * head under the extension CSP. Keep the theme ids in sync with theme.js.
 */
(() => {
  'use strict';

  const root = document.documentElement;
  let stored = null;
  try {
    stored = localStorage.getItem('cofretabs.theme');
  } catch {
    /* Storage can be unavailable; the resolved system theme still applies. */
  }

  const normalized = typeof stored === 'string' ? stored.trim().toLowerCase() : '';
  let theme = ['dark', 'light', 'blush', 'obsidian'].includes(normalized) ? normalized : null;
  if (!theme) {
    try {
      theme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    } catch {
      theme = 'dark';
    }
  }

  root.setAttribute('data-theme', theme);
  const colorScheme = document.querySelector('meta[name="color-scheme"]');
  if (colorScheme) colorScheme.content = theme === 'light' || theme === 'blush' ? 'light' : 'dark';
})();
