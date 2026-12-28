/**
 * Theme handling for CofreTabs.
 *
 * Dark and light retain the classic terminal look; Blush and Obsidian add
 * softer and monochrome alternatives. The choice is persisted in localStorage
 * for a flash-free library launch and mirrored to the vault meta store so the
 * injected panel can follow it.
 */

export const THEME_STORAGE_KEY = 'cofretabs.theme';
export const THEMES = Object.freeze(['dark', 'light', 'blush', 'obsidian']);

export function normalizeTheme(value) {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return THEMES.includes(text) ? text : null;
}

/** Resolves the effective theme: explicit choice wins over system preference. */
export function resolveTheme(storedValue, prefersLight = false) {
  return normalizeTheme(storedValue) ?? (prefersLight ? 'light' : 'dark');
}

export function readStoredTheme(storage = safeLocalStorage()) {
  try {
    return normalizeTheme(storage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function persistTheme(theme, storage = safeLocalStorage()) {
  const value = normalizeTheme(theme);
  if (!value) return null;
  try {
    storage?.setItem(THEME_STORAGE_KEY, value);
  } catch {
    /* storage may be unavailable; the page still uses the theme for this session */
  }
  return value;
}

export function systemPrefersLight(matchMediaFn = globalThis.matchMedia) {
  try {
    return Boolean(matchMediaFn && matchMediaFn('(prefers-color-scheme: light)').matches);
  } catch {
    return false;
  }
}

/** Applies the theme to a document root by setting `data-theme`. */
export function applyTheme(theme, root = globalThis.document?.documentElement) {
  const value = resolveTheme(theme);
  if (root) {
    root.setAttribute('data-theme', value);
    const document = root.ownerDocument ?? globalThis.document;
    const colorScheme = document?.querySelector?.('meta[name="color-scheme"]');
    if (colorScheme) colorScheme.content = value === 'light' || value === 'blush' ? 'light' : 'dark';
  }
  return value;
}

export function toggleTheme(theme) {
  return resolveTheme(theme) === 'dark' ? 'light' : 'dark';
}

function safeLocalStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
