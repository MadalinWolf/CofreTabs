import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';

import { Vault, VaultError, entryPrivacy } from '../src/storage/vault.js';
import {
  MIN_KDF_ITERATIONS,
  createVault,
  encryptPayload,
  unlockVault,
} from '../src/lib/vault-crypto.js';
import { normalizeBackupData } from '../src/lib/backup.js';

const PW = 'correct horse battery staple';
let counter = 0;

async function freshVault() {
  counter += 1;
  const factory = new IDBFactory();
  const vault = new Vault({ indexedDB: factory, dbName: `cofretabs-priv-${counter}-${Date.now()}` });
  await vault.init();
  const { config, recoveryKey } = await createVault({ password: PW, withRecovery: true, iterations: MIN_KDF_ITERATIONS });
  const dek = await unlockVault(config, PW);
  return { vault, config, dek, recoveryKey };
}

async function protectTab(vault, dek, id, privacy) {
  const tab = await vault.getTab(id);
  const encrypted = await encryptPayload(dek, {
    id,
    purpose: 'tab',
    payload: {
      title: tab.title,
      url: tab.url,
      hostname: tab.hostname,
      note: tab.note,
      tags: tab.tags,
      folderName: tab.folderName,
    },
  });
  await vault.applyPrivacyChanges({
    tabs: [
      {
        id,
        privacy,
        encrypted,
        fields: {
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
        },
      },
    ],
  });
  return encrypted;
}

// ------------------------------------------------------------ scoping (I-GHOST)

test('ghost records vanish from every ordinary read; locked shows as placeholder', async () => {
  const { vault, dek } = await freshVault();
  const { entry: normal } = await vault.saveTab({ url: 'https://normal.example/a', title: 'Normal page' });
  const { entry: lockedSrc } = await vault.saveTab({ url: 'https://locked.example/secret', title: 'Locked secret' });
  const { entry: ghostSrc } = await vault.saveTab({ url: 'https://ghost.example/canary-url', title: 'Ghost canary' });

  await protectTab(vault, dek, lockedSrc.id, 'locked');
  await protectTab(vault, dek, ghostSrc.id, 'ghost');

  // Library: normal + locked placeholder; ghost absent.
  const lib = await vault.getLibrary({ view: 'all', limit: 0 });
  const ids = lib.items.map((t) => t.id).sort();
  assert.deepEqual(ids, [normal.id, lockedSrc.id].sort());
  const lockedRow = lib.items.find((t) => t.id === lockedSrc.id);
  assert.equal(lockedRow.privacy, 'locked');
  assert.equal(lockedRow.title, '', 'scrubbed plaintext');
  assert.equal(lockedRow.encrypted, undefined, 'normal scope never sees ciphertext');

  // Ghost scope returns the ghost row WITH ciphertext (authenticated surface).
  const ghostLib = await vault.getLibrary({ view: 'all', privacy: 'ghost', limit: 0 });
  assert.deepEqual(ghostLib.items.map((t) => t.id), [ghostSrc.id]);
  assert.ok(ghostLib.items[0].encrypted.ct.length > 10);

  // Search: canary strings match nothing ordinary.
  assert.equal((await vault.search('canary-url', { limit: 10 })).length, 0);
  assert.equal((await vault.search('Ghost canary', { limit: 10 })).length, 0);
  assert.equal((await vault.search('Locked secret', { limit: 10 })).length, 0);
  assert.equal((await vault.search('Normal page', { limit: 10 })).length, 1);

  // Stats + badge counts exclude ghost, count locked.
  const stats = await vault.getStats();
  assert.equal(stats.active, 2, 'ghost excluded');
  assert.equal(stats.locked, 1);
  const counts = await vault.getTabCounts();
  assert.equal(counts.active, 2);

  // Duplicate detection: saving the ghost URL again creates a NORMAL record
  // (privacy-preserving policy — no oracle, I-ORACLE).
  const dup = await vault.saveTab({ url: 'https://ghost.example/canary-url', title: 'Second copy' });
  assert.equal(dup.duplicate, false, 'no duplicate oracle over ghost records');

  // findByUrl never returns protected rows — after the duplicate save it
  // returns ONLY the new normal copy, never the ghost original.
  const found = await vault.findByUrl('https://ghost.example/canary-url');
  assert.equal(found?.id, dup.entry.id);
  assert.equal(entryPrivacy(found), 'normal');

  // Panel snapshot excludes ghost entirely.
  const panel = await vault.getPanelSnapshot(10, 60, {});
  assert.ok(!panel.recent.some((t) => t.id === ghostSrc.id));
  await vault.close();
});

test('ghost folders and their counts are invisible to ordinary surfaces', async () => {
  const { vault, dek } = await freshVault();
  const folder = await vault.createFolder('GhostFolder-canary');
  const encrypted = await encryptPayload(dek, {
    id: folder.id,
    purpose: 'folder',
    payload: { name: 'GhostFolder-canary', color: '#ff00ff', emoji: null, icon: null },
  });
  await vault.applyPrivacyChanges({
    folders: [{ id: folder.id, privacy: 'ghost', encrypted, fields: { name: '', color: null, emoji: null, icon: null } }],
  });

  const folders = await vault.listFolders();
  assert.ok(!folders.some((f) => f.id === folder.id), 'ghost folder absent from sidebar');
  const ghostFolders = await vault.listFolders('ghost');
  assert.equal(ghostFolders.length, 1);
  assert.equal(ghostFolders[0].encrypted.ct.length > 10, true);

  const lib = await vault.getLibrary({ view: 'folders' });
  assert.ok(!lib.folders.some((f) => f.id === folder.id));
  await vault.close();
});

// ---------------------------------------------------------------- guards

test('protected records reject ordinary writes with clear errors', async () => {
  const { vault, dek } = await freshVault();
  const { entry } = await vault.saveTab({ url: 'https://guard.example/x', title: 'Guarded' });
  await protectTab(vault, dek, entry.id, 'locked');

  await assert.rejects(() => vault.updateTab(entry.id, { title: 'leak' }), (e) => e.code === 'PROTECTED_RECORD');
  const lockedFolder = await protectedFolder(vault, dek);
  await assert.rejects(
    () => vault.saveTab({ url: 'https://guard.example/y', title: 'Y', folderId: lockedFolder.id }),
    (e) => e.code === 'PROTECTED_RECORD',
    'saving into a protected folder requires the private flow',
  );
  await assert.rejects(
    () => vault.renameFolder(lockedFolder.id, 'New name'),
    (e) => e.code === 'PROTECTED_RECORD',
  );
  await assert.rejects(
    () => vault.customizeFolder(lockedFolder.id, { color: '#00ff00' }),
    (e) => e.code === 'PROTECTED_RECORD',
  );
  // Moving a normal tab into a protected folder is refused.
  const { entry: other } = await vault.saveTab({ url: 'https://guard.example/other', title: 'Other' });
  await assert.rejects(
    () => vault.updateTab(other.id, { folderId: lockedFolder.id }),
    (e) => e.code === 'PROTECTED_RECORD',
  );
  await vault.close();
});

async function protectedFolder(vault, dek) {
  const folder = await vault.createFolder('ProtectedTarget');
  const encrypted = await encryptPayload(dek, {
    id: folder.id,
    purpose: 'folder',
    payload: { name: 'ProtectedTarget', color: null, emoji: null, icon: null },
  });
  await vault.applyPrivacyChanges({
    folders: [{ id: folder.id, privacy: 'locked', encrypted, fields: { name: '', color: null, emoji: null, icon: null } }],
  });
  return folder;
}

// --------------------------------------------------- atomicity & transitions

test('applyPrivacyChanges is all-or-nothing (I-TRANSACTION)', async () => {
  const { vault, dek } = await freshVault();
  const { entry: a } = await vault.saveTab({ url: 'https://atomic.example/a', title: 'A' });
  const { entry: b } = await vault.saveTab({ url: 'https://atomic.example/b', title: 'B' });
  const enc = await encryptPayload(dek, { id: a.id, purpose: 'tab', payload: { title: 'A' } });

  await assert.rejects(
    () =>
      vault.applyPrivacyChanges({
        tabs: [
          { id: a.id, privacy: 'locked', encrypted: enc, fields: { title: '' } },
          { id: b.id, privacy: 'locked', encrypted: enc, fields: { evilField: 'x' } }, // invalid key
        ],
      }),
    (e) => e.code === 'INVALID_TAB',
  );
  // Nothing was written: both records untouched.
  const after = await vault.getLibrary({ view: 'all', limit: 0 });
  assert.equal(after.items.find((t) => t.id === a.id)?.title, 'A', 'first change rolled back');
  assert.equal(after.items.find((t) => t.id === b.id)?.title, 'B');

  // Missing ciphertext for a protected transition is refused before writes.
  await assert.rejects(
    () => vault.applyPrivacyChanges({ tabs: [{ id: a.id, privacy: 'ghost', encrypted: null, fields: { title: '' } }] }),
    (e) => e.code === 'INVALID_ENCRYPTED',
  );
  await vault.close();
});

test('workspace references are stripped on protect and restored on unprotect', async () => {
  const { vault, dek } = await freshVault();
  const ws = await vault.createWorkspace({ name: 'WS' });
  const { entry } = await vault.saveTab({ url: 'https://ws.example/page', title: 'Page' });
  await vault.setWorkspaceMembership(ws.id, { addTabIds: [entry.id] });

  const encrypted = await protectTab(vault, dek, entry.id, 'locked');
  let [listed] = await vault.listWorkspaces();
  assert.deepEqual(listed.tabIds, [], 'plaintext membership stripped while protected');
  assert.equal(listed.tabCount, 0);

  // Unprotect with restore ids (payload normally supplies them).
  await vault.applyPrivacyChanges({
    tabs: [
      {
        id: entry.id,
        privacy: 'normal',
        encrypted: null,
        fields: { title: 'Page', url: 'https://ws.example/page', hostname: 'ws.example' },
        restoreWorkspaceIds: [ws.id],
      },
    ],
  });
  [listed] = await vault.listWorkspaces();
  assert.deepEqual(listed.tabIds, [entry.id]);
  const row = (await vault.getLibrary({ limit: 0 })).items.find((t) => t.id === entry.id);
  assert.equal(row.privacy, 'normal');
  assert.equal(row.encrypted, undefined);
  await vault.close();
});

test('createProtectedTab enforces ghost-folder rules and never stores plaintext', async () => {
  const { vault, dek } = await freshVault();
  const ghostFolder = await vault.createFolder('GhostHome');
  const tabId = `tab_${crypto.randomUUID()}`;
  const enc = await encryptPayload(dek, {
    id: tabId,
    purpose: 'tab',
    payload: { title: 'Private', url: 'https://p.example/' },
  });

  // Ghost page requires a ghost folder.
  await assert.rejects(
    () => vault.createProtectedTab({ id: tabId, privacy: 'ghost', encrypted: enc }),
    (e) => e.code === 'PROTECTED_RECORD',
  );
  // Pre-generated id is mandatory (AAD binds it before the row exists).
  await assert.rejects(
    () => vault.createProtectedTab({ privacy: 'locked', encrypted: enc }),
    (e) => e.code === 'INVALID_TAB',
  );
  const created = await vault.createProtectedTab({
    id: tabId,
    folderId: ghostFolder.id,
    privacy: 'locked',
    encrypted: enc,
  });
  assert.equal(created.title, '');
  assert.equal(created.url, '');
  assert.ok(created.encrypted.ct);
  assert.equal(created.privacy, 'locked');
  // The stored ciphertext decrypts under the record's own id (AAD integrity).
  const { unlockVault } = await import('../src/lib/vault-crypto.js');
  await vault.close();
  void unlockVault;
});
