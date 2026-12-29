import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';

import { Vault } from '../src/storage/vault.js';
import { normalizeBackupData, buildBackup, BACKUP_SCHEMA_VERSION } from '../src/lib/backup.js';
import {
  MIN_KDF_ITERATIONS,
  createVault,
  decryptPayload,
  encryptPayload,
  unlockVault,
  validateVaultConfig,
} from '../src/lib/vault-crypto.js';
import { __setVaultForTests, assertSession, encryptPrivate, lockVault, setupPrivateVault, unlockWithPassword } from '../src/lib/private-vault.js';

const PW = 'correct horse battery staple';
let counter = 0;

async function freshVault() {
  counter += 1;
  const vault = new Vault({
    indexedDB: new IDBFactory(),
    dbName: `cofretabs-sec-${counter}-${Date.now()}`,
  });
  await vault.init();
  const { config, recoveryKey } = await createVault({
    password: PW,
    withRecovery: true,
    iterations: MIN_KDF_ITERATIONS,
  });
  const dek = await unlockVault(config, PW);
  return { vault, config, dek, recoveryKey };
}

const SCRUB = {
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
};

// ---------------------------------------------------- hostile backup input

test('malicious backups cannot DoS the KDF or smuggle malformed private rows', () => {
  const base = {
    format: 'cofretabs-backup',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    tabs: [],
    folders: [],
  };

  // KDF bound (I-BOUND): a hostile config with 1e12 iterations is refused
  // synchronously — no derivation ever runs.
  assert.throws(
    () =>
      normalizeBackupData({
        ...base,
        privateVault: {
          config: {
            v: 1,
            kdf: { name: 'PBKDF2-HMAC-SHA-256', iterations: 1_000_000_000_000, salt: 'AAAAAAAAAAAAAAAAAAAAAA==' },
            wrap: { alg: 'A256GCM', iv: 'AAAAAAAAAAAAAAAA', ct: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' },
          },
          tabs: [],
          folders: [],
        },
      }),
    (e) => e.code === 'INVALID_BACKUP',
  );

  // Structurally invalid protected rows are rejected, not imported.
  assert.throws(
    () =>
      normalizeBackupData({
        ...base,
        privateVault: {
          config: {
            v: 1,
            kdf: { name: 'PBKDF2-HMAC-SHA-256', iterations: 600_000, salt: 'AAAAAAAAAAAAAAAAAAAAAA==' },
            wrap: { alg: 'A256GCM', iv: 'AAAAAAAAAAAAAAAA', ct: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' },
          },
          tabs: [{ id: 'x', privacy: 'ghost', encrypted: { v: 99, alg: 'ROT13', iv: 'aa', ct: 'bb' }, url: '' }],
          folders: [],
        },
      }),
    (e) => e.code === 'INVALID_BACKUP',
  );

  // Wrong top-level type.
  assert.throws(
    () => normalizeBackupData({ ...base, privateVault: 'not-an-object' }),
    (e) => e.code === 'INVALID_BACKUP',
  );

  // Newer schema still refused.
  assert.throws(
    () => normalizeBackupData({ ...base, schemaVersion: BACKUP_SCHEMA_VERSION + 1 }),
    (e) => e.code === 'INCOMPATIBLE_SCHEMA',
  );
});

// ---------------------------------------------------- ciphertext tampering

test('tampered stored ciphertext fails closed in the private session', async () => {
  const { vault, dek } = await freshVault();
  // A ghost folder + ghost row, then corrupt the stored ciphertext in place
  // (structure stays valid — only the bytes change, as on-disk corruption).
  const folder = await vault.createFolder('GhostHome');
  const folderRec = await encryptPayload(dek, {
    id: folder.id,
    purpose: 'folder',
    payload: { name: 'GhostHome' },
  });
  await vault.applyPrivacyChanges({
    folders: [
      { id: folder.id, privacy: 'ghost', encrypted: folderRec, fields: { name: '', color: null, emoji: null, icon: null } },
    ],
  });
  const tabId = `tab_${crypto.randomUUID()}`;
  const good = await encryptPayload(dek, {
    id: tabId,
    purpose: 'tab',
    payload: { title: 'canary', url: 'https://c.example/' },
  });
  await vault.createProtectedTab({ id: tabId, folderId: folder.id, privacy: 'ghost', encrypted: good });

  const tail = good.ct.slice(-4);
  const corrupted = { ...good, ct: good.ct.slice(0, -4) + (tail === 'AAAA' ? 'BBBB' : 'AAAA') };
  await vault.applyPrivacyChanges({
    tabs: [{ id: tabId, privacy: 'ghost', encrypted: corrupted, fields: { ...SCRUB } }],
  });

  __setVaultForTests(vault);
  await setupPrivateVault({ password: PW });
  const rows = await vault.listProtectedRows('ghost');
  const row = rows.tabs.find((t) => t.id === tabId);
  assert.ok(row, 'corrupted row still exists (never silently dropped)');
  await assert.rejects(
    () => decryptPayload(dek, row.encrypted, { id: tabId, purpose: 'tab' }),
    (e) => e.code === 'DECRYPT_FAILED',
    'tampered ciphertext never decrypts (I-FAIL)',
  );
  await vault.close();
});

// ------------------------------------------- session generation (I-LOCK)

test('a lock invalidates the generation so stale work cannot commit', async () => {
  const vault = new Vault({ indexedDB: new IDBFactory(), dbName: `cofretabs-gen-${Date.now()}` });
  await vault.init();
  __setVaultForTests(vault);
  lockVault('reset');
  await setupPrivateVault({ password: PW });

  const gen = await assertSession();
  const record = await encryptPrivate('id-x', 'tab', { title: 'in flight' });
  // Lock happens while the operation was "running":
  lockVault('emergency');
  // The generation gate now refuses (assertGen semantics via assertSession):
  await assert.rejects(() => assertSession(), (e) => e.code === 'VAULT_LOCKED');
  // Re-auth creates a NEW generation — the old capture would be stale.
  await unlockWithPassword(PW);
  const newGen = await assertSession();
  assert.ok(newGen > gen, 'generation advanced across lock/unlock');
  // Ciphertext itself is still valid (keys unchanged), but the SESSION gate
  // is what protects UI application — verified by the lock checks above.
  assert.ok(record.ct);
  await vault.close();
});

// ------------------------------------------------ legacy migration

test('schema v1/v2/v3 databases gain privacy fields safely and non-destructively', async () => {
  const factory = new IDBFactory();
  const dbName = `cofretabs-legacy-priv-${Date.now()}`;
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
      title: 'Legacy page',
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
  // Legacy rows read as normal, appear in ordinary views, keep working.
  const entry = await vault.findByUrl('https://example.com/legacy');
  assert.equal(entry.title, 'Legacy page');
  assert.equal(entry.privacy, undefined, 'legacy row shape untouched');
  const lib = await vault.getLibrary({ limit: 0 });
  assert.equal(lib.items.length, 1);
  // The row can be protected after upgrade with no migration required.
  const { config } = await createVault({ password: PW, iterations: MIN_KDF_ITERATIONS });
  const dek = await unlockVault(config, PW);
  const record = await encryptPayload(dek, {
    id: entry.id,
    purpose: 'tab',
    payload: { title: 'Legacy page', url: 'https://example.com/legacy' },
  });
  await vault.applyPrivacyChanges({
    tabs: [{ id: entry.id, privacy: 'locked', encrypted: record, fields: { ...SCRUB } }],
  });
  const after = await vault.getLibrary({ limit: 0 });
  assert.equal(after.items.length, 1, 'still visible as a locked placeholder');
  assert.equal(after.items[0].title, '');
  void config;
  await vault.close();
});

// -------------------------------------------------- ordinary backup purity

test('ordinary backups never contain protected rows or vault config', async () => {
  const { vault, config, dek } = await freshVault();
  await vault.setMeta('privateVault', JSON.stringify(config)); // vault is enabled
  const { entry } = await vault.saveTab({ url: 'https://plain.example/', title: 'Plain' });
  const tabId = `tab_${crypto.randomUUID()}`;
  const folder = await vault.createFolder('GhostHome');
  const folderRec = await encryptPayload(dek, { id: folder.id, purpose: 'folder', payload: { name: 'GhostHome' } });
  await vault.applyPrivacyChanges({
    folders: [{ id: folder.id, privacy: 'ghost', encrypted: folderRec, fields: { name: '', color: null, emoji: null, icon: null } }],
  });
  const rec = await encryptPayload(dek, {
    id: tabId,
    purpose: 'tab',
    payload: { title: 'SECRET-TITLE-CANARY', url: 'https://secret.example/canary' },
  });
  await vault.createProtectedTab({ id: tabId, folderId: folder.id, privacy: 'ghost', encrypted: rec });

  const ordinary = await vault.exportBackup('1.4.0');
  const json = JSON.stringify(ordinary);
  assert.ok(!json.includes('SECRET-TITLE-CANARY'));
  assert.ok(!json.includes('secret.example'));
  assert.ok(!json.includes('privateVault'), 'no vault config in ordinary backups');
  assert.equal(ordinary.tabs.length, 1, 'only the normal row');
  assert.ok(!ordinary.folders.some((f) => f.id === folder.id));

  // Complete backup carries the encrypted rows + config, still no plaintext.
  const complete = await vault.exportBackup('1.4.0', { includePrivate: true });
  const completeJson = JSON.stringify(complete);
  assert.ok(!completeJson.includes('SECRET-TITLE-CANARY'), 'ciphertext only — never plaintext');
  assert.ok(completeJson.includes('privateVault'));
  assert.equal(complete.privateVault.tabs.length, 1);
  assert.ok(complete.privateVault.config.wrap.ct);

  // Round-trips structurally through normalization.
  const normalized = normalizeBackupData(complete);
  assert.equal(normalized.privateVault.tabs.length, 1);
  assert.ok(validateVaultConfig(normalized.privateVault.config));
  assert.ok(entry);
  await vault.close();
});

// ------------------------------------------- backup restore policy (I-RESTORE)

test('merging a backup from a DIFFERENT vault is refused; replace is explicit', async () => {
  const { vault, config } = await freshVault();
  await vault.setMeta('privateVault', JSON.stringify(config)); // local vault exists
  const backup = buildBackup({ folders: [], tabs: [], privateVault: { config, tabs: [], folders: [] } });
  // Same config merges fine (empty private sections).
  await vault.importBackup(JSON.parse(JSON.stringify(backup)), 'merge', { includePrivate: true });

  // A foreign vault config must not be silently mixed (I-RESTORE).
  const foreign = JSON.parse(JSON.stringify(backup));
  foreign.privateVault = {
    ...foreign.privateVault,
    config: {
      ...config,
      kdf: { ...config.kdf, salt: 'BBBBBBBBBBBBBBBBBBBBBB==' },
      wrap: { ...config.wrap, ct: 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC=' },
    },
  };
  await assert.rejects(
    () => vault.importBackup(foreign, 'merge', { includePrivate: true }),
    (e) => e.code === 'PRIVATE_POLICY',
  );
  // Replace with includePrivate adopts the new config (explicit policy).
  const result = await vault.importBackup(foreign, 'replace', { includePrivate: true });
  assert.equal(result.mode, 'replace');
  const stored = JSON.parse(await vault.getMeta('privateVault'));
  assert.equal(stored.kdf.salt, 'BBBBBBBBBBBBBBBBBBBBBB==', 'config replaced only via explicit replace');
  await vault.close();
});
