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
  let theme = ['dark', 'light', 'blush', 'obsidian', 'porcelain', 'lavender', 'midnight'].includes(normalized) ? normalized : null;
  if (!theme) {
    try {
      theme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    } catch {
      theme = 'dark';
    }
  }

  root.setAttribute('data-theme', theme);
  // Layout preferences are plain strings; apply them before first paint too.
  try {
    root.setAttribute('data-density', localStorage.getItem('cofretabs.density') === 'compact' ? 'compact' : 'comfortable');
    root.setAttribute('data-viewmode', localStorage.getItem('cofretabs.view') === 'grid' ? 'grid' : 'list');
  } catch {
    root.setAttribute('data-density', 'comfortable');
    root.setAttribute('data-viewmode', 'list');
  }
  const colorScheme = document.querySelector('meta[name="color-scheme"]');
  if (colorScheme) {
    colorScheme.content = ['light', 'blush', 'porcelain', 'lavender'].includes(theme) ? 'light' : 'dark';
  }
})();
