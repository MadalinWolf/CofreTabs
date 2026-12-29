/**
 * Pure organization logic shared by the library, the service worker and the
 * test-suite: folder hierarchy validation, tag normalization, smart-folder
 * rule evaluation and the advanced search parser.
 *
 * No DOM, no storage, no network — everything here operates on plain records
 * so behavior stays identical between interfaces and easy to test.
 */

// -------------------------------------------------------------- hierarchy

/** Maximum folder nesting depth (root folders are depth 1). */
export const MAX_FOLDER_DEPTH = 6;

/** Returns the folder with `id`, or null. */
export function findFolder(folders, id) {
  if (!Array.isArray(folders) || !id) return null;
  return folders.find((folder) => folder.id === id) ?? null;
}

/** Direct children of a parent (null/undefined parent = root level). */
export function childrenOf(folders, parentId) {
  const parent = parentId ?? null;
  return (folders || []).filter((folder) => (folder.parentId ?? null) === parent);
}

/** Depth of a folder: root = 1. Guards against cycles in bad data. */
export function folderDepth(folders, id) {
  let depth = 1;
  let current = findFolder(folders, id);
  const seen = new Set();
  while (current && current.parentId && !seen.has(current.id)) {
    seen.add(current.id);
    current = findFolder(folders, current.parentId);
    depth += 1;
    if (depth > MAX_FOLDER_DEPTH + 2) break; // cycle guard for corrupt data
  }
  return depth;
}

/** All descendant ids of a folder (excluding itself). Cycle-safe. */
export function descendantIds(folders, id) {
  const out = new Set();
  const queue = childrenOf(folders, id).map((folder) => folder.id);
  while (queue.length) {
    const next = queue.shift();
    if (out.has(next)) continue;
    out.add(next);
    for (const child of childrenOf(folders, next)) queue.push(child.id);
  }
  return out;
}

export function isDescendant(folders, ancestorId, candidateId) {
  if (!ancestorId || !candidateId || ancestorId === candidateId) return false;
  return descendantIds(folders, ancestorId).has(candidateId);
}

/** root → … → folder chain for breadcrumbs and select labels. */
export function folderPath(folders, id) {
  const path = [];
  let current = findFolder(folders, id);
  const seen = new Set();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    path.unshift(current);
    current = current.parentId ? findFolder(folders, current.parentId) : null;
  }
  return path;
}

export function pathLabel(folders, id, separator = ' / ') {
  return folderPath(folders, id)
    .map((folder) => folder.name)
    .join(separator);
}

/**
 * Validates moving/creating `folderId` under `newParentId`.
 * Returns { ok: true, depth } or { ok: false, code, error }.
 * `newParentId` null/'' means root level.
 */
export function validateParentMove(folders, folderId, newParentId) {
  const parent = newParentId ?? null;
  if (!parent) return { ok: true, depth: folderDepth(folders, folderId) };

  const parentFolder = findFolder(folders, parent);
  if (!parentFolder) {
    return { ok: false, code: 'PARENT_NOT_FOUND', error: 'The destination folder no longer exists.' };
  }
  if (folderId && parent === folderId) {
    return { ok: false, code: 'SELF_PARENT', error: 'A folder cannot be placed inside itself.' };
  }
  if (folderId && isDescendant(folders, folderId, parent)) {
    return { ok: false, code: 'CYCLE', error: 'That would create a loop in the folder hierarchy.' };
  }

  // Depth: parent chain depth + this folder's subtree height.
  const parentDepth = folderDepth(folders, parent);
  const subtreeHeight = folderId ? subtreeHeightOf(folders, folderId) : 1;
  const depth = parentDepth + subtreeHeight;
  if (depth > MAX_FOLDER_DEPTH) {
    return {
      ok: false,
      code: 'MAX_DEPTH',
      error: `Folders can nest at most ${MAX_FOLDER_DEPTH} levels deep.`,
    };
  }
  return { ok: true, depth };
}

function subtreeHeightOf(folders, id) {
  const children = childrenOf(folders, id);
  if (!children.length) return 1;
  let max = 0;
  for (const child of children) {
    max = Math.max(max, subtreeHeightOf(folders, child.id));
  }
  return 1 + max;
}

/** Sibling ordering: explicit sortOrder first (nulls last), then name. */
export function sortFolderSiblings(list) {
  return [...list].sort((a, b) => {
    const ao = typeof a.sortOrder === 'number' ? a.sortOrder : Number.MAX_SAFE_INTEGER;
    const bo = typeof b.sortOrder === 'number' ? b.sortOrder : Number.MAX_SAFE_INTEGER;
    return ao - bo || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

/**
 * In-place hierarchy sanitation for imported records: dangling parents become
 * root, self-parenting and cycles are broken, and over-deep trees are
 * flattened to the nearest valid ancestor. Idempotent and bounded — safe to
 * run on any folder list, including data written by newer versions.
 */
export function sanitizeHierarchy(folders) {
  if (!Array.isArray(folders) || folders.length === 0) return folders;
  const byId = new Map(folders.map((folder) => [folder.id, folder]));

  let changed = true;
  let guard = 0;
  while (changed && guard <= folders.length + 2) {
    changed = false;
    guard += 1;
    for (const folder of folders) {
      if (!folder.parentId) continue;
      if (folder.parentId === folder.id || !byId.has(folder.parentId)) {
        folder.parentId = null;
        changed = true;
        continue;
      }
      // Cycle check: walk ancestors of the proposed parent.
      const seen = new Set([folder.id]);
      let cursor = byId.get(folder.parentId);
      let cycle = false;
      while (cursor && cursor.parentId) {
        if (seen.has(cursor.id)) {
          cycle = true;
          break;
        }
        seen.add(cursor.id);
        cursor = byId.get(cursor.parentId);
      }
      if (cycle) {
        folder.parentId = null;
        changed = true;
        continue;
      }
      if (folderDepth(folders, folder.id) > MAX_FOLDER_DEPTH) {
        folder.parentId = null;
        changed = true;
      }
    }
  }
  return folders;
}

// ------------------------------------------------------------------- tags

export const MAX_TAG_LENGTH = 40;

/**
 * Normalizes user tag input: trimmed, internal whitespace collapsed, markup
 * and control characters removed, length-capped. Preserves the user's casing
 * for display while exposing `nameLower` for duplicate detection.
 */
export function normalizeTagName(raw) {
  if (typeof raw !== 'string') return { ok: false, error: 'Tags must be text.' };
  const cleaned = raw
    .replace(/[<>{}()`]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TAG_LENGTH)
    .trim();
  if (!cleaned) return { ok: false, error: 'Tags cannot be empty.' };
  return { ok: true, name: cleaned, nameLower: cleaned.toLowerCase() };
}

// -------------------------------------------------------- smart folders

export const BUILT_IN_SMART_FOLDERS = Object.freeze([
  { id: 'recent-saved', name: 'Recently Saved', icon: 'clock', description: 'Saved in the last 7 days' },
  { id: 'recent-opened', name: 'Recently Opened', icon: 'open', description: 'Opened through CofreTabs in the last 14 days' },
  { id: 'never-opened', name: 'Never Opened', icon: 'never', description: 'Tracked as never opened through CofreTabs' },
  { id: 'untagged', name: 'Untagged', icon: 'tag', description: 'No tags assigned' },
  { id: 'forgotten', name: 'Forgotten', icon: 'dust', description: 'Not opened for at least 30 days (tracked records)' },
  { id: 'with-notes', name: 'With Notes', icon: 'note', description: 'Has a non-empty note' },
  { id: 'read-later', name: 'Read Later', icon: 'later', description: 'Marked for later reading' },
]);

export const RECENT_SAVED_DAYS = 7;
export const RECENT_OPENED_DAYS = 14;
export const FORGOTTEN_DAYS = 30;

export const READING_STATUSES = Object.freeze(['unread', 'in_progress', 'completed']);

export const READING_STATUS_LABELS = Object.freeze({
  unread: 'Unread',
  in_progress: 'In progress',
  completed: 'Completed',
});

/**
 * Built-in smart folder predicates. `entry` is a public tab record.
 * Legacy records (openedCount undefined) are excluded from Never Opened and
 * Forgotten — unknown history is never presented as known history.
 */
export function matchesBuiltIn(id, entry, now = Date.now()) {
  switch (id) {
    case 'recent-saved':
      return Number(entry.createdAt) >= now - RECENT_SAVED_DAYS * 86400000;
    case 'recent-opened':
      return typeof entry.lastOpenedAt === 'number' && entry.lastOpenedAt >= now - RECENT_OPENED_DAYS * 86400000;
    case 'never-opened':
      return entry.openedCount === 0;
    case 'untagged':
      return !Array.isArray(entry.tags) || entry.tags.length === 0;
    case 'forgotten': {
      if (typeof entry.openedCount !== 'number') return false; // legacy: unknown history
      const anchor = typeof entry.lastOpenedAt === 'number' ? entry.lastOpenedAt : Number(entry.createdAt);
      return anchor <= now - FORGOTTEN_DAYS * 86400000;
    }
    case 'with-notes':
      return Boolean(entry.note && String(entry.note).trim());
    case 'read-later':
      return entry.readLater === true;
    default:
      return false;
  }
}

/** Condition field metadata for the rule builder UI and validation. */
export const SMART_CONDITION_FIELDS = Object.freeze({
  folder: { label: 'Folder', type: 'folder' },
  domain: { label: 'Domain', type: 'text' },
  tag: { label: 'Tag', type: 'tag' },
  favorite: { label: 'Favorite', type: 'boolean' },
  status: { label: 'Reading status', type: 'enum', values: READING_STATUSES },
  readLater: { label: 'Read Later', type: 'boolean' },
  hasNotes: { label: 'Has notes', type: 'boolean' },
  savedDate: { label: 'Saved date', type: 'date' },
  openedDate: { label: 'Last opened', type: 'date' },
  text: { label: 'Text contains', type: 'text' },
});

const OPERATORS_BY_TYPE = Object.freeze({
  boolean: ['is'],
  enum: ['is', 'is_not'],
  text: ['contains', 'not_contains'],
  tag: ['has', 'not_has'],
  folder: ['is', 'is_not'],
  date: ['in_last_days', 'before', 'after'],
});

export function operatorsForField(field) {
  const meta = SMART_CONDITION_FIELDS[field];
  return meta ? [...OPERATORS_BY_TYPE[meta.type]] : [];
}

/**
 * Validates a custom smart-folder definition. Structured and serializable —
 * never evaluates user text as code.
 * def = { name, match: 'all'|'any', conditions: [{ field, operator, value }] }
 */
export function validateSmartDefinition(def) {
  if (!def || typeof def !== 'object') return { ok: false, error: 'The smart folder definition is missing.' };
  const name = typeof def.name === 'string' ? def.name.trim().slice(0, 60) : '';
  if (!name) return { ok: false, error: 'Smart folders need a name.' };
  const match = def.match === 'any' ? 'any' : 'all';
  const conditions = Array.isArray(def.conditions) ? def.conditions : [];
  if (!conditions.length) return { ok: false, error: 'Add at least one condition.' };
  if (conditions.length > 8) return { ok: false, error: 'Use at most8 conditions.' };

  const normalized = [];
  for (const condition of conditions) {
    const field = condition && condition.field;
    const meta = SMART_CONDITION_FIELDS[field];
    if (!meta) return { ok: false, error: `Unknown field: ${String(field).slice(0, 20)}` };
    const operators = OPERATORS_BY_TYPE[meta.type];
    const operator = operators.includes(condition.operator) ? condition.operator : operators[0];
    let value = condition.value;
    if (meta.type === 'boolean') value = value === true || value === 'true';
    else if (meta.type === 'enum') {
      if (!READING_STATUSES.includes(value)) return { ok: false, error: 'Invalid reading status.' };
    } else if (meta.type === 'date') {
      if (operator === 'in_last_days') {
        const days = Number(value);
        if (!Number.isFinite(days) || days < 1 || days > 3650) return { ok: false, error: 'Days must be between1 and3650.' };
        value = Math.round(days);
      } else if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
        return { ok: false, error: 'Dates use the YYYY-MM-DD format.' };
      }
    } else if (meta.type === 'folder') {
      if (typeof value !== 'string' || !value) return { ok: false, error: 'Choose a folder.' };
    } else if (meta.type === 'tag') {
      if (typeof value !== 'string' || !value) return { ok: false, error: 'Choose a tag.' };
    } else {
      const text = String(value ?? '').trim().slice(0, 200);
      if (!text) return { ok: false, error: 'Enter a value.' };
      value = text;
    }
    normalized.push({ field, operator, value });
  }
  return { ok: true, definition: { name, match, conditions: normalized } };
}

function fieldValue(entry, field) {
  switch (field) {
    case 'domain':
      return String(entry.hostname || '');
    case 'tag':
      return Array.isArray(entry.tags) ? entry.tags : [];
    case 'favorite':
      return entry.favorite === true;
    case 'status':
      return READING_STATUSES.includes(entry.readingStatus) ? entry.readingStatus : 'unread';
    case 'readLater':
      return entry.readLater === true;
    case 'hasNotes':
      return Boolean(entry.note && String(entry.note).trim());
    case 'savedDate':
      return Number(entry.createdAt) || 0;
    case 'openedDate':
      return typeof entry.lastOpenedAt === 'number' ? entry.lastOpenedAt : null;
    case 'text':
      return [entry.title, entry.url, entry.hostname, entry.folderName, entry.note].join('\n').toLowerCase();
    case 'folder':
      return entry.folderId || '';
    default:
      return undefined;
  }
}

function evaluateCondition(entry, condition, ctx) {
  const actual = fieldValue(entry, condition.field);
  const { operator, value } = condition;
  switch (operator) {
    case 'is':
      if (condition.field === 'folder') {
        // Folder conditions include descendants (documented behavior).
        if (actual === value) return true;
        return Boolean(ctx.isDescendant && ctx.isDescendant(value, actual));
      }
      if (condition.field === 'boolean' || typeof actual === 'boolean') return actual === (value === true);
      return String(actual).toLowerCase() === String(value).toLowerCase();
    case 'is_not':
      return !evaluateCondition(entry, { ...condition, operator: 'is' }, ctx);
    case 'contains':
      return String(actual).toLowerCase().includes(String(value).toLowerCase());
    case 'not_contains':
      return !String(actual).toLowerCase().includes(String(value).toLowerCase());
    case 'has':
      return Array.isArray(actual) && actual.includes(value);
    case 'not_has':
      return !evaluateCondition(entry, { ...condition, operator: 'has' }, ctx);
    case 'in_last_days':
      return typeof actual === 'number' && actual >= ctx.now - Number(value) * 86400000;
    case 'before':
      return typeof actual === 'number' && actual < Date.parse(`${value}T23:59:59`);
    case 'after':
      return typeof actual === 'number' && actual >= Date.parse(`${value}T00:00:00`);
    default:
      return false;
  }
}

/** Evaluates a validated custom smart-folder definition against one entry. */
export function matchesSmartDefinition(def, entry, ctx = {}) {
  const now = ctx.now ?? Date.now();
  const results = def.conditions.map((condition) => evaluateCondition(entry, condition, { ...ctx, now }));
  return def.match === 'any' ? results.some(Boolean) : results.every(Boolean);
}

// ------------------------------------------------------------ search parse

const FILTER_PREFIXES = new Set([
  'tag', 'domain', 'folder', 'is', 'status', 'has', 'saved', 'opened', 'in',
]);

/**
 * Parses the advanced query syntax into plain text plus structured filters.
 * Malformed/unknown expressions fall back to plain text — nothing is ever
 * evaluated as code or as a regular expression.
 *
 *   documentation tag:python is:favorite status:unread has:notes
 *   domain:"news.ycombinator.com" saved:<=30d opened:>=7d folder:Development
 */
export function parseQuery(raw) {
  const filters = {
    tags: [], // OR within tags
    domain: null,
    folder: null,
    favorite: null, // true/false
    readLater: null,
    status: null,
    hasNotes: null,
    savedWithinDays: null, // number (last N days)
    openedWithinDays: null,
  };
  const textParts = [];

  const input = String(raw ?? '');
  let i = 0;
  while (i < input.length) {
    const char = input[i];
    if (/\s/.test(char)) {
      i += 1;
      continue;
    }
    // quoted value support: prefix:"multi word" or bare "multi word"
    let token = '';
    let quoted = false;
    while (i < input.length) {
      const c = input[i];
      if (c === '"' && !quoted) {
        quoted = true;
        i += 1;
        continue;
      }
      if (c === '"' && quoted) {
        i += 1;
        break;
      }
      if (!quoted && /\s/.test(c)) break;
      token += c;
      i += 1;
    }
    if (!token) continue;

    const colon = token.indexOf(':');
    const prefix = colon > 0 ? token.slice(0, colon).toLowerCase() : '';
    const value = colon > 0 ? token.slice(colon + 1) : '';
    if (colon > 0 && FILTER_PREFIXES.has(prefix) && value) {
      // Malformed values (bad dates, unknown keywords) fall back to plain text
      // so the user still sees them in the results instead of losing them.
      if (applyFilter(filters, prefix, value) === false) textParts.push(token.toLowerCase());
    } else {
      textParts.push(token.toLowerCase());
    }
  }
  return { text: textParts.join(' ').trim(), filters, hasFilters: hasAnyFilter(filters) };
}

function applyFilter(filters, prefix, value) {
  switch (prefix) {
    case 'tag':
      filters.tags.push(value.toLowerCase());
      return true;
    case 'domain':
      filters.domain = value.toLowerCase();
      return true;
    case 'folder':
      filters.folder = value.toLowerCase();
      return true;
    case 'is':
      if (value === 'favorite') {
        filters.favorite = true;
        return true;
      }
      if (value === 'readlater' || value === 'read-later') {
        filters.readLater = true;
        return true;
      }
      if (value === 'unread' || value === 'reading' || value === 'completed') {
        filters.status = value === 'reading' ? 'in_progress' : value;
        return true;
      }
      if (value === 'notes') {
        filters.hasNotes = true;
        return true;
      }
      if (value === 'untagged') {
        filters.tags.push('__untagged__');
        return true;
      }
      return false;
    case 'status': {
      const status = value === 'reading' ? 'in_progress' : value;
      if (!READING_STATUSES.includes(status)) return false;
      filters.status = status;
      return true;
    }
    case 'has':
      if (value === 'notes') {
        filters.hasNotes = true;
        return true;
      }
      return false;
    case 'saved': {
      const days = parseRelativeDays(value);
      if (days === null) return false;
      filters.savedWithinDays = days;
      return true;
    }
    case 'opened': {
      const days = parseRelativeDays(value);
      if (days === null) return false;
      filters.openedWithinDays = days;
      return true;
    }
    default:
      return false;
  }
}

function parseRelativeDays(value) {
  const match = /^(<=|>=|<|>)?(\d+)d?$/.exec(String(value).trim().toLowerCase());
  if (!match) return null;
  const days = Number(match[2]);
  if (!Number.isFinite(days) || days < 0 || days >3650) return null;
  return days;
}

function hasAnyFilter(filters) {
  return Boolean(
    filters.tags.length ||
      filters.domain ||
      filters.folder ||
      filters.favorite !== null ||
      filters.readLater !== null ||
      filters.status ||
      filters.hasNotes !== null ||
      filters.savedWithinDays !== null ||
      filters.openedWithinDays !== null,
  );
}

/**
 * Applies structured visual filters + parsed query filters to an entry.
 * Semantics (documented in docs/ORGANIZATION.md):
 *  - multiple tags combine with OR; every other category combines with AND
 *  - folder filters include descendants (ctx.isDescendant)
 *  - unknown/missing metadata never matches a positive filter
 */
export function matchesEntryFilters(entry, parsed, ctx = {}) {
  if (!parsed) return true;
  const f = parsed.filters;
  const now = ctx.now ?? Date.now();

  if (parsed.text) {
    const haystack = [entry.title, entry.url, entry.hostname, entry.folderName, entry.note]
      .join('\n')
      .toLowerCase();
    for (const part of parsed.text.split(' ')) {
      if (part && !haystack.includes(part)) return false;
    }
  }

  if (f.tags.length) {
    const tags = Array.isArray(entry.tags) ? entry.tags : [];
    const names = ctx.tagNames || {}; // id -> nameLower
    const wantsUntagged = f.tags.includes('__untagged__');
    if (wantsUntagged && tags.length) return false;
    const concrete = f.tags.filter((t) => t !== '__untagged__');
    if (concrete.length) {
      const matched = tags.some((id) => concrete.includes(id) || concrete.includes(String(names[id] || '').toLowerCase()));
      if (!matched) return false;
    }
  }

  if (f.domain) {
    const host = String(entry.hostname || '').toLowerCase();
    if (host !== f.domain && !host.endsWith(`.${f.domain}`)) return false;
  }

  if (f.folder) {
    const byId = ctx.foldersById;
    const target =
      byId instanceof Map ? byId.get(f.folder) : byId ? byId[f.folder] : null;
    if (target) {
      // Folder filter by id: includes descendants (documented behavior).
      if (entry.folderId !== f.folder && !(ctx.isDescendant && ctx.isDescendant(f.folder, entry.folderId))) {
        return false;
      }
    } else {
      // folder:Name syntax — exact folder name match.
      const name = String(entry.folderName || '').toLowerCase();
      if (name !== f.folder) return false;
    }
  }

  if (f.favorite !== null && (entry.favorite === true) !== f.favorite) return false;
  if (f.readLater !== null && (entry.readLater === true) !== f.readLater) return false;
  if (f.hasNotes !== null && (Boolean(entry.note && String(entry.note).trim())) !== f.hasNotes) return false;

  if (f.status) {
    const status = READING_STATUSES.includes(entry.readingStatus) ? entry.readingStatus : 'unread';
    if (status !== f.status) return false;
  }

  if (f.savedWithinDays !== null) {
    if (!(Number(entry.createdAt) >= now - f.savedWithinDays * 86400000)) return false;
  }
  if (f.openedWithinDays !== null) {
    if (!(typeof entry.lastOpenedAt === 'number' && entry.lastOpenedAt >= now - f.openedWithinDays * 86400000)) return false;
  }

  return true;
}

/** Human label for an active filter chip. */
export function filterChipLabel(key, value) {
  switch (key) {
    case 'tags':
      return value.map((tag) => `tag: ${tag}`).join(', ');
    case 'domain':
      return `domain: ${value}`;
    case 'folder':
      return `folder: ${value}`;
    case 'favorite':
      return value ? 'favorites only' : 'excluding favorites';
    case 'readLater':
      return value ? 'read later only' : 'excluding read later';
    case 'status':
      return `status: ${READING_STATUS_LABELS[value] || value}`;
    case 'hasNotes':
      return value ? 'with notes' : 'without notes';
    case 'savedWithinDays':
      return `saved within ${value}d`;
    case 'openedWithinDays':
      return `opened within ${value}d`;
    default:
      return String(key);
  }
}
