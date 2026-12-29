import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';

import { Vault } from '../src/storage/vault.js';

/**
 * Performance smoke test with generated, non-sensitive data (Task 016.6).
 * Sizes: 1,500 saved pages · 60 folders (3 levels) · 40 tags.
 * Thresholds are deliberately generous (the point is to catch accidental
 * O(n²) regressions, not to benchmark the machine); the measured numbers are
 * printed so the release report can quote real values.
 */

const TAB_COUNT = 1500;
const FOLDER_COUNT = 60;
const TAG_COUNT = 40;
const DAY = 86400000;

function buildPayload() {
  const now = Date.now();
  const folders = [];
  const roots = [];
  for (let i = 0; i < FOLDER_COUNT; i += 1) {
    const level = i < 10 ? 0 : i < 35 ? 1 : 2;
    const folder = {
      id: `f${i}`,
      key: `site${i}.example.com`,
      name: `Folder ${i}`,
      type: i % 5 === 0 ? 'custom' : 'site',
      parentId: level === 0 ? null : `f${Math.floor(i / 3) - 1}`,
      sortOrder: i % 4 === 0 ? i : null,
      pinned: i % 12 === 0,
      pinnedOrder: i % 12 === 0 ? i / 12 : null,
      color: i % 3 === 0 ? '#3366ff' : null,
      emoji: i % 7 === 0 ? '🚀' : null,
      icon: i % 4 === 0 ? 'dev' : null,
      createdAt: now - i * DAY,
      updatedAt: now,
    };
    if (folder.parentId && !folders.some((f) => f.id === folder.parentId)) folder.parentId = null;
    if (!folder.parentId) roots.push(folder.id);
    folders.push(folder);
  }

  const tags = [];
  for (let i = 0; i < TAG_COUNT; i += 1) {
    tags.push({ id: `t${i}`, name: `tag-${i}`, color: null, createdAt: now - i * DAY });
  }

  const tabs = [];
  const words = ['documentation', 'tutorial', 'reference', 'guide', 'article', 'video', 'course'];
  for (let i = 0; i < TAB_COUNT; i += 1) {
    const folder = folders[i % folders.length];
    tabs.push({
      id: `tab${i}`,
      title: `${words[i % words.length]} page ${i}`,
      url: `https://site${i % 200}.example.com/${words[i % words.length]}/${i}`,
      hostname: `site${i % 200}.example.com`,
      folderId: folder.id,
      folderName: folder.name,
      faviconUrl: '',
      note: i % 6 === 0 ? `note for page ${i}` : '',
      favorite: i % 9 === 0,
      tags: [`t${i % TAG_COUNT}`, `t${(i + 7) % TAG_COUNT}`],
      sortOrder: i % 5 === 0 ? i : null,
      readingStatus: ['unread', 'in_progress', 'completed'][i % 3],
      readLater: i % 11 === 0,
      lastOpenedAt: i % 4 === 0 ? now - (i % 60) * DAY : null,
      openedCount: i % 4 === 0 ? (i % 17) + 1 : 0,
      createdAt: now - (i % 120) * DAY,
      updatedAt: now,
      deletedAt: null,
    });
  }

  return { format: 'cofretabs-backup', schemaVersion: 2, tabs, folders, tags, smartFolders: [] };
}

async function measure(label, fn) {
  const started = process.hrtime.bigint();
  const result = await fn();
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  console.log(`  [perf] ${label}: ${ms.toFixed(1)} ms`);
  return { ms, result };
}

test('large generated collection stays responsive across organization reads', async (t) => {
  const vault = new Vault({ indexedDB: new IDBFactory(), dbName: `cofretabs-perf-${Date.now()}` });
  await vault.init();

  const payload = buildPayload();
  const importStats = await measure(`import ${TAB_COUNT} tabs / ${FOLDER_COUNT} folders / ${TAG_COUNT} tags`, () =>
    vault.importBackup(payload, 'replace'),
  );
  assert.equal(importStats.result.imported, TAB_COUNT);

  const budget = 2500; // ms — generous ceiling, catches complexity regressions

  const all = await measure('getLibrary() baseline', () => vault.getLibrary({ limit: 200 }));
  assert.equal(all.result.stats.active, TAB_COUNT);
  assert.ok(all.ms < budget, `baseline took ${all.ms.toFixed(1)}ms`);

  const text = await measure('text search ("documentation")', () =>
    vault.getLibrary({ query: 'documentation', limit: 200 }),
  );
  assert.ok(text.result.total > 0, 'search finds generated pages');
  assert.ok(text.ms < budget, `text search took ${text.ms.toFixed(1)}ms`);

  const syntax = await measure('advanced query (text + tag + is + status)', () =>
    vault.getLibrary({ query: 'documentation tag:tag-3 is:favorite status:unread', limit: 200 }),
  );
  assert.ok(syntax.ms < budget, `advanced query took ${syntax.ms.toFixed(1)}ms`);

  const smart = await measure('built-in smart folder (recent-saved)', () =>
    vault.getLibrary({ smart: { builtIn: 'recent-saved' }, limit: 200 }),
  );
  assert.ok(smart.result.total > 0);
  assert.ok(smart.ms < budget, `smart evaluation took ${smart.ms.toFixed(1)}ms`);

  const custom = await measure('custom smart folder (3 conditions, AND)', () =>
    vault.getLibrary({
      smart: {
        definition: {
          name: 'Perf',
          match: 'all',
          conditions: [
            { field: 'favorite', operator: 'is', value: true },
            { field: 'hasNotes', operator: 'is', value: true },
            { field: 'status', operator: 'is_not', value: 'completed' },
          ],
        },
      },
      limit: 200,
    }),
  );
  assert.ok(custom.ms < budget, `custom smart took ${custom.ms.toFixed(1)}ms`);

  const manual = await measure('manual sort', () => vault.getLibrary({ sort: 'manual', limit: 200 }));
  assert.ok(manual.ms < budget, `manual sort took ${manual.ms.toFixed(1)}ms`);

  const tags = await measure('listTags with usage counts', () => vault.listTags());
  assert.equal(tags.result.length, TAG_COUNT);
  assert.ok(tags.ms < budget, `listTags took ${tags.ms.toFixed(1)}ms`);

  const snapshot = await measure('getPanelSnapshot', () => vault.getPanelSnapshot());
  assert.ok(snapshot.ms < budget, `panel snapshot took ${snapshot.ms.toFixed(1)}ms`);

  const drill = await measure('getPanelSnapshot folder drill-down', () => {
    // Imported folders receive fresh ids, so resolve one by name first.
    const target = all.result.folders.find((folder) => folder.name === 'Folder 0');
    assert.ok(target, 'generated root folder exists');
    return vault.getPanelSnapshot(5, 60, { folderId: target.id });
  });
  assert.equal(drill.result.folderMode, true);
  assert.ok(drill.ms < budget, `drill-down took ${drill.ms.toFixed(1)}ms`);

  // Repeated filtering must not degrade (no listener/state leak in storage).
  const repeat = await measure('10 repeated filtered queries', async () => {
    for (let i = 0; i < 10; i += 1) {
      await vault.getLibrary({ query: `tag:tag-${i % TAG_COUNT}`, filters: null, limit: 50 });
    }
  });
  assert.ok(repeat.ms < budget * 2, `repeated queries took ${repeat.ms.toFixed(1)}ms`);

  await vault.close();
});
