import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BUILT_IN_SMART_FOLDERS,
  MAX_FOLDER_DEPTH,
  READING_STATUS_LABELS,
  childrenOf,
  descendantIds,
  filterChipLabel,
  folderDepth,
  folderPath,
  matchesBuiltIn,
  matchesEntryFilters,
  matchesSmartDefinition,
  normalizeTagName,
  operatorsForField,
  parseQuery,
  pathLabel,
  sanitizeHierarchy,
  sortFolderSiblings,
  validateParentMove,
  validateSmartDefinition,
} from '../src/lib/organize.js';

function tree() {
  // Development > Python > Tutorials ; Development > Godot ; Personal
  return [
    { id: 'dev', name: 'Development', parentId: null, sortOrder: null },
    { id: 'python', name: 'Python', parentId: 'dev', sortOrder: null },
    { id: 'tutorials', name: 'Tutorials', parentId: 'python', sortOrder: null },
    { id: 'godot', name: 'Godot', parentId: 'dev', sortOrder: null },
    { id: 'personal', name: 'Personal', parentId: null, sortOrder: null },
  ];
}

// ---------------------------------------------------------------- hierarchy

test('validateParentMove allows roots, rejects self-parenting and cycles', () => {
  const folders = tree();
  assert.equal(validateParentMove(folders, 'new', null).ok, true);
  assert.equal(validateParentMove(folders, 'dev', 'personal').ok, true);
  assert.equal(validateParentMove(folders, 'dev', 'dev').ok, false);
  assert.equal(validateParentMove(folders, 'dev', 'dev').code, 'SELF_PARENT');
  // Moving Development under its own descendant would create a loop.
  const cycle = validateParentMove(folders, 'dev', 'tutorials');
  assert.equal(cycle.ok, false);
  assert.equal(cycle.code, 'CYCLE');
  const missing = validateParentMove(folders, 'dev', 'ghost');
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'PARENT_NOT_FOUND');
});

test('validateParentMove enforces the nesting depth cap for whole subtrees', () => {
  // A 6-level chain (d0..d5) plus a 2-level subtree (sub1 > sub2).
  const deep = [];
  for (let i = 0; i < MAX_FOLDER_DEPTH; i += 1) {
    deep.push({ id: `d${i}`, name: `D${i}`, parentId: i === 0 ? null : `d${i - 1}` });
  }
  deep.push({ id: 'sub1', name: 'Sub1', parentId: null });
  deep.push({ id: 'sub2', name: 'Sub2', parentId: 'sub1' });

  // Under d4 the subtree would reach depth 7 — rejected as a whole.
  const check = validateParentMove(deep, 'sub1', 'd4');
  assert.equal(check.ok, false);
  assert.equal(check.code, 'MAX_DEPTH');
  // Under d2 the deepest leaf sits at depth 5 — allowed.
  assert.equal(validateParentMove(deep, 'sub1', 'd2').ok, true);
  // The same subtree fits at the root.
  assert.equal(validateParentMove(deep, 'sub1', null).ok, true);
});

test('folderPath, pathLabel and descendantIds walk the hierarchy safely', () => {
  const folders = tree();
  assert.deepEqual(folderPath(folders, 'tutorials').map((f) => f.id), ['dev', 'python', 'tutorials']);
  assert.equal(pathLabel(folders, 'tutorials'), 'Development / Python / Tutorials');
  assert.deepEqual([...descendantIds(folders, 'dev')].sort(), ['godot', 'python', 'tutorials']);
  assert.equal(folderDepth(folders, 'dev'), 1);
  assert.equal(folderDepth(folders, 'tutorials'), 3);
  // Corrupt cyclic data must not hang.
  const cyclic = [
    { id: 'a', name: 'A', parentId: 'b' },
    { id: 'b', name: 'B', parentId: 'a' },
  ];
  assert.ok(folderDepth(cyclic, 'a') >= 1);
  // The walk stops at the cycle instead of recursing forever.
  const cyclePath = folderPath(cyclic, 'a').map((f) => f.id);
  assert.equal(cyclePath.length, 2);
  assert.ok(cyclePath.includes('a'));
});

test('childrenOf separates root level from nested folders', () => {
  const folders = tree();
  assert.deepEqual(childrenOf(folders, null).map((f) => f.id), ['dev', 'personal']);
  assert.deepEqual(childrenOf(folders, 'dev').map((f) => f.id), ['python', 'godot']);
});

test('sortFolderSiblings orders by explicit sortOrder first, then name', () => {
  const list = [
    { id: 'c', name: 'Charlie', sortOrder: 1 },
    { id: 'a', name: 'Alpha', sortOrder: null },
    { id: 'b', name: 'Bravo', sortOrder: 0 },
    { id: 'd', name: 'alpha', sortOrder: null },
  ];
  assert.deepEqual(sortFolderSiblings(list).map((f) => f.id), ['b', 'c', 'a', 'd']);
});

test('sanitizeHierarchy repairs dangling parents, self-parents, cycles and depth', () => {
  const folders = [
    { id: 'root', name: 'Root', parentId: null },
    { id: 'dangling', name: 'Dangling', parentId: 'ghost' },
    { id: 'self', name: 'Self', parentId: 'self' },
    { id: 'x', name: 'X', parentId: 'y' },
    { id: 'y', name: 'Y', parentId: 'x' },
  ];
  sanitizeHierarchy(folders);
  const byId = new Map(folders.map((f) => [f.id, f]));
  assert.equal(byId.get('dangling').parentId, null);
  assert.equal(byId.get('self').parentId, null);
  // At least one side of the cycle is broken; the graph must be walkable.
  const broken = byId.get('x').parentId === null || byId.get('y').parentId === null;
  assert.ok(broken, 'a cycle must be broken');
  // Idempotent: running again changes nothing.
  const before = JSON.stringify(folders);
  sanitizeHierarchy(folders);
  assert.equal(JSON.stringify(folders), before);
});

// -------------------------------------------------------------------- tags

test('normalizeTagName trims, collapses whitespace and blocks markup', () => {
  const ok = normalizeTagName('  Godot   Docs  ');
  assert.equal(ok.ok, true);
  assert.equal(ok.name, 'Godot Docs');
  assert.equal(ok.nameLower, 'godot docs');

  const markup = normalizeTagName('<img src=x onerror=alert(1)>');
  assert.equal(markup.ok, true);
  assert.ok(!markup.name.includes('<'));

  assert.equal(normalizeTagName('   ').ok, false);
  assert.equal(normalizeTagName(42).ok, false);
  const long = normalizeTagName('x'.repeat(200));
  assert.equal(long.name.length, 40);
});

// ----------------------------------------------------------- smart folders

test('built-in smart folders cover the documented rules', () => {
  const now = Date.now();
  const day = 86400000;
  const entry = {
    createdAt: now - 2 * day,
    lastOpenedAt: now - 40 * day,
    openedCount: 3,
    tags: ['tag-1'],
    note: 'hello',
    readLater: true,
    readingStatus: 'unread',
  };
  assert.equal(matchesBuiltIn('recent-saved', entry, now), true);
  assert.equal(matchesBuiltIn('recent-opened', entry, now), false);
  assert.equal(matchesBuiltIn('never-opened', entry, now), false);
  assert.equal(matchesBuiltIn('untagged', entry, now), false);
  assert.equal(matchesBuiltIn('forgotten', entry, now), true);
  assert.equal(matchesBuiltIn('with-notes', entry, now), true);
  assert.equal(matchesBuiltIn('read-later', entry, now), true);

  // Legacy records (openedCount null) are never claimed as known history.
  const legacy = { ...entry, openedCount: null, lastOpenedAt: null, note: '' };
  assert.equal(matchesBuiltIn('never-opened', legacy, now), false);
  assert.equal(matchesBuiltIn('forgotten', legacy, now), false);
  assert.equal(matchesBuiltIn('with-notes', legacy, now), false);

  const fresh = { ...entry, createdAt: now - 1 * day, lastOpenedAt: now - 1 * day, openedCount: 0, tags: [] };
  assert.equal(matchesBuiltIn('recent-saved', fresh, now), true);
  assert.equal(matchesBuiltIn('recent-opened', fresh, now), true);
  assert.equal(matchesBuiltIn('never-opened', fresh, now), true);
  assert.equal(matchesBuiltIn('untagged', fresh, now), true);
  assert.equal(matchesBuiltIn('forgotten', fresh, now), false);

  assert.equal(BUILT_IN_SMART_FOLDERS.length, 7);
});

test('validateSmartDefinition accepts structured rules and rejects hostile input', () => {
  const good = validateSmartDefinition({
    name: 'Python favorites',
    match: 'all',
    conditions: [
      { field: 'tag', operator: 'has', value: 'python' },
      { field: 'favorite', operator: 'is', value: true },
    ],
  });
  assert.equal(good.ok, true);
  assert.equal(good.definition.conditions.length, 2);

  assert.equal(validateSmartDefinition({ name: '', conditions: [{ field: 'favorite', operator: 'is', value: true }] }).ok, false);
  assert.equal(validateSmartDefinition({ name: 'x', conditions: [] }).ok, false);
  assert.equal(validateSmartDefinition({ name: 'x', conditions: [{ field: 'evil', operator: 'is', value: 1 }] }).ok, false);
  assert.equal(
    validateSmartDefinition({
      name: 'x',
      conditions: Array.from({ length: 9 }, () => ({ field: 'favorite', operator: 'is', value: true })),
    }).ok,
    false,
  );
  // Executable-looking text is just text — never evaluated.
  const code = validateSmartDefinition({
    name: 'x',
    conditions: [{ field: 'text', operator: 'contains', value: 'process.exit(1)' }],
  });
  assert.equal(code.ok, true);
  assert.equal(code.definition.conditions[0].value, 'process.exit(1)');
  // Bad dates and days are rejected.
  assert.equal(
    validateSmartDefinition({ name: 'x', conditions: [{ field: 'savedDate', operator: 'before', value: 'not-a-date' }] }).ok,
    false,
  );
  assert.equal(
    validateSmartDefinition({ name: 'x', conditions: [{ field: 'savedDate', operator: 'in_last_days', value: -5 }] }).ok,
    false,
  );
});

test('matchesSmartDefinition combines conditions with AND/OR and folder descendants', () => {
  const folders = tree();
  const ctx = {
    isDescendant: (ancestor, id) => descendantIds(folders, ancestor).has(id),
    now: Date.now(),
  };
  const entry = {
    folderId: 'tutorials',
    hostname: 'docs.python.org',
    tags: ['python'],
    favorite: true,
    readingStatus: 'unread',
    readLater: false,
    note: '',
    createdAt: Date.now(),
    lastOpenedAt: null,
    title: 'Python docs',
  };

  const all = {
    name: 'All',
    match: 'all',
    conditions: [
      { field: 'folder', operator: 'is', value: 'dev' }, // ancestor match via descendants
      { field: 'favorite', operator: 'is', value: true },
    ],
  };
  assert.equal(matchesSmartDefinition(all, entry, ctx), true);

  const allFail = { ...all, conditions: [...all.conditions, { field: 'readLater', operator: 'is', value: true }] };
  assert.equal(matchesSmartDefinition(allFail, entry, ctx), false);

  const any = {
    name: 'Any',
    match: 'any',
    conditions: [
      { field: 'readLater', operator: 'is', value: true },
      { field: 'tag', operator: 'has', value: 'python' },
    ],
  };
  assert.equal(matchesSmartDefinition(any, entry, ctx), true);

  const status = { name: 'S', match: 'all', conditions: [{ field: 'status', operator: 'is', value: 'completed' }] };
  assert.equal(matchesSmartDefinition(status, entry, ctx), false);
});

test('operatorsForField returns only operators valid for the field type', () => {
  assert.deepEqual(operatorsForField('favorite'), ['is']);
  assert.ok(operatorsForField('tag').includes('has'));
  assert.ok(operatorsForField('savedDate').includes('in_last_days'));
  assert.deepEqual(operatorsForField('nope'), []);
  assert.deepEqual(operatorsForField('status'), ['is', 'is_not']);
  assert.equal(READING_STATUS_LABELS.in_progress, 'In progress');
});

// ------------------------------------------------------------ search parse

test('parseQuery separates plain text from structured filters', () => {
  const parsed = parseQuery('documentation tag:python is:favorite status:unread has:notes');
  assert.equal(parsed.text, 'documentation');
  assert.deepEqual(parsed.filters.tags, ['python']);
  assert.equal(parsed.filters.favorite, true);
  assert.equal(parsed.filters.status, 'unread');
  assert.equal(parsed.filters.hasNotes, true);
  assert.equal(parsed.hasFilters, true);
});

test('parseQuery supports quoted values, domains and relative dates', () => {
  const quoted = parseQuery('domain:"news.ycombinator.com" tag:"machine learning"');
  assert.equal(quoted.filters.domain, 'news.ycombinator.com');
  assert.deepEqual(quoted.filters.tags, ['machine learning']);

  const dates = parseQuery('saved:7d opened:<=30d');
  assert.equal(dates.filters.savedWithinDays, 7);
  assert.equal(dates.filters.openedWithinDays, 30);

  const folder = parseQuery('folder:Development');
  assert.equal(folder.filters.folder, 'development');
});

test('parseQuery degrades gracefully on unknown or malformed expressions', () => {
  const unknown = parseQuery('colour:blue hello');
  // Unknown prefix stays part of the plain text search.
  assert.ok(unknown.text.includes('colour:blue'));
  assert.equal(unknown.hasFilters, false);

  const empty = parseQuery('');
  assert.equal(empty.text, '');
  assert.equal(empty.hasFilters, false);

  const justColon = parseQuery(':');
  assert.equal(justColon.hasFilters, false);

  const badDate = parseQuery('saved:soon');
  assert.equal(badDate.filters.savedWithinDays, null);
  assert.ok(badDate.text.includes('saved:soon'));
});

test('parseQuery never treats input as a regular expression', () => {
  const parsed = parseQuery('a.*b (group) [x]');
  assert.equal(parsed.hasFilters, false);
  assert.ok(parsed.text.includes('a.*b'));
});

// ------------------------------------------------------- combined filtering

function filterFixture() {
  const folders = tree();
  return {
    foldersById: new Map(folders.map((f) => [f.id, f])),
    isDescendant: (ancestor, id) => descendantIds(folders, ancestor).has(id),
    now: Date.now(),
    tagNames: { t1: 'python', t2: 'gamedev' },
  };
}

test('matchesEntryFilters combines text, tags, domain, status and notes', () => {
  const ctx = filterFixture();
  const entry = {
    title: 'Python documentation',
    url: 'https://docs.python.org/3/',
    hostname: 'docs.python.org',
    folderName: 'Python',
    folderId: 'python',
    note: 'great reference',
    tags: ['t1', 't2'],
    favorite: true,
    readLater: false,
    readingStatus: 'in_progress',
    createdAt: Date.now() - 3 * 86400000,
    lastOpenedAt: null,
  };

  const textOnly = parseQuery('documentation');
  assert.equal(matchesEntryFilters(entry, textOnly, ctx), true);
  assert.equal(matchesEntryFilters(entry, parseQuery('nope'), ctx), false);

  // Multiple tags combine with OR.
  assert.equal(matchesEntryFilters(entry, parseQuery('tag:python'), ctx), true);
  assert.equal(matchesEntryFilters(entry, parseQuery('tag:gamedev'), ctx), true);
  assert.equal(matchesEntryFilters(entry, parseQuery('tag:rust'), ctx), false);

  // Domains match subdomains too.
  assert.equal(matchesEntryFilters(entry, parseQuery('domain:python.org'), ctx), true);
  assert.equal(matchesEntryFilters(entry, parseQuery('domain:example.com'), ctx), false);

  // Status defaults missing values to unread.
  assert.equal(matchesEntryFilters(entry, parseQuery('status:in_progress'), ctx), true);
  assert.equal(matchesEntryFilters(entry, parseQuery('status:unread'), ctx), false);
  assert.equal(matchesEntryFilters({ ...entry, readingStatus: undefined }, parseQuery('status:unread'), ctx), true);

  // is:favorite / has:notes / is:readlater.
  assert.equal(matchesEntryFilters(entry, parseQuery('is:favorite'), ctx), true);
  assert.equal(matchesEntryFilters(entry, parseQuery('has:notes'), ctx), true);
  assert.equal(matchesEntryFilters(entry, parseQuery('is:readlater'), ctx), false);

  // Folder filter by id includes descendants; by exact name matches directly.
  assert.equal(matchesEntryFilters(entry, parseQuery('folder:dev'), ctx), true);
  assert.equal(matchesEntryFilters(entry, parseQuery('folder:python'), ctx), true);
  assert.equal(matchesEntryFilters(entry, parseQuery('folder:personal'), ctx), false);

  // Saved-within-days.
  assert.equal(matchesEntryFilters(entry, parseQuery('saved:7d'), ctx), true);
  assert.equal(matchesEntryFilters(entry, parseQuery('saved:1d'), ctx), false);

  // Text + filter in one query.
  assert.equal(matchesEntryFilters(entry, parseQuery('documentation tag:python is:favorite'), ctx), true);
  assert.equal(matchesEntryFilters(entry, parseQuery('documentation tag:rust'), ctx), false);

  // Unknown metadata never matches a positive filter.
  assert.equal(matchesEntryFilters(entry, parseQuery('opened:7d'), ctx), false);
});

test('matchesEntryFilters applies untagged and visual-only filter objects', () => {
  const ctx = filterFixture();
  const tagged = { title: 'x', url: 'https://a.test', hostname: 'a.test', tags: ['t1'], createdAt: Date.now() };
  const untaggedEntry = { title: 'y', url: 'https://b.test', hostname: 'b.test', tags: [], createdAt: Date.now() };

  assert.equal(matchesEntryFilters(untaggedEntry, parseQuery('is:untagged'), ctx), true);
  assert.equal(matchesEntryFilters(tagged, parseQuery('is:untagged'), ctx), false);

  // Visual filters are a parsed-shaped object with an empty text part.
  const visual = { text: '', filters: { ...parseQuery('').filters, favorite: true }, hasFilters: true };
  assert.equal(matchesEntryFilters({ ...tagged, favorite: true }, visual, ctx), true);
  assert.equal(matchesEntryFilters({ ...tagged, favorite: false }, visual, ctx), false);
});

test('filterChipLabel produces readable labels for every chip', () => {
  assert.equal(filterChipLabel('domain', 'example.com'), 'domain: example.com');
  assert.equal(filterChipLabel('status', 'unread'), 'status: Unread');
  assert.equal(filterChipLabel('tags', ['a']), 'tag: a');
  assert.equal(filterChipLabel('savedWithinDays', 7), 'saved within 7d');
  assert.equal(filterChipLabel('favorite', true), 'favorites only');
});
