import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';

import { Vault, VaultError } from '../src/storage/vault.js';
import { BACKUP_SCHEMA_VERSION, buildBackup, normalizeBackupData } from '../src/lib/backup.js';

let counter = 0;

async function freshVault() {
  counter += 1;
  const factory = new IDBFactory();
  const vault = new Vault({ indexedDB: factory, dbName: `cofretabs-prod-${counter}-${Date.now()}` });
  await vault.init();
  return { vault, factory };
}

// -------------------------------------------------------------- workspaces

test('workspace CRUD enforces unique names and validates appearance', async () => {
  const { vault } = await freshVault();
  const ws = await vault.createWorkspace({ name: 'Game Development', description: 'jam tabs' });
  assert.equal(ws.name, 'Game Development');
  assert.deepEqual(ws.tabIds, []);
  assert.equal(ws.tabCount, 0);

  await assert.rejects(
    () => vault.createWorkspace({ name: 'game development' }),
    (error) => error.code === 'DUPLICATE_NAME',
  );
  await assert.rejects(() => vault.createWorkspace({ name: '   ' }), (error) => error.code === 'INVALID_NAME');

  await vault.updateWorkspace(ws.id, { name: 'Gamedev', color: '#3366ff', icon: 'gaming' });
  const list = await vault.listWorkspaces();
  assert.equal(list[0].name, 'Gamedev');
  assert.equal(list[0].color, '#3366ff');
  assert.equal(list[0].icon, 'gaming');

  await assert.rejects(
    () => vault.updateWorkspace('ghost', { name: 'X' }),
    (error) => error.code === 'WORKSPACE_NOT_FOUND',
  );
  await vault.close();
});

test('workspace membership references canonical records and counts effectively', async () => {
  const { vault } = await freshVault();
  const ws = await vault.createWorkspace({ name: 'University' });
  const parent = await vault.createFolder('Course');
  const child = await vault.createFolder('Week1', { parentId: parent.id });
  const { entry: direct } = await vault.saveTab({ url: 'https://uni.example.edu/portal', title: 'Portal' });
  const { entry: nested } = await vault.saveTab({ url: 'https://uni.example.edu/w1', title: 'Week 1' });
  await vault.updateTab(nested.id, { folderId: child.id });

  await vault.setWorkspaceMembership(ws.id, {
    addTabIds: [direct.id],
    addFolderIds: [parent.id],
  });
  // Unknown references are rejected without partial writes.
  await assert.rejects(
    () => vault.setWorkspaceMembership(ws.id, { addTabIds: ['ghost'] }),
    (error) => error instanceof VaultError && error.code === 'NOT_FOUND',
  );

  const [listed] = await vault.listWorkspaces();
  assert.equal(listed.tabCount, 2, 'direct member + tab inside assigned folder subtree');
  assert.equal(listed.folderCount, 1);

  // The library view is scoped to the workspace without copying records.
  const scoped = await vault.getLibrary({ workspaceId: ws.id });
  assert.deepEqual(scoped.items.map((tab) => tab.id).sort(), [direct.id, nested.id].sort());
  assert.equal(scoped.workspace.id, ws.id);
  assert.ok(scoped.folders.every((folder) => folder.id !== '__favorites__'), 'virtual Favorites is global only');
  const global = await vault.getLibrary({});
  assert.equal(global.items.length, 2);
  assert.ok(global.folders.some((folder) => folder.id === '__favorites__'));

  await vault.setWorkspaceMembership(ws.id, { removeTabIds: [direct.id] });
  const after = await vault.getLibrary({ workspaceId: ws.id });
  assert.deepEqual(after.items.map((tab) => tab.id), [nested.id]);
  await vault.close();
});

test('workspace deletion never deletes its websites or folders; refs reconcile on permanent delete', async () => {
  const { vault } = await freshVault();
  const ws = await vault.createWorkspace({ name: 'Work' });
  const folder = await vault.createFolder('Proj');
  const { entry } = await vault.saveTab({ url: 'https://work.example.com/a', title: 'A' });
  await vault.updateTab(entry.id, { folderId: folder.id });
  await vault.setWorkspaceMembership(ws.id, { addTabIds: [entry.id], addFolderIds: [folder.id] });

  // Deleting the workspace keeps every website and folder.
  const { workspace } = await vault.deleteWorkspace(ws.id);
  assert.equal(workspace.id, ws.id);
  assert.equal((await vault.getTab(entry.id)).id, entry.id);
  assert.ok((await vault.listFolders()).some((f) => f.id === folder.id));
  // Undo restores the same record.
  await vault.restoreWorkspace(workspace);
  assert.equal((await vault.listWorkspaces())[0].id, ws.id);

  // Permanent tab deletion reconciles references; Trash does not.
  await vault.setWorkspaceMembership(ws.id, { addTabIds: [entry.id] });
  await vault.moveToTrash(entry.id);
  let [listed] = await vault.listWorkspaces();
  assert.deepEqual(listed.tabIds, [entry.id], 'trash keeps associations');
  await vault.restoreTab(entry.id);
  [listed] = await vault.listWorkspaces();
  assert.deepEqual(listed.tabIds, [entry.id], 'restore keeps associations');

  await vault.moveToTrash(entry.id);
  await vault.deleteForever(entry.id);
  [listed] = await vault.listWorkspaces();
  assert.deepEqual(listed.tabIds, [], 'permanent delete reconciles refs');

  // Folder deletion reconciles folder references but keeps tab references
  // (the tabs are only trashed, not destroyed).
  await vault.setWorkspaceMembership(ws.id, { addFolderIds: [folder.id], addTabIds: [] });
  await vault.deleteFolder(folder.id);
  [listed] = await vault.listWorkspaces();
  assert.deepEqual(listed.folderIds, []);
  await vault.close();
});

// ---------------------------------------------------------------- sessions

test('session lifecycle: create, list, edit, duplicate, delete', async () => {
  const { vault } = await freshVault();
  const ws = await vault.createWorkspace({ name: 'Research' });
  const session = await vault.createSession({
    name: 'Godot docs pass',
    description: 'reading',
    workspaceId: ws.id,
    entries: [
      { url: 'https://docs.godotengine.org/', title: 'Godot', pinned: true, active: true },
      { url: 'https://example.com/other', title: 'Other' },
    ],
  });
  assert.equal(session.entries.length, 2);
  assert.equal(session.workspaceId, ws.id);

  await assert.rejects(
    () => vault.createSession({ name: 'Bad', entries: [{ url: 'chrome://settings' }] }),
    (error) => error.code === 'INVALID_SESSION',
  );
  await assert.rejects(
    () => vault.createSession({ name: 'Bad ws', workspaceId: 'ghost', entries: [{ url: 'https://a.test' }] }),
    (error) => error.code === 'WORKSPACE_NOT_FOUND',
  );

  const renamed = await vault.updateSession(session.id, { name: 'Godot docs pass v2', description: '' });
  assert.equal(renamed.name, 'Godot docs pass v2');

  // Editing entries re-validates every URL.
  const trimmed = await vault.updateSession(session.id, {
    entries: [
      { url: 'https://docs.godotengine.org/', title: 'Godot' },
      { url: 'about:blank', title: 'nope' },
    ],
  });
  assert.equal(trimmed.entries.length, 1, 'unsupported entries dropped on edit');

  const copy = await vault.duplicateSession(session.id);
  assert.notEqual(copy.id, session.id);
  assert.match(copy.name, /\(copy\)$/);
  assert.equal(copy.entries.length, 1);

  const sessions = await vault.listSessions();
  assert.equal(sessions.length, 2);

  const { session: deleted } = await vault.deleteSession(session.id);
  assert.equal(deleted.id, session.id);
  assert.equal((await vault.listSessions()).length, 1);
  await vault.close();
});

// ------------------------------------------- activity / language / shortcuts

test('activity counters only accept whitelisted local keys', async () => {
  const { vault } = await freshVault();
  assert.deepEqual(await vault.getActivity(), {});
  await vault.recordActivity('sessionsSaved');
  await vault.recordActivity('sessionsSaved');
  await vault.recordActivity('bookmarksImported', 5);
  assert.equal(await vault.recordActivity('evil-key', 99), null, 'unknown keys ignored');
  const activity = await vault.getActivity();
  assert.equal(activity.sessionsSaved, 2);
  assert.equal(activity.bookmarksImported, 5);
  assert.equal(activity['evil-key'], undefined);
  await vault.close();
});

test('language preference validates and persists; shortcuts validate and reject conflicts', async () => {
  const { vault } = await freshVault();
  assert.equal(await vault.getLanguage(), 'auto');
  await vault.setLanguage('es');
  assert.equal(await vault.getLanguage(), 'es');
  await assert.rejects(() => vault.setLanguage('fr'), (error) => error.code === 'INVALID_LANGUAGE');

  const saved = await vault.getShortcuts();
  assert.ok(saved.shortcuts.palette, 'defaults apply when nothing is stored');
  assert.equal(saved.conflicts.length, 0);

  await vault.setShortcuts({ palette: 'alt+shift+a', search: 'alt+shift+s' });
  const updated = await vault.getShortcuts();
  assert.equal(updated.shortcuts.palette, 'alt+shift+a');
  assert.equal(updated.shortcuts.search, 'alt+shift+s');

  await assert.rejects(
    () => vault.setShortcuts({ palette: 'ctrl+shift+m', multiSave: 'ctrl+shift+m' }),
    (error) => error.code === 'SHORTCUT_CONFLICT',
  );
  // Reserved browser combos never persist: validation falls back to default.
  await vault.setShortcuts({ palette: 'ctrl+t' });
  const afterReserved = await vault.getShortcuts();
  assert.notEqual(afterReserved.shortcuts.palette, 'ctrl+t', 'reserved combo not stored');
  assert.equal(afterReserved.shortcuts.palette, 'ctrl+shift+k', 'default restored instead');
  await vault.close();
});

test('panel snapshot supports workspace scoping', async () => {
  const { vault } = await freshVault();
  const ws = await vault.createWorkspace({ name: 'Scoped' });
  const folder = await vault.createFolder('InWS');
  const { entry: inside } = await vault.saveTab({ url: 'https://in.example.com/a', title: 'Inside' });
  await vault.updateTab(inside.id, { folderId: folder.id });
  const { entry: outside } = await vault.saveTab({ url: 'https://out.example.com/b', title: 'Outside' });
  await vault.setWorkspaceMembership(ws.id, { addFolderIds: [folder.id] });

  const scoped = await vault.getPanelSnapshot(10, 60, { workspaceId: ws.id });
  assert.equal(scoped.workspace.id, ws.id);
  assert.deepEqual(scoped.recent.map((tab) => tab.id), [inside.id]);
  assert.ok(scoped.folders.some((f) => f.id === folder.id));
  assert.ok(!scoped.folders.some((f) => f.id === '__favorites__'));

  const global = await vault.getPanelSnapshot(10, 60, {});
  assert.equal(global.recent.length, 2);
  assert.equal(global.workspace, null);
  await vault.close();
});

// ------------------------------------------------- schema + backup (v3)

test('a version-1 database upgrades to schema3 with workspaces and sessions', async () => {
  const factory = new IDBFactory();
  const dbName = `cofretabs-legacy3-${Date.now()}`;
  const legacyDb = await new Promise((resolve, reject) => {
    const request = factory.open(dbName, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      const tabs = db.createObjectStore('tabs', { keyPath: 'id' });
      tabs.createIndex('by_urlKey', 'urlKey', { unique: false });
      tabs.createIndex('by_folderId', 'folderId', { unique: false });
      tabs.createIndex('by_createdAt', 'createdAt', { unique: false });
      tabs.createIndex('by_deletedAt', 'deletedAt', { unique: false });
      const folders = db.createObjectStore('folders', { keyPath: 'id' });
      folders.createIndex('by_key', 'key', { unique: true });
      folders.createIndex('by_name', 'name', { unique: false });
      db.createObjectStore('meta', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const now = Date.now();
  await new Promise((resolve, reject) => {
    const tx = legacyDb.transaction(['tabs'], 'readwrite');
    tx.objectStore('tabs').put({
      id: 'legacy-tab',
      title: 'Legacy',
      url: 'https://example.com/legacy',
      urlKey: 'https://example.com/legacy',
      hostname: 'example.com',
      folderId: '',
      folderName: 'Example',
      faviconUrl: '',
      note: '',
      favorite: false,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  legacyDb.close();

  const vault = new Vault({ indexedDB: factory, dbName });
  await vault.init();
  const workspace = await vault.createWorkspace({ name: 'Migrated' });
  const session = await vault.createSession({
    name: 'After migration',
    entries: [{ url: 'https://example.com/legacy', title: 'Legacy' }],
  });
  assert.ok(workspace.id);
  assert.ok(session.id);
  const lib = await vault.getLibrary({});
  assert.equal(lib.stats.active, 1, 'legacy rows survive');
  await vault.close();
});

test('backup schema v4 round-trips workspaces, sessions and preferences', async () => {
  const { vault } = await freshVault();
  const ws = await vault.createWorkspace({ name: 'Backup WS', description: 'desc', color: '#123456' });
  const folder = await vault.createFolder('Member');
  const { entry } = await vault.saveTab({ url: 'https://bk.example.com/x', title: 'X' });
  await vault.updateTab(entry.id, { folderId: folder.id });
  await vault.setWorkspaceMembership(ws.id, { addTabIds: [entry.id], addFolderIds: [folder.id] });
  await vault.createSession({
    name: 'BK session',
    workspaceId: ws.id,
    entries: [{ url: 'https://bk.example.com/x', title: 'X', pinned: true }],
  });
  await vault.setLanguage('es');
  await vault.setShortcuts({ palette: 'alt+shift+a' });
  await vault.recordActivity('sessionsSaved');

  const backup = await vault.exportBackup('1.4.0');
  assert.equal(backup.schemaVersion, BACKUP_SCHEMA_VERSION);
  assert.equal(backup.schemaVersion, BACKUP_SCHEMA_VERSION);
  assert.equal(backup.workspaces.length, 1);
  assert.equal(backup.sessions.length, 1);
  assert.equal(backup.language, 'es');
  assert.equal(backup.shortcuts.palette, 'alt+shift+a');
  assert.equal(backup.activity.sessionsSaved, 1);

  // Full restore into a clean vault preserves everything.
  const clean = new Vault({ indexedDB: new IDBFactory(), dbName: `cofretabs-restore-${Date.now()}` });
  await clean.init();
  const result = await clean.importBackup(JSON.parse(JSON.stringify(backup)), 'replace');
  assert.equal(result.workspacesImported, 1);
  assert.equal(result.sessionsImported, 1);
  const [restoredWs] = await clean.listWorkspaces();
  assert.equal(restoredWs.name, 'Backup WS');
  assert.equal(restoredWs.color, '#123456');
  assert.equal(restoredWs.folderIds.length, 1, 'folder membership remapped');
  assert.equal(restoredWs.tabIds.length, 1, 'tab membership remapped');
  assert.equal(restoredWs.tabCount, 1, 'membership points at the restored tab');
  const [restoredSession] = await clean.listSessions();
  assert.equal(restoredSession.name, 'BK session');
  assert.equal(restoredSession.workspaceId, restoredWs.id, 'session linked to restored workspace');
  assert.equal(restoredSession.entries[0].pinned, true);
  assert.equal(await clean.getLanguage(), 'es');
  assert.equal((await clean.getShortcuts()).shortcuts.palette, 'alt+shift+a');
  assert.equal((await clean.getActivity()).sessionsSaved, 1);
  await clean.close();

  // Legacy v2-shaped payload (no productivity fields) still imports.
  const legacy = normalizeBackupData({
    format: 'cofretabs-backup',
    schemaVersion: 2,
    tabs: [
      {
        id: 't1',
        title: 'Old',
        url: 'https://old.example.com/',
        hostname: 'old.example.com',
        folderId: '',
        folderName: 'Old',
        createdAt: now2(),
        updatedAt: now2(),
        deletedAt: null,
      },
    ],
    folders: [],
  });
  assert.deepEqual(legacy.workspaces, []);
  assert.deepEqual(legacy.sessions, []);
  assert.equal(legacy.language, 'auto');

  // Newer schema versions are refused clearly.
  assert.throws(
    () => normalizeBackupData({ ...backup, schemaVersion: BACKUP_SCHEMA_VERSION + 1 }),
    (error) => error.code === 'INCOMPATIBLE_SCHEMA',
  );
  await vault.close();
});

function now2() {
  return Date.now();
}

test('invalid workspaces and sessions are skipped, valid rows still import', () => {
  const normalized = normalizeBackupData({
    format: 'cofretabs-backup',
    schemaVersion: 3,
    tabs: [],
    folders: [],
    workspaces: [{ id: 'w-ok', name: 'Good' }, { id: 'w-bad', name: '   ' }, 'not-an-object'],
    sessions: [
      { id: 's-ok', name: 'Good session', entries: [{ url: 'https://a.test', title: 'A' }] },
      { id: 's-bad', name: 'No entries', entries: [] },
    ],
  });
  assert.equal(normalized.workspaces.length, 1);
  assert.equal(normalized.workspaces[0].id, 'w-ok');
  assert.equal(normalized.sessions.length, 1);
  assert.equal(normalized.sessions[0].id, 's-ok');
});

test('buildBackup still accepts minimal input (v1-style call sites)', () => {
  const backup = buildBackup({ folders: [], tabs: [] });
  assert.equal(backup.schemaVersion, BACKUP_SCHEMA_VERSION);
  assert.deepEqual(backup.workspaces, []);
  assert.deepEqual(backup.sessions, []);
  assert.equal(backup.language, 'auto');
  assert.deepEqual(backup.activity, {
    sessionsSaved: 0,
    sessionsRestored: 0,
    tabsSavedBulk: 0,
    bookmarksImported: 0,
  });
});

test('saveTab honours an explicit destination folder (multi-save/bookmark import)', async () => {
  const { vault } = await freshVault();
  const folder = await vault.createFolder('Imported');
  const result = await vault.saveTab({
    url: 'https://dest.example.com/a',
    title: 'A',
    folderId: folder.id,
  });
  assert.equal(result.duplicate, false);
  assert.equal(result.entry.folderId, folder.id);
  assert.equal(result.entry.folderName, 'Imported');
  const folders = await vault.listFolders();
  assert.ok(!folders.some((f) => f.key === 'dest.example.com'), 'automatic domain folder not created');

  await assert.rejects(
    () => vault.saveTab({ url: 'https://dest.example.com/b', title: 'B', folderId: 'ghost' }),
    (error) => error.code === 'FOLDER_NOT_FOUND',
  );
  await vault.close();
});

test('removeImportedRecords deletes only the ids an import created', async () => {
  const { vault } = await freshVault();
  // Pre-existing records that must survive the undo.
  const keepFolder = await vault.createFolder('Keep');
  const { entry: keepTab } = await vault.saveTab({ url: 'https://keep.example.com/', title: 'Keep' });
  await vault.updateTab(keepTab.id, { folderId: keepFolder.id });

  // "Imported" records: a nested folder pair and two tabs.
  const root = await vault.createFolder('Imported root');
  const child = await vault.createFolder('Imported child', { parentId: root.id });
  const { entry: a } = await vault.saveTab({ url: 'https://imp.example.com/a', title: 'A', folderId: child.id });
  const { entry: b } = await vault.saveTab({ url: 'https://imp.example.com/b', title: 'B' });

  const removed = await vault.removeImportedRecords({
    tabIds: [a.id, b.id],
    folderIds: [root.id, child.id],
  });
  assert.equal(removed.tabs, 2);
  assert.equal(removed.folders, 2);

  assert.equal(await vault.getTab(a.id).then((t) => t).catch(() => null), null);
  const folders = await vault.listFolders();
  assert.ok(!folders.some((f) => f.id === root.id || f.id === child.id));
  // Pre-existing records untouched.
  assert.equal((await vault.getTab(keepTab.id)).id, keepTab.id);
  assert.ok(folders.some((f) => f.id === keepFolder.id));
  await vault.close();
});
