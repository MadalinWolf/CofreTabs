/*
 * Applies the locally saved CofreTabs website theme before first paint and
 * wires the header theme selector. The website is static and local-first: this
 * file never makes network requests.
 */
(() => {
  'use strict';

  const THEMES = ['dark', 'light', 'blush', 'obsidian'];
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

  const colorScheme = document.querySelector('meta[name="color-scheme"]');
  if (colorScheme) colorScheme.content = theme === 'light' || theme === 'blush' ? 'light' : 'dark';
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) {
    const colors = { dark: '#080b08', light: '#f5f8f2', blush: '#fff0f5', obsidian: '#101010' };
    themeColor.content = colors[theme];
  }

  const apply = (next) => {
    if (!THEMES.includes(next)) return;
    theme = next;
    root.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* The selected theme still applies for this page view. */
    }
    if (colorScheme) colorScheme.content = theme === 'light' || theme === 'blush' ? 'light' : 'dark';
    if (themeColor) {
      const colors = { dark: '#080b08', light: '#f5f8f2', blush: '#fff0f5', obsidian: '#101010' };
      themeColor.content = colors[theme];
    }
    const select = document.getElementById('site-theme');
    if (select) select.value = theme;
  };

  const connect = () => {
    const select = document.getElementById('site-theme');
    if (!select) return;
    select.value = theme;
    select.addEventListener('change', () => apply(select.value));
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', connect, { once: true });
  else connect();

  window.CofreTabsWebsiteTheme = { themes: THEMES, apply };
})();
