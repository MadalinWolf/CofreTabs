import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

// parseBookmarksHtml relies on DOMParser, which only exists in browsers.
const dom = new JSDOM('<!doctype html><html><body></body></html>');
globalThis.DOMParser = dom.window.DOMParser;

const {
  MAX_SESSION_ENTRIES,
  classifyOpenTabs,
  windowsThatWouldClose,
  computeStats,
  fuzzyScore,
  isReservedShortcut,
  normalizeSessionInput,
  planSessionRestore,
  normalizeShortcut,
  parseBookmarksHtml,
  shortcutFromEvent,
  validateShortcutMap,
  workspaceFolderIds,
  workspaceTabIds,
} = await import('../src/lib/productivity.js');
const { COMMANDS, matchCommands, workspaceCommands } = await import('../src/lib/commands.js');

// ------------------------------------------------------------- shortcuts

test('normalizeShortcut produces canonical combos and rejects garbage', () => {
  assert.equal(normalizeShortcut('Shift+Ctrl+K'), 'ctrl+shift+k');
  assert.equal(normalizeShortcut('ctrl+k'), 'ctrl+k');
  assert.equal(normalizeShortcut('k'), null, 'a bare key is not a shortcut');
  assert.equal(normalizeShortcut('ctrl+'), null);
  assert.equal(normalizeShortcut('ctrl+shift+'), null);
  assert.equal(normalizeShortcut('meta+k'), null, 'no Cmd/Win combos');
  assert.equal(normalizeShortcut('ctrl+ctrl+k'), null);
  assert.equal(normalizeShortcut(42), null);
  assert.equal(normalizeShortcut('ctrl+shift+ab'), null, 'single key only');
});

test('browser-reserved combos are flagged so users cannot assign dead keys', () => {
  assert.equal(isReservedShortcut('ctrl+t'), true, 'new tab is browser-owned');
  assert.equal(isReservedShortcut('ctrl+f'), true, 'find is browser-owned');
  assert.equal(isReservedShortcut('ctrl+shift+w'), true);
  assert.equal(isReservedShortcut('ctrl+shift+k'), false);
  assert.equal(isReservedShortcut('not-a-combo'), true);
});

test('shortcutFromEvent ignores plain typing but captures modified keys', () => {
  assert.equal(shortcutFromEvent({ key: 'a', ctrlKey: false, altKey: false, shiftKey: false }), null);
  assert.equal(shortcutFromEvent({ key: 'k', ctrlKey: true, altKey: false, shiftKey: true }), 'ctrl+shift+k');
  assert.equal(shortcutFromEvent({ key: 'Enter', ctrlKey: true, altKey: false, shiftKey: false }), null);
  assert.equal(shortcutFromEvent(null), null);
});

test('validateShortcutMap applies defaults, rejects reserved and finds conflicts', () => {
  const clean = validateShortcutMap({});
  assert.equal(clean.conflicts.length, 0);
  assert.equal(clean.invalid.length, 0);
  assert.ok(clean.shortcuts.palette, 'defaults are applied');

  const reserved = validateShortcutMap({ palette: 'ctrl+t' });
  assert.ok(reserved.invalid.includes('palette'), 'reserved assignment falls back to default');
  assert.equal(reserved.shortcuts.palette, 'ctrl+shift+k');

  const clash = validateShortcutMap({ palette: 'ctrl+shift+m', multiSave: 'ctrl+shift+m' });
  assert.equal(clash.conflicts.length, 1);
  assert.deepEqual([clash.conflicts[0].a, clash.conflicts[0].b].sort(), ['multiSave', 'palette']);
});

// -------------------------------------------------------------- sessions

test('normalizeSessionInput keeps only restoration-relevant data', () => {
  const ok = normalizeSessionInput({
    name: '  Godot research  ',
    description: 'tabs for the game jam',
    workspaceId: 'ws-1',
    entries: [
      { url: 'https://docs.godotengine.org/', title: 'Godot docs', pinned: true, active: true, windowIndex: 0 },
      { url: 'javascript:alert(1)', title: 'evil' },
      { url: 'chrome://settings', title: 'settings' },
      { url: 'https://example.com/x', title: '', windowIndex: 2 },
    ],
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.session.name, 'Godot research');
  assert.equal(ok.session.entries.length, 2, 'unsupported schemes are dropped');
  assert.equal(ok.dropped, 2);
  assert.equal(ok.session.entries[0].pinned, true);
  assert.equal(ok.session.entries[1].windowIndex, 2);

  assert.equal(normalizeSessionInput({ name: '', entries: [{ url: 'https://a.test' }] }).ok, false);
  assert.equal(normalizeSessionInput({ name: 'x', entries: [] }).ok, false);

  const many = normalizeSessionInput({
    name: 'big',
    entries: Array.from({ length: MAX_SESSION_ENTRIES + 50 }, (_, i) => ({ url: `https://e.test/${i}` })),
  });
  assert.equal(many.session.entries.length, MAX_SESSION_ENTRIES, 'entry cap enforced');
});

// ------------------------------------------------------------- bookmarks

const BOOKMARK_HTML = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
  <DT><H3>Development</H3>
  <DL><p>
    <DT><A HREF="https://docs.godotengine.org/en/stable/">Godot Docs</A>
    <DT><H3>Python</H3>
    <DL><p>
      <DT><A HREF="https://docs.python.org/3/">Python3 docs</A>
      <DT><A HREF="not a url at all">broken</A>
      <DT><A HREF="javascript:alert(1)">hostile</A>
    </DL><p>
  </DL><p>
  <DT><A HREF="https://jvns.ca/">Julia Evans</A>
</DL><p>`;

test('parseBookmarksHtml extracts folders, bookmarks and invalid entries', () => {
  const result = parseBookmarksHtml(BOOKMARK_HTML);
  assert.equal(result.ok, true);
  assert.equal(result.counts.folders, 2, 'Development and Python');
  assert.equal(result.counts.bookmarks, 3, 'godot, python, jvns');
  assert.equal(result.invalid.length, 2, 'broken href + javascript: scheme');

  const dev = result.roots.find((node) => node.name === 'Development');
  assert.ok(dev, 'top-level folder kept');
  assert.equal(dev.children.filter((c) => c.type === 'bookmark').length, 1);
  const python = dev.children.find((c) => c.type === 'folder' && c.name === 'Python');
  assert.ok(python, 'nested hierarchy preserved');
  assert.equal(python.children.filter((c) => c.type === 'bookmark').length, 1);
  assert.equal(result.roots.filter((n) => n.type === 'bookmark').length, 1, 'root-level bookmark');
});

test('hostile bookmark HTML never yields executable content', () => {
  const hostile = `<html><body>
    <script>window.stolen = true;</script>
    <DL><p>
      <DT><A HREF="https://ok.example.com/" onclick="window.stolen=true" onmouseover="x()">Ok</A>
      <DT><H3><img src=x onerror="window.stolen=true">Folder</H3>
      <DL><p><DT><A HREF="data:text/html,<script>1</script>">data url</A></DL>
    </DL></body>`;
  const result = parseBookmarksHtml(hostile);
  assert.equal(result.ok, true);
  assert.equal(result.roots.filter((n) => n.type === 'bookmark').length, 1, 'only the https bookmark');
  const serialized = JSON.stringify(result.roots);
  assert.ok(!serialized.includes('onclick'), 'no attributes are carried over');
  assert.ok(!serialized.includes('onerror'), 'no attributes are carried over');
  assert.ok(!serialized.includes('data:'), 'data: urls rejected');
  assert.equal(dom.window.stolen, undefined, 'scripts never executed');
});

test('parseBookmarksHtml rejects empty and non-bookmark files', () => {
  assert.equal(parseBookmarksHtml('').ok, false);
  assert.equal(parseBookmarksHtml('<html><body><p>hello</p></body></html>').ok, false);
});

// ----------------------------------------------------------------- fuzzy

test('fuzzyScore favors exact substrings, prefixes and word starts', () => {
  assert.ok(fuzzyScore('godot', 'Godot Engine Docs') > fuzzyScore('godot', 'Engoded Godot-ish notes'));
  assert.ok(fuzzyScore('gdd', 'Godot dev docs') > 0, 'subsequence matches');
  assert.equal(fuzzyScore('zzz', 'Godot'), -1, 'no match is -1');
  assert.equal(fuzzyScore('', 'anything'), 0);
  assert.ok(fuzzyScore('documentation', 'documentation') > fuzzyScore('documentation', 'doc documentation'));
});

test('matchCommands ranks commands and honours aliases and limits', () => {
  const hits = matchCommands('save tab', COMMANDS);
  assert.ok(hits.length > 0);
  assert.ok(hits.some((c) => c.id === 'save-current' || c.id === 'multi-save'));

  const themeHits = matchCommands('theme', COMMANDS);
  assert.ok(themeHits.some((c) => c.id === 'cycle-theme'));

  const all = matchCommands('', COMMANDS, 5);
  assert.equal(all.length, 5, 'empty query returns the first entries up to the limit');

  const wsHits = matchCommands('university', workspaceCommands([{ id: 'w1', name: 'University' }], null));
  assert.equal(wsHits.length, 1);
  assert.equal(wsHits[0].workspaceId, 'w1');
});

// -------------------------------------------------------------- workspaces

test('workspaceTabIds references canonical records across folders', () => {
  const folders = [
    { id: 'root', parentId: null },
    { id: 'child', parentId: 'root' },
    { id: 'other', parentId: null },
  ];
  const tabs = [
    { id: 't1', folderId: 'child', deletedAt: null },
    { id: 't2', folderId: 'other', deletedAt: null },
    { id: 't3', folderId: 'root', deletedAt: null },
    { id: 't4', folderId: 'root', deletedAt: 123 },
  ];
  const workspace = { tabIds: ['t2'], folderIds: ['root'] };
  const effective = workspaceTabIds(workspace, folders, tabs);
  assert.deepEqual([...effective].sort(), ['t1', 't2', 't3'], 'direct + folder subtree, trash excluded');
  assert.equal(workspaceTabIds(null, folders, tabs), null, 'global view is null');
});

test('workspaceFolderIds includes assigned, descendants and ancestors', () => {
  const folders = [
    { id: 'a', parentId: null },
    { id: 'b', parentId: 'a' },
    { id: 'c', parentId: 'b' },
    { id: 'x', parentId: null },
  ];
  const ids = workspaceFolderIds({ folderIds: ['c'], tabIds: [] }, folders);
  assert.deepEqual([...ids].sort(), ['a', 'b', 'c'], 'ancestors make nested assignments reachable');
  assert.equal(workspaceFolderIds({ folderIds: [], tabIds: [] }, folders).size, 0);
});

// ------------------------------------------------------------------ stats

test('computeStats derives collection and activity metrics from records only', () => {
  const now = Date.now();
  const day = 86400000;
  const tabs = [
    { id: '1', hostname: 'www.github.com', folderId: 'f1', readingStatus: 'completed', favorite: true, readLater: false, note: 'x', tags: ['t1'], createdAt: now - day, openedCount: 5, deletedAt: null },
    { id: '2', hostname: 'github.com', folderId: 'f1', readingStatus: 'unread', favorite: false, readLater: true, note: '', tags: [], createdAt: now, openedCount: 0, deletedAt: null },
    { id: '3', hostname: 'example.com', folderId: 'f2', readingStatus: 'in_progress', favorite: false, readLater: false, note: '', tags: ['t1'], createdAt: now, openedCount: null, deletedAt: null },
    { id: '4', hostname: 'gone.com', folderId: 'f2', readingStatus: 'unread', favorite: false, readLater: false, note: '', tags: [], createdAt: now, deletedAt: now },
  ];
  const stats = computeStats({
    tabs,
    folders: [{ id: 'f1', name: 'Big', type: 'site' }, { id: 'f2', name: 'Small', type: 'site' }, { id: 'f3', name: 'Nested', parentId: 'f1', type: 'custom' }],
    tags: [{ id: 't1' }],
    workspaces: [{ id: 'w1' }],
    sessions: [{ id: 's1' }],
    activity: { sessionsSaved: 3 },
  });

  assert.equal(stats.totals.tabs, 3, 'trashed excluded');
  assert.equal(stats.totals.trashed, 1);
  assert.equal(stats.totals.nestedFolders, 1);
  assert.equal(stats.totals.favorites, 1);
  assert.equal(stats.totals.readLater, 1);
  assert.equal(stats.totals.untagged, 1);
  assert.equal(stats.totals.withNotes, 1);
  assert.deepEqual(stats.status, { unread: 1, in_progress: 1, completed: 1 });
  assert.equal(stats.topDomains[0].domain, 'github.com', 'www stripped, counts merged');
  assert.equal(stats.topDomains[0].count, 2);
  assert.equal(stats.largestFolders[0].name, 'Big');
  assert.equal(stats.readingProgress, 67, 'in progress + completed / total');
  assert.equal(stats.activity.unknownHistory, 1, 'legacy null counted separately');
  assert.equal(stats.activity.neverOpened, 1, 'tracked zero is known never-opened');
  assert.equal(stats.activity.openedViaCofretabs, 5);
  assert.equal(stats.activity.sessionsSaved, 3);
  assert.equal(stats.activity.mostOpened[0].openedCount, 5);

  const empty = computeStats({});
  assert.equal(empty.totals.tabs, 0);
  assert.equal(empty.readingProgress, 0, 'no division by zero');
});

// ------------------------------------------------------- open-tab triage

test('classifyOpenTabs hides incognito and rejects non-http pages', () => {
  const tabs = [
    { id: 1, url: 'https://example.com/', incognito: false },
    { id: 2, url: 'chrome://settings', incognito: false },
    { id: 3, url: 'https://secret.example/', incognito: true },
    { id: 4, url: 'chrome-extension://abc/src/library/library.html', incognito: false },
    { id: 5, url: 'about:blank', incognito: false },
    { id: 6, url: 'https://ok.example/', incognito: false },
    { id: 7, url: 'not even a url', incognito: false },
  ];
  const { savable, restricted, incognitoCount } = classifyOpenTabs(tabs);
  assert.deepEqual(savable.map((tab) => tab.id), [1, 6], 'only http(s) non-private pages');
  assert.deepEqual(restricted.map((tab) => tab.id), [2, 4, 5, 7]);
  assert.equal(incognitoCount, 1, 'incognito never enters the list');
});

test('windowsThatWouldClose flags only fully-selected windows', () => {
  const tabs = [
    { id: 1, windowId: 10 },
    { id: 2, windowId: 10 },
    { id: 3, windowId: 20 },
    { id: 4, windowId: 20 },
    { id: 5, windowId: 30 },
  ];
  assert.deepEqual(windowsThatWouldClose(tabs, [1, 2]), [10]);
  assert.deepEqual(windowsThatWouldClose(tabs, [1, 3]), [], 'partial windows are safe');
  assert.deepEqual(windowsThatWouldClose(tabs, [3, 4, 5]), [20, 30]);
  assert.deepEqual(windowsThatWouldClose(tabs, []), []);
  assert.deepEqual(windowsThatWouldClose([], [1]), []);
});


// ------------------------------------------------------- session restore

test('planSessionRestore honours skip/focus/copy and drops invalid urls', () => {
  const entries = [
    { url: 'https://a.test/one', title: 'One', active: true },
    { url: 'https://b.test/two', title: 'Two' },
    { url: 'https://a.test/one', title: 'One again' },
    { url: 'chrome://settings', title: 'settings' },
    { url: 'not valid', title: 'bad' },
  ];
  const open = ['https://a.test/one'];

  const skip = planSessionRestore(entries, open, 'skip');
  assert.deepEqual(skip.toCreate.map((e) => e.url), ['https://b.test/two']);
  assert.deepEqual(skip.toFocus, []);
  assert.equal(skip.toSkip.length, 2, 'both already-open entries skipped');
  assert.equal(skip.toCreate.length + skip.toFocus.length + skip.toSkip.length, 3, 'invalid urls dropped entirely');

  const focus = planSessionRestore(entries, open, 'focus');
  assert.equal(focus.toFocus.length, 2, 'each already-open match is focused');
  assert.deepEqual(focus.toFocus[0].url, 'https://a.test/one');

  const copy = planSessionRestore(entries, open, 'copy');
  assert.equal(copy.toCreate.filter((e) => e.url === 'https://a.test/one').length, 2, 'copy reopens even if open');
  assert.equal(copy.toFocus.length, 0);
});
