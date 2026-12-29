/**
 * Pure productivity logic shared by the library, the service worker and the
 * test-suite (Tasks 017-025): session validation, bookmark HTML parsing,
 * keyboard-shortcut validation, fuzzy matching for the command palette and
 * local statistics derivation.
 *
 * No DOM, no storage, no browser APIs — everything operates on plain data.
 */
import { normalizePageUrl } from './url.js';
import { cleanText, MAX_TITLE } from './sanitize.js';
import { descendantIds } from './organize.js';

export const MAX_SESSION_ENTRIES = 500;
export const MAX_SESSION_NAME = 80;
export const MAX_SESSION_DESCRIPTION = 500;
export const MAX_WORKSPACE_NAME = 60;
export const MAX_WORKSPACE_DESCRIPTION = 300;
export const MAX_BOOKMARK_HTML_BYTES = 20 * 1024 * 1024;
export const MAX_BOOKMARKS = 50_000;
export const MAX_BOOKMARK_FOLDERS = 5_000;

// ---------------------------------------------------------------- shortcuts

/**
 * Shortcut actions. `scope: 'internal'` runs inside CofreTabs interfaces and
 * is user-configurable; `scope: 'global'` is declared in the manifest and can
 * only be reassigned through the browser's own shortcuts page.
 */
export const SHORTCUT_ACTIONS = Object.freeze([
  { id: 'palette', scope: 'internal', configurable: true, default: 'ctrl+shift+k', labelKey: 'shortcut_palette' },
  { id: 'search', scope: 'internal', configurable: true, default: 'ctrl+shift+f', labelKey: 'shortcut_search' },
  { id: 'newFolder', scope: 'internal', configurable: true, default: 'ctrl+shift+g', labelKey: 'shortcut_new_folder' },
  { id: 'multiSave', scope: 'internal', configurable: true, default: 'ctrl+shift+m', labelKey: 'shortcut_multi_save' },
  { id: 'saveSession', scope: 'internal', configurable: true, default: 'ctrl+shift+y', labelKey: 'shortcut_save_session' },
  { id: 'undo', scope: 'internal', configurable: true, default: 'ctrl+shift+z', labelKey: 'shortcut_undo' },
  { id: 'switchWorkspace', scope: 'internal', configurable: true, default: 'ctrl+shift+i', labelKey: 'shortcut_switch_workspace' },
  // Secret access + Emergency Lock (Tasks 035/037): these only ever open a
  // prompt or lock the session — never protected content by themselves.
  { id: 'ghost', scope: 'internal', configurable: true, default: 'alt+shift+g', labelKey: 'shortcut_ghost' },
  { id: 'emergencyLock', scope: 'internal', configurable: true, default: 'alt+shift+l', labelKey: 'shortcut_emergency_lock' },
  { id: 'openLibrary', scope: 'global', configurable: false, default: null, labelKey: 'shortcut_open_library' },
]);

/**
 * Keys the browser owns at the page level in Chromium: combinations that
 * never reach page JavaScript are rejected so users cannot assign a dead
 * shortcut. Letters follow Chrome's reserved Ctrl/Ctrl+Shift bindings.
 */
const RESERVED_COMBOS = new Set([
  'ctrl+a', 'ctrl+b', 'ctrl+c', 'ctrl+d', 'ctrl+e', 'ctrl+f', 'ctrl+g', 'ctrl+h',
  'ctrl+i', 'ctrl+j', 'ctrl+k', 'ctrl+l', 'ctrl+m', 'ctrl+n', 'ctrl+o', 'ctrl+p',
  'ctrl+q', 'ctrl+r', 'ctrl+s', 'ctrl+t', 'ctrl+u', 'ctrl+v', 'ctrl+w', 'ctrl+x',
  'ctrl+y', 'ctrl+z',
  'ctrl+shift+b', 'ctrl+shift+n', 'ctrl+shift+o', 'ctrl+shift+p', 'ctrl+shift+t',
  'ctrl+shift+w',
  // Chrome-specific dead keys: history, devtools, view-source family.
  'ctrl+shift+h', 'ctrl+shift+j', 'ctrl+shift+u',
  'alt+d', 'alt+e', 'alt+f', 'alt+g', 'alt+h', 'alt+home', 'alt+left', 'alt+right',
  'alt+shift+f', 'alt+space', 'f1', 'f3', 'f5', 'f6', 'f7',
]);

const COMBO_RE = /^(ctrl|alt|shift)\+((?:ctrl|alt|shift)\+)*([a-z0-9])$/;

/** Parses "ctrl+shift+k" into a canonical, lower-case combo or null. */
export function normalizeShortcut(combo) {
  if (typeof combo !== 'string') return null;
  const parts = combo.toLowerCase().split('+').map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2 || parts.length > 4) return null;
  const mods = new Set();
  let key = null;
  for (const part of parts) {
    if (part === 'ctrl' || part === 'alt' || part === 'shift') {
      if (mods.has(part)) return null;
      mods.add(part);
    } else if (/^[a-z0-9]$/.test(part)) {
      if (key) return null;
      key = part;
    } else {
      return null;
    }
  }
  if (!key || (!mods.has('ctrl') && !mods.has('alt'))) {
    // Page-safe anchor: a real modifier is required (Ctrl or Alt) so plain
    // typing and bare Shift can never fire a shortcut.
    return null;
  }
  const order = ['ctrl', 'alt', 'shift'].filter((m) => mods.has(m));
  return [...order, key].join('+');
}

/** True when the combo is reserved by the browser/OS and would never fire. */
export function isReservedShortcut(combo) {
  const normalized = normalizeShortcut(combo);
  if (!normalized) return true;
  return RESERVED_COMBOS.has(normalized);
}

/** Builds a combo string from a keyboard event, or null when not a shortcut. */
export function shortcutFromEvent(event) {
  if (!event || typeof event.key !== 'string') return null;
  const key = event.key;
  if (key.length !== 1 && !/^[a-z0-9]$/i.test(key)) return null;
  if (!event.ctrlKey && !event.altKey) return null; // plain typing is never a shortcut
  const mods = [];
  if (event.ctrlKey) mods.push('ctrl');
  if (event.altKey) mods.push('alt');
  if (event.shiftKey) mods.push('shift');
  return normalizeShortcut([...mods, key.toLowerCase()].join('+'));
}

/**
 * Validates a full shortcut map against defaults, reserved browser keys and
 * internal conflicts. Returns { shortcuts, conflicts:[{a,b,combo}], invalid:[id] }.
 */
export function validateShortcutMap(raw = {}) {
  const shortcuts = {};
  const invalid = [];
  for (const action of SHORTCUT_ACTIONS) {
    if (action.scope !== 'internal') continue;
    const candidate = raw && typeof raw[action.id] === 'string' ? raw[action.id] : action.default;
    const normalized = candidate === null || candidate === '' ? null : normalizeShortcut(candidate);
    if (candidate && !normalized) {
      invalid.push(action.id);
      shortcuts[action.id] = action.default;
      continue;
    }
    if (normalized && isReservedShortcut(normalized)) {
      invalid.push(action.id);
      shortcuts[action.id] = action.default;
      continue;
    }
    shortcuts[action.id] = normalized;
  }
  const conflicts = [];
  const seen = new Map();
  for (const [id, combo] of Object.entries(shortcuts)) {
    if (!combo) continue;
    if (seen.has(combo)) conflicts.push({ a: seen.get(combo), b: id, combo });
    else seen.set(combo, id);
  }
  return { shortcuts, conflicts, invalid };
}

// ---------------------------------------------------------------- sessions

/**
 * Validates and normalizes session input. Entries keep only what restoration
 * needs: an http(s) URL, a title, order, pinned state, active flag and the
 * original window grouping (windowIndex).
 */
export function normalizeSessionInput(raw = {}) {
  const name = cleanText(String(raw.name ?? ''), MAX_SESSION_NAME).trim();
  if (!name) return { ok: false, error: 'Sessions need a name.' };
  const description = cleanText(String(raw.description ?? ''), MAX_SESSION_DESCRIPTION).trim();
  const workspaceId = typeof raw.workspaceId === 'string' && raw.workspaceId ? raw.workspaceId : null;
  const rawEntries = Array.isArray(raw.entries) ? raw.entries.slice(0, MAX_SESSION_ENTRIES) : [];
  const entries = [];
  let dropped = 0;
  for (const item of rawEntries) {
    const url = normalizePageUrl(item && item.url);
    if (!url) {
      dropped += 1;
      continue;
    }
    entries.push({
      url,
      title: cleanText(String((item && item.title) || ''), MAX_TITLE) || url,
      pinned: Boolean(item && item.pinned),
      active: Boolean(item && item.active),
      windowIndex: Number.isInteger(item && item.windowIndex) && item.windowIndex >= 0 ? item.windowIndex : 0,
    });
  }
  if (!entries.length) return { ok: false, error: 'A session needs at least one valid http(s) tab.' };
  return { ok: true, session: { name, description, workspaceId, entries }, dropped };
}

// --------------------------------------------------------------- bookmarks

/**
 * Parses a browser-exported Netscape bookmark HTML file with DOMParser.
 * Scripts never execute (DOMParser does not run them) and only attributes we
 * explicitly read are used — no imported markup reaches the interface.
 *
 * Returns { ok, roots, counts: { bookmarks, folders }, invalid: [{url,title}] }
 * where roots is a tree of { type:'folder'|'bookmark', name, url?, children? }.
 */
export function parseBookmarksHtml(text) {
  if (typeof text !== 'string' || !text.trim()) {
    return { ok: false, error: 'That file is empty.' };
  }
  if (text.length > MAX_BOOKMARK_HTML_BYTES) {
    return { ok: false, error: 'That bookmark file is too large.' };
  }
  let doc;
  try {
    doc = new DOMParser().parseFromString(text, 'text/html');
  } catch {
    return { ok: false, error: 'That file could not be parsed as HTML.' };
  }
  if (!doc || !doc.body) return { ok: false, error: 'That file could not be read.' };

  const roots = [];
  let bookmarks = 0;
  let folders = 0;
  const invalid = [];

  // A <DT> may hold an <H3> (folder) or an <A> (bookmark). The folder's
  // contents follow as a sibling <DL> (or, in some exports, inside the DT).
  // Every list is processed exactly once — document order puts outer lists
  // first and recursion marks nested lists, so foster-parented markup in
  // unusual exports can never duplicate entries.
  const processed = new Set();
  const processList = (dl, container) => {
    if (processed.has(dl)) return;
    processed.add(dl);
    const children = Array.from(dl.children);
    for (let i = 0; i < children.length; i += 1) {
      const element = children[i];
      if (element.tagName !== 'DT') continue;
      const heading = element.querySelector(':scope > H3');
      const anchor = element.querySelector(':scope > A');
      if (heading) {
        const folder = {
          type: 'folder',
          name: cleanText(String(heading.textContent || ''), 80).trim() || 'Imported folder',
          children: [],
        };
        folders += 1;
        container.push(folder);
        const nested = element.querySelector(':scope > DL');
        const sibling = children[i + 1];
        if (nested && nested.tagName === 'DL') processList(nested, folder.children);
        else if (sibling && sibling.tagName === 'DL') processList(sibling, folder.children);
      } else if (anchor) {
        const href = anchor.getAttribute('href') || '';
        const url = normalizePageUrl(href);
        const title = cleanText(String(anchor.textContent || ''), MAX_TITLE).trim() || href;
        if (url) {
          container.push({ type: 'bookmark', name: title, url });
          bookmarks += 1;
        } else if (href) {
          invalid.push({ url: href.slice(0, 300), title: title.slice(0, 120) });
        }
      }
    }
  };

  const allLists = Array.from(doc.querySelectorAll('dl'));
  for (const dl of allLists) {
    processList(dl, roots); // no-ops for lists already reached by recursion
  }

  if (!roots.length && !bookmarks && !invalid.length) {
    return { ok: false, error: 'No bookmarks were found in that file.' };
  }
  return { ok: true, roots, counts: { bookmarks, folders }, invalid };
}

// ------------------------------------------------------------------ fuzzy

/**
 * Subsequence fuzzy score with word-boundary and prefix bonuses.
 * Returns -1 when the query does not match at all.
 */
export function fuzzyScore(query, text) {
  const q = String(query || '').toLowerCase().trim();
  const t = String(text || '').toLowerCase();
  if (!q) return 0;
  if (!t) return -1;
  if (t.includes(q)) {
    const index = t.indexOf(q);
    return 1000 + (index === 0 ? 200 : t[index - 1] === ' ' ? 100 : 0) + Math.max(0, 60 - index);
  }
  let score = 0;
  let ti = 0;
  let streak = 0;
  for (const ch of q) {
    const found = t.indexOf(ch, ti);
    if (found === -1) return -1;
    streak = found === ti ? streak + 1 : 0;
    score += 10 + streak * 5 + (found === 0 || t[found - 1] === ' ' ? 12 : 0);
    ti = found + 1;
  }
  return score;
}

/** Ranks items by fuzzy score against a getter; keeps matches only. */
export function rankByQuery(query, items, getText, limit = 8) {
  const scored = [];
  for (const item of items) {
    const score = fuzzyScore(query, getText(item));
    if (score >= 0) scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((entry) => entry.item);
}

// --------------------------------------------------------------- workspace

/**
 * Effective tabs for a workspace: explicitly assigned tabs plus every tab
 * inside an assigned folder (including descendant folders). Canonical tab
 * records are referenced, never duplicated.
 */
export function workspaceTabIds(workspace, folders, tabs) {
  if (!workspace) return null; // null = global/All view
  const direct = new Set(Array.isArray(workspace.tabIds) ? workspace.tabIds : []);
  const folderIds = Array.isArray(workspace.folderIds) ? workspace.folderIds : [];
  if (!folderIds.length) return direct;
  const inFolders = new Set();
  for (const folderId of folderIds) {
    inFolders.add(folderId);
    for (const child of descendantIds(folders, folderId)) inFolders.add(child);
  }
  for (const tab of tabs) {
    if (tab.deletedAt) continue;
    if (tab.folderId && inFolders.has(tab.folderId)) direct.add(tab.id);
  }
  return direct;
}

/**
 * Folder scope for a workspace view: assigned folders, their descendants and
 * their ancestors (so nested assignments stay reachable from the root list).
 * Returns null for the global view.
 */
export function workspaceFolderIds(workspace, folders) {
  if (!workspace) return null;
  const ids = new Set();
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  for (const folderId of Array.isArray(workspace.folderIds) ? workspace.folderIds : []) {
    ids.add(folderId);
    for (const child of descendantIds(folders, folderId)) ids.add(child);
    let cursor = byId.get(folderId);
    const guard = new Set();
    while (cursor && cursor.parentId && !guard.has(cursor.id)) {
      guard.add(cursor.id);
      ids.add(cursor.parentId);
      cursor = byId.get(cursor.parentId);
    }
  }
  return ids;
}

// ------------------------------------------------------- open-tab triage

/**
 * Classifies tabs returned by chrome.tabs.query for the multi-save dialog
 * (Task 018): incognito tabs are never listed (privacy boundary), only
 * http(s) pages are savable, and everything else (chrome://, extension
 * pages, new tab, …) is reported as restricted.
 */
export function classifyOpenTabs(tabs = []) {
  const savable = [];
  const restricted = [];
  let incognitoCount = 0;
  for (const tab of tabs) {
    if (!tab || typeof tab.id !== 'number') continue;
    if (tab.incognito) {
      incognitoCount += 1;
      continue;
    }
    const url = typeof tab.url === 'string' ? tab.url : '';
    if (normalizePageUrl(url)) savable.push(tab);
    else restricted.push(tab);
  }
  return { savable, restricted, incognitoCount };
}

/**
 * Windows where closing `closeIds` would remove every tab — the browser may
 * then close the whole window. Returns the affected window ids.
 */
export function windowsThatWouldClose(tabs, closeIds) {
  const close = new Set(closeIds);
  const byWindow = new Map();
  for (const tab of tabs) {
    if (!tab || typeof tab.id !== 'number' || typeof tab.windowId !== 'number') continue;
    if (!byWindow.has(tab.windowId)) byWindow.set(tab.windowId, []);
    byWindow.get(tab.windowId).push(tab.id);
  }
  const affected = [];
  for (const [windowId, ids] of byWindow) {
    if (ids.length > 0 && ids.every((id) => close.has(id))) affected.push(windowId);
  }
  return affected;
}

/**
 * Plans a session restore against the currently open tabs (Task021).
 * mode: 'skip' (default) | 'focus' | 'copy'.
 * Returns { toCreate, toFocus, toSkip } — entry-level, order preserved.
 */
export function planSessionRestore(entries, openUrls, mode = 'skip') {
  const open = new Set(
    (Array.isArray(openUrls) ? openUrls : [])
      .map((url) => normalizePageUrl(url))
      .filter(Boolean),
  );
  const toCreate = [];
  const toFocus = [];
  const toSkip = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    const url = normalizePageUrl(entry && entry.url);
    if (!url) continue; // invalid entries never restore
    const alreadyOpen = open.has(url);
    if (!alreadyOpen) {
      toCreate.push({ ...entry, url });
      continue;
    }
    if (mode === 'focus') toFocus.push({ ...entry, url });
    else if (mode === 'copy') toCreate.push({ ...entry, url });
    else toSkip.push({ ...entry, url });
  }
  return { toCreate, toFocus, toSkip };
}

// ---------------------------------------------------------------- stats

/** Derives the local statistics dashboard from existing records only. */
export function computeStats({ tabs = [], folders = [], tags = [], workspaces = [], sessions = [], activity = {} } = {}) {
  const active = tabs.filter((tab) => !tab.deletedAt);
  const trashed = tabs.length - active.length;
  const withNotes = active.filter((tab) => tab.note && String(tab.note).trim()).length;
  const untagged = active.filter((tab) => !Array.isArray(tab.tags) || tab.tags.length === 0).length;
  const favorites = active.filter((tab) => tab.favorite === true).length;
  const readLater = active.filter((tab) => tab.readLater === true).length;

  const status = { unread: 0, in_progress: 0, completed: 0 };
  for (const tab of active) {
    const key = ['unread', 'in_progress', 'completed'].includes(tab.readingStatus) ? tab.readingStatus : 'unread';
    status[key] += 1;
  }

  const domainCounts = new Map();
  for (const tab of active) {
    const host = String(tab.hostname || '').replace(/^www\./, '');
    if (!host) continue;
    domainCounts.set(host, (domainCounts.get(host) ?? 0) + 1);
  }
  const topDomains = [...domainCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([domain, count]) => ({ domain, count }));

  const folderCounts = folders
    .filter((folder) => folder.type !== 'favorites')
    .map((folder) => ({
      id: folder.id,
      name: folder.name,
      count: active.filter((tab) => tab.folderId === folder.id).length,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 6);

  const nestedFolders = folders.filter((folder) => folder.parentId).length;
  const week = Date.now() - 7 * 86400000;
  const recentSaved = active.filter((tab) => Number(tab.createdAt) >= week).length;

  // Open-history activity: unknown (legacy null) is counted separately from 0.
  const tracked = active.filter((tab) => typeof tab.openedCount === 'number');
  const neverOpened = tracked.filter((tab) => tab.openedCount === 0).length;
  const unknownHistory = active.length - tracked.length;
  const mostOpened = [...tracked]
    .sort((a, b) => (b.openedCount ?? 0) - (a.openedCount ?? 0) || (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
    .slice(0, 5)
    .map((tab) => ({ id: tab.id, title: tab.title, openedCount: tab.openedCount }));
  const openedViaCofretabs = tracked.reduce((sum, tab) => sum + (tab.openedCount ?? 0), 0);

  return {
    totals: {
      tabs: active.length,
      trashed,
      folders: folders.filter((folder) => folder.type !== 'favorites').length,
      nestedFolders,
      tags: tags.length,
      favorites,
      readLater,
      untagged,
      withNotes,
      workspaces: workspaces.length,
      sessions: sessions.length,
      recentSaved,
    },
    status,
    topDomains,
    largestFolders: folderCounts,
    readingProgress: active.length
      ? Math.round(((status.in_progress + status.completed) / active.length) * 100)
      : 0,
    activity: {
      openedViaCofretabs,
      neverOpened,
      unknownHistory,
      mostOpened,
      sessionsSaved: Number(activity.sessionsSaved) || 0,
      sessionsRestored: Number(activity.sessionsRestored) || 0,
      tabsSavedBulk: Number(activity.tabsSavedBulk) || 0,
      bookmarksImported: Number(activity.bookmarksImported) || 0,
    },
  };
}
