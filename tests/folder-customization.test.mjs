import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';

import { getVault } from '../src/storage/vault.js';
import { buildBackup, normalizeBackupData } from '../src/lib/backup.js';

const vault = getVault();

async function findFolder(id) {
  const snapshot = await vault.getPanelSnapshot();
  return snapshot.folders.find((folder) => folder.id === id) ?? null;
}

test('folder customization persists, sanitizes and survives rename', async () => {
  await vault.init();
  const folder = await vault.createFolder('Capture Harness');
  // The panel snapshot only lists folders that contain saved tabs.
  const seed = await vault.saveTab({ url: 'https://example.com/capture-page', title: 'Capture page', note: '' });
  await vault.updateTab(seed.entry.id, { folderId: folder.id });
  assert.equal(folder.color, null, 'new folders start with the theme default');
  assert.equal(folder.emoji, null);

  const styled = await vault.customizeFolder(folder.id, { color: '#3b82f6', emoji: '\u{1F4BB}' });
  assert.equal(styled.color, '#3b82f6');
  assert.equal(styled.emoji, '\u{1F4BB}');

  const seen = await findFolder(folder.id);
  assert.equal(seen.color, '#3b82f6');
  assert.equal(seen.emoji, '\u{1F4BB}');

  // Invalid values are sanitized, not stored.
  const bad = await vault.customizeFolder(folder.id, { color: 'not-a-color', emoji: '<img src=x onerror=alert(1)>' });
  assert.equal(bad.color, null, 'invalid color clears to theme default');
  assert.ok(!bad.emoji.includes('<') && !bad.emoji.includes('>'), 'markup stripped');
  assert.ok(bad.emoji.length <= 8, 'emoji capped in length');

  // Restore a valid pair, then rename: customization must be preserved.
  await vault.customizeFolder(folder.id, { color: '#ec4899', emoji: '❤️' });
  await vault.renameFolder(folder.id, 'Capture Harness Renamed');
  const afterRename = await findFolder(folder.id);
  assert.equal(afterRename.name, 'Capture Harness Renamed');
  assert.equal(afterRename.color, '#ec4899');
  assert.equal(afterRename.emoji, '❤️');

  // The built-in Favorites folder is protected.
  await assert.rejects(() => vault.customizeFolder('__favorites__', { color: '#ffffff' }));
  await assert.rejects(() => vault.customizeFolder('does-not-exist', { color: '#ffffff' }));
});

test('export and import round-trip folder customization; legacy backups still load', async () => {
  await vault.init();
  const folder = await vault.createFolder('Round Trip Folder');
  await vault.customizeFolder(folder.id, { color: '#12a594', emoji: '\u{1F4DA}' });
  const seed = await vault.saveTab({ url: 'https://example.com/round-trip', title: 'Round trip page', note: '' });
  await vault.updateTab(seed.entry.id, { folderId: folder.id });

  const all = await vault.getPanelSnapshot();
  const backup = buildBackup({ folders: all.folders, tabs: [], appVersion: '1.2.0' });
  const json = JSON.stringify(backup);
  const parsed = normalizeBackupData(JSON.parse(json));
  const imported = parsed.folders.find((entry) => entry.id === folder.id);
  assert.ok(imported, 'folder present after import');
  assert.equal(imported.color, '#12a594');
  assert.equal(imported.emoji, '\u{1F4DA}');

  // A legacy backup without customization fields imports cleanly.
  const legacy = normalizeBackupData({
    schemaVersion: backup.schemaVersion,
    app: backup.app,
    exportedAt: backup.exportedAt,
    counts: backup.counts,
    folders: [{ id: 'legacy-1', key: 'example.com', name: 'Example', type: 'site', createdAt: 1, updatedAt: 1 }],
    tabs: [],
  });
  const legacyFolder = legacy.folders[0];
  assert.equal(legacyFolder.color, null);
  assert.equal(legacyFolder.emoji, null);
  assert.equal(legacyFolder.name, 'Example');

  // Malicious values in a hostile backup never survive normalization.
  const hostile = normalizeBackupData({
    schemaVersion: backup.schemaVersion,
    app: backup.app,
    exportedAt: backup.exportedAt,
    counts: backup.counts,
    folders: [
      { id: 'evil-1', key: 'evil.example', name: '<script>alert(1)</script>', type: 'site', color: 'javascript:x', emoji: '<svg onload=alert(1)>', createdAt: 1, updatedAt: 1 },
    ],
    tabs: [],
  });
  const evil = hostile.folders[0];
  assert.ok(!String(evil.emoji).includes('<') && !String(evil.emoji).includes('>'));
  assert.equal(evil.color, null);
});
