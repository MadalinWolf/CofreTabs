/**
 * Backup format, validation and export construction.
 *
 * Imported files are untrusted. Validation is strict: the whole import fails
 * with a readable error rather than silently accepting half a broken backup.
 * Nothing here performs I/O - the storage layer decides how to persist data.
 *
 * Schema history:
 *  - v1: original flat format (tabs + folders with color/emoji).
 *  - v2 (Organization Update): adds folder hierarchy/order/pins/icon, tags,
 *    tag associations, reading metadata, smart-folder definitions and an
 *    optional appearance snapshot. v1 files import unchanged (missing fields
 *    normalize to safe defaults); v2 files are rejected by older builds with
 *    a clear "newer version" error instead of silently dropping data.
 *  - v3 (Productivity Update): adds workspaces (+ memberships), browsing
 *    sessions, language preference, internal shortcuts and local activity
 *    counters. v1/v2 files still import unchanged; older builds reject v3.
 */
import { classifyUrl, normalizeHostname } from './domain.js';
import { cleanFolderName, cleanNote, cleanText, normalizeFavicon, MAX_TITLE } from './sanitize.js';
import { normalizePageUrl } from './url.js';
import { normalizeFolderColor, normalizeFolderEmoji, normalizeFolderIcon } from './folders.js';
import { normalizeTagName, sanitizeHierarchy, validateSmartDefinition, READING_STATUSES } from './organize.js';
import { normalizeAccentMap, DENSITIES } from './appearance.js';
import { normalizeTheme } from './theme.js';
import { validateVaultConfig } from './vault-crypto.js';
import {
  MAX_SESSION_ENTRIES,
  normalizeSessionInput,
  validateShortcutMap,
} from './productivity.js';

export const BACKUP_FORMAT = 'cofretabs-backup';export const BACKUP_SCHEMA_VERSION = 4;
export const MAX_IMPORT_TABS = 100_000;
export const MAX_IMPORT_FOLDERS = 10_000;
export const MAX_IMPORT_TAGS = 5_000;
export const MAX_IMPORT_SMART_FOLDERS = 500;
export const MAX_IMPORT_WORKSPACES = 500;
export const MAX_IMPORT_SESSIONS = 5_000;
export const MAX_BACKUP_TEXT_LENGTH = 80 * 1024 * 1024;

export class BackupError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = 'BackupError';
    this.code = code;
    this.details = details;
  }
}

function safeTimestamp(value, fallback) {
  return Number.isFinite(value) && value > 0 && value < 8.64e15 ? Math.floor(value) : fallback;
}

function optionalTimestamp(value) {
  return Number.isFinite(value) && value > 0 && value < 8.64e15 ? Math.floor(value) : null;
}

/**
 * Build a portable backup object from database records.
 * Includes trashed entries so a restore is a complete restore.
 */
/** Validates the vault config carried by a complete backup (throws). */
function sanitizePrivateConfig(config) {
  try {
    validateVaultConfig(config);
  } catch (error) {
    throw new BackupError('INVALID_BACKUP', `Private Vault configuration is not valid: ${error.message}`);
  }
  return config;
}

/** Structural check for an encrypted row inside a backup. */
function sanitizeProtectedRow(row, kind) {
  const bad = (msg) => {
    throw new BackupError('INVALID_BACKUP', msg);
  };
  if (kind !== 'tab' && kind !== 'folder') bad('The backup contains an invalid protected record.');
  if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id) {
    bad('The backup contains an invalid protected record.');
  }
  if (row.privacy !== 'locked' && row.privacy !== 'ghost') {
    bad('The backup contains a protected record without a privacy level.');
  }
  const enc = row.encrypted;
  if (!enc || enc.v !== 1 || enc.alg !== 'A256GCM' || typeof enc.iv !== 'string' || typeof enc.ct !== 'string') {
    bad('The backup contains a malformed encrypted record.');
  }
  if (kind === 'tab' && typeof row.url !== 'string') bad('The backup contains an invalid protected page.');
  if (kind === 'folder' && typeof row.name !== 'string') bad('The backup contains an invalid protected folder.');
  return { ...row };
}

export function buildBackup({
  folders,
  tabs,
  tags = [],
  smartFolders = [],
  workspaces = [],
  sessions = [],
  privateVault = null,
  language = 'auto',
  shortcuts = {},
  activity = {},
  appearance = null,
  appVersion = '1.0.0',
  exportedAt = new Date().toISOString(),
}) {
  const folderList = Array.isArray(folders) ? folders : [];
  const tabList = Array.isArray(tabs) ? tabs : [];
  const tagList = Array.isArray(tags) ? tags : [];
  const smartList = Array.isArray(smartFolders) ? smartFolders : [];
  const workspaceList = Array.isArray(workspaces) ? workspaces : [];
  const sessionList = Array.isArray(sessions) ? sessions : [];

  return {
    format: BACKUP_FORMAT,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: {
      name: 'CofreTabs',
      version: cleanText(appVersion, 32) || '1.0.0',
      studio: 'MadalinWolf',
    },
    exportedAt,
    counts: {
      tabs: tabList.length,
      active: tabList.filter((entry) => !entry.deletedAt).length,
      trashed: tabList.filter((entry) => Boolean(entry.deletedAt)).length,
      folders: folderList.length,
      tags: tagList.length,
      smartFolders: smartList.length,
      workspaces: workspaceList.length,
      sessions: sessionList.length,
    },
    // Productivity preferences (Task024/025/026).
    language: ['auto', 'en', 'es'].includes(language) ? language : 'auto',
    shortcuts: validateShortcutMap(shortcuts && typeof shortcuts === 'object' ? shortcuts : {}).shortcuts,
    activity:
      activity && typeof activity === 'object' && !Array.isArray(activity)
        ? Object.fromEntries(
            ['sessionsSaved', 'sessionsRestored', 'tabsSavedBulk', 'bookmarksImported'].map((key) => [
              key,
              Number(activity[key]) || 0,
            ]),
          )
        : {},
    // Appearance snapshot (optional): restored only by a "replace" import.
    appearance: normalizeAppearance(appearance),
    folders: folderList.map((folder) => ({
      id: folder.id,
      key: folder.key,
      name: folder.name,
      type: folder.type === 'custom' ? 'custom' : 'site',
      // Optional customization; null when absent so old readers see nothing new.
      color: normalizeFolderColor(folder.color),
      emoji: normalizeFolderEmoji(folder.emoji),
      icon: normalizeFolderIcon(folder.icon),
      // Hierarchy, ordering and pins (null/false = legacy defaults).
      parentId: typeof folder.parentId === 'string' && folder.parentId ? folder.parentId : null,
      sortOrder: typeof folder.sortOrder === 'number' ? folder.sortOrder : null,
      pinned: folder.pinned === true,
      pinnedOrder: typeof folder.pinnedOrder === 'number' ? folder.pinnedOrder : null,
      createdAt: folder.createdAt,
      updatedAt: folder.updatedAt,
    })),
    tags: tagList.map((tag) => ({
      id: tag.id,
      name: cleanText(tag.name, 40),
      color: normalizeHexSafe(tag.color),
      createdAt: safeTimestamp(tag.createdAt, Date.now()),
    })),
    smartFolders: smartList.map((def) => ({
      id: typeof def.id === 'string' ? cleanText(def.id, 100) : '',
      name: cleanText(def.name, 60),
      match: def.match === 'any' ? 'any' : 'all',
      conditions: Array.isArray(def.conditions) ? def.conditions : [],
      createdAt: safeTimestamp(def.createdAt, Date.now()),
    })),
    workspaces: workspaceList.map((workspace) => ({
      id: typeof workspace.id === 'string' ? cleanText(workspace.id, 200) : '',
      name: cleanText(workspace.name, 60),
      description: cleanText(workspace.description || '', 300),
      color: normalizeFolderColor(workspace.color),
      emoji: normalizeFolderEmoji(workspace.emoji),
      icon: normalizeFolderIcon(workspace.icon),
      tabIds: Array.isArray(workspace.tabIds)
        ? workspace.tabIds.filter((id) => typeof id === 'string').slice(0, 10_000)
        : [],
      folderIds: Array.isArray(workspace.folderIds)
        ? workspace.folderIds.filter((id) => typeof id === 'string').slice(0, 10_000)
        : [],
      createdAt: safeTimestamp(workspace.createdAt, Date.now()),
      updatedAt: safeTimestamp(workspace.updatedAt, Date.now()),
    })),
    sessions: sessionList.map((session) => ({
      id: typeof session.id === 'string' ? cleanText(session.id, 200) : '',
      name: cleanText(session.name, 80),
      description: cleanText(session.description || '', 500),
      workspaceId: typeof session.workspaceId === 'string' && session.workspaceId ? session.workspaceId : null,
      entries: (Array.isArray(session.entries) ? session.entries : []).slice(0, MAX_SESSION_ENTRIES),
      createdAt: safeTimestamp(session.createdAt, Date.now()),
      updatedAt: safeTimestamp(session.updatedAt, Date.now()),
    })),
    // Encrypted Private Vault section (Task 039): ciphertext + key wrappers
    // ONLY — never plaintext private records, passwords or vault keys.
    ...(privateVault && typeof privateVault === 'object'
      ? {
          privateVault: {
            config: sanitizePrivateConfig(privateVault.config),
            tabs: (Array.isArray(privateVault.tabs) ? privateVault.tabs : [])
              .slice(0, MAX_IMPORT_TABS)
              .map((row) => sanitizeProtectedRow(row, 'tab')),
            folders: (Array.isArray(privateVault.folders) ? privateVault.folders : [])
              .slice(0, MAX_IMPORT_FOLDERS)
              .map((row) => sanitizeProtectedRow(row, 'folder')),
          },
        }
      : {}),
    tabs: tabList.map((entry) => ({
      id: entry.id,
      title: entry.title,
      url: entry.url,
      hostname: entry.hostname,
      folderId: entry.folderId,
      folderName: entry.folderName,
      faviconUrl: entry.faviconUrl,
      note: entry.note,
      favorite: entry.favorite === true,
      tags: Array.isArray(entry.tags) ? entry.tags.filter((id) => typeof id === 'string') : [],
      sortOrder: typeof entry.sortOrder === 'number' ? entry.sortOrder : null,
      readingStatus: READING_STATUSES.includes(entry.readingStatus) ? entry.readingStatus : 'unread',
      readLater: entry.readLater === true,
      lastOpenedAt: optionalTimestamp(entry.lastOpenedAt),
      openedCount: Number.isInteger(entry.openedCount) && entry.openedCount >= 0 ? entry.openedCount : null,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      deletedAt: entry.deletedAt ?? null,
    })),
  };
}

function normalizeHexSafe(value) {
  if (typeof value !== 'string') return null;
  const match = /^#?[0-9a-fA-F]{6}$/.exec(value.trim());
  if (!match) return null;
  const text = value.trim().replace(/^#/, '').toLowerCase();
  return `#${text}`;
}

function normalizeAppearance(value) {
  if (!value || typeof value !== 'object') return null;
  const theme = normalizeTheme(value.theme);
  if (!theme) return null;
  return {
    theme,
    accents: normalizeAccentMap(value.accents),
    density: DENSITIES.includes(value.density) ? value.density : 'comfortable',
  };
}

export function parseBackupText(text) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new BackupError('INVALID_JSON', 'The backup file is empty.');
  }
  if (text.length > MAX_BACKUP_TEXT_LENGTH) {
    throw new BackupError('FILE_TOO_LARGE', 'That backup file is too large to import.');
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new BackupError('INVALID_JSON', 'That file is not valid JSON. Choose a CofreTabs backup file.');
  }
  return normalizeBackupData(parsed);
}

/**
 * Validate and normalise a parsed backup object.
 * @returns {{folders: Array, tabs: Array, tags: Array, smartFolders: Array,
 *   appearance: object|null, meta: {schemaVersion: number, exportedAt: string|null}}}
 */
export function normalizeBackupData(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new BackupError('INVALID_BACKUP', 'This file does not contain a CofreTabs backup object.');
  }
  if (input.format !== undefined && input.format !== BACKUP_FORMAT) {
    throw new BackupError('INVALID_BACKUP', 'This file is not a CofreTabs backup.');
  }

  const schemaVersion = input.schemaVersion;
  if (!Number.isInteger(schemaVersion) || schemaVersion < 1) {
    throw new BackupError('INVALID_SCHEMA', 'The backup is missing a valid schema version.');
  }
  if (schemaVersion > BACKUP_SCHEMA_VERSION) {
    throw new BackupError(
      'INCOMPATIBLE_SCHEMA',
      `This backup was created by a newer version of CofreTabs (schema v${schemaVersion}). Update the extension, then try again.`,
      { schemaVersion, supported: BACKUP_SCHEMA_VERSION },
    );
  }

  if (!Array.isArray(input.tabs)) {
    throw new BackupError('INVALID_BACKUP', 'The backup has no tabs array.');
  }
  if (input.tabs.length > MAX_IMPORT_TABS) {
    throw new BackupError('TOO_MANY_TABS', `The backup contains more than ${MAX_IMPORT_TABS.toLocaleString()} tabs.`);
  }
  const rawFolders = input.folders === undefined ? [] : input.folders;
  if (!Array.isArray(rawFolders)) {
    throw new BackupError('INVALID_BACKUP', 'The backup folders field is not an array.');
  }
  if (rawFolders.length > MAX_IMPORT_FOLDERS) {
    throw new BackupError('TOO_MANY_FOLDERS', `The backup contains more than ${MAX_IMPORT_FOLDERS.toLocaleString()} folders.`);
  }
  const rawTags = input.tags === undefined ? [] : input.tags;
  if (!Array.isArray(rawTags)) {
    throw new BackupError('INVALID_BACKUP', 'The backup tags field is not an array.');
  }
  if (rawTags.length > MAX_IMPORT_TAGS) {
    throw new BackupError('TOO_MANY_TAGS', `The backup contains more than ${MAX_IMPORT_TAGS.toLocaleString()} tags.`);
  }
  const rawSmart = input.smartFolders === undefined ? [] : input.smartFolders;
  if (!Array.isArray(rawSmart)) {
    throw new BackupError('INVALID_BACKUP', 'The backup smartFolders field is not an array.');
  }
  if (rawSmart.length > MAX_IMPORT_SMART_FOLDERS) {
    throw new BackupError(
      'TOO_MANY_SMART_FOLDERS',
      `The backup contains more than ${MAX_IMPORT_SMART_FOLDERS.toLocaleString()} smart folders.`,
    );
  }
  const rawWorkspaces = input.workspaces === undefined ? [] : input.workspaces;
  if (!Array.isArray(rawWorkspaces)) {
    throw new BackupError('INVALID_BACKUP', 'The backup workspaces field is not an array.');
  }
  if (rawWorkspaces.length > MAX_IMPORT_WORKSPACES) {
    throw new BackupError('TOO_MANY_WORKSPACES', 'The backup contains too many workspaces.');
  }
  const rawSessions = input.sessions === undefined ? [] : input.sessions;
  if (!Array.isArray(rawSessions)) {
    throw new BackupError('INVALID_BACKUP', 'The backup sessions field is not an array.');
  }
  if (rawSessions.length > MAX_IMPORT_SESSIONS) {
    throw new BackupError('TOO_MANY_SESSIONS', 'The backup contains too many sessions.');
  }

  const now = Date.now();

  // ---- tags (validated first so tab references can be resolved) ----------
  const tags = [];
  const tagIdMap = new Map(); // raw id -> normalized id
  const tagIdsSeen = new Set();
  const tagNamesSeen = new Set();
  rawTags.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new BackupError('INVALID_TAG', `Tag #${index + 1} is not an object.`, { index });
    }
    const normalized = normalizeTagName(raw.name);
    if (!normalized.ok) {
      // A single bad tag must not destroy the whole import; skip it.
      return;
    }
    if (tagNamesSeen.has(normalized.nameLower)) return; // dedupe, first wins
    let id = typeof raw.id === 'string' ? cleanText(raw.id, 200) : '';
    if (!id || tagIdsSeen.has(id)) id = `imported-tag-${index}-${Math.random().toString(36).slice(2, 8)}`;
    tagIdsSeen.add(id);
    tagNamesSeen.add(normalized.nameLower);
    if (typeof raw.id === 'string' && raw.id) tagIdMap.set(raw.id, id);
    tags.push({
      id,
      name: normalized.name,
      color: normalizeHexSafe(raw.color),
      createdAt: safeTimestamp(raw.createdAt, now),
    });
  });

  // ---- folders (with hierarchy) ------------------------------------------
  const folders = [];
  const seenFolderIds = new Set();
  const rawIdToFinal = new Map();

  rawFolders.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new BackupError('INVALID_FOLDER', `Folder #${index + 1} is not an object.`, { index });
    }
    const name = cleanFolderName(raw.name);
    if (!name) {
      throw new BackupError('INVALID_FOLDER', `Folder #${index + 1} has no name.`, { index });
    }
    let id = typeof raw.id === 'string' ? cleanText(raw.id, 200) : '';
    const originalId = id;
    if (!id || seenFolderIds.has(id)) id = `imported-folder-${index}-${Math.random().toString(36).slice(2, 8)}`;
    seenFolderIds.add(id);
    if (originalId) rawIdToFinal.set(originalId, id);

    const rawKey = typeof raw.key === 'string' ? raw.key.toLowerCase().replace(/^\.+|\.+$/g, '') : '';
    const key = normalizeHostname(rawKey) || cleanText(rawKey, 253) || id;

    const createdAt = safeTimestamp(raw.createdAt, now);
    folders.push({
      id,
      key,
      name,
      type: raw.type === 'custom' ? 'custom' : 'site',
      // Backward compatible: legacy backups have no color/emoji -> null.
      color: normalizeFolderColor(raw.color),
      emoji: normalizeFolderEmoji(raw.emoji),
      icon: normalizeFolderIcon(raw.icon),
      // Hierarchy (Task007): raw parent reference, resolved below.
      parentId: typeof raw.parentId === 'string' && raw.parentId ? cleanText(raw.parentId, 200) : null,
      sortOrder: typeof raw.sortOrder === 'number' ? raw.sortOrder : null,
      pinned: raw.pinned === true,
      pinnedOrder: typeof raw.pinnedOrder === 'number' ? raw.pinnedOrder : null,
      createdAt,
      updatedAt: safeTimestamp(raw.updatedAt, createdAt),
    });
  });

  // Resolve parent references through the id remap, then break any cycle or
  // dangling reference and enforce the depth cap (idempotent, non-destructive:
  // invalid links become root rather than failing the import).
  for (const folder of folders) {
    if (!folder.parentId) continue;
    const resolved = rawIdToFinal.get(folder.parentId) ?? (seenFolderIds.has(folder.parentId) ? folder.parentId : null);
    folder.parentId = resolved && resolved !== folder.id ? resolved : null;
  }
  sanitizeHierarchy(folders);

  // ---- smart folders (invalid definitions are skipped, not fatal) --------
  const smartFolders = [];
  rawSmart.forEach((raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    const check = validateSmartDefinition({ name: raw.name, match: raw.match, conditions: raw.conditions });
    if (!check.ok) return;
    smartFolders.push({
      id: typeof raw.id === 'string' && raw.id ? cleanText(raw.id, 100) : `smart-${Math.random().toString(36).slice(2, 8)}`,
      name: check.definition.name,
      match: check.definition.match,
      conditions: check.definition.conditions,
      createdAt: safeTimestamp(raw.createdAt, now),
    });
  });

  // ---- tabs --------------------------------------------------------------
  const folderById = new Map(folders.map((folder) => [folder.id, folder]));
  const tabs = [];
  const seenTabIds = new Set();

  input.tabs.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new BackupError('INVALID_TAB', `Tab #${index + 1} is not an object.`, { index });
    }
    const url = normalizePageUrl(raw.url);
    if (!url) {
      throw new BackupError(
        'INVALID_TAB_URL',
        `Tab #${index + 1} has an invalid URL. Only http(s) pages can be imported.`,
        { index },
      );
    }

    const classification = classifyUrl(url);
    const hostname = classification.ok ? classification.hostname : normalizeHostname(raw.hostname) || '';
    const title = cleanText(raw.title, MAX_TITLE) || classification.displayHost || hostname || url;
    const createdAt = safeTimestamp(raw.createdAt, now);

    let folderId = typeof raw.folderId === 'string' ? cleanText(raw.folderId, 200) : '';
    let folderName = cleanFolderName(raw.folderName);
    const knownFolder = folderId ? folderById.get(folderId) : null;
    if (knownFolder) {
      folderName = knownFolder.name;
    } else if (!folderName) {
      folderName = classification.ok ? classification.folderName : 'Unsorted';
      folderId = '';
    }

    let id = typeof raw.id === 'string' ? cleanText(raw.id, 200) : '';
    if (!id || seenTabIds.has(id)) id = `imported-tab-${index}-${Math.random().toString(36).slice(2, 8)}`;
    seenTabIds.add(id);

    // Tag associations: unknown/dangling ids are dropped, never fatal.
    const entryTags = Array.isArray(raw.tags)
      ? [...new Set(raw.tags.map((tagId) => (typeof tagId === 'string' ? tagIdMap.get(tagId) ?? tagId : null)).filter((tagId) => tagId && tags.some((tag) => tag.id === tagId)))]
      : [];

    tabs.push({
      id,
      title,
      url,
      urlKey: url,
      hostname,
      folderId,
      folderName,
      faviconUrl: normalizeFavicon(raw.faviconUrl),
      note: cleanNote(raw.note),
      favorite: raw.favorite === true,
      tags: entryTags,
      sortOrder: typeof raw.sortOrder === 'number' ? raw.sortOrder : null,
      readingStatus: READING_STATUSES.includes(raw.readingStatus) ? raw.readingStatus : 'unread',
      readLater: raw.readLater === true,
      lastOpenedAt: optionalTimestamp(raw.lastOpenedAt),
      openedCount: Number.isInteger(raw.openedCount) && raw.openedCount >= 0 ? raw.openedCount : null,
      createdAt,
      updatedAt: safeTimestamp(raw.updatedAt, createdAt),
      deletedAt: optionalTimestamp(raw.deletedAt),
    });
  });

  // ---- workspaces (Task019): ids preserved, membership as raw references
  const workspaces = [];
  const seenWorkspaceIds = new Set();
  rawWorkspaces.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    const name = cleanText(String(raw.name ?? ''), 60).trim();
    if (!name) return; // invalid workspaces are skipped, never fatal
    let id = typeof raw.id === 'string' ? cleanText(raw.id, 200) : '';
    if (!id || seenWorkspaceIds.has(id)) {
      id = `imported-workspace-${index}-${Math.random().toString(36).slice(2, 8)}`;
    }
    seenWorkspaceIds.add(id);
    const createdAt = safeTimestamp(raw.createdAt, now);
    workspaces.push({
      id,
      name,
      description: cleanText(String(raw.description ?? ''), 300),
      color: normalizeFolderColor(raw.color),
      emoji: normalizeFolderEmoji(raw.emoji),
      icon: normalizeFolderIcon(raw.icon),
      tabIds: Array.isArray(raw.tabIds)
        ? [...new Set(raw.tabIds.filter((value) => typeof value === 'string' && value))].slice(0, 10_000)
        : [],
      folderIds: Array.isArray(raw.folderIds)
        ? [...new Set(raw.folderIds.filter((value) => typeof value === 'string' && value))].slice(0, 10_000)
        : [],
      createdAt,
      updatedAt: safeTimestamp(raw.updatedAt, createdAt),
    });
  });

  // ---- sessions (Task020): URL snapshots, invalid ones skipped ----------
  const sessions = [];
  const seenSessionIds = new Set();
  rawSessions.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    const normalized = normalizeSessionInput({
      name: raw.name,
      description: raw.description,
      workspaceId: raw.workspaceId,
      entries: raw.entries,
    });
    if (!normalized.ok) return; // a single bad session never aborts the import
    let id = typeof raw.id === 'string' ? cleanText(raw.id, 200) : '';
    if (!id || seenSessionIds.has(id)) {
      id = `imported-session-${index}-${Math.random().toString(36).slice(2, 8)}`;
    }
    seenSessionIds.add(id);
    const createdAt = safeTimestamp(raw.createdAt, now);
    sessions.push({
      id,
      ...normalized.session,
      createdAt,
      updatedAt: safeTimestamp(raw.updatedAt, createdAt),
    });
  });

  // ---- productivity preferences (Tasks 024/025/026) ---------------------
  const language = ['auto', 'en', 'es'].includes(input.language) ? input.language : 'auto';
  const shortcuts =
    input.shortcuts && typeof input.shortcuts === 'object' && !Array.isArray(input.shortcuts)
      ? validateShortcutMap(input.shortcuts).shortcuts
      : {};
  const activity =
    input.activity && typeof input.activity === 'object' && !Array.isArray(input.activity)
      ? Object.fromEntries(
          ['sessionsSaved', 'sessionsRestored', 'tabsSavedBulk', 'bookmarksImported'].map((key) => [
            key,
            Number(input.activity[key]) || 0,
          ]),
        )
      : {};

  // ---- Private Vault section (Task 039): structural validation only;
  // decryptability is proven by the restore flow's authenticated pre-flight.
  let privateVault = null;
  if (input.privateVault !== undefined && input.privateVault !== null) {
    const raw = input.privateVault;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new BackupError('INVALID_BACKUP', 'The backup privateVault field is not an object.');
    }
    sanitizePrivateConfig(raw.config);
    const privTabs = raw.tabs === undefined ? [] : raw.tabs;
    const privFolders = raw.folders === undefined ? [] : raw.folders;
    if (!Array.isArray(privTabs) || !Array.isArray(privFolders)) {
      throw new BackupError('INVALID_BACKUP', 'The backup privateVault records are not arrays.');
    }
    if (privTabs.length > MAX_IMPORT_TABS || privFolders.length > MAX_IMPORT_FOLDERS) {
      throw new BackupError('INVALID_BACKUP', 'The backup contains too many protected records.');
    }
    privateVault = {
      config: raw.config,
      tabs: privTabs.map((row) => sanitizeProtectedRow(row, 'tab')),
      folders: privFolders.map((row) => sanitizeProtectedRow(row, 'folder')),
    };
  }

  return {
    folders,
    tabs,
    tags,
    smartFolders,
    workspaces,
    sessions,
    privateVault,
    language,
    shortcuts,
    activity,
    appearance: normalizeAppearance(input.appearance),
    meta: {
      schemaVersion,
      exportedAt: typeof input.exportedAt === 'string' ? cleanText(input.exportedAt, 64) : null,
    },
  };
}

export function describeBackup(input) {
  try {
    const normalized = normalizeBackupData(input);
    return {
      ok: true,
      tabs: normalized.tabs.length,
      folders: normalized.folders.length,
      tags: normalized.tags.length,
      smartFolders: normalized.smartFolders.length,
      trashed: normalized.tabs.filter((entry) => Boolean(entry.deletedAt)).length,
      exportedAt: normalized.meta.exportedAt,
    };
  } catch (error) {
    return {
      ok: false,
      code: error.code ?? 'INVALID_BACKUP',
      message: error.message ?? 'This backup could not be read.',
    };
  }
}
