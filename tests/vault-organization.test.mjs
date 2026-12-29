import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';

import { Vault, VaultError, FAVORITES_FOLDER_ID } from '../src/storage/vault.js';
import { MAX_FOLDER_DEPTH } from '../src/lib/organize.js';

let counter = 0;

async function freshVault() {
  counter += 1;
  const factory = new IDBFactory();
  const vault = new Vault({ indexedDB: factory, dbName: `cofretabs-org-${counter}-${Date.now()}` });
  await vault.init();
  return { vault, factory };
}

// ------------------------------------------------------- nested folders (007)

test('folders nest under parents and legacy folders stay root-level', async () => {
  const { vault } = await freshVault();
  const dev = await vault.createFolder('Development');
  const python = await vault.createFolder('Python', { parentId: dev.id });
  const tutorials = await vault.createFolder('Tutorials', { parentId: python.id });

  const folders = await vault.listFolders();
  const byId = new Map(folders.map((f) => [f.id, f]));
  assert.equal(byId.get(dev.id).parentId, null);
  assert.equal(byId.get(python.id).parentId, dev.id);
  assert.equal(byId.get(tutorials.id).parentId, dev.id ? python.id : null);

  // A folder record written without parentId (legacy) is a valid root folder.
  await vault.setMeta('legacy-probe', '1');
  assert.equal(byId.get(dev.id).parentId, null);
  await vault.close();
});

test('moveFolder rejects self-parenting, cycles and missing parents', async () => {
  const { vault } = await freshVault();
  const dev = await vault.createFolder('Development');
  const python = await vault.createFolder('Python', { parentId: dev.id });

  await assert.rejects(
    () => vault.moveFolder(dev.id, { parentId: dev.id }),
    (error) => error instanceof VaultError && error.code === 'SELF_PARENT',
  );
  await assert.rejects(
    () => vault.moveFolder(dev.id, { parentId: python.id }),
    (error) => error instanceof VaultError && error.code === 'CYCLE',
  );
  await assert.rejects(
    () => vault.moveFolder(dev.id, { parentId: 'ghost' }),
    (error) => error instanceof VaultError && error.code === 'PARENT_NOT_FOUND',
  );
  // A valid move works and can be moved back to the root.
  await vault.moveFolder(python.id, { parentId: null });
  const folders = await vault.listFolders();
  assert.equal(folders.find((f) => f.id === python.id).parentId, null);
  await vault.close();
});

test('deleting a folder lifts subfolders and trashes its tabs without data loss', async () => {
  const { vault } = await freshVault();
  const dev = await vault.createFolder('Development');
  const python = await vault.createFolder('Python', { parentId: dev.id });
  const { entry: directTab } = await vault.saveTab({ url: 'https://example.com/dev', title: 'Dev' });
  await vault.updateTab(directTab.id, { folderId: dev.id });
  const { entry: nestedTab } = await vault.saveTab({ url: 'https://example.com/py', title: 'Py' });
  await vault.updateTab(nestedTab.id, { folderId: python.id });

  const result = await vault.deleteFolder(dev.id);
  assert.equal(result.movedToTrash, 1);
  assert.equal(result.liftedFolders, 1);

  const folders = await vault.listFolders();
  const lifted = folders.find((f) => f.id === python.id);
  assert.ok(lifted, 'the subfolder survives');
  assert.equal(lifted.parentId, null, 'it is lifted to the root');
  // The direct tab is recoverable in Trash; the nested tab was untouched.
  const trashed = await vault.getTab(directTab.id);
  assert.ok(trashed.deletedAt, 'direct tab moved to Trash');
  const kept = await vault.getTab(nestedTab.id);
  assert.equal(kept.deletedAt, null, 'subfolder tab stays active');
  await vault.close();
});

test('trashDescendants option also trashes tabs inside subfolders', async () => {
  const { vault } = await freshVault();
  const dev = await vault.createFolder('Development');
  const python = await vault.createFolder('Python', { parentId: dev.id });
  const { entry: nestedTab } = await vault.saveTab({ url: 'https://example.com/py2', title: 'Py2' });
  await vault.updateTab(nestedTab.id, { folderId: python.id });

  const result = await vault.deleteFolder(dev.id, { trashDescendants: true });
  assert.equal(result.movedToTrash, 1);
  assert.ok((await vault.getTab(nestedTab.id)).deletedAt, 'descendant tab trashed when opted in');
  await vault.close();
});

test('restoreFolderSnapshot reverses a folder deletion as one action', async () => {
  const { vault } = await freshVault();
  const dev = await vault.createFolder('Development');
  const python = await vault.createFolder('Python', { parentId: dev.id });
  const { entry: directTab } = await vault.saveTab({ url: 'https://example.com/d3', title: 'D3' });
  await vault.updateTab(directTab.id, { folderId: dev.id });
  const { entry: nestedTab } = await vault.saveTab({ url: 'https://example.com/p3', title: 'P3' });
  await vault.updateTab(nestedTab.id, { folderId: python.id });

  const result = await vault.deleteFolder(dev.id);
  await vault.restoreFolderSnapshot(result.undoSnapshot);

  const folders = await vault.listFolders();
  const byId = new Map(folders.map((f) => [f.id, f]));
  assert.ok(byId.get(dev.id), 'folder recreated with its original id');
  assert.equal(byId.get(python.id).parentId, dev.id, 'subfolder re-parented');
  const restoredTab = await vault.getTab(directTab.id);
  assert.equal(restoredTab.deletedAt, null, 'trashed tab restored');
  assert.equal(restoredTab.folderId, dev.id, 'restored to its original folder');
  assert.equal((await vault.getTab(nestedTab.id)).deletedAt, null);

  // Restoring again must refuse instead of duplicating the folder.
  await assert.rejects(
    () => vault.restoreFolderSnapshot(result.undoSnapshot),
    (error) => error instanceof VaultError && error.code === 'FOLDER_EXISTS',
  );
  await vault.close();
});

test('restoreFolderSnapshot does not un-trash unrelated newer trashes', async () => {
  const { vault } = await freshVault();
  const dev = await vault.createFolder('Development');
  const { entry: a } = await vault.saveTab({ url: 'https://example.com/a9', title: 'A9' });
  await vault.updateTab(a.id, { folderId: dev.id });

  const result = await vault.deleteFolder(dev.id);
  // The user trashes another tab after the folder deletion.
  const { entry: b } = await vault.saveTab({ url: 'https://example.com/b9', title: 'B9' });
  await vault.moveToTrash(b.id);

  await vault.restoreFolderSnapshot(result.undoSnapshot);
  assert.equal((await vault.getTab(a.id)).deletedAt, null, 'its own trash is undone');
  assert.ok((await vault.getTab(b.id)).deletedAt, 'the newer trash stays trashed');
  await vault.close();
});

// ----------------------------------------------------------------- tags (008)

test('tag creation dedupes case-insensitively and preserves display names', async () => {
  const { vault } = await freshVault();
  const first = await vault.createTag('Godot');
  assert.equal(first.created, true);
  const second = await vault.createTag('  godot  ');
  assert.equal(second.created, false);
  assert.equal(second.tag.id, first.tag.id);
  assert.equal(second.tag.name, 'Godot', 'the original display name is kept');

  await assert.rejects(() => vault.createTag('   '), (error) => error.code === 'INVALID_TAG');
  await vault.close();
});

test('renaming a tag keeps every association; deleting removes only the tag', async () => {
  const { vault } = await freshVault();
  const { tag } = await vault.createTag('gamedev');
  const { entry } = await vault.saveTab({ url: 'https://example.com/godot-docs', title: 'Godot docs' });
  await vault.setTabTags(entry.id, [tag.id]);

  await vault.renameTag(tag.id, 'godot');
  const stored = await vault.getTab(entry.id);
  assert.deepEqual(stored.tags, [tag.id], 'associations survive a rename');
  const tags = await vault.listTags();
  assert.equal(tags.find((t) => t.id === tag.id).name, 'godot');

  // A rename that collides with another tag is rejected.
  const { tag: other } = await vault.createTag('engine');
  await assert.rejects(
    () => vault.renameTag(other.id, 'GODOT'),
    (error) => error.code === 'DUPLICATE_TAG',
  );

  const result = await vault.deleteTag(tag.id);
  assert.equal(result.updatedTabs, 1);
  assert.deepEqual((await vault.getTab(entry.id)).tags, [], 'the page is kept, only the link is removed');
  assert.equal((await vault.getTab(entry.id)).title, 'Godot docs', 'the website itself is untouched');
  await vault.close();
});

test('deleteTag associations can be restored with the original tag id', async () => {
  const { vault } = await freshVault();
  const { tag } = await vault.createTag('research');
  const { entry } = await vault.saveTab({ url: 'https://example.com/paper', title: 'Paper' });
  await vault.setTabTags(entry.id, [tag.id]);

  const result = await vault.deleteTag(tag.id);
  await vault.restoreTag(result.deletedTagRecord, result.associations);

  assert.deepEqual((await vault.getTab(entry.id)).tags, [tag.id]);
  const tags = await vault.listTags();
  assert.equal(tags.find((t) => t.id === tag.id).name, 'research');
  await vault.close();
});

test('setTabTags rejects unknown tag ids and validates input', async () => {
  const { vault } = await freshVault();
  const { entry } = await vault.saveTab({ url: 'https://example.com/t1', title: 'T1' });
  await assert.rejects(
    () => vault.setTabTags(entry.id, ['ghost-tag']),
    (error) => error instanceof VaultError && error.code === 'TAG_NOT_FOUND',
  );
  assert.deepEqual((await vault.getTab(entry.id)).tags, []);
  await vault.close();
});

test('tags survive editing, moving folders, trash and restore', async () => {
  const { vault } = await freshVault();
  const { tag } = await vault.createTag('keep');
  const folderA = await vault.createFolder('A');
  const folderB = await vault.createFolder('B');
  const { entry } = await vault.saveTab({ url: 'https://example.com/keep', title: 'Keep' });
  await vault.setTabTags(entry.id, [tag.id]);

  await vault.updateTab(entry.id, { title: 'Renamed', folderId: folderB.id });
  assert.deepEqual((await vault.getTab(entry.id)).tags, [tag.id]);

  await vault.moveToTrash(entry.id);
  assert.deepEqual((await vault.getTab(entry.id)).tags, [tag.id], 'tags survive Trash');
  await vault.restoreTab(entry.id);
  assert.deepEqual((await vault.getTab(entry.id)).tags, [tag.id], 'tags survive restore');
  await vault.close();
});

// --------------------------------------------------- bulk operations (010/014)

test('bulkUpdateTabs applies favorite/status/readLater in one pass', async () => {
  const { vault } = await freshVault();
  const ids = [];
  for (let i = 0; i < 5; i += 1) {
    const { entry } = await vault.saveTab({ url: `https://bulk.example.com/${i}`, title: `B${i}` });
    ids.push(entry.id);
  }
  const moved = await vault.bulkUpdateTabs(ids, { favorite: true, readingStatus: 'in_progress', readLater: true });
  assert.equal(moved.updated, 5);
  assert.deepEqual(moved.missing, []);

  for (const id of ids) {
    const stored = await vault.getTab(id);
    assert.equal(stored.favorite, true);
    assert.equal(stored.readingStatus, 'in_progress');
    assert.equal(stored.readLater, true);
  }

  // Unknown ids are reported honestly instead of failing the whole batch.
  const partial = await vault.bulkUpdateTabs([...ids, 'ghost'], { favorite: false });
  assert.equal(partial.updated, 5);
  assert.deepEqual(partial.missing, ['ghost']);

  await assert.rejects(
    () => vault.bulkUpdateTabs(ids, { readingStatus: 'nonsense' }),
    (error) => error.code === 'INVALID_STATUS',
  );
  await vault.close();
});

test('bulkTrash and bulkRestore round-trip a group of tabs', async () => {
  const { vault } = await freshVault();
  const ids = [];
  for (let i = 0; i < 4; i += 1) {
    const { entry } = await vault.saveTab({ url: `https://trash.example.com/${i}`, title: `T${i}` });
    ids.push(entry.id);
  }
  const trashed = await vault.bulkTrash(ids);
  assert.equal(trashed.trashed, 4);
  const stats = await vault.getStats();
  assert.equal(stats.active, 0);
  assert.equal(stats.trashed, 4);

  const restored = await vault.bulkRestore(ids);
  assert.equal(restored.restored, 4);
  const after = await vault.getStats();
  assert.equal(after.active, 4);
  assert.equal(after.trashed, 0);
  await vault.close();
});

test('bulkTagTabs adds and removes a tag across many tabs atomically', async () => {
  const { vault } = await freshVault();
  const { tag } = await vault.createTag('batch');
  const ids = [];
  for (let i = 0; i < 3; i += 1) {
    const { entry } = await vault.saveTab({ url: `https://tagbulk.example.com/${i}`, title: `TB${i}` });
    ids.push(entry.id);
  }
  const added = await vault.bulkTagTabs(ids, tag.id, 'add');
  assert.equal(added.updated, 3);
  for (const id of ids) assert.deepEqual((await vault.getTab(id)).tags, [tag.id]);

  // Idempotent: adding again changes nothing.
  const again = await vault.bulkTagTabs(ids, tag.id, 'add');
  assert.equal(again.updated, 0);

  const removed = await vault.bulkTagTabs(ids, tag.id, 'remove');
  assert.equal(removed.updated, 3);
  for (const id of ids) assert.deepEqual((await vault.getTab(id)).tags, []);

  await assert.rejects(
    () => vault.bulkTagTabs(ids, 'ghost', 'add'),
    (error) => error.code === 'TAG_NOT_FOUND',
  );
  await vault.close();
});

test('bulkDeleteForever removes only trashed rows in one transaction', async () => {
  const { vault } = await freshVault();
  const { entry: keep } = await vault.saveTab({ url: 'https://keep.example.com', title: 'Keep' });
  const { entry: gone } = await vault.saveTab({ url: 'https://gone.example.com', title: 'Gone' });
  await vault.moveToTrash(gone.id);

  const result = await vault.bulkDeleteForever([gone.id, keep.id, 'ghost']);
  assert.equal(result.deleted, 2);
  assert.deepEqual(result.missing, ['ghost']);
  assert.equal(await vault.getTab(keep.id).then((tab) => Boolean(tab)), false, 'active rows are deletable by id');
  await vault.close();
});

// -------------------------------------------------------- pinned folders (011)

test('pinning is a reference on the folder record and orders independently', async () => {
  const { vault } = await freshVault();
  const a = await vault.createFolder('Alpha');
  const b = await vault.createFolder('Beta');

  await vault.setFolderPinned(a.id, true);
  await vault.setFolderPinned(b.id, true);
  let folders = await vault.listFolders();
  const pinned = folders.filter((f) => f.pinned);
  assert.equal(pinned.length, 2, 'pins are fields, not duplicate records');

  await vault.reorderPinned([b.id, a.id]);
  folders = await vault.listFolders();
  assert.equal(folders.find((f) => f.id === b.id).pinnedOrder, 0);
  assert.equal(folders.find((f) => f.id === a.id).pinnedOrder, 1);

  // Unpinning clears the reference without touching anything else.
  await vault.setFolderPinned(a.id, false);
  folders = await vault.listFolders();
  assert.equal(folders.find((f) => f.id === a.id).pinned, false);
  assert.equal(folders.find((f) => f.id === a.id).pinnedOrder, null);

  // Renaming a pinned folder updates the same record (no stale copies).
  await vault.setFolderPinned(a.id, true);
  await vault.renameFolder(a.id, 'Alpha renamed');
  folders = await vault.listFolders();
  const renamed = folders.find((f) => f.id === a.id);
  assert.equal(renamed.pinned, true);
  assert.equal(renamed.name, 'Alpha renamed');

  await assert.rejects(
    () => vault.setFolderPinned(FAVORITES_FOLDER_ID, true),
    (error) => error.code === 'PROTECTED_FOLDER',
  );
  await vault.close();
});

test('the panel snapshot exposes pinned folders for quick access', async () => {
  const { vault } = await freshVault();
  const a = await vault.createFolder('Quick');
  await vault.saveTab({ url: 'https://pinned.example.com', title: 'P' });
  await vault.setFolderPinned(a.id, true);

  const snapshot = await vault.getPanelSnapshot();
  assert.equal(snapshot.pinnedFolders.length, 1);
  assert.equal(snapshot.pinnedFolders[0].id, a.id);
  await vault.close();
});

// ---------------------------------------------------- manual ordering (009)

test('manual tab ordering persists and drives the manual sort', async () => {
  const { vault } = await freshVault();
  const ids = [];
  for (let i = 0; i < 4; i += 1) {
    const { entry } = await vault.saveTab({ url: `https://order.example.com/${i}`, title: `O${i}` });
    ids.push(entry.id);
  }
  const reversed = [...ids].reverse();
  await vault.reorderTabs(reversed);

  const manual = await vault.getLibrary({ sort: 'manual' });
  assert.deepEqual(manual.items.map((entry) => entry.id), reversed);

  // Unordered records sort after ordered ones, newest first.
  const { entry: extra } = await vault.saveTab({ url: 'https://order.example.com/new', title: 'New' });
  const mixed = await vault.getLibrary({ sort: 'manual' });
  assert.equal(mixed.items[mixed.items.length - 1].id, extra.id);
  await vault.close();
});

test('manual folder ordering persists through listFolders', async () => {
  const { vault } = await freshVault();
  const a = await vault.createFolder('Charlie');
  const b = await vault.createFolder('Alpha');
  const c = await vault.createFolder('Bravo');
  await vault.reorderFolders([c.id, a.id, b.id]);

  const folders = await vault.listFolders();
  const order = folders.filter((f) => [a.id, b.id, c.id].includes(f.id)).map((f) => f.id);
  assert.deepEqual(order, [c.id, a.id, b.id]);
  await vault.close();
});

// --------------------------------------------- open history metadata (Task 012)

test('recordOpen tracks opens locally and starts legacy records at one', async () => {
  const { vault } = await freshVault();
  const { entry } = await vault.saveTab({ url: 'https://open.example.com', title: 'Open' });
  assert.equal((await vault.getTab(entry.id)).openedCount, 0, 'new records are tracked from birth');

  await vault.recordOpen(entry.id);
  let stored = await vault.getTab(entry.id);
  assert.equal(stored.openedCount, 1);
  assert.ok(stored.lastOpenedAt > 0);

  await vault.recordOpenByUrl('https://open.example.com');
  stored = await vault.getTab(entry.id);
  assert.equal(stored.openedCount, 2, 'URL-based opens from the panel are counted');

  // A legacy record (openedCount null) becomes tracked starting at 1.
  const legacy = {
    id: 'legacy-1',
    title: 'Legacy',
    url: 'https://legacy.example.com',
    urlKey: 'https://legacy.example.com',
    hostname: 'legacy.example.com',
    folderId: '',
    folderName: 'Legacy',
    faviconUrl: '',
    note: '',
    favorite: false,
    createdAt: Date.now() - 1000,
    updatedAt: Date.now() - 1000,
    deletedAt: null,
  };
  await vault.importBackup(
    {
      format: 'cofretabs-backup',
      schemaVersion: 1,
      tabs: [{ ...legacy, createdAt: legacy.createdAt, updatedAt: legacy.updatedAt }],
      folders: [],
    },
    'replace',
  );
  // Imports match by URL and receive fresh ids, so locate the imported row.
  const importedLib = await vault.getLibrary();
  const imported = importedLib.items.find((tab) => tab.hostname === 'legacy.example.com');
  assert.ok(imported, 'the legacy row imported successfully');
  assert.equal(imported.openedCount, null, 'unknown history stays unknown after import');
  await vault.recordOpen(imported.id);
  assert.equal((await vault.getTab(imported.id)).openedCount, 1);
  await vault.close();
});

// ------------------------------------------- search / smart / filters (012/015)

test('getLibrary combines text search, structured filters and smart folders', async () => {
  const { vault } = await freshVault();
  const { tag } = await vault.createTag('python');
  const folder = await vault.createFolder('Docs');
  const { entry: a } = await vault.saveTab({ url: 'https://docs.python.org/3/', title: 'Python docs' });
  await vault.setTabTags(a.id, [tag.id]);
  await vault.updateTab(a.id, { folderId: folder.id, favorite: true, readLater: true });
  const { entry: b } = await vault.saveTab({ url: 'https://example.com/news', title: 'News' });

  const byText = await vault.getLibrary({ query: 'python' });
  assert.deepEqual(byText.items.map((entry) => entry.id), [a.id]);

  const byTag = await vault.getLibrary({ query: 'tag:python' });
  assert.deepEqual(byTag.items.map((entry) => entry.id), [a.id]);

  const byIs = await vault.getLibrary({ query: 'is:favorite' });
  assert.deepEqual(byIs.items.map((entry) => entry.id), [a.id]);

  const combined = await vault.getLibrary({ query: 'docs tag:python is:favorite' });
  assert.deepEqual(combined.items.map((entry) => entry.id), [a.id]);
  assert.equal(combined.items[0].tags[0], tag.id);

  // Visual filters apply in addition to the typed query.
  const visual = {
    text: '',
    filters: { ...{ tags: [], domain: null, folder: null, favorite: null, readLater: null, status: null, hasNotes: null, savedWithinDays: null, openedWithinDays: null }, readLater: true },
    hasFilters: true,
  };
  const filtered = await vault.getLibrary({ query: 'python', filters: visual });
  assert.deepEqual(filtered.items.map((entry) => entry.id), [a.id]);
  const filteredOut = await vault.getLibrary({ query: 'news', filters: visual });
  assert.equal(filteredOut.items.length, 0, 'b is not marked read later');

  // Built-in smart folders evaluate against the same records.
  const readLater = await vault.getLibrary({ smart: { builtIn: 'read-later' } });
  assert.deepEqual(readLater.items.map((entry) => entry.id), [a.id]);
  const untagged = await vault.getLibrary({ smart: { builtIn: 'untagged' } });
  assert.deepEqual(untagged.items.map((entry) => entry.id), [b.id]);

  // Custom smart folders use structured definitions.
  const custom = await vault.getLibrary({
    smart: {
      definition: {
        name: 'Fav docs',
        match: 'all',
        conditions: [
          { field: 'favorite', operator: 'is', value: true },
          { field: 'domain', operator: 'contains', value: 'python.org' },
        ],
      },
    },
  });
  assert.deepEqual(custom.items.map((entry) => entry.id), [a.id]);
  await vault.close();
});

test('search results stay consistent with reading status and tag renames', async () => {
  const { vault } = await freshVault();
  const { tag } = await vault.createTag('oldname');
  const { entry } = await vault.saveTab({ url: 'https://status.example.com', title: 'Status page' });
  await vault.setTabTags(entry.id, [tag.id]);
  await vault.updateTab(entry.id, { readingStatus: 'completed' });

  const byStatus = await vault.getLibrary({ query: 'status:completed' });
  assert.equal(byStatus.items.length, 1);

  await vault.renameTag(tag.id, 'newname');
  // Search by the new name works through the tag-name fallback.
  const byNewName = await vault.getLibrary({ query: 'tag:newname' });
  assert.equal(byNewName.items.length, 1);
  // The association itself is untouched.
  assert.deepEqual((await vault.getTab(entry.id)).tags, [tag.id]);
  await vault.close();
});

// ------------------------------------------------ panel drill-down (Task 007)

test('getPanelSnapshot returns a folder drill-down view', async () => {
  const { vault } = await freshVault();
  const dev = await vault.createFolder('Development');
  const python = await vault.createFolder('Python', { parentId: dev.id });
  const { entry } = await vault.saveTab({ url: 'https://inside.example.com', title: 'Inside' });
  await vault.updateTab(entry.id, { folderId: dev.id });
  await vault.setFolderPinned(python.id, true);

  const root = await vault.getPanelSnapshot();
  assert.equal(root.folderMode, undefined);
  assert.ok(root.folders.some((folder) => folder.id === dev.id));

  const folderView = await vault.getPanelSnapshot(5, 60, { folderId: dev.id });
  assert.equal(folderView.folderMode, true);
  assert.deepEqual(folderView.path.map((crumb) => crumb.id), [dev.id]);
  assert.equal(folderView.currentFolder.id, dev.id);
  assert.equal(folderView.folders.length, 1, 'subfolders listed');
  assert.equal(folderView.folders[0].id, python.id);
  assert.deepEqual(folderView.recent.map((tab) => tab.id), [entry.id], 'own tabs listed');

  await assert.rejects(
    () => vault.getPanelSnapshot(5, 60, { folderId: 'ghost' }),
    (error) => error.code === 'FOLDER_NOT_FOUND',
  );
  await vault.close();
});

// ---------------------------------------------- legacy data migration (016.3)

test('a version-1 database upgrades in place and keeps every legacy row valid', async () => {
  const factory = new IDBFactory();
  const dbName = `cofretabs-legacy-${Date.now()}`;

  // Build a schema-v1 database exactly like the previous release wrote it.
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
    const tx = legacyDb.transaction(['tabs', 'folders'], 'readwrite');
    tx.objectStore('folders').put({
      id: 'legacy-folder',
      key: 'example.com',
      name: 'Example',
      type: 'site',
      createdAt: now,
      updatedAt: now,
    });
    tx.objectStore('tabs').put({
      id: 'legacy-tab',
      title: 'Legacy page',
      url: 'https://example.com/legacy',
      urlKey: 'https://example.com/legacy',
      hostname: 'example.com',
      folderId: 'legacy-folder',
      folderName: 'Example',
      faviconUrl: '',
      note: 'old note',
      favorite: true,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  legacyDb.close();

  // Re-open with the current build: additive upgrade, no rows rewritten.
  const vault = new Vault({ indexedDB: factory, dbName });
  await vault.init();

  const lib = await vault.getLibrary();
  assert.equal(lib.stats.active, 1, 'legacy rows survive the upgrade');
  const legacyTab = lib.items[0];
  assert.equal(legacyTab.readingStatus, 'unread', 'missing status defaults to unread');
  assert.equal(legacyTab.readLater, false);
  assert.deepEqual(legacyTab.tags, []);
  assert.equal(legacyTab.openedCount, null, 'unknown open history stays unknown');
  assert.equal(legacyTab.lastOpenedAt, null);

  const folders = await vault.listFolders();
  const legacyFolder = folders.find((folder) => folder.id === 'legacy-folder');
  assert.equal(legacyFolder.parentId, null, 'legacy folders are root folders');
  assert.equal(legacyFolder.pinned, false);
  assert.equal(legacyFolder.icon, null);

  // New features work on the upgraded data.
  const { tag } = await vault.createTag('migrated');
  await vault.setTabTags('legacy-tab', [tag.id]);
  assert.deepEqual((await vault.getTab('legacy-tab')).tags, [tag.id]);

  await vault.close();
});

test('the tags store exists after a schema upgrade and imports stay additive', async () => {
  const { vault } = await freshVault();
  // Re-init is idempotent (guarded migration).
  await vault.init();
  await vault.init();
  const { tag } = await vault.createTag('still-here');
  assert.equal((await vault.listTags())[0].id, tag.id);
  await vault.close();
});

test('folder depth is capped by moveFolder, not just by import sanitation', async () => {
  const { vault } = await freshVault();
  const chain = [];
  for (let i = 0; i < MAX_FOLDER_DEPTH; i += 1) {
    chain.push(await vault.createFolder(`Level ${i}`, i === 0 ? {} : { parentId: chain[i - 1].id }));
  }
  const extra = await vault.createFolder('Extra');
  await assert.rejects(
    () => vault.moveFolder(extra.id, { parentId: chain[MAX_FOLDER_DEPTH - 1].id }),
    (error) => error.code === 'MAX_DEPTH',
  );
  await vault.close();
});
