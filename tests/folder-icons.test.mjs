import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

// folders.js renders inline SVG, so the DOM must exist before it is imported.
const dom = new JSDOM('<!doctype html><html><body></body></html>');
globalThis.document = dom.window.document;

const { FOLDER_ICON_IDS, buildFolderIcon, folderIconSvg, normalizeFolderIcon } = await import(
  '../src/lib/folders.js'
);

const REQUIRED_CATEGORIES = [
  'default', 'work', 'dev', 'gaming', 'education', 'shopping', 'music', 'movies',
  'photo', 'art', 'travel', 'fitness', 'finance', 'books', 'tools', 'personal',
  'favorites', 'research', 'documents',
];

test('the curated icon collection covers every required category', () => {
  assert.ok(FOLDER_ICON_IDS.length >= 19, 'a curated collection exists');
  assert.equal(new Set(FOLDER_ICON_IDS).size, FOLDER_ICON_IDS.length, 'no duplicate ids');
  for (const id of REQUIRED_CATEGORIES) {
    assert.ok(FOLDER_ICON_IDS.includes(id), `missing icon category: ${id}`);
  }
  // The list is frozen: runtime code cannot extend the whitelist.
  assert.ok(Object.isFrozen(FOLDER_ICON_IDS));
});

test('normalizeFolderIcon only accepts whitelisted ids', () => {
  for (const id of FOLDER_ICON_IDS) {
    assert.equal(normalizeFolderIcon(id), id);
  }
  const hostile = [
    '<script>alert(1)</script>',
    'javascript:alert(1)',
    'dev" onmouseover="alert(1)',
    '../../etc/passwd',
    '',
    null,
    undefined,
    42,
    { id: 'dev' },
    'DEV', // case must not sneak through
  ];
  for (const value of hostile) {
    assert.equal(normalizeFolderIcon(value), null, `must reject ${String(value)}`);
  }
});

test('folderIconSvg renders every whitelisted icon as inert local SVG', () => {
  for (const id of FOLDER_ICON_IDS) {
    const svg = folderIconSvg(id, 18);
    assert.equal(svg.tagName.toLowerCase(), 'svg');
    assert.equal(svg.getAttribute('aria-hidden'), 'true');
    assert.ok(svg.childNodes.length > 0, `${id} draws something`);
    const markup = svg.outerHTML;
    assert.ok(!/onerror|onload|onclick/i.test(markup), `${id} has no event handlers`);
    assert.ok(!/<script/i.test(markup), `${id} contains no script`);
    assert.ok(!/xlink:href|href\s*=\s*["']http/i.test(markup), `${id} loads no external resource`);
    // Unknown kinds fall back to the default folder glyph instead of throwing.
  }
  const unknown = folderIconSvg('not-a-real-icon', 16);
  assert.equal(unknown.tagName.toLowerCase(), 'svg');
  assert.ok(unknown.childNodes.length > 0);
});

test('buildFolderIcon follows the emoji > icon > glyph/site priority', () => {
  // Emoji wins over everything.
  const emoji = buildFolderIcon({ id: 'x', name: 'X', emoji: '🎮', icon: 'gaming', type: 'custom' }, 16);
  assert.equal(emoji.tagName.toLowerCase(), 'span');
  assert.equal(emoji.textContent, '🎮');

  // Graphical icon beats glyph for custom folders.
  const icon = buildFolderIcon({ id: 'x', name: 'X', icon: 'gaming', type: 'custom' }, 16);
  assert.equal(icon.tagName.toLowerCase(), 'svg');
  assert.equal(icon.getAttribute('class'), 'folder-icon folder-icon-gaming');

  // Custom folder without icon/emoji keeps the deterministic glyph.
  const glyph = buildFolderIcon({ id: 'x', name: 'Xylophone', type: 'custom' }, 16);
  assert.equal(glyph.tagName.toLowerCase(), 'span');
  assert.ok(glyph.textContent.length > 0);

  // 'default' icon id behaves like no icon (site/default SVG fallback).
  const fallback = buildFolderIcon({ id: 'site', name: 'Site', icon: 'default', type: 'site' }, 16);
  assert.equal(fallback.tagName.toLowerCase(), 'svg');
  assert.equal(fallback.getAttribute('class'), 'folder-icon folder-icon-site');

  // Hostile emoji/icon values are ignored, never rendered.
  const hostile = buildFolderIcon({ id: 'x', name: 'X', emoji: '<b>bad</b>', icon: '<img>', type: 'custom' }, 16);
  assert.ok(!hostile.outerHTML.includes('<img'), 'no raw html injected');
  assert.ok(!hostile.outerHTML.includes('<b>'), 'no markup injection');
});

test('icon metadata round-trips through folder records', async () => {
  const { IDBFactory } = await import('fake-indexeddb');
  const { Vault } = await import('../src/storage/vault.js');
  const vault = new Vault({ indexedDB: new IDBFactory(), dbName: `cofretabs-icons-${Date.now()}` });
  await vault.init();

  const folder = await vault.createFolder('Iconic');
  await vault.customizeFolder(folder.id, { icon: 'gaming', color: '#ff0000', emoji: null });
  const stored = (await vault.listFolders()).find((candidate) => candidate.id === folder.id);
  assert.equal(stored.icon, 'gaming');
  assert.equal(stored.color, '#ff0000');

  // Invalid icon ids are dropped instead of stored.
  await vault.customizeFolder(folder.id, { icon: '<script>' });
  assert.equal((await vault.listFolders()).find((c) => c.id === folder.id).icon, null);

  // Restore a valid icon, then confirm the backup round-trip keeps it.
  await vault.customizeFolder(folder.id, { icon: 'gaming' });
  const backup = await vault.exportBackup('1.2.0');
  const exported = backup.folders.find((candidate) => candidate.id === folder.id);
  assert.equal(exported.icon, 'gaming');

  await vault.close();
});
