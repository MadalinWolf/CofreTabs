/*
 * Applies the locally saved CofreTabs website theme before first paint and
 * wires the header theme selector. The website is static and local-first: this
 * file never makes network requests.
 *
 * Seven themes mirror the extension itself (Tasks 001-006 shipped all seven);
 * the selector persists the choice in localStorage.
 */
(() => {
  'use strict';

  const THEMES = ['dark', 'light', 'blush', 'obsidian', 'porcelain', 'lavender', 'midnight'];
  const KEY = 'cofretabs.theme';
  const root = document.documentElement;

  let stored = null;
  try {
    stored = localStorage.getItem(KEY);
  } catch {
    /* Storage can be unavailable; the system/default theme still applies. */
  }

  const normalized = typeof stored === 'string' ? stored.trim().toLowerCase() : '';
  let theme = THEMES.includes(normalized) ? normalized : 'dark';
  root.setAttribute('data-theme', theme);

  const colorSchemes = {
    dark: 'dark',
    light: 'light',
    blush: 'light',
    obsidian: 'dark',
    porcelain: 'light',
    lavender: 'light',
    midnight: 'dark',
  };
  const themeColors = {
    dark: '#080b08',
    light: '#f5f8f2',
    blush: '#fff0f5',
    obsidian: '#101010',
    porcelain: '#fafafa',
    lavender: '#f3efff',
    midnight: '#0c1426',
  };

  const colorScheme = document.querySelector('meta[name="color-scheme"]');
  if (colorScheme) colorScheme.content = colorSchemes[theme] || 'dark';
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) themeColor.content = themeColors[theme] || '#080b08';

  // The script runs in <head> before the header exists: wire the selector
  // once the DOM is ready (the theme itself is already applied above).
  const wireSelector = () => {
    const select = document.getElementById('site-theme');
    if (!select) return;
    select.value = theme;
    select.addEventListener('change', () => {
      const next = THEMES.includes(select.value) ? select.value : 'dark';
      theme = next;
      root.setAttribute('data-theme', next);
      if (colorScheme) colorScheme.content = colorSchemes[next] || 'dark';
      if (themeColor) themeColor.content = themeColors[next] || '#080b08';
      try {
        localStorage.setItem(KEY, next);
      } catch {
        /* Preference persistence is best-effort. */
      }
    });
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireSelector, { once: true });
  } else {
    wireSelector();
  }
})();
