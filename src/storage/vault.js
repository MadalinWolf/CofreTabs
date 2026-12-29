/**
 * IndexedDB storage layer for CofreTabs.
 *
 * Design notes:
 *  - One database ("cofretabs"), explicit schema versions, additive upgrades.
 *  - `tabs` holds saved pages, active or trashed. `deletedAt === null` means
 *    active. `folders` holds automatic website folders and user-created
 *    custom folders (`type: 'site' | 'custom'`). Favorites are not a stored
 *    folder: they are the virtual "Favorites" collection built from the
 *    `favorite` flag on tab records, so favoriting never moves a bookmark.
 *  - Schema version 2 adds the `tags` object store (additive; existing
 *    databases upgrade in place without touching stored rows). New optional
 *    fields â€” folder `parentId`/`sortOrder`/`pinned`/`pinnedOrder`/`icon`,
 *    tab `tags`/`sortOrder`/`readingStatus`/`readLater`/`lastOpenedAt`/
 *    `openedCount` â€” default sensibly for records written by older versions,
 *    so no row rewrite is required and every legacy record stays valid.
 *  - Duplicate detection compares the canonical URL of *active* entries only.
 *    A trashed entry does not block saving the page again.
 *  - No in-memory state is required for correctness: every read goes to the
 *    database, so service-worker suspension cannot lose data.
 */
import { classifyUrl } from '../lib/domain.js';
import { normalizePageUrl } from '../lib/url.js';
import { buildBackup, normalizeBackupData, parseBackupText } from '../lib/backup.js';
import {
  FAVORITES_FOLDER_ID,
  FAVORITES_KEY,
  FAVORITES_NAME,
  normalizeFolderColor,
  normalizeFolderEmoji,
  normalizeFolderIcon,
} from '../lib/folders.js';
import {
  isDescendant,
  descendantIds,
  folderDepth,
  folderPath,
  findFolder,
  matchesBuiltIn,
  matchesEntryFilters,
  matchesSmartDefinition,
  normalizeTagName,
  parseQuery,
  sanitizeHierarchy,
  sortFolderSiblings,
  MAX_FOLDER_DEPTH,
  READING_STATUSES,
  validateParentMove,
} from '../lib/organize.js';
import { normalizeAccentMap, normalizeHex } from '../lib/appearance.js';
import {
  MAX_SESSION_DESCRIPTION,
  MAX_SESSION_NAME,
  MAX_WORKSPACE_DESCRIPTION,
  MAX_WORKSPACE_NAME,
  normalizeSessionInput,
  validateShortcutMap,
  workspaceFolderIds,
  workspaceTabIds,
} from '../lib/productivity.js';
import {
  cleanFolderName,
  cleanNote,
  cleanText,
  normalizeFavicon,
  MAX_TITLE,
} from '../lib/sanitize.js';

export const DB_NAME = 'cofretabs';
export const SCHEMA_VERSION = 3;
export { FAVORITES_FOLDER_ID };

export class VaultError extends Error {
  constructor(code, message, details = null) {
    super(message);
    this.name = 'VaultError';
    this.code = code;
    this.details = details;
  }
}

function newId(prefix) {
  const uuid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}_${uuid}`;
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
  });
}

function now() {
  return Date.now();
}

// Ensures strictly increasing creation timestamps even when two saves happen
// in the same millisecond, which keeps "newest first" stable.
let lastTimestamp = 0;
function nextTimestamp() {
  const timestamp = Math.max(Date.now(), lastTimestamp + 1);
  lastTimestamp = timestamp;
  return timestamp;
}

function safeTimestamp(value, fallback) {
  return Number.isFinite(value) && value > 0 && value < 8.64e15 ? Math.floor(value) : fallback;
}

export class Vault {
  /**
   * @param {{indexedDB?: IDBFactory, dbName?: string}} [options]
   * The factory is injectable so tests can use fake-indexeddb.
   */
  constructor(options = {}) {
    this._factory = options.indexedDB ?? globalThis.indexedDB;
    this._dbName = options.dbName ?? DB_NAME;
    this._db = null;
    this._opening = null;
  }

  get isOpen() {
    return Boolean(this._db);
  }

  async init() {
    if (this._db) return this;
    if (this._opening) return this._opening;

    if (!this._factory) {
      throw new VaultError('NO_INDEXEDDB', 'IndexedDB is not available in this context.');
    }

    this._opening = this._openDatabase().then(
      (db) => {
        this._db = db;
        this._opening = null;
        return this;
      },
      (error) => {
        this._opening = null;
        throw error;
      },
    );

    return this._opening;
  }

  _openDatabase() {
    return new Promise((resolve, reject) => {
      const openRequest = this._factory.open(this._dbName, SCHEMA_VERSION);

      openRequest.onupgradeneeded = (event) => {
        const db = openRequest.result;
        upgradeDatabase(db, event.oldVersion ?? 0, event.target?.transaction ?? null);
      };

      openRequest.onsuccess = () => {
        const db = openRequest.result;
        db.onversionchange = () => {
          db.close();
          this._db = null;
        };
        resolve(db);
      };

      openRequest.onerror = () => {
        reject(new VaultError('DB_OPEN_FAILED', 'Could not open the local vault database.', openRequest.error?.message));
      };

      openRequest.onblocked = () => {
        reject(
          new VaultError(
            'DB_BLOCKED',
            'The vault database is locked by another CofreTabs window. Close other copies of the library and try again.',
          ),
        );
      };
    });
  }

  async ready() {
    await this.init();
    return this._requireDb();
  }

  _requireDb() {
    if (!this._db) throw new VaultError('DB_NOT_READY', 'The vault database is not open yet.');
    return this._db;
  }

  async close() {
    if (this._db) {
      this._db.close();
      this._db = null;
    }
    this._opening = null;
  }

  /** Reopens the database. Used by tests and after import/replace. */
  async reopen() {
    await this.close();
    await this.init();
    return this;
  }

  async _read(storeNames, work) {
    const db = await this.ready();
    const tx = db.transaction(storeNames, 'readonly');
    const done = transactionDone(tx);
    try {
      const result = await work(tx);
      await done;
      return result;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* already finished */
      }
      await done.catch(() => {});
      throw error;
    }
  }

  async _write(storeNames, work) {
    const db = await this.ready();
    const tx = db.transaction(storeNames, 'readwrite');
    const done = transactionDone(tx);
    try {
      const result = await work(tx);
      await done;
      return result;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        /* already finished */
      }
      await done.catch(() => {});
      throw error;
    }
  }

  // ---------------------------------------------------------------- reading

  async getTab(id) {
    if (typeof id !== 'string' || !id) return null;
    return (await this._read(['tabs'], (tx) => requestToPromise(tx.objectStore('tabs').get(id)))) ?? null;
  }

  async findByUrl(url) {
    const key = normalizePageUrl(url);
    if (!key) return null;
    return this._read(['tabs'], async (tx) => {
      const matches = await requestToPromise(tx.objectStore('tabs').index('by_urlKey').getAll(key));
      // Protected records keep no plaintext urlKey; the explicit privacy check
      // is belt-and-braces against any oracle over private membership (I-ORACLE).
      return matches.find((entry) => !entry.deletedAt && entryPrivacy(entry) === 'normal') ?? null;
    });
  }

  async getTabCounts() {
    return this._read(['tabs'], async (tx) => {
      const all = (await requestToPromise(tx.objectStore('tabs').getAll())).filter(
        (entry) => entryPrivacy(entry) !== 'ghost',
      );
      return {
        active: all.filter((entry) => !entry.deletedAt).length,
        trashed: all.filter((entry) => Boolean(entry.deletedAt)).length,
        total: all.length,
      };
    });
  }

  async _allFolders(tx) {
    return requestToPromise(tx.objectStore('folders').getAll());
  }

  async _allTabs(tx) {
    return requestToPromise(tx.objectStore('tabs').getAll());
  }

  async listFolders(scope = 'normal') {
    return this._read(['tabs', 'folders'], async (tx) => {
      const [allFolders, allTabs] = await Promise.all([this._allFolders(tx), this._allTabs(tx)]);
      const folders = allFolders.filter((folder) => inPrivacyScope(folder, scope));
      const tabs = allTabs.filter((entry) => inPrivacyScope(entry, scope));
      const decorated = decorateFolders(folders, tabs, { includeEncrypted: scope === 'ghost' });
      return scope === 'ghost'
        ? decorated
        : withFavoritesFolder(decorated, tabs);
    });
  }

  async getStats() {
    return this._read(['tabs', 'folders'], async (tx) => {
      const [folders, tabs] = await Promise.all([this._allFolders(tx), this._allTabs(tx)]);
      const visible = tabs.filter((entry) => entryPrivacy(entry) !== 'ghost');
      const visibleFolders = folders.filter((folder) => entryPrivacy(folder) !== 'ghost');
      const active = visible.filter((entry) => !entry.deletedAt);
      const trashed = visible.filter((entry) => Boolean(entry.deletedAt));
      const timestamps = active.map((entry) => entry.createdAt).filter(Number.isFinite);
      return {
        active: active.length,
        trashed: trashed.length,
        total: visible.length,
        locked: active.filter((entry) => entryPrivacy(entry) === 'locked').length,
        folders: visibleFolders.length,
        favorites: active.filter((entry) => entry.favorite === true).length,
        activeFolders: new Set(active.map((entry) => entry.folderId)).size,
        newestAt: timestamps.length ? Math.max(...timestamps) : null,
        oldestAt: timestamps.length ? Math.min(...timestamps) : null,
      };
    });
  }

  /**
   * Compact payload for the in-page slide-over panel.
   * With `options.folderId` it returns a drill-down view of one folder:
   * its subfolders, its own saved pages and the breadcrumb path.
   * With `options.workspaceId` the whole payload is scoped to that workspace.
   */
  async getPanelSnapshot(recentLimit = 5, folderLimit = 60, options = {}) {
    return this._read(['tabs', 'folders', 'workspaces'], async (tx) => {
      const [allFolders, allTabs, workspaces] = await Promise.all([
        this._allFolders(tx),
        this._allTabs(tx),
        this._allWorkspaces(tx),
      ]);
      // The injected panel is an untrusted-adjacent surface: it only ever
      // receives normal + locked (placeholder) records — never ghost (I-GHOST)
      // and never ciphertext or decrypted private content.
      const folders = allFolders.filter((folder) => entryPrivacy(folder) !== 'ghost');
      const tabs = allTabs.filter((entry) => entryPrivacy(entry) !== 'ghost');
      const active = tabs.filter((entry) => !entry.deletedAt).sort((a, b) => b.createdAt - a.createdAt);
      const decorated = withFavoritesFolder(decorateFolders(folders, tabs), tabs);
      const parentIds = new Set(folders.map((folder) => folder.parentId).filter(Boolean));

      // Workspace scope: effective tabs + assigned folder closure.
      let workspace = null;
      let scopedTabs = active;
      let scopedFolders = decorated;
      let folderScope = null;
      if (typeof options.workspaceId === 'string' && options.workspaceId) {
        workspace = workspaces.find((candidate) => candidate.id === options.workspaceId) || null;
        if (workspace) {
          const effective = workspaceTabIds(workspace, folders, tabs);
          scopedTabs = active.filter((entry) => effective.has(entry.id));
          folderScope = workspaceFolderIds(workspace, folders);
          scopedFolders = decorated.filter(
            (folder) => folder.id !== FAVORITES_FOLDER_ID && folderScope.has(folder.id),
          );
        }
      }

      const pinnedFolders = scopedFolders
        .filter((folder) => folder.pinned === true)
        .sort((a, b) => (a.pinnedOrder ?? 0) - (b.pinnedOrder ?? 0))
        .slice(0, 8)
        .map(publicFolder);
      // Workspace switcher chips for the panel (Task019): references only.
      const workspaceList = workspaces
        .slice()
        .sort((a, b) => a.createdAt - b.createdAt)
        .slice(0, 12)
        .map((ws) => ({
          id: ws.id,
          name: ws.name,
          color: normalizeFolderColor(ws.color),
          emoji: normalizeFolderEmoji(ws.emoji),
          icon: normalizeFolderIcon(ws.icon),
          tabCount: workspaceTabIds(ws, folders, tabs)?.size ?? 0,
        }));
      const stats = {
        active: active.length,
        trashed: tabs.length - active.length,
        folders: folders.length,
        favorites: active.filter((entry) => entry.favorite === true).length,
        workspaceTabs: workspace ? scopedTabs.length : null,
      };

      // ---- drill-down mode (Task007): one folder's own view --------------
      const targetId = typeof options.folderId === 'string' && options.folderId ? options.folderId : null;
      if (targetId) {
        const isFavorites = targetId === FAVORITES_FOLDER_ID;
        const target = isFavorites ? null : folders.find((folder) => folder.id === targetId) || null;
        if (!isFavorites && !target) {
          throw new VaultError('FOLDER_NOT_FOUND', 'That folder no longer exists.');
        }
        const inFolder = scopedTabs
          .filter((entry) => (isFavorites ? entry.favorite === true : entry.folderId === targetId))
          .slice(0, 60);
        const subfolders = decorateFolders(
          folders.filter(
            (folder) =>
              (folder.parentId ?? null) === targetId && (!folderScope || folderScope.has(folder.id)),
          ),
          tabs,
        ).map(publicFolder);
        const path = isFavorites
          ? [{ id: FAVORITES_FOLDER_ID, name: 'Favorites' }]
          : folderPath(folders, targetId).map((folder) => ({ id: folder.id, name: folder.name }));
        return {
          stats,
          folders: subfolders,
          pinnedFolders,
          recent: inFolder.map(publicEntry),
          folderMode: true,
          currentFolder: isFavorites ? null : publicFolder(target),
          path,
          workspaces: workspaceList,
          workspace: workspace ? this.publicWorkspace(workspace) : null,
        };
      }

      const visible = scopedFolders
        .filter(
          (folder, index) =>
            (workspace && folderScope) ||
            index === 0 || // Favorites (global view only)
            ((folder.parentId ?? null) === null &&
              (folder.count > 0 || parentIds.has(folder.id) || folder.pinned === true)),
        )
        .sort((a, b) => {
          if (a.id === FAVORITES_FOLDER_ID) return -1;
          if (b.id === FAVORITES_FOLDER_ID) return 1;
          return b.count - a.count || a.name.localeCompare(b.name);
        })
        .slice(0, folderLimit)
        .map(publicFolder);
      return {
        stats,
        folders: visible,
        pinnedFolders,
        recent: scopedTabs.slice(0, recentLimit).map(publicEntry),
        workspaces: workspaceList,
        workspace: workspace ? this.publicWorkspace(workspace) : null,
      };
    });
  }

  async search(query, options = {}) {
    const { limit = 8, includeTrash = false, privacy = 'normal' } = options;
    const tokens = tokenize(query);
    if (!tokens.length) return [];
    const scope = normalizePrivacyScope(privacy);
    return this._read(['tabs'], async (tx) => {
      const all = await this._allTabs(tx);
      return all
        .filter((entry) => inPrivacyScope(entry, scope))
        .filter((entry) => (includeTrash ? true : !entry.deletedAt))
        .filter((entry) => matchesTokens(entry, tokens))
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, limit)
        .map((entry) => publicEntry(entry, { includeEncrypted: scope === 'ghost' }));
    });
  }

  async getLibrary(options = {}) {
    const {
      view = 'all',
      query = '',
      folderId = null,
      sort = 'newest',
      limit = 0,
      filters = null,
      smart = null,
      workspaceId = null,
      privacy = 'normal',
    } = options;
    const scope = normalizePrivacyScope(privacy);
    const parsed = parseQuery(query);
    return this._read(['tabs', 'folders', 'tags', 'workspaces'], async (tx) => {
      const [allFolders, allTabs, tags, workspaces] = await Promise.all([
        this._allFolders(tx),
        this._allTabs(tx),
        this._allTags(tx),
        this._allWorkspaces(tx),
      ]);
      // Privacy scope (Batch 005): ordinary reads never see ghost records (I-GHOST).
      const folders = allFolders.filter((folder) => inPrivacyScope(folder, scope));
      const tabs = allTabs.filter((entry) => inPrivacyScope(entry, scope));
      const decorated =
        scope === 'ghost'
          ? decorateFolders(folders, tabs, { includeEncrypted: true })
          : withFavoritesFolder(decorateFolders(folders, tabs), tabs);
      const includeTrash = view === 'trash';
      let items = tabs.filter((entry) => (includeTrash ? Boolean(entry.deletedAt) : !entry.deletedAt));

      if (view === 'folder' && folderId === FAVORITES_FOLDER_ID) {
        items = items.filter((entry) => entry.favorite === true);
      } else if (view === 'folder' && folderId) {
        items = items.filter((entry) => entry.folderId === folderId);
      }

      // Workspace scope (Task019): a canonical-record reference filter â€”
      // never a copy. Direct members plus tabs inside assigned folders.
      let workspace = null;
      let visibleFolders = decorated;
      if (workspaceId) {
        workspace = workspaces.find((candidate) => candidate.id === workspaceId) || null;
        if (workspace) {
          const effective = workspaceTabIds(workspace, folders, tabs);
          items = items.filter((entry) => effective.has(entry.id));
          const folderScope = workspaceFolderIds(workspace, folders);
          // The virtual Favorites collection is global, not workspace-scoped.
          visibleFolders = decorated.filter(
            (folder) => folder.id !== FAVORITES_FOLDER_ID && folderScope.has(folder.id),
          );
        }
      }

      const foldersById = new Map(folders.map((folder) => [folder.id, folder]));
      const ctx = {
        foldersById,
        // tag:Name queries resolve through id -> lowercase name (renames work).
        tagNames: Object.fromEntries(tags.map((tag) => [tag.id, tag.nameLower])),
        isDescendant: (ancestor, id) => isDescendant(folders, ancestor, id),
        now: Date.now(),
      };
      // Typed text + structured filters (Task015): one shared predicate for
      // search and smart folders, so Grid/List results always agree. Visual
      // filters are applied IN ADDITION to the typed query (AND across
      // categories, OR within multiple tags â€” see docs/ORGANIZATION.md).
      if (parsed.text || parsed.hasFilters) {
        items = items.filter((entry) => matchesEntryFilters(entry, parsed, ctx));
      }
      if (filters && filters.hasFilters) {
        items = items.filter((entry) => matchesEntryFilters(entry, filters, ctx));
      }
      if (smart) {
        items = items.filter((entry) =>
          smart.builtIn
            ? matchesBuiltIn(smart.builtIn, entry, ctx.now)
            : matchesSmartDefinition(smart.definition, entry, ctx),
        );
      }

      items = sortEntries(items, sort);
      if (view === 'recent') {
        items = items.slice(0, 30);
      }
      const total = items.length;
      const limited = limit > 0 ? items.slice(0, limit) : items;

      return {
        view,
        query,
        sort,
        folderId,
        privacy: scope,
        parsed,
        total,
        items: limited.map((entry) => publicEntry(entry, { includeEncrypted: scope === 'ghost' })),
        folders: visibleFolders.map((folder) => publicFolder(folder, { includeEncrypted: scope === 'ghost' })),
        workspace: workspace ? this.publicWorkspace(workspace) : null,
        stats: {
          active: tabs.filter((entry) => !entry.deletedAt).length,
          trashed: tabs.filter((entry) => Boolean(entry.deletedAt)).length,
          folders: folders.length,
          favorites: tabs.filter((entry) => !entry.deletedAt && entry.favorite === true).length,
        },
      };
    });
  }

  // ---------------------------------------------------------------- writing

  /**
   * Save a page. Returns { created, duplicate, entry, folder, createdFolder }.
   * Throws VaultError for invalid URLs or storage failures.
   */
  async saveTab({ url, title, faviconUrl = '', note = '', folderId = null } = {}) {
    const classification = classifyUrl(url);
    if (!classification.ok) throw new VaultError('INVALID_URL', classification.error);

    const normalizedUrl = normalizePageUrl(url);
    if (!normalizedUrl) throw new VaultError('INVALID_URL', classification.error);

    const cleanTitle = cleanText(title, MAX_TITLE) || classification.displayHost;
    const cleanFavicon = normalizeFavicon(faviconUrl);
    const cleanUserNote = cleanNote(note);

    const result = await this._write(['tabs', 'folders'], async (tx) => {
      const tabStore = tx.objectStore('tabs');
      const folderStore = tx.objectStore('folders');

      const sameUrl = await requestToPromise(tabStore.index('by_urlKey').getAll(normalizedUrl));
      const activeDuplicate = sameUrl.find((entry) => !entry.deletedAt);
      if (activeDuplicate) {
        return { duplicate: true, entry: activeDuplicate, folder: null, createdFolder: false };
      }

      const folders = await this._allFolders(tx);
      // Explicit destination (bookmark import, bulk save): reuse or create the
      // requested folder; otherwise fall back to automatic domain filing.
      let materialized = null;
      if (typeof folderId === 'string' && folderId) {
        const target = folders.find((folder) => folder.id === folderId);
        if (!target) throw new VaultError('FOLDER_NOT_FOUND', 'That destination folder no longer exists.');
        if (entryPrivacy(target) !== 'normal') {
          throw new VaultError(
            'PROTECTED_RECORD',
            'That folder is protected — unlock the Private Vault to save into it.',
          );
        }
        materialized = { folder: target, created: false };
      } else {
        materialized = findOrCreateFolder(folders, classification.folderKey, classification.folderName);
      }
      if (materialized.created) {
        await requestToPromise(folderStore.add(materialized.folder));
        folders.push(materialized.folder);
      }

      const timestamp = now();
      const entry = {
        id: newId('tab'),
        title: cleanTitle,
        url: normalizedUrl,
        urlKey: normalizedUrl,
        hostname: classification.hostname,
        folderId: materialized.folder.id,
        folderName: materialized.folder.name,
        faviconUrl: cleanFavicon,
        note: cleanUserNote,
        favorite: false,
        // Organization metadata â€” new records are tracked from birth, so
        // openedCount:0 means "reliably never opened" (vs null = legacy).
        tags: [],
        sortOrder: null,
        readingStatus: 'unread',
        readLater: false,
        lastOpenedAt: null,
        openedCount: 0,
        createdAt: nextTimestamp(),
        updatedAt: timestamp,
        deletedAt: null,
      };

      await requestToPromise(tabStore.add(entry));
      return {
        duplicate: false,
        entry,
        folder: materialized.folder,
        createdFolder: materialized.created,
      };
    });

    if (result.duplicate) {
      result.entry = publicEntry(result.entry);
      const folder = await this._read(['folders'], (tx) => requestToPromise(tx.objectStore('folders').get(result.entry.folderId)));
      result.folder = folder ? publicFolder(decorateFolders([folder], [result.entry])[0]) : null;
      result.created = false;
      return result;
    }

    return {
      ...result,
      folder: publicFolder(decorateFolders([result.folder], [result.entry])[0]),
      entry: publicEntry(result.entry),
      created: true,
    };
  }

  async updateTab(id, changes = {}) {
    return this._write(['tabs', 'folders', 'tags'], async (tx) => {
      const tabStore = tx.objectStore('tabs');
      const folderStore = tx.objectStore('folders');
      const entry = await requestToPromise(tabStore.get(id));
      if (!entry) throw new VaultError('NOT_FOUND', 'That saved tab no longer exists.');
      if (entryPrivacy(entry) !== 'normal') {
        throw new VaultError('PROTECTED_RECORD', 'Unlock the Private Vault to change this protected item.');
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'folderId') && changes.folderId) {
        const target = await requestToPromise(folderStore.get(changes.folderId));
        if (target && entryPrivacy(target) !== 'normal') {
          throw new VaultError(
            'PROTECTED_RECORD',
            'That folder is protected — unlock the Private Vault to move items into it.',
          );
        }
      }

      if (Object.prototype.hasOwnProperty.call(changes, 'title')) {
        entry.title = cleanText(changes.title, MAX_TITLE) || entry.hostname;
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'note')) {
        entry.note = cleanNote(changes.note);
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'folderId') && changes.folderId !== entry.folderId) {
        if (!changes.folderId) {
          // Explicit empty target = unfiled (used by undo of moves).
          entry.folderId = '';
          entry.folderName = '';
        } else {
          const folder = await requestToPromise(folderStore.get(changes.folderId));
          if (!folder) throw new VaultError('FOLDER_NOT_FOUND', 'That folder no longer exists.');
          entry.folderId = folder.id;
          entry.folderName = folder.name;
        }
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'favorite')) {
        entry.favorite = changes.favorite === true;
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'readingStatus')) {
        if (!READING_STATUSES.includes(changes.readingStatus)) {
          throw new VaultError('INVALID_STATUS', 'Unknown reading status.');
        }
        entry.readingStatus = changes.readingStatus;
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'readLater')) {
        entry.readLater = changes.readLater === true;
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'sortOrder')) {
        entry.sortOrder = typeof changes.sortOrder === 'number' ? changes.sortOrder : null;
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'tags')) {
        const ids = Array.isArray(changes.tags) ? [...new Set(changes.tags.filter((value) => typeof value === 'string' && value))] : [];
        const known = new Set((await requestToPromise(tx.objectStore('tags').getAll())).map((tag) => tag.id));
        for (const tagId of ids) {
          if (!known.has(tagId)) throw new VaultError('TAG_NOT_FOUND', 'One of the tags no longer exists.');
        }
        entry.tags = ids;
      }

      entry.updatedAt = now();
      await requestToPromise(tabStore.put(entry));
      return publicEntry(entry);
    });
  }

  /**
   * Toggles the Favorites flag on a saved tab.
   *
   * Favorites are a virtual collection built from this flag: the tab keeps its
   * folder, title, note and timestamps. Passing `forced` makes the call
   * idempotent (used after optimistic UI updates), so the same URL can never
   * end up duplicated in Favorites.
   */
  async toggleFavorite(id, forced) {
    return this._write(['tabs'], async (tx) => {
      const store = tx.objectStore('tabs');
      const entry = await requestToPromise(store.get(id));
      if (!entry) throw new VaultError('NOT_FOUND', 'That saved tab no longer exists.');
      const next = typeof forced === 'boolean' ? forced : entry.favorite !== true;
      entry.favorite = next;
      entry.updatedAt = now();
      await requestToPromise(store.put(entry));
      return { id: entry.id, favorite: next, entry: publicEntry(entry) };
    });
  }

  /** Creates a user-defined custom folder. Names must be unique (case-insensitive). */
  async createFolder(name, options = {}) {
    const cleanName = cleanFolderName(name);
    if (!cleanName) throw new VaultError('INVALID_NAME', 'Folder names cannot be empty.');
    const requestedParent = typeof options.parentId === 'string' && options.parentId ? options.parentId : null;

    return this._write(['folders'], async (tx) => {
      const folderStore = tx.objectStore('folders');
      const folders = await this._allFolders(tx);
      const clash = folders.find(
        (candidate) =>
          entryPrivacy(candidate) === 'normal' &&
          candidate.name.toLowerCase() === cleanName.toLowerCase(),
      );
      if (clash) {
        throw new VaultError('DUPLICATE_NAME', `A folder is already called "${clash.name}".`);
      }
      let parent = null;
      if (requestedParent) {
        const check = validateParentMove(folders, null, requestedParent);
        if (!check.ok) throw new VaultError(check.code, check.error);
        parent = folders.find((candidate) => candidate.id === requestedParent) || null;
      }

      // Privacy inheritance (Tasks 032/034): a child can never be less
      // protected than its parent; creating inside a protected parent
      // REQUIRES the caller (authenticated orchestrator) to supply ciphertext.
      const parentPrivacy = parent ? entryPrivacy(parent) : 'normal';
      const LEVEL_RANK = { normal: 0, locked: 1, ghost: 2 };
      let privacy = normalizePrivacyLevel(options.privacy);
      if (LEVEL_RANK[privacy] < LEVEL_RANK[parentPrivacy]) privacy = parentPrivacy;
      if (privacy !== 'normal') {
        assertEncryptedRecord(options.encrypted);
      } else if (options.encrypted) {
        throw new VaultError('INVALID_ENCRYPTED', 'A normal folder cannot carry encrypted content.');
      }

      const timestamp = now();
      // Optional caller-generated id: protected folders are encrypted under
      // their id (AAD) before the row exists, so the id must be known first.
      const id =
        typeof options.id === 'string' && options.id ? options.id : newId('folder');
      const folder = {
        id,
        key: `custom:${id}`,
        // Protected folders store no plaintext identifying metadata.
        name: privacy === 'normal' ? cleanName : '',
        type: 'custom',
        // Hierarchy (Task007): missing/null parent = root level.
        parentId: requestedParent,
        sortOrder: null,
        pinned: false,
        pinnedOrder: null,
        icon: privacy === 'normal' ? null : null,
        createdAt: timestamp,
        updatedAt: timestamp,
        ...(privacy !== 'normal' ? { privacy, encrypted: options.encrypted } : {}),
      };
      await requestToPromise(folderStore.add(folder));
      return publicFolder(folder);
    });
  }

  // ------------------------------------------------------- hierarchy (007)

  /**
   * Moves a folder to a new parent (null = root). Validates existence,
   * self-parenting, cycles and depth before writing anything.
   */
  async moveFolder(id, options = {}) {
    const parentId = typeof options.parentId === 'string' && options.parentId ? options.parentId : null;
    return this._write(['folders'], async (tx) => {
      const folderStore = tx.objectStore('folders');
      const folder = await requestToPromise(folderStore.get(id));
      if (!folder) throw new VaultError('FOLDER_NOT_FOUND', 'That folder no longer exists.');
      if (id === FAVORITES_FOLDER_ID) {
        throw new VaultError('PROTECTED_FOLDER', 'The built-in Favorites folder cannot be moved.');
      }
      const folders = await this._allFolders(tx);
      const check = validateParentMove(folders, id, parentId);
      if (!check.ok) throw new VaultError(check.code, check.error);

      folder.parentId = parentId;
      folder.updatedAt = now();
      await requestToPromise(folderStore.put(folder));
      return publicFolder(folder);
    });
  }

  /** Assigns manual order indexes to the given sibling folders (id list order). */
  async reorderFolders(orderedIds) {
    if (!Array.isArray(orderedIds) || !orderedIds.length) return { updated: 0 };
    return this._write(['folders'], async (tx) => {
      const folderStore = tx.objectStore('folders');
      let updated = 0;
      for (let index = 0; index < orderedIds.length; index += 1) {
        const id = orderedIds[index];
        if (typeof id !== 'string' || !id) continue;
        const folder = await requestToPromise(folderStore.get(id));
        if (!folder) continue;
        folder.sortOrder = index;
        folder.updatedAt = now();
        await requestToPromise(folderStore.put(folder));
        updated += 1;
      }
      return { updated };
    });
  }

  /** Pins/unpins a folder (a reference, never a duplicate record). */
  async setFolderPinned(id, pinned) {
    if (id === FAVORITES_FOLDER_ID) {
      throw new VaultError('PROTECTED_FOLDER', 'Favorites cannot be pinned â€” it is already always available.');
    }
    return this._write(['folders'], async (tx) => {
      const folderStore = tx.objectStore('folders');
      const folder = await requestToPromise(folderStore.get(id));
      if (!folder) throw new VaultError('FOLDER_NOT_FOUND', 'That folder no longer exists.');
      if (pinned) {
        const folders = await this._allFolders(tx);
        const max = folders.reduce((acc, item) => (typeof item.pinnedOrder === 'number' ? Math.max(acc, item.pinnedOrder) : acc), -1);
        folder.pinned = true;
        folder.pinnedOrder = max + 1;
      } else {
        folder.pinned = false;
        folder.pinnedOrder = null;
      }
      folder.updatedAt = now();
      await requestToPromise(folderStore.put(folder));
      return publicFolder(folder);
    });
  }

  /** Manual order for the pinned list (id list order). */
  async reorderPinned(orderedIds) {
    if (!Array.isArray(orderedIds) || !orderedIds.length) return { updated: 0 };
    return this._write(['folders'], async (tx) => {
      const folderStore = tx.objectStore('folders');
      let updated = 0;
      for (let index = 0; index < orderedIds.length; index += 1) {
        const folder = await requestToPromise(folderStore.get(orderedIds[index]));
        if (!folder || folder.pinned !== true) continue;
        folder.pinnedOrder = index;
        await requestToPromise(folderStore.put(folder));
        updated += 1;
      }
      return { updated };
    });
  }

  /** Assigns manual order indexes to the given tab list (id list order). */
  async reorderTabs(orderedIds) {
    if (!Array.isArray(orderedIds) || !orderedIds.length) return { updated: 0 };
    return this._write(['tabs'], async (tx) => {
      const tabStore = tx.objectStore('tabs');
      let updated = 0;
      for (let index = 0; index < orderedIds.length; index += 1) {
        const id = orderedIds[index];
        if (typeof id !== 'string' || !id) continue;
        const entry = await requestToPromise(tabStore.get(id));
        if (!entry) continue;
        entry.sortOrder = index;
        entry.updatedAt = now();
        await requestToPromise(tabStore.put(entry));
        updated += 1;
      }
      return { updated };
    });
  }

  async moveToTrash(id) {
    return this._write(['tabs'], async (tx) => {
      const store = tx.objectStore('tabs');
      const entry = await requestToPromise(store.get(id));
      if (!entry) throw new VaultError('NOT_FOUND', 'That saved tab no longer exists.');
      if (entry.deletedAt) return { entry: publicEntry(entry), alreadyTrashed: true };
      const timestamp = now();
      entry.deletedAt = timestamp;
      entry.updatedAt = timestamp;
      await requestToPromise(store.put(entry));
      return { entry: publicEntry(entry), alreadyTrashed: false };
    });
  }

  async restoreTab(id) {
    return this._write(['tabs', 'folders'], async (tx) => {
      const tabStore = tx.objectStore('tabs');
      const folderStore = tx.objectStore('folders');
      const entry = await requestToPromise(tabStore.get(id));
      if (!entry) throw new VaultError('NOT_FOUND', 'That saved tab no longer exists.');

      let folder = entry.folderId ? await requestToPromise(folderStore.get(entry.folderId)) : null;
      if (!folder) {
        const classification = classifyUrl(entry.url);
        const folderKey = classification.ok ? classification.folderKey : entry.hostname || 'unknown';
        const folderName = classification.ok ? classification.folderName : entry.folderName || 'Unsorted';
        const folders = await this._allFolders(tx);
        const materialized = findOrCreateFolder(folders, folderKey, folderName);
        folder = materialized.folder;
        if (materialized.created) await requestToPromise(folderStore.add(folder));
      }

      entry.folderId = folder.id;
      entry.folderName = folder.name;
      entry.deletedAt = null;
      entry.updatedAt = now();
      await requestToPromise(tabStore.put(entry));
      return { entry: publicEntry(entry), folder: publicFolder(decorateFolders([folder], [entry])[0]) };
    });
  }

  /** Permanent deletion is only allowed for entries already in the trash. */
  async deleteForever(id) {
    return this._write(['tabs', 'workspaces'], async (tx) => {
      const store = tx.objectStore('tabs');
      const entry = await requestToPromise(store.get(id));
      if (!entry) return { deleted: false };
      if (!entry.deletedAt) {
        throw new VaultError('NOT_TRASHED', 'Move the tab to the trash before deleting it permanently.');
      }
      await requestToPromise(store.delete(id));
      await this._reconcileWorkspaceRefs(tx, { tabIds: [id], folderIds: [] });
      return { deleted: true, id };
    });
  }

  async emptyTrash() {
    return this._write(['tabs', 'workspaces'], async (tx) => {
      const store = tx.objectStore('tabs');
      const all = await this._allTabs(tx);
      // Ordinary empty-trash never touches ghost records (they live in the
      // authenticated private trash only).
      const trashed = all.filter((entry) => Boolean(entry.deletedAt) && entryPrivacy(entry) !== 'ghost');
      for (const entry of trashed) {
        await requestToPromise(store.delete(entry.id));
      }
      await this._reconcileWorkspaceRefs(tx, { tabIds: trashed.map((entry) => entry.id), folderIds: [] });
      return { deleted: trashed.length };
    });
  }

  async renameFolder(id, nextName) {
    const name = cleanFolderName(nextName);
    if (!name) throw new VaultError('INVALID_NAME', 'Folder names cannot be empty.');

    return this._write(['tabs', 'folders'], async (tx) => {
      const folderStore = tx.objectStore('folders');
      const tabStore = tx.objectStore('tabs');
      const folder = await requestToPromise(folderStore.get(id));
      if (!folder) throw new VaultError('FOLDER_NOT_FOUND', 'That folder no longer exists.');
      if (entryPrivacy(folder) !== 'normal') {
        throw new VaultError('PROTECTED_RECORD', 'Unlock the Private Vault to rename this protected folder.');
      }

      const folders = await this._allFolders(tx);
      const clash = folders.find(
        (candidate) =>
          candidate.id !== id &&
          entryPrivacy(candidate) === 'normal' &&
          candidate.name.toLowerCase() === name.toLowerCase(),
      );
      if (clash) {
        throw new VaultError('DUPLICATE_NAME', `Another folder is already called "${clash.name}".`);
      }

      folder.name = name;
      folder.updatedAt = now();
      await requestToPromise(folderStore.put(folder));

      const tabs = await this._allTabs(tx);
      for (const entry of tabs) {
        // Protected children keep their scrubbed plaintext (folderName lives
        // inside their encrypted payload / is rendered as a placeholder).
        if (entry.folderId === id && entryPrivacy(entry) === 'normal') {
          entry.folderName = name;
          await requestToPromise(tabStore.put(entry));
        }
      }
      return publicFolder(decorateFolders([folder], tabs.filter((entry) => entry.folderId === id && !entry.deletedAt))[0]);
    });
  }

  /**
   * Stores optional visual customization (Task 004): a folder color and an
   * emoji/icon label. Values are validated; `null` clears a property. Every
   * other folder field (name, key, type, links) is left untouched, and
   * folders without these properties keep working unchanged.
   */
  async customizeFolder(id, changes = {}) {
    if (id === FAVORITES_FOLDER_ID) {
      throw new VaultError('PROTECTED_FOLDER', 'The built-in Favorites folder cannot be customized.');
    }
    return this._write(['folders'], async (tx) => {
      const folderStore = tx.objectStore('folders');
      const folder = await requestToPromise(folderStore.get(id));
      if (!folder) throw new VaultError('FOLDER_NOT_FOUND', 'That folder no longer exists.');
      if (entryPrivacy(folder) !== 'normal') {
        throw new VaultError('PROTECTED_RECORD', 'Unlock the Private Vault to restyle this protected folder.');
      }

      if (Object.prototype.hasOwnProperty.call(changes, 'color')) {
        folder.color = normalizeFolderColor(changes.color);
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'emoji')) {
        folder.emoji = normalizeFolderEmoji(changes.emoji);
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'icon')) {
        folder.icon = normalizeFolderIcon(changes.icon);
      }
      folder.updatedAt = now();
      await requestToPromise(folderStore.put(folder));
      return publicFolder(folder);
    });
  }

  /**
   * Deleting a folder never destroys saved pages (Task007 semantics):
   *  - its direct tabs move to the recoverable Trash (unchanged behavior);
   *  - its immediate subfolders are lifted to the deleted folder's parent
   *    (root when it was top-level) â€” descendants and their tabs are kept,
   *    so nothing is silently destroyed and no folder is orphaned;
   *  - with `options.trashDescendants`, tabs inside those lifted subfolders
   *    are ALSO moved to Trash (opt-in from the confirm dialog);
   *  - pinned state disappears with the record (pinned is a field, not a
   *    separate reference, so it self-reconciles).
   * Returns an `undoSnapshot` so the library can restore everything as one
   * logical action (Task014).
   */
  async deleteFolder(id, options = {}) {
    if (id === FAVORITES_FOLDER_ID) {
      // Favorites is virtual and built into the product; it cannot be deleted.
      throw new VaultError('PROTECTED_FOLDER', 'The Favorites folder is built in and cannot be deleted.');
    }
    return this._write(['tabs', 'folders', 'workspaces'], async (tx) => {
      const folderStore = tx.objectStore('folders');
      const tabStore = tx.objectStore('tabs');
      const folder = await requestToPromise(folderStore.get(id));
      if (!folder) throw new VaultError('FOLDER_NOT_FOUND', 'That folder no longer exists.');

      const allFolders = await this._allFolders(tx);
      const tabs = await this._allTabs(tx);
      const timestamp = now();

      // Everything that will be trashed: direct tabs, plus (optionally) the
      // tabs of every descendant folder.
      const trashTargets = [];
      if (options.trashDescendants) {
        const descendants = descendantIds(allFolders, id);
        for (const entry of tabs) {
          if (entry.deletedAt) continue;
          if (entry.folderId === id || descendants.has(entry.folderId)) trashTargets.push(entry);
        }
      } else {
        for (const entry of tabs) {
          if (!entry.deletedAt && entry.folderId === id) trashTargets.push(entry);
        }
      }

      const trashedTabs = [];
      for (const entry of trashTargets) {
        trashedTabs.push({ id: entry.id, folderId: entry.folderId, folderName: entry.folderName });
        entry.deletedAt = timestamp;
        entry.updatedAt = timestamp;
        await requestToPromise(tabStore.put(entry));
      }

      // Lift immediate children to the deleted folder's parent.
      const newParent = folder.parentId ?? null;
      const children = allFolders.filter((candidate) => candidate.parentId === id);
      const liftedChildren = [];
      for (const child of children) {
        child.parentId = newParent;
        child.updatedAt = timestamp;
        await requestToPromise(folderStore.put(child));
        liftedChildren.push(child.id);
      }

      await requestToPromise(folderStore.delete(id));
      // Workspace references to the deleted folder are reconciled; the tabs
      // themselves keep their ids (they are only trashed), so their direct
      // workspace references survive Trash/restore as required.
      await this._reconcileWorkspaceRefs(tx, { tabIds: [], folderIds: [id] });
      return {
        deletedFolder: folder.name,
        movedToTrash: trashedTabs.length,
        liftedFolders: children.length,
        newParentId: newParent,
        undoSnapshot: { folder, timestamp, trashedTabs, liftedChildren },
      };
    });
  }

  /**
   * Reverses one `deleteFolder` call from its snapshot: re-creates the folder
   * record with its original id, puts lifted subfolders back underneath it and
   * un-trashes only the exact tabs this deletion trashed (same timestamp), so
   * unrelated newer trashes are never touched. Refuses to run if the folder id
   * has been re-created since.
   */
  async restoreFolderSnapshot(snapshot) {
    if (!snapshot || !snapshot.folder || !snapshot.folder.id) {
      throw new VaultError('INVALID_SNAPSHOT', 'Nothing to restore.');
    }
    return this._write(['tabs', 'folders'], async (tx) => {
      const folderStore = tx.objectStore('folders');
      const tabStore = tx.objectStore('tabs');
      const existing = await requestToPromise(folderStore.get(snapshot.folder.id));
      if (existing) {
        throw new VaultError(
          'FOLDER_EXISTS',
          'That folder was created again after the deletion, so the original could not be restored.',
        );
      }
      const record = { ...snapshot.folder };
      delete record.count;
      delete record.lastSavedAt;
      await requestToPromise(folderStore.put(record));

      for (const childId of snapshot.liftedChildren || []) {
        const child = await requestToPromise(folderStore.get(childId));
        if (!child) continue;
        child.parentId = snapshot.folder.id;
        child.updatedAt = now();
        await requestToPromise(folderStore.put(child));
      }

      let restored = 0;
      for (const trashed of snapshot.trashedTabs || []) {
        const entry = await requestToPromise(tabStore.get(trashed.id));
        // Only un-trash tabs that this deletion trashed (exact timestamp).
        if (!entry || entry.deletedAt !== snapshot.timestamp) continue;
        entry.deletedAt = null;
        entry.folderId = trashed.folderId;
        entry.folderName = trashed.folderName;
        entry.updatedAt = now();
        await requestToPromise(tabStore.put(entry));
        restored += 1;
      }
      return { folder: record.name, restoredTabs: restored };
    });
  }

  // ---------------------------------------------------------------- tags (008)

  async _allTags(tx) {
    return requestToPromise(tx.objectStore('tags').getAll());
  }

  /** All tags with active-tab usage counts. */
  async listTags() {
    return this._read(['tags', 'tabs'], async (tx) => {
      const [tags, tabs] = await Promise.all([this._allTags(tx), this._allTabs(tx)]);
      const counts = new Map();
      for (const entry of tabs) {
        if (entry.deletedAt || !Array.isArray(entry.tags)) continue;
        for (const tagId of entry.tags) counts.set(tagId, (counts.get(tagId) ?? 0) + 1);
      }
      return tags
        .map((tag) => ({ ...tag, count: counts.get(tag.id) ?? 0 }))
        .sort((a, b) => a.nameLower.localeCompare(b.nameLower));
    });
  }

  /** Creates a tag or returns the existing one (case-insensitive dedupe). */
  async createTag(rawName, options = {}) {
    const normalized = normalizeTagName(rawName);
    if (!normalized.ok) throw new VaultError('INVALID_TAG', normalized.error);
    return this._write(['tags'], async (tx) => {
      const store = tx.objectStore('tags');
      const tags = await this._allTags(tx);
      const existing = tags.find((tag) => tag.nameLower === normalized.nameLower);
      if (existing) return { tag: existing, created: false };
      // Optional fixed id: used by tag-delete undo to restore the exact id so
      // existing associations can be reattached. Ignored if already taken.
      const requestedId =
        typeof options.id === 'string' && options.id && !tags.some((tag) => tag.id === options.id)
          ? options.id
          : null;
      const tag = {
        id: requestedId || newId('tag'),
        name: normalized.name,
        nameLower: normalized.nameLower,
        color: normalizeHex(options.color),
        createdAt: now(),
      };
      await requestToPromise(store.add(tag));
      return { tag, created: true };
    });
  }

  /** Renames a tag. Associations are id-based, so they all survive. */
  async renameTag(id, rawName) {
    const normalized = normalizeTagName(rawName);
    if (!normalized.ok) throw new VaultError('INVALID_TAG', normalized.error);
    return this._write(['tags'], async (tx) => {
      const store = tx.objectStore('tags');
      const tags = await this._allTags(tx);
      const tag = tags.find((candidate) => candidate.id === id);
      if (!tag) throw new VaultError('TAG_NOT_FOUND', 'That tag no longer exists.');
      const clash = tags.find(
        (candidate) => candidate.id !== id && candidate.nameLower === normalized.nameLower,
      );
      if (clash) throw new VaultError('DUPLICATE_TAG', `A tag is already called "${clash.name}".`);
      tag.name = normalized.name;
      tag.nameLower = normalized.nameLower;
      await requestToPromise(store.put(tag));
      return tag;
    });
  }

  /** Deletes a tag record and strips its id from every tab. Never deletes tabs. */
  async deleteTag(id) {
    return this._write(['tags', 'tabs'], async (tx) => {
      const tagStore = tx.objectStore('tags');
      const tabStore = tx.objectStore('tabs');
      const tag = await requestToPromise(tagStore.get(id));
      if (!tag) throw new VaultError('TAG_NOT_FOUND', 'That tag no longer exists.');
      await requestToPromise(tagStore.delete(id));

      const tabs = await this._allTabs(tx);
      // Previous associations returned so the delete can be undone as one
      // action (recreate the tag with its original id + reattach).
      const associations = [];
      let updated = 0;
      for (const entry of tabs) {
        if (!Array.isArray(entry.tags) || !entry.tags.includes(id)) continue;
        associations.push({ id: entry.id, tags: [...entry.tags] });
        entry.tags = entry.tags.filter((tagId) => tagId !== id);
        entry.updatedAt = now();
        await requestToPromise(tabStore.put(entry));
        updated += 1;
      }
      return { deletedTag: tag.name, deletedTagRecord: tag, associations, updatedTabs: updated };
    });
  }

  /** Replaces a tab's tag set (validates every id exists). */
  async setTabTags(id, tagIds) {
    const ids = Array.isArray(tagIds) ? [...new Set(tagIds.filter((value) => typeof value === 'string' && value))] : [];
    return this._write(['tabs', 'tags'], async (tx) => {
      const tabStore = tx.objectStore('tabs');
      const entry = await requestToPromise(tabStore.get(id));
      if (!entry) throw new VaultError('NOT_FOUND', 'That saved tab no longer exists.');
      if (entryPrivacy(entry) !== 'normal') {
        throw new VaultError('PROTECTED_RECORD', 'Unlock the Private Vault to change tags on a protected item.');
      }
      const known = new Set((await this._allTags(tx)).map((tag) => tag.id));
      for (const tagId of ids) {
        if (!known.has(tagId)) throw new VaultError('TAG_NOT_FOUND', 'One of the tags no longer exists.');
      }
      entry.tags = ids;
      entry.updatedAt = now();
      await requestToPromise(tabStore.put(entry));
      return publicEntry(entry);
    });
  }

  /** Bulk tag assignment/removal in a single transaction (Task010). */
  async bulkTagTabs(ids, tagId, mode = 'add') {
    const idList = Array.isArray(ids) ? [...new Set(ids.filter((value) => typeof value === 'string' && value))] : [];
    if (!idList.length) return { updated: 0, missing: [] };
    return this._write(['tabs', 'tags'], async (tx) => {
      if (!(await requestToPromise(tx.objectStore('tags').get(tagId)))) {
        throw new VaultError('TAG_NOT_FOUND', 'That tag no longer exists.');
      }
      const tabStore = tx.objectStore('tabs');
      const timestamp = now();
      const missing = [];
      let updated = 0;
      for (const id of idList) {
        const entry = await requestToPromise(tabStore.get(id));
        if (!entry) {
          missing.push(id);
          continue;
        }
        const current = Array.isArray(entry.tags) ? entry.tags : [];
        const next =
          mode === 'remove'
            ? current.filter((tag) => tag !== tagId)
            : current.includes(tagId)
              ? current
              : [...current, tagId];
        if (next.length === current.length && mode !== 'remove') continue;
        entry.tags = next;
        entry.updatedAt = timestamp;
        await requestToPromise(tabStore.put(entry));
        updated += 1;
      }
      return { updated, missing };
    });
  }

  // ----------------------------------------------------- bulk ops (010/014)

  /**
   * Records that a saved tab was opened through CofreTabs (local-only
   * metadata for smart folders â€” never browser history). Legacy records
   * without `openedCount` become tracked starting at1.
   */
  async recordOpen(id) {
    if (!id) return null;
    return this._write(['tabs'], async (tx) => {
      const store = tx.objectStore('tabs');
      const entry = await requestToPromise(store.get(id));
      if (!entry) return null;
      entry.openedCount = (typeof entry.openedCount === 'number' ? entry.openedCount : 0) + 1;
      entry.lastOpenedAt = now();
      await requestToPromise(store.put(entry));
      return { openedCount: entry.openedCount, lastOpenedAt: entry.lastOpenedAt };
    });
  }

  /** Records an open by URL (used by the panel/service worker). */
  async recordOpenByUrl(url) {
    const urlKey = normalizePageUrl(url);
    if (!urlKey) return null;
    return this._write(['tabs'], async (tx) => {
      const store = tx.objectStore('tabs');
      const tabs = await this._allTabs(tx);
      const entry = tabs.find((candidate) => !candidate.deletedAt && candidate.urlKey === urlKey);
      if (!entry) return null;
      entry.openedCount = (typeof entry.openedCount === 'number' ? entry.openedCount : 0) + 1;
      entry.lastOpenedAt = now();
      await requestToPromise(store.put(entry));
      return { id: entry.id, openedCount: entry.openedCount, lastOpenedAt: entry.lastOpenedAt };
    });
  }

  /**
   * Applies one change set to many tabs in a single transaction.
   * Supported changes: folderId, favorite, readingStatus, readLater.
   * Returns per-id outcome so callers can report partial failures honestly.
   */
  async bulkUpdateTabs(ids, changes = {}) {
    const idList = Array.isArray(ids) ? [...new Set(ids.filter((value) => typeof value === 'string' && value))] : [];
    if (!idList.length) return { updated: 0, missing: [] };
    if (changes.readingStatus !== undefined && !READING_STATUSES.includes(changes.readingStatus)) {
      throw new VaultError('INVALID_STATUS', 'Unknown reading status.');
    }
    return this._write(['tabs', 'folders'], async (tx) => {
      const tabStore = tx.objectStore('tabs');
      const folderStore = tx.objectStore('folders');
      let targetFolder = null;
      if (typeof changes.folderId === 'string' && changes.folderId) {
        targetFolder = await requestToPromise(folderStore.get(changes.folderId));
        if (!targetFolder) throw new VaultError('FOLDER_NOT_FOUND', 'That folder no longer exists.');
        if (entryPrivacy(targetFolder) !== 'normal') {
          throw new VaultError(
            'PROTECTED_RECORD',
            'That folder is protected — unlock the Private Vault to move items into it.',
          );
        }
      }
      const timestamp = now();
      const missing = [];
      let updated = 0;
      let protectedSkipped = 0;
      for (const id of idList) {
        // Protected rows are never written by ordinary bulk operations (I-PLAIN).
        const probe = await requestToPromise(tabStore.get(id));
        if (probe && entryPrivacy(probe) !== 'normal') {
          protectedSkipped += 1;
          continue;
        }
        const entry = await requestToPromise(tabStore.get(id));
        if (!entry) {
          missing.push(id);
          continue;
        }
        if (targetFolder) {
          entry.folderId = targetFolder.id;
          entry.folderName = targetFolder.name;
        }
        if (changes.favorite !== undefined) entry.favorite = changes.favorite === true;
        if (changes.readingStatus !== undefined) entry.readingStatus = changes.readingStatus;
        if (changes.readLater !== undefined) entry.readLater = changes.readLater === true;
        entry.updatedAt = timestamp;
        await requestToPromise(tabStore.put(entry));
        updated += 1;
      }
      return { updated, missing, protectedSkipped };
    });
  }

  /** Moves many tabs to Trash in one transaction. */
  async bulkTrash(ids) {
    const idList = Array.isArray(ids) ? [...new Set(ids.filter((value) => typeof value === 'string' && value))] : [];
    if (!idList.length) return { trashed: 0, missing: [] };
    return this._write(['tabs'], async (tx) => {
      const store = tx.objectStore('tabs');
      const timestamp = now();
      const missing = [];
      let trashed = 0;
      for (const id of idList) {
        const entry = await requestToPromise(store.get(id));
        if (!entry) {
          missing.push(id);
          continue;
        }
        if (!entry.deletedAt) {
          entry.deletedAt = timestamp;
          entry.updatedAt = timestamp;
          await requestToPromise(store.put(entry));
          trashed += 1;
        }
      }
      return { trashed, missing };
    });
  }

  /** Restores many trashed tabs in one transaction (re-files missing folders). */
  async bulkRestore(ids) {
    const idList = Array.isArray(ids) ? [...new Set(ids.filter((value) => typeof value === 'string' && value))] : [];
    if (!idList.length) return { restored: 0, missing: [] };
    return this._write(['tabs', 'folders'], async (tx) => {
      const tabStore = tx.objectStore('tabs');
      const folderStore = tx.objectStore('folders');
      const folders = await this._allFolders(tx);
      const timestamp = now();
      const missing = [];
      let restored = 0;
      for (const id of idList) {
        const entry = await requestToPromise(tabStore.get(id));
        if (!entry) {
          missing.push(id);
          continue;
        }
        if (!entry.deletedAt) continue;
        let folder = entry.folderId ? await requestToPromise(folderStore.get(entry.folderId)) : null;
        if (!folder) {
          const classification = classifyUrl(entry.url);
          const folderKey = classification.ok ? classification.folderKey : entry.hostname || 'unknown';
          const folderName = classification.ok ? classification.folderName : entry.folderName || 'Unsorted';
          const materialized = findOrCreateFolder(folders, folderKey, folderName);
          folder = materialized.folder;
          if (materialized.created) {
            await requestToPromise(folderStore.add(folder));
            folders.push(folder);
          }
        }
        entry.folderId = folder.id;
        entry.folderName = folder.name;
        entry.deletedAt = null;
        entry.updatedAt = timestamp;
        await requestToPromise(tabStore.put(entry));
        restored += 1;
      }
      return { restored, missing };
    });
  }

  /** Permanently deletes many trashed tabs in one transaction (no undo). */
  async bulkDeleteForever(ids) {
    const idList = Array.isArray(ids) ? [...new Set(ids.filter((value) => typeof value === 'string' && value))] : [];
    if (!idList.length) return { deleted: 0, missing: [] };
    return this._write(['tabs', 'workspaces'], async (tx) => {
      const store = tx.objectStore('tabs');
      const missing = [];
      let deleted = 0;
      for (const id of idList) {
        const entry = await requestToPromise(store.get(id));
        if (!entry) {
          missing.push(id);
          continue;
        }
        await requestToPromise(store.delete(id));
        deleted += 1;
      }
      await this._reconcileWorkspaceRefs(tx, { tabIds: idList, folderIds: [] });
      return { deleted, missing };
    });
  }

  /**
   * Reverses a tag deletion in one transaction: re-creates the original tag
   * record (same id) and restores every previous association.
   */
  async restoreTag(tagRecord, associations = []) {
    if (!tagRecord || !tagRecord.id) throw new VaultError('INVALID_SNAPSHOT', 'Nothing to restore.');
    return this._write(['tags', 'tabs'], async (tx) => {
      const tagStore = tx.objectStore('tags');
      const tabStore = tx.objectStore('tabs');
      const existing = await requestToPromise(tagStore.get(tagRecord.id));
      if (existing) throw new VaultError('TAG_EXISTS', 'That tag was created again and could not be restored.');
      await requestToPromise(tagStore.put({ ...tagRecord }));
      let restored = 0;
      for (const item of associations || []) {
        const entry = await requestToPromise(tabStore.get(item.id));
        if (!entry) continue;
        entry.tags = Array.isArray(item.tags) ? [...item.tags] : [];
        entry.updatedAt = now();
        await requestToPromise(tabStore.put(entry));
        restored += 1;
      }
      return { tag: tagRecord.name, restoredTabs: restored };
    });
  }

  // ----------------------------------------------------- workspaces (019)

  async _allWorkspaces(tx) {
    return requestToPromise(tx.objectStore('workspaces').getAll());
  }

  async _allSessions(tx) {
    return requestToPromise(tx.objectStore('sessions').getAll());
  }

  /**
   * Reference safety: strips permanently removed tab/folder ids from every
   * workspace. Trash/restore never calls this, so associations survive both.
   */
  async _reconcileWorkspaceRefs(tx, { tabIds = [], folderIds = [] } = {}) {
    if (!tabIds.length && !folderIds.length) return 0;
    const store = tx.objectStore('workspaces');
    const workspaces = await this._allWorkspaces(tx);
    const badTabs = new Set(tabIds);
    const badFolders = new Set(folderIds);
    let updated = 0;
    for (const workspace of workspaces) {
      let changed = false;
      if (Array.isArray(workspace.tabIds) && workspace.tabIds.some((id) => badTabs.has(id))) {
        workspace.tabIds = workspace.tabIds.filter((id) => !badTabs.has(id));
        changed = true;
      }
      if (Array.isArray(workspace.folderIds) && workspace.folderIds.some((id) => badFolders.has(id))) {
        workspace.folderIds = workspace.folderIds.filter((id) => !badFolders.has(id));
        changed = true;
      }
      if (changed) {
        workspace.updatedAt = now();
        await requestToPromise(store.put(workspace));
        updated += 1;
      }
    }
    return updated;
  }

  publicWorkspace(workspace, extra = {}) {
    return {
      id: workspace.id,
      name: workspace.name,
      description: workspace.description || '',
      color: normalizeFolderColor(workspace.color),
      emoji: normalizeFolderEmoji(workspace.emoji),
      icon: normalizeFolderIcon(workspace.icon),
      tabIds: Array.isArray(workspace.tabIds) ? workspace.tabIds.filter((id) => typeof id === 'string') : [],
      folderIds: Array.isArray(workspace.folderIds)
        ? workspace.folderIds.filter((id) => typeof id === 'string')
        : [],
      createdAt: workspace.createdAt,
      updatedAt: workspace.updatedAt,
      ...extra,
    };
  }

  /** All workspaces with effective tab counts (direct + assigned folders). */
  async listWorkspaces() {
    return this._read(['workspaces', 'tabs', 'folders'], async (tx) => {
      const [workspaces, allTabs, allFolders] = await Promise.all([
        this._allWorkspaces(tx),
        this._allTabs(tx),
        this._allFolders(tx),
      ]);
      // Counts reflect the ordinary view only — ghost membership never shows.
      const tabs = allTabs.filter((entry) => entryPrivacy(entry) !== 'ghost');
      const folders = allFolders.filter((folder) => entryPrivacy(folder) !== 'ghost');
      return workspaces
        .sort((a, b) => a.createdAt - b.createdAt)
        .map((workspace) =>
          this.publicWorkspace(workspace, {
            tabCount: workspaceTabIds(workspace, folders, tabs)?.size ?? 0,
            folderCount: Array.isArray(workspace.folderIds) ? workspace.folderIds.length : 0,
          }),
        );
    });
  }

  async createWorkspace(input = {}) {
    const name = cleanText(String(input.name ?? ''), MAX_WORKSPACE_NAME).trim();
    if (!name) throw new VaultError('INVALID_NAME', 'Workspace names cannot be empty.');
    const description = cleanText(String(input.description ?? ''), MAX_WORKSPACE_DESCRIPTION).trim();
    return this._write(['workspaces'], async (tx) => {
      const store = tx.objectStore('workspaces');
      const existing = await this._allWorkspaces(tx);
      const clash = existing.find((workspace) => workspace.name.toLowerCase() === name.toLowerCase());
      if (clash) throw new VaultError('DUPLICATE_NAME', `A workspace is already called "${clash.name}".`);
      const timestamp = now();
      const workspace = {
        id: newId('workspace'),
        name,
        description,
        color: normalizeFolderColor(input.color),
        emoji: normalizeFolderEmoji(input.emoji),
        icon: normalizeFolderIcon(input.icon),
        tabIds: [],
        folderIds: [],
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await requestToPromise(store.add(workspace));
      return this.publicWorkspace(workspace, { tabCount: 0, folderCount: 0 });
    });
  }

  async updateWorkspace(id, changes = {}) {
    return this._write(['workspaces'], async (tx) => {
      const store = tx.objectStore('workspaces');
      const workspace = await requestToPromise(store.get(id));
      if (!workspace) throw new VaultError('WORKSPACE_NOT_FOUND', 'That workspace no longer exists.');
      if (Object.prototype.hasOwnProperty.call(changes, 'name')) {
        const name = cleanText(String(changes.name ?? ''), MAX_WORKSPACE_NAME).trim();
        if (!name) throw new VaultError('INVALID_NAME', 'Workspace names cannot be empty.');
        const clash = (await this._allWorkspaces(tx)).find(
          (other) => other.id !== id && other.name.toLowerCase() === name.toLowerCase(),
        );
        if (clash) throw new VaultError('DUPLICATE_NAME', `A workspace is already called "${clash.name}".`);
        workspace.name = name;
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'description')) {
        workspace.description = cleanText(String(changes.description ?? ''), MAX_WORKSPACE_DESCRIPTION).trim();
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'color')) {
        workspace.color = normalizeFolderColor(changes.color);
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'emoji')) {
        workspace.emoji = normalizeFolderEmoji(changes.emoji);
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'icon')) {
        workspace.icon = normalizeFolderIcon(changes.icon);
      }
      workspace.updatedAt = now();
      await requestToPromise(store.put(workspace));
      return this.publicWorkspace(workspace);
    });
  }

  /** Adds/removes tab and folder references (validated, capped). */
  async setWorkspaceMembership(id, changes = {}) {
    return this._write(['workspaces', 'tabs', 'folders'], async (tx) => {
      const store = tx.objectStore('workspaces');
      const workspace = await requestToPromise(store.get(id));
      if (!workspace) throw new VaultError('WORKSPACE_NOT_FOUND', 'That workspace no longer exists.');
      const tabStore = tx.objectStore('tabs');
      const folderStore = tx.objectStore('folders');

      const apply = async (listKey, addIds, removeIds, storeToCheck) => {
        const current = Array.isArray(workspace[listKey]) ? [...workspace[listKey]] : [];
        const remove = new Set(Array.isArray(removeIds) ? removeIds : []);
        const next = current.filter((entry) => !remove.has(entry));
        for (const addId of Array.isArray(addIds) ? addIds : []) {
          if (typeof addId !== 'string' || !addId || next.includes(addId)) continue;
          if (!(await requestToPromise(storeToCheck.get(addId)))) {
            throw new VaultError('NOT_FOUND', 'One of the selected items no longer exists.');
          }
          next.push(addId);
          if (next.length > 10_000) throw new VaultError('TOO_MANY', 'A workspace cannot reference that many items.');
        }
        workspace[listKey] = next;
      };

      await apply('tabIds', changes.addTabIds, changes.removeTabIds, tabStore);
      await apply('folderIds', changes.addFolderIds, changes.removeFolderIds, folderStore);
      workspace.updatedAt = now();
      await requestToPromise(store.put(workspace));
      return this.publicWorkspace(workspace);
    });
  }

  /** Deleting a workspace never touches its websites or folders. */
  async deleteWorkspace(id) {
    return this._write(['workspaces'], async (tx) => {
      const store = tx.objectStore('workspaces');
      const workspace = await requestToPromise(store.get(id));
      if (!workspace) throw new VaultError('WORKSPACE_NOT_FOUND', 'That workspace no longer exists.');
      await requestToPromise(store.delete(id));
      return { workspace: this.publicWorkspace(workspace) };
    });
  }

  /** Restores a workspace deleted in this session (same id, no duplicates). */
  async restoreWorkspace(workspace) {
    if (!workspace || !workspace.id) throw new VaultError('INVALID_SNAPSHOT', 'Nothing to restore.');
    return this._write(['workspaces'], async (tx) => {
      const store = tx.objectStore('workspaces');
      if (await requestToPromise(store.get(workspace.id))) {
        throw new VaultError('WORKSPACE_EXISTS', 'That workspace was created again and could not be restored.');
      }
      const record = { ...workspace };
      delete record.tabCount;
      delete record.folderCount;
      await requestToPromise(store.put(record));
      return this.publicWorkspace(record);
    });
  }

  // --------------------------------------------------------- sessions (020)

  publicSession(session) {
    return {
      id: session.id,
      name: session.name,
      description: session.description || '',
      workspaceId: session.workspaceId || null,
      entries: Array.isArray(session.entries) ? session.entries : [],
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
    };
  }

  async listSessions() {
    return this._read(['sessions'], async (tx) => {
      const sessions = await this._allSessions(tx);
      return sessions
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((session) => this.publicSession(session));
    });
  }

  async createSession(input = {}) {
    const normalized = normalizeSessionInput(input);
    if (!normalized.ok) throw new VaultError('INVALID_SESSION', normalized.error);
    return this._write(['sessions', 'workspaces'], async (tx) => {
      if (normalized.session.workspaceId) {
        const workspace = await requestToPromise(tx.objectStore('workspaces').get(normalized.session.workspaceId));
        if (!workspace) throw new VaultError('WORKSPACE_NOT_FOUND', 'That workspace no longer exists.');
      }
      const timestamp = now();
      const session = {
        id: newId('session'),
        ...normalized.session,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await requestToPromise(tx.objectStore('sessions').add(session));
      return this.publicSession(session);
    });
  }

  async updateSession(id, changes = {}) {
    return this._write(['sessions', 'workspaces'], async (tx) => {
      const store = tx.objectStore('sessions');
      const session = await requestToPromise(store.get(id));
      if (!session) throw new VaultError('SESSION_NOT_FOUND', 'That session no longer exists.');

      if (Object.prototype.hasOwnProperty.call(changes, 'entries')) {
        const normalized = normalizeSessionInput({
          name: session.name,
          description: session.description,
          workspaceId: session.workspaceId,
          entries: changes.entries,
        });
        if (!normalized.ok) throw new VaultError('INVALID_SESSION', normalized.error);
        session.entries = normalized.session.entries;
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'name')) {
        const normalized = normalizeSessionInput({ ...session, name: changes.name, entries: session.entries });
        if (!normalized.ok) throw new VaultError('INVALID_SESSION', normalized.error);
        session.name = normalized.session.name;
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'description')) {
        session.description = cleanText(String(changes.description ?? ''), MAX_SESSION_DESCRIPTION).trim();
      }
      if (Object.prototype.hasOwnProperty.call(changes, 'workspaceId')) {
        const workspaceId = changes.workspaceId || null;
        if (workspaceId) {
          const workspace = await requestToPromise(tx.objectStore('workspaces').get(workspaceId));
          if (!workspace) throw new VaultError('WORKSPACE_NOT_FOUND', 'That workspace no longer exists.');
        }
        session.workspaceId = workspaceId;
      }
      session.updatedAt = now();
      await requestToPromise(store.put(session));
      return this.publicSession(session);
    });
  }

  async deleteSession(id) {
    return this._write(['sessions'], async (tx) => {
      const store = tx.objectStore('sessions');
      const session = await requestToPromise(store.get(id));
      if (!session) throw new VaultError('SESSION_NOT_FOUND', 'That session no longer exists.');
      await requestToPromise(store.delete(id));
      return { session: this.publicSession(session) };
    });
  }

  /** Re-creates a session deleted in this session (same id, no duplicates). */
  async restoreSession(session) {
    if (!session || !session.id) throw new VaultError('INVALID_SNAPSHOT', 'Nothing to restore.');
    return this._write(['sessions'], async (tx) => {
      const store = tx.objectStore('sessions');
      if (await requestToPromise(store.get(session.id))) {
        throw new VaultError('SESSION_EXISTS', 'That session was created again and could not be restored.');
      }
      await requestToPromise(store.put({ ...session }));
      return this.publicSession(session);
    });
  }

  async duplicateSession(id) {
    return this._write(['sessions'], async (tx) => {
      const store = tx.objectStore('sessions');
      const session = await requestToPromise(store.get(id));
      if (!session) throw new VaultError('SESSION_NOT_FOUND', 'That session no longer exists.');
      const timestamp = now();
      const copy = {
        ...session,
        id: newId('session'),
        name: `${session.name} (copy)`.slice(0, MAX_SESSION_NAME),
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await requestToPromise(store.add(copy));
      return this.publicSession(copy);
    });
  }

  // ------------------------------------- activity / language / shortcuts

  /** Minimal local activity counters (whitelisted keys only, never telemetry). */
  async recordActivity(key, delta = 1) {
    const allowed = ['sessionsSaved', 'sessionsRestored', 'tabsSavedBulk', 'bookmarksImported'];
    if (!allowed.includes(key)) return null;
    return this._write(['meta'], async (tx) => {
      const store = tx.objectStore('meta');
      const row = await requestToPromise(store.get('activity'));
      let activity = {};
      try {
        const parsed = row ? JSON.parse(row.value) : null;
        if (parsed && typeof parsed === 'object') activity = parsed;
      } catch {
        activity = {};
      }
      activity[key] = (Number(activity[key]) || 0) + delta;
      await requestToPromise(store.put({ key: 'activity', value: JSON.stringify(activity) }));
      return activity;
    });
  }

  async getActivity() {
    try {
      const raw = await this.getMeta('activity');
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  /** Clears the optional activity counters without touching any records. */
  async resetActivity() {
    await this.setMeta('activity', JSON.stringify({}));
    return {};
  }

  async getLanguage() {
    try {
      const raw = await this.getMeta('language');
      return ['auto', 'en', 'es'].includes(raw) ? raw : 'auto';
    } catch {
      return 'auto';
    }
  }

  async setLanguage(lang) {
    if (!['auto', 'en', 'es'].includes(lang)) {
      throw new VaultError('INVALID_LANGUAGE', 'Unsupported language.');
    }
    await this.setMeta('language', lang);
    return lang;
  }

  /** Validated internal shortcut map (see lib/productivity.js). */
  async getShortcuts() {
    try {
      const raw = await this.getMeta('shortcuts');
      const parsed = raw ? JSON.parse(raw) : null;
      return validateShortcutMap(parsed && typeof parsed === 'object' ? parsed : {});
    } catch {
      return validateShortcutMap({});
    }
  }

  async setShortcuts(map = {}) {
    const validated = validateShortcutMap(map && typeof map === 'object' ? map : {});
    if (validated.conflicts.length) {
      throw new VaultError('SHORTCUT_CONFLICT', 'Two actions cannot share the same shortcut.');
    }
    await this.setMeta('shortcuts', JSON.stringify(validated.shortcuts));
    return validated;
  }

  /**
   * Removes exactly the records an import created (Task022 undo). Folders are
   * deleted deepest-first; workspace references are reconciled. Pre-existing
   * records are never touched because only imported ids are passed in.
   */
  async removeImportedRecords({ tabIds = [], folderIds = [] } = {}) {
    const tabs = Array.isArray(tabIds) ? tabIds.filter((id) => typeof id === 'string' && id) : [];
    const folders = Array.isArray(folderIds) ? folderIds.filter((id) => typeof id === 'string' && id) : [];
    if (!tabs.length && !folders.length) return { tabs: 0, folders: 0 };
    return this._write(['tabs', 'folders', 'workspaces'], async (tx) => {
      const tabStore = tx.objectStore('tabs');
      const folderStore = tx.objectStore('folders');
      let removedTabs = 0;
      for (const id of tabs) {
        if (await requestToPromise(tabStore.get(id))) {
          await requestToPromise(tabStore.delete(id));
          removedTabs += 1;
        }
      }
      const remaining = await this._allFolders(tx);
      const depthOf = (id) => {
        let depth = 1;
        let cursor = remaining.find((folder) => folder.id === id);
        const guard = new Set();
        while (cursor && cursor.parentId && !guard.has(cursor.id)) {
          guard.add(cursor.id);
          cursor = remaining.find((folder) => folder.id === cursor.parentId);
          depth += 1;
          if (depth > MAX_FOLDER_DEPTH + 2) break;
        }
        return depth;
      };
      let removedFolders = 0;
      const ordered = folders
        .map((id) => ({ id, depth: depthOf(id) }))
        .sort((a, b) => b.depth - a.depth);
      for (const item of ordered) {
        if (await requestToPromise(folderStore.get(item.id))) {
          await requestToPromise(folderStore.delete(item.id));
          removedFolders += 1;
        }
      }
      await this._reconcileWorkspaceRefs(tx, { tabIds: tabs, folderIds: folders });
      return { tabs: removedTabs, folders: removedFolders };
    });
  }

  /**
   * Raw rows for a folder subtree (self + descendant folders and their
   * tabs) — the authenticated orchestrator uses this to cascade protection.
   */
  async getFolderTreeRows(folderId) {
    return this._read(['tabs', 'folders'], async (tx) => {
      const [folders, tabs] = await Promise.all([this._allFolders(tx), this._allTabs(tx)]);
      const ids = new Set([folderId]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const folder of folders) {
          if (folder.parentId && ids.has(folder.parentId) && !ids.has(folder.id)) {
            ids.add(folder.id);
            grew = true;
          }
        }
      }
      return {
        folders: folders.filter((folder) => ids.has(folder.id)),
        tabs: tabs.filter((tab) => tab.folderId && ids.has(tab.folderId)),
      };
    });
  }

  /**
   * Raw protected rows for the authenticated private flows (unprotect reads).
   * scope: 'locked' | 'ghost' | 'protected' (both).
   */
  async listProtectedRows(scope = 'protected') {
    return this._read(['tabs', 'folders'], async (tx) => {
      const [folders, tabs] = await Promise.all([this._allFolders(tx), this._allTabs(tx)]);
      const match = (row) => {
        const privacy = entryPrivacy(row);
        if (scope === 'protected') return privacy !== 'normal';
        return privacy === scope;
      };
      return { folders: folders.filter(match), tabs: tabs.filter(match) };
    });
  }

  /**
   * Atomic privacy transitions (Tasks 031–034). ONE transaction — every
   * input is pre-validated before the first write (I-TRANSACTION), so an
   * interrupted migration never leaves a record half-protected.
   *
   * changes.tabs:    [{ id, privacy, encrypted, fields?, restoreWorkspaceIds? }]
   * changes.folders: [{ id, privacy, encrypted, fields? }]
   *  - privacy 'locked'|'ghost' requires a structurally valid ciphertext
   *    record and `fields` holding the SCRUBBED plaintext values.
   *  - privacy 'normal' requires encrypted === null and `fields` holding the
   *    restored plaintext values (from an authenticated decrypt).
   * Workspace references are stripped on protect and restored on unprotect.
   */
  async applyPrivacyChanges({ tabs = [], folders = [] } = {}) {
    const tabChanges = Array.isArray(tabs) ? tabs : [];
    const folderChanges = Array.isArray(folders) ? folders : [];
    const validate = (change, fieldsWhitelist, kind) => {
      const level = normalizePrivacyLevel(change.privacy);
      if (level === 'normal') {
        if (change.encrypted != null) {
          throw new VaultError('INVALID_ENCRYPTED', 'A normal record cannot carry encrypted content.');
        }
      } else {
        assertEncryptedRecord(change.encrypted);
      }
      const fields = change.fields && typeof change.fields === 'object' ? change.fields : {};
      for (const key of Object.keys(fields)) {
        if (!fieldsWhitelist.includes(key)) {
          throw new VaultError('INVALID_TAB', `Field "${key}" cannot be written by a privacy transition.`);
        }
      }
      if (kind === 'tab' && fields.tags !== undefined && !Array.isArray(fields.tags)) {
        throw new VaultError('INVALID_TAB', 'Tag lists must be arrays.');
      }
      return { level, fields };
    };
    const validatedTabs = tabChanges.map((change) => ({ change, ...validate(change, TAB_PROTECTED_FIELDS, 'tab') }));
    const validatedFolders = folderChanges.map((change) => ({
      change,
      ...validate(change, FOLDER_PROTECTED_FIELDS, 'folder'),
    }));

    return this._write(['tabs', 'folders', 'workspaces'], async (tx) => {
      const tabStore = tx.objectStore('tabs');
      const folderStore = tx.objectStore('folders');
      const wsStore = tx.objectStore('workspaces');
      const workspaces = await this._allWorkspaces(tx);

      for (const { change, level, fields } of validatedFolders) {
        const folder = await requestToPromise(folderStore.get(change.id));
        if (!folder) throw new VaultError('FOLDER_NOT_FOUND', 'That folder no longer exists.');
        Object.assign(folder, fields);
        if (level === 'normal') {
          delete folder.encrypted;
          delete folder.privacy;
        } else {
          folder.privacy = level;
          folder.encrypted = change.encrypted;
        }
        if (level !== 'normal') {
          // Strip plaintext workspace membership for protected folders.
          for (const workspace of workspaces) {
            if (Array.isArray(workspace.folderIds) && workspace.folderIds.includes(folder.id)) {
              workspace.folderIds = workspace.folderIds.filter((id) => id !== folder.id);
              workspace.updatedAt = now();
              await requestToPromise(wsStore.put(workspace));
            }
          }
        } else if (Array.isArray(change.restoreWorkspaceIds)) {
          for (const workspace of workspaces) {
            if (
              change.restoreWorkspaceIds.includes(workspace.id) &&
              Array.isArray(workspace.folderIds) &&
              !workspace.folderIds.includes(folder.id)
            ) {
              workspace.folderIds = [...workspace.folderIds, folder.id];
              workspace.updatedAt = now();
              await requestToPromise(wsStore.put(workspace));
            }
          }
        }
        folder.updatedAt = now();
        await requestToPromise(folderStore.put(folder));
      }

      for (const { change, level, fields } of validatedTabs) {
        const entry = await requestToPromise(tabStore.get(change.id));
        if (!entry) throw new VaultError('NOT_FOUND', 'That saved tab no longer exists.');
        Object.assign(entry, fields);
        if (level === 'normal') {
          delete entry.encrypted;
          delete entry.privacy; // legacy-normal shape (entryPrivacy → 'normal')
        } else {
          entry.privacy = level;
          entry.encrypted = change.encrypted;
        }
        if (level !== 'normal') {
          for (const workspace of workspaces) {
            if (Array.isArray(workspace.tabIds) && workspace.tabIds.includes(entry.id)) {
              workspace.tabIds = workspace.tabIds.filter((id) => id !== entry.id);
              workspace.updatedAt = now();
              await requestToPromise(wsStore.put(workspace));
            }
          }
        } else if (Array.isArray(change.restoreWorkspaceIds)) {
          for (const workspace of workspaces) {
            if (
              change.restoreWorkspaceIds.includes(workspace.id) &&
              Array.isArray(workspace.tabIds) &&
              !workspace.tabIds.includes(entry.id)
            ) {
              workspace.tabIds = [...workspace.tabIds, entry.id];
              workspace.updatedAt = now();
              await requestToPromise(wsStore.put(workspace));
            }
          }
        }
        entry.updatedAt = now();
        await requestToPromise(tabStore.put(entry));
      }

      return { tabs: validatedTabs.length, folders: validatedFolders.length };
    });
  }

  /**
   * Creates a record directly in a protected state (single transaction) —
   * used by the authenticated ghost interface so new private content never
   * exists as plaintext, even for an instant.
   */
  async createProtectedTab({ id = null, folderId = null, privacy, encrypted, createdAt = null } = {}) {
    const level = normalizePrivacyLevel(privacy);
    if (level === 'normal') throw new VaultError('INVALID_TAB', 'Use saveTab for normal records.');
    assertEncryptedRecord(encrypted);
    // The caller encrypts under this exact id first (AAD binds the id), so
    // the id must be chosen BEFORE the ciphertext exists.
    if (typeof id !== 'string' || !id) {
      throw new VaultError('INVALID_TAB', 'Protected records need a pre-generated id.');
    }
    return this._write(['tabs', 'folders'], async (tx) => {
      const tabStore = tx.objectStore('tabs');
      const folderStore = tx.objectStore('folders');
      let resolvedFolderId = null;
      let folderPrivacy = 'normal';
      if (typeof folderId === 'string' && folderId) {
        const folder = await requestToPromise(folderStore.get(folderId));
        if (!folder) throw new VaultError('FOLDER_NOT_FOUND', 'That folder no longer exists.');
        folderPrivacy = entryPrivacy(folder);
        resolvedFolderId = folder.id;
      }
      if (level === 'ghost' && folderPrivacy !== 'ghost') {
        throw new VaultError('PROTECTED_RECORD', 'Ghost pages must live in a Ghost folder.');
      }
      if (folderPrivacy === 'ghost' && level !== 'ghost') {
        throw new VaultError('PROTECTED_RECORD', 'Pages inside a Ghost folder stay in Ghost Mode.');
      }
      const timestamp = typeof createdAt === 'number' ? createdAt : now();
      const record = {
        id,
        title: '',
        url: '',
        urlKey: '',
        hostname: '',
        folderId: resolvedFolderId,
        folderName: '',
        note: '',
        faviconUrl: '',
        favorite: false,
        tags: [],
        sortOrder: null,
        readingStatus: 'unread',
        readLater: false,
        lastOpenedAt: null,
        openedCount: null,
        privacy: level,
        encrypted,
        createdAt: timestamp,
        updatedAt: timestamp,
        deletedAt: null,
      };
      await requestToPromise(tabStore.add(record));
      return publicEntry(record, { includeEncrypted: true });
    });
  }

  async exportBackup(appVersion = '1.0.0', { includePrivate = false } = {}) {
    const { folders, tabs, protectedTabs, protectedFolders, tags, workspaces, sessions } = await this._read(
      ['tabs', 'folders', 'tags', 'workspaces', 'sessions'],
      async (tx) => {
        const allFolders = await this._allFolders(tx);
        const allTabs = await this._allTabs(tx);
        const isProtected = (row) => entryPrivacy(row) !== 'normal';
        // Top-level rows are ALWAYS normal records; protected rows travel
        // only inside the encrypted privateVault section (Task 039).
        return {
          folders: allFolders.filter((row) => !isProtected(row)),
          tabs: allTabs.filter((row) => !isProtected(row)),
          protectedTabs: includePrivate ? allTabs.filter(isProtected) : [],
          protectedFolders: includePrivate ? allFolders.filter(isProtected) : [],
          tags: await this._allTags(tx),
          workspaces: await this._allWorkspaces(tx),
          sessions: await this._allSessions(tx),
        };
      },
    );
    let privateVault = null;
    if (includePrivate) {
      try {
        const raw = await this.getMeta('privateVault');
        const config = raw ? JSON.parse(raw) : null;
        if (config) {
          privateVault = { config, tabs: protectedTabs, folders: protectedFolders };
        }
      } catch {
        privateVault = null;
      }
    }
    const [smartRaw, theme, accents, density, language, shortcuts, activity] = await Promise.all([
      this.getMeta('smartFolders').catch(() => null),
      this.getMeta('theme').catch(() => null),
      this.getMeta('accents').catch(() => null),
      this.getMeta('density').catch(() => null),
      this.getMeta('language').catch(() => null),
      this.getMeta('shortcuts').catch(() => null),
      this.getMeta('activity').catch(() => null),
    ]);
    let smartFolders = [];
    try {
      const parsed = smartRaw ? JSON.parse(smartRaw) : [];
      if (Array.isArray(parsed)) smartFolders = parsed;
    } catch {
      smartFolders = [];
    }
    let shortcutMap = {};
    try {
      const parsed = shortcuts ? JSON.parse(shortcuts) : null;
      if (parsed && typeof parsed === 'object') shortcutMap = validateShortcutMap(parsed).shortcuts;
    } catch {
      shortcutMap = {};
    }
    let activityMap = {};
    try {
      const parsed = activity ? JSON.parse(activity) : null;
      if (parsed && typeof parsed === 'object') activityMap = parsed;
    } catch {
      activityMap = {};
    }
    const appearance = theme ? { theme, accents, density } : null;
    return buildBackup({
      folders,
      tabs,
      tags,
      smartFolders,
      workspaces,
      sessions,
      privateVault,
      language: ['auto', 'en', 'es'].includes(language) ? language : 'auto',
      shortcuts: shortcutMap,
      activity: activityMap,
      appearance,
      appVersion,
    });
  }

  async importBackup(payload, mode = 'merge', { includePrivate = false } = {}) {
    if (mode !== 'merge' && mode !== 'replace') {
      throw new VaultError('INVALID_MODE', 'Choose either merge or replace.');
    }
    const normalized = normalizeBackupData(payload);
    const timestamp = now();

    // Private Vault restore policy (Task 039): ciphertext encrypted under
    // unknown keys is never silently mixed. The caller has already proven
    // decryptability (pre-flight auth) before passing includePrivate.
    const hasPrivate = Boolean(normalized.privateVault);
    const importPrivate = hasPrivate && includePrivate;
    const incomingConfig = hasPrivate ? normalized.privateVault.config : null;
    if (importPrivate) {
      const storedRaw = await this.getMeta('privateVault').catch(() => null);
      const storedConfig = storedRaw ? JSON.parse(storedRaw) : null;
      if (mode === 'merge') {
        const sameVault =
          storedConfig &&
          incomingConfig &&
          storedConfig.kdf?.salt === incomingConfig.kdf?.salt &&
          storedConfig.wrap?.ct === incomingConfig.wrap?.ct;
        if (!sameVault) {
          throw new VaultError(
            'PRIVATE_POLICY',
            'This backup carries a different Private Vault. Choose REPLACE to switch to it (merge would mix ciphertext under different keys).',
          );
        }
      } else {
        // Replace rewrites the vault config first: it was authenticated in
        // the caller's pre-flight, so a later failure cannot orphan records
        // under a lost key (the new config matches the incoming rows).
        await this.setMeta('privateVault', JSON.stringify(incomingConfig));
      }
    }

    const result = await this._write(['tabs', 'folders', 'tags', 'workspaces', 'sessions'], async (tx) => {
      const tabStore = tx.objectStore('tabs');
      const folderStore = tx.objectStore('folders');
      const tagStore = tx.objectStore('tags');
      const workspaceStore = tx.objectStore('workspaces');
      const sessionStore = tx.objectStore('sessions');

      let existingTabs = await this._allTabs(tx);
      let existingFolders = await this._allFolders(tx);
      let existingTags = await this._allTags(tx);
      let removedExisting = 0;

      if (mode === 'replace') {
        // An ordinary replace never destroys protected records; a complete
        // replace (importPrivate) swaps them for the backup's rows.
        const wipe = (row) => importPrivate || entryPrivacy(row) === 'normal';
        for (const entry of existingTabs) {
          if (wipe(entry)) {
            await requestToPromise(tabStore.delete(entry.id));
            removedExisting += 1;
          }
        }
        for (const folder of existingFolders) {
          if (wipe(folder)) await requestToPromise(folderStore.delete(folder.id));
        }
        for (const tag of existingTags) await requestToPromise(tagStore.delete(tag.id));
        for (const workspace of await this._allWorkspaces(tx)) {
          await requestToPromise(workspaceStore.delete(workspace.id));
        }
        for (const session of await this._allSessions(tx)) {
          await requestToPromise(sessionStore.delete(session.id));
        }
        existingTabs = (await this._allTabs(tx)).filter((row) => entryPrivacy(row) !== 'normal');
        existingFolders = (await this._allFolders(tx)).filter((row) => entryPrivacy(row) !== 'normal');
        existingTags = [];
      }

      // Tags first: merge by case-insensitive name so associations survive.
      const tagIdMap = new Map(); // normalized-import id -> stored id
      const tagsByLower = new Map(existingTags.map((tag) => [tag.nameLower, tag]));
      let tagsImported = 0;
      for (const importedTag of normalized.tags) {
        const lower = importedTag.name.toLowerCase();
        const existing = tagsByLower.get(lower);
        if (existing) {
          tagIdMap.set(importedTag.id, existing.id);
          continue;
        }
        const tag = {
          id: newId('tag'),
          name: importedTag.name,
          nameLower: lower,
          color: importedTag.color ?? null,
          createdAt: importedTag.createdAt,
        };
        await requestToPromise(tagStore.add(tag));
        existingTags.push(tag);
        tagsByLower.set(lower, tag);
        tagIdMap.set(importedTag.id, tag.id);
        tagsImported += 1;
      }

      const activeUrlKeys = new Set(existingTabs.filter((entry) => !entry.deletedAt).map((entry) => entry.urlKey));
      const trashedUrlKeys = new Set(existingTabs.filter((entry) => Boolean(entry.deletedAt)).map((entry) => entry.urlKey));
      const foldersByKey = new Map(existingFolders.map((folder) => [folder.key, folder]));
      const folderIdMap = new Map();
      const createdFolderIds = new Set();
      let foldersCreated = 0;

      for (const importedFolder of normalized.folders) {
        const existing = foldersByKey.get(importedFolder.key);
        if (existing) {
          // Existing organization wins on merge; hierarchy is not overwritten.
          folderIdMap.set(importedFolder.id, existing.id);
          continue;
        }
        const duplicateName = existingFolders.some(
          (folder) => folder.name.toLowerCase() === importedFolder.name.toLowerCase(),
        );
        const folder = {
          id: newId('folder'),
          key: importedFolder.key,
          name: duplicateName ? uniqueFolderName(importedFolder.name, existingFolders, importedFolder.key) : importedFolder.name,
          type: importedFolder.type === 'custom' ? 'custom' : 'site',
          parentId: null, // linked in the hierarchy pass below
          sortOrder: importedFolder.sortOrder,
          pinned: importedFolder.pinned === true,
          pinnedOrder: importedFolder.pinnedOrder,
          icon: importedFolder.icon,
          color: importedFolder.color,
          emoji: importedFolder.emoji,
          createdAt: importedFolder.createdAt,
          updatedAt: timestamp,
        };
        await requestToPromise(folderStore.add(folder));
        existingFolders.push(folder);
        foldersByKey.set(folder.key, folder);
        folderIdMap.set(importedFolder.id, folder.id);
        createdFolderIds.add(folder.id);
        foldersCreated += 1;
      }

      // Hierarchy pass: link created folders to their mapped parents, then
      // sanitize the combined tree (dangling/cycle/depth -> root repair).
      for (const importedFolder of normalized.folders) {
        const targetId = folderIdMap.get(importedFolder.id);
        if (!targetId || !createdFolderIds.has(targetId)) continue; // merged folders keep their hierarchy
        const record = existingFolders.find((folder) => folder.id === targetId);
        if (!record) continue;
        record.parentId = importedFolder.parentId ? folderIdMap.get(importedFolder.parentId) ?? null : null;
        if (record.parentId === record.id) record.parentId = null;
      }
      sanitizeHierarchy(existingFolders);
      for (const folder of existingFolders) {
        if (!createdFolderIds.has(folder.id)) continue;
        await requestToPromise(folderStore.put(folder));
      }

      let imported = 0;
      let skipped = 0;
      const tabIdMap = new Map(); // normalized-import id -> stored id

      for (const raw of normalized.tabs) {
        const key = raw.urlKey;
        if (raw.deletedAt && trashedUrlKeys.has(key)) {
          const existing = existingTabs.find((tab) => tab.urlKey === key && Boolean(tab.deletedAt));
          if (existing) tabIdMap.set(raw.id, existing.id); // membership maps to the kept record
          skipped += 1;
          continue;
        }
        if (!raw.deletedAt && activeUrlKeys.has(key)) {
          const existing = existingTabs.find((tab) => tab.urlKey === key && !tab.deletedAt);
          if (existing) tabIdMap.set(raw.id, existing.id);
          skipped += 1;
          continue;
        }

        let folder = raw.folderId ? existingFolders.find((candidate) => candidate.id === folderIdMap.get(raw.folderId)) : null;
        if (!folder && raw.deletedAt && raw.folderId) {
          // Trashed entries may reference a folder that was deleted; keep a
          // friendly label but re-file it on restore.
          folder = { id: '', name: raw.folderName || 'Unsorted' };
        }
        if (!folder) {
          const classification = classifyUrl(raw.url);
          const folderKey = classification.ok ? classification.folderKey : raw.hostname || 'unknown';
          const folderName = classification.ok ? classification.folderName : raw.folderName || 'Unsorted';
          const materialized = findOrCreateFolder(existingFolders, folderKey, folderName);
          folder = materialized.folder;
          if (materialized.created) {
            await requestToPromise(folderStore.add(folder));
            existingFolders.push(folder);
            foldersByKey.set(folder.key, folder);
            foldersCreated += 1;
          }
        }

        const nowTs = timestamp;
        const entry = {
          id: newId('tab'),
          title: raw.title,
          url: raw.url,
          urlKey: key,
          hostname: raw.hostname,
          folderId: folder.id,
          folderName: folder.name,
          faviconUrl: raw.faviconUrl,
          note: raw.note,
          favorite: raw.favorite === true,
          tags: (raw.tags || []).map((tagId) => tagIdMap.get(tagId)).filter(Boolean),
          sortOrder: raw.sortOrder,
          readingStatus: raw.readingStatus,
          readLater: raw.readLater,
          lastOpenedAt: raw.lastOpenedAt,
          openedCount: raw.openedCount,
          createdAt: raw.createdAt,
          updatedAt: safeTimestamp(raw.updatedAt, nowTs),
          deletedAt: raw.deletedAt,
        };
        await requestToPromise(tabStore.add(entry));
        tabIdMap.set(raw.id, entry.id);
        if (entry.deletedAt) {
          trashedUrlKeys.add(key);
        } else {
          activeUrlKeys.add(key);
        }
        imported += 1;
      }

      // ---- Private Vault rows (Task 039): arrive already scrubbed and
      // encrypted; ids dedupe on merge, replace starts from a clean slate.
      let privateTabsImported = 0;
      let privateFoldersImported = 0;
      if (importPrivate) {
        const existingIds = new Set(existingTabs.map((row) => row.id));
        for (const raw of normalized.privateVault.tabs) {
          let id = raw.id;
          if (existingIds.has(id)) {
            if (mode === 'merge') continue;
            id = newId('tab');
          }
          await requestToPromise(tabStore.add({ ...raw, id }));
          existingIds.add(id);
          privateTabsImported += 1;
        }
        const existingFolderIds = new Set(existingFolders.map((row) => row.id));
        for (const raw of normalized.privateVault.folders) {
          let id = raw.id;
          if (existingFolderIds.has(id)) {
            if (mode === 'merge') continue;
            id = newId('folder');
          }
          await requestToPromise(folderStore.add({ ...raw, id }));
          existingFolderIds.add(id);
          privateFoldersImported += 1;
        }
      }

      // ---- sessions (Task020): URL snapshots, validated, id-deduped ------
      const existingSessionIds = new Set((await this._allSessions(tx)).map((session) => session.id));
      let sessionsImported = 0;
      for (const raw of normalized.sessions) {
        if (mode === 'merge' && existingSessionIds.has(raw.id)) continue;
        const normalizedSession = normalizeSessionInput({
          name: raw.name,
          description: raw.description,
          workspaceId: raw.workspaceId,
          entries: raw.entries,
        });
        if (!normalizedSession.ok) continue; // invalid sessions are skipped, never fatal
        const session = {
          id: existingSessionIds.has(raw.id) ? newId('session') : raw.id,
          ...normalizedSession.session,
          workspaceId: null, // linked below once workspaces exist
          rawWorkspaceId: raw.workspaceId || null,
          createdAt: raw.createdAt,
          updatedAt: raw.updatedAt,
        };
        await requestToPromise(sessionStore.add(session));
        existingSessionIds.add(session.id);
        sessionsImported += 1;
      }

      // ---- workspaces (Task019): references remapped to stored ids -------
      const storedTabs = await this._allTabs(tx); // includes tabs imported above
      const existingWorkspaceIds = new Set((await this._allWorkspaces(tx)).map((workspace) => workspace.id));
      const workspaceIdByRaw = new Map(); // raw workspace id -> stored id
      let workspacesImported = 0;
      for (const raw of normalized.workspaces) {
        let finalId;
        if (mode === 'merge' && existingWorkspaceIds.has(raw.id)) {
          finalId = raw.id; // merge keeps the existing workspace of the same id
        } else if (existingWorkspaceIds.has(raw.id)) {
          finalId = newId('workspace');
        } else {
          finalId = raw.id;
        }
        const workspace = {
          id: finalId,
          name: raw.name,
          description: raw.description || '',
          color: raw.color ?? null,
          emoji: raw.emoji ?? null,
          icon: raw.icon ?? null,
          tabIds: (raw.tabIds || [])
            .map((tabId) => tabIdMap.get(tabId))
            .filter((tabId) => tabId && storedTabs.some((tab) => tab.id === tabId)),
          folderIds: (raw.folderIds || [])
            .map((folderId) => folderIdMap.get(folderId))
            .filter((folderId) => folderId && existingFolders.some((folder) => folder.id === folderId)),
          createdAt: raw.createdAt,
          updatedAt: raw.updatedAt,
        };
        if (!(mode === 'merge' && existingWorkspaceIds.has(raw.id))) {
          await requestToPromise(workspaceStore.add(workspace));
          existingWorkspaceIds.add(workspace.id);
          workspacesImported += 1;
        }
        workspaceIdByRaw.set(raw.id, finalId);
      }

      // Link sessions to their stored workspace (by raw reference), then drop
      // the temporary link field.
      for (const session of await this._allSessions(tx)) {
        if (session.rawWorkspaceId === undefined) continue;
        const mapped = workspaceIdByRaw.get(session.rawWorkspaceId) ?? null;
        delete session.rawWorkspaceId;
        session.workspaceId = mapped;
        await requestToPromise(sessionStore.put(session));
      }

      return {
        mode,
        imported,
        skipped,
        foldersCreated,
        removedExisting,
        tagsImported,
        tagsStored: existingTags.length,
        sessionsImported,
        workspacesImported,
        privateTabsImported,
        privateFoldersImported,
      };
    });

    // Smart folders live in meta (definitions, not records). Replace overwrites;
    // merge appends only definitions whose ids are not present yet.
    const importedSmart = normalized.smartFolders;
    let storedSmart = [];
    if (mode === 'merge') {
      try {
        const current = await this.getMeta('smartFolders');
        const parsed = current ? JSON.parse(current) : [];
        if (Array.isArray(parsed)) storedSmart = parsed;
      } catch {
        storedSmart = [];
      }
    }
    const byId = new Map(storedSmart.map((def) => [def.id, def]));
    for (const def of importedSmart) {
      if (!def.id || byId.has(def.id)) continue;
      byId.set(def.id, def);
      storedSmart.push(def);
    }
    await this.setMeta('smartFolders', JSON.stringify(storedSmart));

    // Appearance snapshot: restored only by a full "replace" import so a
    // merge never changes the current session's theme/accent/density.
    if (mode === 'replace' && normalized.appearance) {
      await this.setMeta('theme', normalized.appearance.theme);
      await this.setMeta('accents', JSON.stringify(normalized.appearance.accents));
      await this.setMeta('density', normalized.appearance.density);
    }

    // Language, shortcuts and activity (Task024/025/026): restored fully by
    // a replace import; a merge only fills keys that are not set yet, so an
    // import can never silently rewrite the user's current preferences.
    if (mode === 'replace') {
      if (normalized.language) await this.setMeta('language', normalized.language);
      await this.setMeta('shortcuts', JSON.stringify(normalized.shortcuts || {}));
      await this.setMeta('activity', JSON.stringify(normalized.activity || {}));
    } else {
      if (normalized.language && !(await this.getMeta('language'))) {
        await this.setMeta('language', normalized.language);
      }
      if (!(await this.getMeta('shortcuts')) && normalized.shortcuts) {
        await this.setMeta('shortcuts', JSON.stringify(normalized.shortcuts));
      }
      if (!(await this.getMeta('activity')) && normalized.activity) {
        await this.setMeta('activity', JSON.stringify(normalized.activity));
      }
    }

    return { ...result, smartFolders: storedSmart.length };
  }

  async importBackupText(text, mode = 'merge') {
    return this.importBackup(parseBackupText(text), mode);
  }

  /** Small key/value store for extension-local settings (e.g. the theme). */
  async getMeta(key) {
    if (typeof key !== 'string' || !key) return null;
    return this._read(['meta'], async (tx) => {
      const row = await requestToPromise(tx.objectStore('meta').get(key));
      return row ? row.value ?? null : null;
    });
  }

  async setMeta(key, value) {
    if (typeof key !== 'string' || !key) throw new VaultError('INVALID_KEY', 'Meta keys must be non-empty strings.');
    return this._write(['meta'], async (tx) => {
      await requestToPromise(tx.objectStore('meta').put({ key, value }));
      return { key, value };
    });
  }

  /** Used by tests and by a future "reset vault" action. Not exposed in v1 UI. */
  async clearAll({ includeProtected = false } = {}) {
    return this._write(['tabs', 'folders'], async (tx) => {
      const tabs = (await this._allTabs(tx)).filter(
        (entry) => includeProtected || entryPrivacy(entry) === 'normal',
      );
      const folders = (await this._allFolders(tx)).filter(
        (folder) => includeProtected || entryPrivacy(folder) === 'normal',
      );
      for (const entry of tabs) await requestToPromise(tx.objectStore('tabs').delete(entry.id));
      for (const folder of folders) await requestToPromise(tx.objectStore('folders').delete(folder.id));
      return { tabs: tabs.length, folders: folders.length };
    });
  }
}

// ------------------------------------------------------------------ helpers

function upgradeDatabase(db, oldVersion, versionTx = null) {
  if (oldVersion < 1) {
    const tabs = db.createObjectStore('tabs', { keyPath: 'id' });
    tabs.createIndex('by_urlKey', 'urlKey', { unique: false });
    tabs.createIndex('by_folderId', 'folderId', { unique: false });
    tabs.createIndex('by_createdAt', 'createdAt', { unique: false });
    tabs.createIndex('by_deletedAt', 'deletedAt', { unique: false });

    const folders = db.createObjectStore('folders', { keyPath: 'id' });
    folders.createIndex('by_key', 'key', { unique: true });
    folders.createIndex('by_name', 'name', { unique: false });

    const meta = db.createObjectStore('meta', { keyPath: 'key' });
    meta.put({ key: 'schemaVersion', value: SCHEMA_VERSION });
  }
  // Schema 2 (Organization Update): tags store only. Additive and guarded so
  // the migration is idempotent and never touches existing rows. The meta
  // bookkeeping goes through the versionchange transaction (spec-portable â€”
  // `db.objectStore()` is not available during upgrade in every IndexedDB
  // implementation).
  if (oldVersion < 2 && !db.objectStoreNames.contains('tags')) {
    db.createObjectStore('tags', { keyPath: 'id' });
    if (oldVersion >= 1 && db.objectStoreNames.contains('meta') && versionTx) {
      versionTx.objectStore('meta').put({ key: 'schemaVersion', value: SCHEMA_VERSION });
    }
  }
  // Schema 3 (Productivity Update): workspaces + sessions stores. Same
  // guarded, additive, idempotent contract â€” no existing row is rewritten.
  if (oldVersion < 3) {
    if (!db.objectStoreNames.contains('workspaces')) db.createObjectStore('workspaces', { keyPath: 'id' });
    if (!db.objectStoreNames.contains('sessions')) db.createObjectStore('sessions', { keyPath: 'id' });
    if (oldVersion >= 1 && db.objectStoreNames.contains('meta') && versionTx) {
      versionTx.objectStore('meta').put({ key: 'schemaVersion', value: SCHEMA_VERSION });
    }
  }
  // Future schema migrations go here, one guarded block per version.
}

function findOrCreateFolder(folders, key, desiredName) {
  const existing = folders.find((folder) => folder.key === key);
  if (existing) return { folder: existing, created: false };

  const timestamp = now();
  const name = uniqueFolderName(desiredName, folders, key);
  const folder = {
    id: newId('folder'),
    key,
    name,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  return { folder, created: true };
}

function uniqueFolderName(base, folders, key) {
  const desired = cleanFolderName(base) || 'Unsorted';
  const taken = new Set(folders.map((folder) => folder.name.toLowerCase()));
  if (!taken.has(desired.toLowerCase())) return desired;

  const withDomain = cleanFolderName(`${desired} (${key})`);
  if (!taken.has(withDomain.toLowerCase())) return withDomain;

  for (let i = 2; i < 50; i += 1) {
    const candidate = cleanFolderName(`${desired} ${i}`);
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return cleanFolderName(`${desired} ${newId('x').slice(-6)}`);
}

function tokenize(query) {
  return String(query ?? '')
    .toLowerCase()
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean)
    .slice(0, 12);
}

function matchesTokens(entry, tokens) {
  const haystack = [
    entry.title,
    entry.url,
    entry.hostname,
    entry.folderName,
    entry.note,
  ]
    .join('\n')
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

function sortEntries(entries, sort) {
  const copy = [...entries];
  switch (sort) {
    case 'oldest':
      return copy.sort((a, b) => a.createdAt - b.createdAt);
    case 'title':
      return copy.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
    case 'folder':
      return copy.sort(
        (a, b) =>
          (a.folderName || '').localeCompare(b.folderName || '', undefined, { sensitivity: 'base' }) ||
          b.createdAt - a.createdAt,
      );
    case 'manual':
      // Explicit manual order (drag/reorder); unordered records keep recency.
      return copy.sort((a, b) => {
        const ao = typeof a.sortOrder === 'number' ? a.sortOrder : Number.MAX_SAFE_INTEGER;
        const bo = typeof b.sortOrder === 'number' ? b.sortOrder : Number.MAX_SAFE_INTEGER;
        return ao - bo || b.createdAt - a.createdAt;
      });
    case 'newest':
    default:
      return copy.sort((a, b) => b.createdAt - a.createdAt);
  }
}

function decorateFolders(folders, tabs, { includeEncrypted = false } = {}) {
  const counts = new Map();
  const lastSaved = new Map();
  for (const entry of tabs) {
    if (entry.deletedAt) continue;
    if (!entry.folderId) continue;
    counts.set(entry.folderId, (counts.get(entry.folderId) ?? 0) + 1);
    const previous = lastSaved.get(entry.folderId) ?? 0;
    if (entry.createdAt > previous) lastSaved.set(entry.folderId, entry.createdAt);
  }
  // Manual order (sortOrder, nulls last) then name — the same comparator the
  // sidebar tree and DnD reordering use, so every folder surface agrees.
  return sortFolderSiblings(
    folders.map((folder) => ({
      ...publicFolder(folder, { includeEncrypted }),
      count: counts.get(folder.id) ?? 0,
      lastSavedAt: lastSaved.get(folder.id) ?? null,
    })),
  );
}

/** Prepends the virtual Favorites collection to a decorated folder list. */
function withFavoritesFolder(decoratedFolders, tabs) {
  const favoriteEntries = tabs.filter((entry) => !entry.deletedAt && entry.favorite === true);
  const favorites = {
    id: FAVORITES_FOLDER_ID,
    key: FAVORITES_KEY,
    name: FAVORITES_NAME,
    type: 'favorites',
    createdAt: 0,
    updatedAt: null,
    count: favoriteEntries.length,
    lastSavedAt: favoriteEntries.length
      ? Math.max(...favoriteEntries.map((entry) => entry.createdAt))
      : null,
  };
  return [favorites, ...decoratedFolders];
}

// ----------------------------------------------------- privacy levels (005)

export const PRIVACY_LEVELS = ['normal', 'locked', 'ghost'];

/** Legacy records without the field are normal. */
export function entryPrivacy(entry) {
  return PRIVACY_LEVELS.includes(entry && entry.privacy) ? entry.privacy : 'normal';
}

/** 'normal' scope = normal + locked (locked shows as a placeholder);
 *  'ghost' scope = ghost records only. Enforced at the storage layer (I-GHOST). */
function inPrivacyScope(entry, scope) {
  const privacy = entryPrivacy(entry);
  return scope === 'ghost' ? privacy === 'ghost' : privacy !== 'ghost';
}

function normalizePrivacyScope(value) {
  return value === 'ghost' ? 'ghost' : 'normal';
}

/** Structural check for ciphertext records stored on protected rows. */
function assertEncryptedRecord(rec) {
  const ok =
    rec &&
    typeof rec === 'object' &&
    rec.v === 1 &&
    rec.alg === 'A256GCM' &&
    typeof rec.iv === 'string' &&
    typeof rec.ct === 'string';
  if (!ok) throw new VaultError('INVALID_ENCRYPTED', 'That encrypted record is not valid.');
  return rec;
}

function normalizePrivacyLevel(value) {
  return PRIVACY_LEVELS.includes(value) ? value : 'normal';
}

/** Plaintext scrub values for protected records (Tasks 031/032). */
export const TAB_SCRUB = Object.freeze({
  title: '',
  url: '',
  urlKey: '',
  hostname: '',
  folderName: '',
  note: '',
  faviconUrl: '',
  tags: [],
  readingStatus: 'unread',
  readLater: false,
  favorite: false,
  openedCount: null,
  lastOpenedAt: null,
});
const FOLDER_SCRUB = Object.freeze({ name: '', color: null, emoji: null, icon: null });
export const TAB_PROTECTED_FIELDS = Object.freeze(Object.keys(TAB_SCRUB));
export const FOLDER_PROTECTED_FIELDS = Object.freeze(Object.keys(FOLDER_SCRUB));

function publicFolder(folder, { includeEncrypted = false } = {}) {
  return {
    id: folder.id,
    key: folder.key,
    name: folder.name,
    type: folder.type === 'custom' ? 'custom' : folder.id === FAVORITES_FOLDER_ID ? 'favorites' : 'site',
    // Optional customization (Task 004). Missing on legacy records -> null.
    color: normalizeFolderColor(folder.color),
    emoji: normalizeFolderEmoji(folder.emoji),
    // Organization (Task 007/011): null parent = root; null order = natural.
    parentId: typeof folder.parentId === 'string' && folder.parentId ? folder.parentId : null,
    sortOrder: typeof folder.sortOrder === 'number' ? folder.sortOrder : null,
    pinned: folder.pinned === true,
    pinnedOrder: typeof folder.pinnedOrder === 'number' ? folder.pinnedOrder : null,
    icon: normalizeFolderIcon(folder.icon),
    createdAt: folder.createdAt,
    updatedAt: folder.updatedAt,
    count: folder.count ?? 0,
    lastSavedAt: folder.lastSavedAt ?? null,
    privacy: entryPrivacy(folder),
    // Ciphertext only leaves storage for the authenticated ghost surface.
    ...(includeEncrypted && folder.encrypted ? { encrypted: folder.encrypted } : {}),
  };
}

function publicEntry(entry, { includeEncrypted = false } = {}) {
  return {
    id: entry.id,
    title: entry.title,
    url: entry.url,
    urlKey: entry.urlKey,
    hostname: entry.hostname,
    folderId: entry.folderId,
    folderName: entry.folderName,
    faviconUrl: entry.faviconUrl,
    note: entry.note,
    favorite: entry.favorite === true,
    // Organization metadata (Tasks 008/012/013): legacy records normalize to
    // safe defaults; openedCount null marks "unknown history" (pre-tracking).
    tags: Array.isArray(entry.tags) ? entry.tags.filter((id) => typeof id === 'string') : [],
    sortOrder: typeof entry.sortOrder === 'number' ? entry.sortOrder : null,
    readingStatus: READING_STATUSES.includes(entry.readingStatus) ? entry.readingStatus : 'unread',
    readLater: entry.readLater === true,
    lastOpenedAt: typeof entry.lastOpenedAt === 'number' ? entry.lastOpenedAt : null,
    openedCount: typeof entry.openedCount === 'number' ? entry.openedCount : null,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    deletedAt: entry.deletedAt ?? null,
    privacy: entryPrivacy(entry),
    ...(includeEncrypted && entry.encrypted ? { encrypted: entry.encrypted } : {}),
  };
}

let sharedVault = null;

/** Shared instance for the current extension context (worker or page). */
export function getVault() {
  if (!sharedVault) sharedVault = new Vault();
  return sharedVault;
}
