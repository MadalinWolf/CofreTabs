/**
 * Folder identity, icons and playful fallbacks shared by the library page.
 *
 * The in-page panel cannot import ES modules (it runs as a classic content
 * script), so panel.js repeats the small helpers below; keep both sides in
 * sync when changing them.
 */

/** Virtual folder id for the built-in Favorites collection. */
export const FAVORITES_FOLDER_ID = '__favorites__';
export const FAVORITES_KEY = 'favorites';
export const FAVORITES_NAME = 'Favorites';

/**
 * Curated folder colors (Task 004). Hex values only; validated through
 * normalizeHex before they reach storage or CSS. `''` means theme default.
 */
export const FOLDER_COLOR_PRESETS = Object.freeze([
  { id: 'red', hex: '#e5484d' },
  { id: 'orange', hex: '#f76b15' },
  { id: 'yellow', hex: '#e2a400' },
  { id: 'green', hex: '#30a46c' },
  { id: 'teal', hex: '#12a594' },
  { id: 'blue', hex: '#3b82f6' },
  { id: 'purple', hex: '#8b5cf6' },
  { id: 'pink', hex: '#ec4899' },
  { id: 'gray', hex: '#8b8b92' },
]);

/** Curated local emoji per category. No libraries, no network — system fonts. */
export const FOLDER_EMOJI_PRESETS = Object.freeze([
  { id: 'work', emoji: '\u{1F4BC}', label: 'Work' },
  { id: 'dev', emoji: '\u{1F4BB}', label: 'Development' },
  { id: 'gaming', emoji: '\u{1F3AE}', label: 'Gaming' },
  { id: 'education', emoji: '\u{1F4DA}', label: 'Education' },
  { id: 'shopping', emoji: '\u{1F6D2}', label: 'Shopping' },
  { id: 'music', emoji: '\u{1F3B5}', label: 'Music' },
  { id: 'movies', emoji: '\u{1F3AC}', label: 'Movies' },
  { id: 'photo', emoji: '\u{1F4F7}', label: 'Photography' },
  { id: 'art', emoji: '\u{1F3A8}', label: 'Art' },
  { id: 'travel', emoji: '\u2708\u{FE0F}', label: 'Travel' },
  { id: 'fitness', emoji: '\u{1F4AA}', label: 'Fitness' },
  { id: 'finance', emoji: '\u{1F4B0}', label: 'Finance' },
  { id: 'books', emoji: '\u{1F4D6}', label: 'Books' },
  { id: 'tools', emoji: '\u{1F6E0}\u{FE0F}', label: 'Tools' },
  { id: 'personal', emoji: '\u2B50', label: 'Personal' },
  { id: 'favorites', emoji: '\u2665', label: 'Favorites' },
  { id: 'research', emoji: '\u{1F52C}', label: 'Research' },
  { id: 'documents', emoji: '\u{1F4C4}', label: 'Documents' },
  { id: 'entertainment', emoji: '\u{1F3AD}', label: 'Entertainment' },
]);

import { normalizeHex } from './appearance.js';

/**
 * Validated graphical icon identifiers (Task 16.1). Only these exact ids are
 * ever rendered — users never supply raw SVG or HTML. Rendered locally with
 * the existing inline-SVG system; no external icon sets or network requests.
 */
export const FOLDER_ICON_IDS = Object.freeze([
  'default', 'work', 'dev', 'gaming', 'education', 'shopping', 'music',
  'movies', 'photo', 'art', 'travel', 'fitness', 'finance', 'books',
  'tools', 'personal', 'research', 'documents', 'entertainment', 'favorites',
]);

/** Validates a stored icon id; returns a known id or null. */
export function normalizeFolderIcon(value) {
  return typeof value === 'string' && FOLDER_ICON_IDS.includes(value) ? value : null;
}

/** Validates a folder color; returns #rrggbb or null (theme default). */
export function normalizeFolderColor(value) {
  return normalizeHex(value);
}

/**
 * Validates a folder emoji/icon label. User input is rendered exclusively as
 * text; markup characters and control codes are stripped and the value is
 * capped to a short grapheme-ish run so it can never grow into HTML or break
 * layout. Returns null when nothing usable remains.
 */
export function normalizeFolderEmoji(value) {
  if (typeof value !== 'string') return null;
  const stripped = value
    .trim()
    .replace(/[<>{}()`]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F]/g, '');
  if (!stripped) return null;
  return [...stripped].slice(0, 8).join('');
}

export function isFavoritesFolder(folder) {
  return Boolean(folder) && (folder.id === FAVORITES_FOLDER_ID || folder.type === 'favorites');
}

export function folderType(folder) {
  if (isFavoritesFolder(folder)) return 'favorites';
  return folder?.type === 'custom' ? 'custom' : 'site';
}

/** Small stable string hash (FNV-1a style). Same input always gives same output. */
export function hashString(value) {
  const text = String(value ?? '');
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * Tasteful, stable ASCII personalities for generic/custom folders. The same
 * folder always renders the same face: the glyph is derived from its id.
 */
export const PLAYFUL_GLYPHS = Object.freeze(['=^.^=', '<-<', ':3', '>_', '~/ ', '=^._.^=', '>w<', '~~>', '^.^', '<3']);

export function folderGlyph(seed) {
  return PLAYFUL_GLYPHS[hashString(seed) % PLAYFUL_GLYPHS.length];
}

/** Renders an SVG icon for a folder node. Returns an SVGElement. */
export function folderIconSvg(kind, size = 16) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', `folder-icon folder-icon-${kind}`);

  const add = (tag, attrs) => {
    const node = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    svg.append(node);
    return node;
  };
  const stroke = {
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.6',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  };

  switch (kind) {
    case 'favorites':
      add('path', {
        d: 'M12 20.4 4.6 13a4.6 4.6 0 0 1 0-6.5 4.7 4.7 0 0 1 6.6 0l.8.8.8-.8a4.7 4.7 0 0 1 6.6 0 4.6 4.6 0 0 1 0 6.5Z',
        fill: 'currentColor',
      });
      break;
    case 'work':
      add('path', { d: 'M87V6a22 0 0 12-2h4a22 0 0 122v1', ...stroke });
      add('path', { d: 'M48.5h16v10a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1418.5z', ...stroke });
      add('path', { d: 'M412.5h16', ...stroke, opacity: '0.6' });
      break;
    case 'dev':
      add('path', { d: 'M45.5A1.51.5 0 0 15.54h13A1.51.5 0 0 1205.5v13A1.51.5 0 0 118.520h-13A1.51.5 0 0 1418.5z', ...stroke });
      add('path', { d: 'm8.510 2.52.5-2.52.5', ...stroke });
      add('path', { d: 'M1215.5h5', ...stroke });
      break;
    case 'gaming':
      add('path', { d: 'M7.59.5h9a4.54.5 0 0 14.54.5v4a4.54.5 0 0 1-4.54.5h-9A4.54.5 0 0 1314v-4A4.54.5 0 0 17.59.5z', ...stroke });
      add('path', { d: 'M88.5v3M6.510.5h3', ...stroke });
      add('path', { d: 'M159.5h.01M17.511.5h.01', ...stroke, 'stroke-width': '2' });
      break;
    case 'education':
      add('path', { d: 'M12420 8.5 3.59.5 124l8.5-4.5z', ...stroke });
      add('path', { d: 'M711.5v4.5c01.7 2.243.5 3.5 3.5s2.3-.8 3.5-3.5v-4.5', ...stroke });
      break;
    case 'shopping':
      add('path', { d: 'M45h2l2.29.5L1718H6.5z', ...stroke });
      add('path', { d: 'M85h9l-16.5-5.5', ...stroke });
      add('path', { d: 'M8.520.5h.01M1620.5h.01', ...stroke, 'stroke-width': '2' });
      break;
    case 'music':
      add('path', { d: 'M917.5V6.5l8-2v11', ...stroke });
      add('circle', { cx: '7', cy: '17.5', r: '2.5', fill: 'currentColor' });
      add('circle', { cx: '15', cy: '15.5', r: '2.5', fill: 'currentColor' });
      break;
    case 'movies':
      add('path', { d: 'M48.5h16v11H4z', ...stroke });
      add('path', { d: 'M48.5 5.5 16 4l-23M105.5 16 4l-23M165.5 16 4l-23', ...stroke });
      break;
    case 'photo':
      add('path', { d: 'M47.5h16v11H4z', ...stroke });
      add('circle', { cx: '12', cy: '13', r: '3.2', ...stroke });
      add('path', { d: 'M87.5l1.5-2h5l1.52', ...stroke });
      break;
    case 'art':
      add('path', { d: 'M164a8.58.5 0 0 1017c-4.70-8.72-15.58.5z', ...stroke });
      add('path', { d: 'M6.517.5c-2.5-1.5-3.5-4-2.5-6', ...stroke });
      break;
    case 'travel':
      add('path', { d: 'M123c1.21.532 1.23 2 0 0l82.5c.9.35.91.950 1.5L16.520l-2.5-1.52.5-6.5-2-2-2.51.5-3-5 1.5-2.5 53L167.5l-6.5-2-2.51.5-1.5-2.5z', ...stroke });
      break;
    case 'fitness':
      add('path', { d: 'M310.5v3M68.5v7M1810.5v3M158.5v7M612h12', ...stroke, 'stroke-width': '2' });
      break;
    case 'finance':
      add('circle', { cx: '12', cy: '12', r: '8.5', ...stroke });
      add('path', { d: 'M127v10M9.59.5h5', ...stroke });
      break;
    case 'books':
      add('path', { d: 'M54.5h5.5A2.52.5 0 0 1137v13A2.52.5 0 0 110.522H5z', ...stroke });
      add('path', { d: 'M137h5.5A2.52.5 0 0 1219.5V20a2.52.5 0 0 1-2.52.5H13z', ...stroke });
      break;
    case 'tools':
      add('path', { d: 'M2012l-46.93h-8L412l46.93h8z', ...stroke });
      add('circle', { cx: '12', cy: '12', r: '3', ...stroke });
      break;
    case 'personal':
      add('circle', { cx: '12', cy: '8', r: '3.2', ...stroke });
      add('path', { d: 'M5.519.5a6.56.5 0 0 1130', ...stroke });
      break;
    case 'research':
      add('circle', { cx: '10.5', cy: '10.5', r: '5.5', ...stroke });
      add('path', { d: 'm15154.54.5', ...stroke, 'stroke-width': '2' });
      break;
    case 'documents':
      add('path', { d: 'M63.5h7.5L188v12.5H6z', ...stroke });
      add('path', { d: 'M13.53.5V8H18', ...stroke });
      add('path', { d: 'M913h6M916h6', ...stroke, opacity: '0.7' });
      break;
    case 'entertainment':
      add('path', { d: 'M123.5l2.76.86.862.76-2.76.86-.862.76-.86-2.76L6.3815.53712l2.76-.86z', ...stroke });
      break;
    default:
      add('path', {
        d: 'M3.5 6.5h5.6l1.7 2h9.7v9.4a1.2 1.2 0 0 1-1.2 1.2H4.7a1.2 1.2 0 0 1-1.2-1.2Z',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '1.6',
        'stroke-linejoin': 'round',
      });
      add('path', {
        d: 'M3.5 10h17',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '1.2',
        opacity: '0.55',
      });
  }
  return svg;
}

/**
 * Builds the icon node for a folder: emoji, validated graphical icon, then
 * the existing glyph/SVG fallbacks. Priority: emoji > icon > glyph/site svg.
 */
export function buildFolderIcon(folder, size = 16) {
  const emoji = normalizeFolderEmoji(folder?.emoji);
  if (emoji) {
    const span = document.createElement('span');
    span.setAttribute('class', 'folder-icon folder-icon-emoji');
    span.setAttribute('aria-hidden', 'true');
    span.textContent = emoji;
    return span;
  }
  const icon = normalizeFolderIcon(folder?.icon);
  if (icon && icon !== 'default') {
    return folderIconSvg(icon, size);
  }
  const kind = folderType(folder);
  if (kind === 'custom') {
    const span = document.createElement('span');
    span.setAttribute('class', 'folder-icon folder-icon-glyph');
    span.setAttribute('aria-hidden', 'true');
    span.textContent = folderGlyph(folder.id || folder.name);
    return span;
  }
  return folderIconSvg(kind, size);
}
