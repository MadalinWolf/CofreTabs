/**
 * Appearance preferences shared by the library page and the service worker:
 * per-theme accent colors, density and view mode.
 *
 * Authoritative source: localStorage (pre-paint, survives restarts). The vault
 * meta store holds a mirror for the injected panel, which cannot read extension
 * localStorage. The library is the only writer of the mirror (local -> meta),
 * so no synchronization loop can occur.
 *
 * All user-controlled color input is validated here before it is stored or
 * assigned to CSS custom properties.
 */

export const ACCENT_STORAGE_KEY = 'cofretabs.accents';
export const DENSITY_STORAGE_KEY = 'cofretabs.density';
export const VIEW_STORAGE_KEY = 'cofretabs.view';

export const ACCENT_PRESETS = Object.freeze([
  { id: 'emerald', name: 'Emerald', hex: '#39ff88' },
  { id: 'ocean', name: 'Ocean Blue', hex: '#64a9ff' },
  { id: 'rose', name: 'Rose Pink', hex: '#ff83b5' },
  { id: 'lavender', name: 'Lavender', hex: '#b69aff' },
  { id: 'amber', name: 'Amber', hex: '#ffaa55' },
  { id: 'crimson', name: 'Crimson', hex: '#ff6262' },
  { id: 'pearl', name: 'Pearl', hex: '#f5f5f5' },
  { id: 'turquoise', name: 'Turquoise', hex: '#43d9cf' },
]);

export const DENSITIES = Object.freeze(['comfortable', 'compact']);
export const VIEW_MODES = Object.freeze(['list', 'grid']);

/** Background color per theme; used for contrast derivation without a DOM. */
export const THEME_BG = Object.freeze({
  dark: '#080b08',
  light: '#f5f8f2',
  blush: '#fff0f5',
  obsidian: '#101010',
  porcelain: '#fafafa',
  lavender: '#f3efff',
  midnight: '#0c1426',
});

/** The only custom properties a custom accent may override. */
export const ACCENT_VAR_KEYS = Object.freeze([
  '--green',
  '--green-2',
  '--btn-primary-bg',
  '--btn-primary-text',
  '--btn-primary-hover-bg',
  '--btn-primary-glow',
  '--logo-accent',
  '--logo-accent-2',
]);

const VAR_VALUE_RE = /^(#[0-9a-f]{6}|rgba\(\s*\d{1,3},\s*\d{1,3},\s*\d{1,3},\s*0?\.\d+\s*\))$/i;

// ------------------------------------------------------------------- colors

/** Accepts #rgb / #rrggbb / rgb / rrggbb (with or without #); returns #rrggbb or null. */
export function normalizeHex(value) {
  if (typeof value !== 'string') return null;
  let text = value.trim().toLowerCase();
  if (text.startsWith('#')) text = text.slice(1);
  if (/^[0-9a-f]{3}$/.test(text)) {
    text = text.split('').map((c) => c + c).join('');
  }
  if (!/^[0-9a-f]{6}$/.test(text)) return null;
  return `#${text}`;
}

export function rgbOf(hex) {
  const value = normalizeHex(hex) ?? '#000000';
  return [1, 3, 5].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16));
}

export function hexOf([r, g, b]) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

export function luminance(hex) {
  const linear = rgbOf(hex).map((n) => {
    const v = n / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

export function contrast(a, b) {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

export function mix(a, b, t) {
  const ra = rgbOf(a);
  const rb = rgbOf(b);
  return hexOf(ra.map((channel, i) => channel + (rb[i] - channel) * t));
}

export function rgbaOf(hex, alpha) {
  const [r, g, b] = rgbOf(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Returns a variant of `accent` that reaches at least 4.5:1 against `bg`.
 * Adjusts toward black or whichever direction gains contrast first.
 */
export function readableOn(accent, bg) {
  const base = normalizeHex(accent);
  const surface = normalizeHex(bg) ?? '#080b08';
  if (!base) return surface;
  if (contrast(base, surface) >= 4.5) return base;
  const towardBlack = contrast(mix(base, '#000000', 1), surface) >= contrast(mix(base, '#ffffff', 1), surface);
  const target = towardBlack ? '#000000' : '#ffffff';
  for (let t = 0.1; t <= 1; t += 0.1) {
    const candidate = mix(base, target, t);
    if (contrast(candidate, surface) >= 4.5) return candidate;
  }
  return towardBlack ? '#000000' : '#ffffff';
}

/** Black or white, whichever contrasts more with the given color (always >= ~4.5:1). */
export function inkOn(accent) {
  const base = normalizeHex(accent) ?? '#808080';
  return contrast(base, '#ffffff') >= contrast(base, '#000000') ? '#ffffff' : '#000000';
}

/**
 * Derives the accent-driven custom properties for a theme so a user color
 * stays readable: text/focus accents reach 4.5:1 against the theme background
 * and button labels reach 4.5:1 against the button fill. Semantic colors
 * (error/warn/success/fav) are intentionally not touched.
 */
export function deriveAccentVars(accent, theme) {
  const raw = normalizeHex(accent);
  if (!raw) return null;
  const bg = THEME_BG[theme] ?? THEME_BG.dark;
  const solid = readableOn(raw, bg);
  const ink = inkOn(solid);
  return {
    '--green': solid,
    '--green-2': mix(solid, bg, 0.18),
    '--btn-primary-bg': solid,
    '--btn-primary-text': ink,
    '--btn-primary-hover-bg': mix(solid, ink, 0.16),
    '--btn-primary-glow': rgbaOf(raw, 0.28),
    '--logo-accent': solid,
    '--logo-accent-2': mix(solid, bg, 0.35),
  };
}

/** Same entry point for the service worker (no DOM available). */
export function appearanceVarsFor(theme, accent) {
  return accent ? deriveAccentVars(accent, theme) : null;
}

/** Safe filter for values coming back over messages before CSS assignment. */
export function sanitizeAccentVars(vars) {
  if (!vars || typeof vars !== 'object') return null;
  const out = {};
  for (const key of ACCENT_VAR_KEYS) {
    const value = vars[key];
    if (typeof value === 'string' && VAR_VALUE_RE.test(value)) out[key] = value;
  }
  return Object.keys(out).length ? out : null;
}

// -------------------------------------------------------------------- prefs

function safeStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function readAccents(storage = safeStorage()) {
  try {
    const raw = storage?.getItem(ACCENT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out = {};
    for (const [theme, hex] of Object.entries(parsed)) {
      const norm = normalizeHex(hex);
      if (norm) out[theme] = norm;
    }
    return out;
  } catch {
    return {};
  }
}

export function writeAccent(theme, hex, storage = safeStorage()) {
  const norm = normalizeHex(hex);
  if (typeof theme !== 'string' || !theme || !norm) return null;
  const map = readAccents(storage);
  map[theme] = norm;
  try {
    storage?.setItem(ACCENT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* unavailable storage: the accent still applies for this session */
  }
  return norm;
}

export function clearAccent(theme, storage = safeStorage()) {
  const map = readAccents(storage);
  if (theme in map) {
    delete map[theme];
    try {
      storage?.setItem(ACCENT_STORAGE_KEY, JSON.stringify(map));
    } catch {
      /* ignore */
    }
  }
  return map;
}

export function accentFor(theme, storage = safeStorage()) {
  return readAccents(storage)[theme] ?? null;
}

export function readDensity(storage = safeStorage()) {
  try {
    const value = storage?.getItem(DENSITY_STORAGE_KEY);
    return DENSITIES.includes(value) ? value : 'comfortable';
  } catch {
    return 'comfortable';
  }
}

export function writeDensity(value, storage = safeStorage()) {
  const next = DENSITIES.includes(value) ? value : 'comfortable';
  try {
    storage?.setItem(DENSITY_STORAGE_KEY, next);
  } catch {
    /* ignore */
  }
  return next;
}

export function readViewMode(storage = safeStorage()) {
  try {
    const value = storage?.getItem(VIEW_STORAGE_KEY);
    return VIEW_MODES.includes(value) ? value : 'list';
  } catch {
    return 'list';
  }
}

export function writeViewMode(value, storage = safeStorage()) {
  const next = VIEW_MODES.includes(value) ? value : 'list';
  try {
    storage?.setItem(VIEW_STORAGE_KEY, next);
  } catch {
    /* ignore */
  }
  return next;
}

export function hasPref(key, storage = safeStorage()) {
  try {
    return storage?.getItem(key) !== null;
  } catch {
    return false;
  }
}

/** Accepts an object or a JSON string (as stored in vault meta). */
export function normalizeAccentMap(value) {
  let parsed = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return {};
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const out = {};
  for (const [theme, hex] of Object.entries(parsed)) {
    const norm = normalizeHex(hex);
    if (norm) out[theme] = norm;
  }
  return out;
}

export function sameAccentMap(a, b) {
  const left = normalizeAccentMap(a);
  const right = normalizeAccentMap(b);
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  return leftKeys.length === rightKeys.length && leftKeys.every((key, i) => key === rightKeys[i] && left[key] === right[key]);
}

/**
 * Pure reconciliation used by the library on startup. Local preferences win;
 * a missing local value is restored from the mirror (upgrade/ wiped-storage
 * case). Returns { restore, push } where push=true means the mirror is stale
 * and must be rewritten. Never pushes stale in-memory state — only fresh reads.
 */
export function planAppearanceSync({ localTheme, localDensity, localAccents, metaTheme, metaDensity, metaAccents }) {
  const restore = {};
  if (!localTheme && metaTheme) restore.theme = metaTheme;
  if (!localDensity && metaDensity && DENSITIES.includes(metaDensity)) restore.density = metaDensity;
  // `null` means "no local preference stored"; `{}` means "explicitly empty"
  // and must win over the mirror so clearing accents stays cleared.
  const localMap = localAccents == null ? null : normalizeAccentMap(localAccents);
  const metaMap = normalizeAccentMap(metaAccents);
  if (localMap === null && Object.keys(metaMap).length) restore.accents = metaMap;

  const theme = restore.theme ?? localTheme ?? null;
  const density = restore.density ?? localDensity ?? 'comfortable';
  const accents = restore.accents ?? localMap ?? {};
  const push =
    (Boolean(theme) && theme !== metaTheme) ||
    density !== (metaDensity ?? 'comfortable') ||
    !sameAccentMap(accents, metaMap);
  return { restore, push, appearance: { theme, density, accents } };
}
