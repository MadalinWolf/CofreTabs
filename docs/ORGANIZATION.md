# Organization Update — architecture & semantics

Reference for everything added by the **Organization Update (Tasks 007–016)**
and the outstanding Personalization items (Task 16.1). Written for
maintainers: it documents the storage model, the exact behavior of each
feature, and the deliberate limitations.

Developer: **MadalinWolf**. All behavior described here is local-only — no
network, accounts, telemetry or browser-history permissions are involved.

---

## 1. Folder hierarchy (Task 007)

### Representation

- Every folder record may carry an optional **`parentId`** (string or
  `null`). `null`/missing = **root level**, which is exactly how every folder
  written by older versions behaves — no migration of rows is needed.
- Folder **ids are stable** and never change for the life of the record:
  renaming, moving, recoloring and pinning all edit the same row, so every
  reference (tabs, pins, smart-folder conditions, backups) stays valid.
- Nesting is capped at **`MAX_FOLDER_DEPTH = 6`** (root folders are depth 1).
  The cap is enforced on every write path (`createFolder`, `moveFolder`) and
  again when importing untrusted data.

### Validation

`src/lib/organize.js` is the single source of truth for hierarchy rules:

| Guard | Code | Behavior |
|:--|:--|:--|
| Destination does not exist | `PARENT_NOT_FOUND` | rejected |
| Folder inside itself | `SELF_PARENT` | rejected |
| Move into own descendant | `CYCLE` | rejected |
| Subtree would exceed depth 6 | `MAX_DEPTH` | rejected as a whole |
| Protected built-ins | `PROTECTED_FOLDER` | Favorites cannot be moved/deleted/pinned |

Imported/unknown data is repaired instead of rejected by
`sanitizeHierarchy()`: dangling parents, self-parents, cycles and over-deep
chains are flattened to the nearest valid ancestor (i.e. become root). The
function is idempotent and bounded, so it is safe on any folder list.

### UI model

- **Library sidebar**: a persisted expandable tree (`cofretabs.expanded`
  in localStorage). Indentation is depth-based; leaf folders show a neutral
  dot instead of a toggle.
- **Folders view**: root-level folders only (Grid or List, Task 16.1).
- **Folder view**: a *subfolder block* (nested folders as cards/rows) followed
  by that folder's own saved pages. Tabs inside subfolders are shown when you
  open the subfolder itself.
- **Breadcrumbs**: `FOLDERS › Parent › … › Current`, every crumb clickable.
- **Injected panel**: simplified drill-down (§8) instead of a full tree.

### Deleting a folder — non-destructive by design

There is **no folder trash**; instead `vault.deleteFolder(id, options)`:

1. moves the folder's **direct** active tabs to the recoverable **Trash**;
2. **lifts immediate subfolders** to the deleted folder's parent (root when it
   was top-level) — descendants and their tabs are untouched;
3. with `options.trashDescendants` (opt-in checkbox in the confirm dialog),
   also moves the tabs inside those lifted subfolders to Trash;
4. returns an `undoSnapshot` so the whole operation can be reversed as one
   action (§7).

`restoreFolderSnapshot()` re-creates the original record (same id), re-parents
the lifted children, and un-trashes **only** the exact rows this deletion
trashed (matched by the deletion timestamp), so a newer unrelated Trash is
never affected. It refuses to run if the folder id was created again.

### Automatic domain folders

Domain folders are ordinary records with `type: 'site'` and a stable
`key` (hostname). Moving one into the hierarchy only sets its `parentId` —
its identity, key and tab references do not change, so saving another page
from the same domain still re-uses it (`findOrCreateFolder` matches by key)
and never creates duplicates or disturbs the user's arrangement.

---

## 2. Tags (Task 008)

- Separate `tags` object store (schema v2, §6):
  `{ id, name, nameLower, color?, createdAt }`.
- Tab records hold **`tags: string[]` of tag ids** — associations survive
  renames (id-based), and deleting a tag removes only the tag row plus its
  ids from tabs, never the websites.
- `normalizeTagName()` trims, collapses whitespace, strips markup/control
  characters and caps at 40 chars. Dedupe is case-insensitive via
  `nameLower` while the user's original casing is preserved for display.
- The edit dialog offers an existing-tag datalist plus free entry (creates on
  demand). List/Grid rows show up to **3 tag chips** with a `+N` overflow so
  cards never clutter.
- Tag chips, counts, inline rename (✎) and delete (×) live in the sidebar
  **TAGS** section. Rename and delete are also reachable per-tag there.
- Deleting a tag is undoable: the previous associations are captured and the
  tag is restored with its **original id**, so links re-attach exactly.
- Tag colors: optional `#rrggbb` on the tag record (reuses the existing
  color sanitizer); used as the chip accent.

---

## 3. Manual ordering & drag and drop (Task 009)

- Tab records carry an optional **`sortOrder`**; folders carry
  **`sortOrder`** for sibling order. A new **Manual order** sort option in the
  library sorts by `sortOrder` (unset = `Number.MAX_SAFE_INTEGER`, ties broken
  by recency/name). All other sort options behave exactly as before.
- Reordering (drag or ↑/↓ buttons) writes explicit indexes with
  `vault.reorderTabs/reorderFolders` in one transaction, so the manual order
  persists across restarts.
- **Interaction with filtering/search:** reordering operates on the currently
  visible list. When a search/filter is active the drag still rewrites the
  visible sequence; switching back to Manual order without filters shows the
  stored order. This is a documented limitation — filtered drags can compress
  the index space of hidden rows (they simply fall back to recency among the
  ordered set).
- **Drag & drop scope:** tabs → folders (and tab reordering in Manual mode),
  folders → folders, folders → root (drop on the folders-view background).
  Hierarchy validation is the same `moveFolder` code path as menus, so cycles,
  depth caps and protected folders are impossible to violate by dragging.
- **Indicators:** valid targets get a dashed green outline (`.drop-ok`),
  invalid ones a dashed red outline (`.drop-no`); the dragged element dims.
  Cancelled drags never write data (drop only runs on a valid target).
- **Accessibility:** every drag has a keyboard/pointer alternative —
  `MOVE` menus, the folder dialog's **Parent** select, and ↑/↓ buttons in the
  folder List view and in tab rows while Manual order is active. Drags never
  start from buttons, inputs, links or an active text selection.

---

## 4. Multi-select & bulk actions (Task 010)

- Checkboxes on every row/card; **Ctrl/Cmd-click** toggles, **Shift-click**
  selects a range anchored at the last selection, **Escape** clears,
  `ALL RESULTS` selects everything in the current result set (never hidden
  rows), `NONE` clears. The contextual toolbar shows the counter.
- Bulk actions: Move to folder, Tag…, Untag…, reading status, Favorite/
  Unfavorite, Mark/Unmark Read Later, Open, Trash, Restore, Delete forever.
- **Data integrity:** every bulk mutation is a single vault transaction
  (`bulkUpdateTabs`, `bulkTrash`, `bulkRestore`, `bulkTagTabs`,
  `bulkDeleteForever`) and reuses the same vault methods as the single-item
  controls — there is no second implementation of any action. Partial
  outcomes are reported honestly (`N updated · M could not be found`).
- **Open safeguard:** opening more than 3 selected tabs asks for confirmation
  and a hard cap of 25 tabs applies (the message says so).
- **Permanent deletion** requires ticking an acknowledgement checkbox in the
  confirm dialog and is never offered an undo.
- Selection is pruned after every load to the ids actually visible, so it can
  never point at filtered-out or deleted records.
- Grouped bulk operations push **one** undo entry (§7).

---

## 5. Pinned folders (Task 011)

- `pinned: boolean` + `pinnedOrder: number|null` **on the folder record** —
  pins are references, never duplicate rows. Renaming/recoloring/moving a
  pinned folder updates the same record everywhere; unpinning or deleting the
  folder clears the reference naturally (no orphan reconciliation needed).
- The sidebar gets a compact **PINNED** section (hidden when empty) with an
  unpin control; the injected panel shows pinned chips (§8).
- Manual pin order via `pinnedOrder` (pinning appends; `reorderPinned`
  rewrites indexes).
- Favorites remains a separate, virtual collection — it cannot be pinned
  (`PROTECTED_FOLDER`).

---

## 6. Smart folders (Task 012)

### Storage

Smart folders are **definitions, not records**: a JSON array in vault meta
under the key `smartFolders`. They never duplicate or move websites;
deleting one deletes nothing else.

### Built-ins (fixed list in `organize.js`)

| Id | Rule | Legacy notes |
|:--|:--|:--|
| `recent-saved` | saved within 7 days | — |
| `recent-opened` | opened through CofreTabs within 14 days | requires tracked history |
| `never-opened` | `openedCount === 0` | legacy (`openedCount: null`) is **excluded** — unknown is never presented as known |
| `untagged` | no tag ids | — |
| `forgotten` | not opened for ≥30 days | tracked records only; legacy records anchor on save date only when tracked |
| `with-notes` | non-empty note | — |
| `read-later` | `readLater === true` | — |

### Custom smart folders

Structured JSON, validated by `validateSmartDefinition()`:

```json
{ "name": "…", "match": "all|any",
  "conditions": [ { "field": "…", "operator": "…", "value": … } ] }
```

Fields: `folder, domain, tag, favorite, status, readLater, hasNotes,
savedDate, openedDate, text`. Operators per type (`is/is_not`,
`contains/not_contains`, `has/not_has`, `in_last_days/before/after`).
Max 8 conditions. **No expression is ever evaluated as code or as a regular
expression** — a value like `process.exit(1)` is just text to match.
Folder conditions include descendants (via the shared `isDescendant` check).
The builder UI in the library generates this structure from selects; invalid
definitions are skipped on import, never fatal.

### Open-history metadata

Local-only fields on tab records: `lastOpenedAt` (ms|null) and
`openedCount` (int|null). Written **only** when a page is opened *through*
CofreTabs (library open buttons, bulk open, panel → service-worker
`OPEN_URL`). No `history` permission, no surveillance, no fabricated dates.
`openedCount: null` marks pre-tracking (legacy) records distinctly from `0`
(known never-opened).

---

## 7. Reading status, Read Later & Undo (Tasks 013/014)

### Reading status & Read Later

- `readingStatus: 'unread' | 'in_progress' | 'completed'` — missing on legacy
  records defaults to **`unread`** (displayed, stored lazily).
- `readLater: boolean` — independent from `favorite` and from status; a page
  can be all three.
- Controls: click a status pill to cycle Unread → In progress → Completed,
  the **LATER** row button, the edit dialog fields, and bulk selectors.
- Indicators always combine a glyph **and** a word (`○ Unread`, `◐ In
  progress`, `● Completed`, `LATER`) — never color alone.
- Opening a page never changes status automatically.
- Both survive Trash/restore, editing, moving and backup round-trips.

### Undo

- Implementation: `src/lib/undo.js` — a **session-scoped, memory-only**,
  bounded stack (50 entries; oldest dropped). It does not survive a reload,
  which is the documented scope.
- Each entry = `{ label, run }` with the minimal previous state needed;
  bulk operations group into one entry. `run` must verify before writing and
  may return `{ ok: false, message }` — failed undos are put back and the
  user sees the explanation instead of silent loss.
- Toast pattern: `“5 websites moved to Trash — UNDO”`. The toast's UNDO runs
  *that specific* entry (not whatever is newest), so stale toasts cannot undo
  newer work.
- Covered: trash/restore, tab moves, favorite, status, Read Later, pins,
  folder moves, tab/folder reordering, tag assign/remove (bulk and dialog),
  tag deletion, folder deletion (snapshot), smart-folder deletion, bulk
  variants of all of these.
- **Never undoable (explicitly stated in the UI):** permanent deletion
  (single and bulk), emptying the Trash.

---

## 8. Injected panel

- **Drill-down:** clicking a folder tile requests a folder-scoped snapshot
  (`PANEL_SNAPSHOT` with `payload.folderId`) and renders a path bar
  `↑ Development › Godot  LIBRARY →`: up control, clickable crumbs (except the
  current one), and a direct link to the full library view. Root view lists
  root-level folders only; nested folders are reached by drilling.
- **Pinned chips** row under the search box (hidden when nothing is pinned).
- **Reading markers:** `◐ READING`, `● READ` and `LATER` appear in item meta.
- The panel only reads; every write goes through the existing messages.

---

## 9. Advanced search & visual filters (Task 015)

### Query syntax (`parseQuery`)

```
documentation tag:python is:favorite status:unread has:notes
domain:"news.ycombinator.com" folder:Development saved:7d opened:<=30d
```

- Recognized prefixes: `tag`, `domain`, `folder`, `is`, `status`, `has`,
  `saved`, `opened`. Quoted values support multi-word names.
- **Graceful degradation:** unknown prefixes, bad dates and malformed values
  fall back to plain text (they still search literally — nothing is lost) and
  `hasFilters` stays false for them.
- The query is *tokenized*, never compiled: no regex, no `eval`, no
  executable input of any kind.

### Filter semantics (shared by search, visual filters and smart folders)

One predicate — `matchesEntryFilters()` — is used by `getLibrary` for typed
queries, visual filter chips and smart-folder evaluation, so Grid, List and
smart views always agree.

- Ordinary text words: **AND** (every word must appear in title/url/host/
  folder name/note).
- Multiple `tag:` filters: **OR**. All other categories: **AND**.
- Visual chips (sidebar tag clicks) apply **in addition to** the typed query.
- `folder:` by id **includes descendants**; by exact name matches that folder.
- Missing/unknown metadata never matches a positive filter (e.g. legacy
  records fail `opened:7d`).
- Trash is only searched in the Trash view; protected virtual collections
  (Favorites) behave as views, not folders.
- Active chips are listed in a filter bar with per-chip `×` and **CLEAR ALL**.

---

## 10. Storage, migration & backup

- **IndexedDB schema v2** (`SCHEMA_VERSION = 2`): the only structural change
  is a new `tags` object store. The migration is additive, guarded
  (`if (oldVersion < 2 && !contains('tags'))`) and idempotent — **no existing
  row is read or rewritten**, and the meta bookkeeping runs through the
  versionchange transaction (`event.target.transaction`) for portability.
- All other new fields are optional on existing records and normalize to safe
  defaults on read (`publicFolder`/`publicEntry`): legacy folders become
  root-level/unpinned/iconless, legacy tabs become untagged/unread/unmarked
  with `openedCount: null` (unknown history).
- Identifiers are never regenerated for existing rows; the database is never
  reset.
- **Backup schema v2** (`BACKUP_SCHEMA_VERSION = 2`, see
  `docs/BACKUP-FORMAT.md`): exports folder hierarchy/order/pins/icon, tags +
  associations, reading metadata, smart-folder definitions and an appearance
  snapshot (restored only by a `replace` import).
  - v1 files import unchanged (missing fields normalize to defaults).
  - v2 files imported by older builds are rejected with a clear
    `INCOMPATIBLE_SCHEMA` message instead of silent data loss.
  - Import repairs dangling/cyclic/depth-invalid hierarchy refs, drops
    unknown tag ids from associations, and skips invalid smart definitions —
    never fatally, never silently discarding valid rows.
  - Merge semantics are unchanged: dedupe by URL, existing folders win,
    tags merge by case-insensitive name (associations re-map by id).

---

## 11. Known limitations

1. **Undo is session-scoped** (bounded to 50 actions, cleared on reload).
2. **Filtered reordering** rewrites only the visible sequence (§3).
3. Folder nesting is capped at **6 levels** (safety/performance guard).
4. Opening many tabs is capped at **25 per bulk action** (with confirmation
   from 3 up).
5. Native HTML5 drag *initiation* was verified with browser input events in
   headless Chromium only to the point where `dragstart` fires; the full
   drag→drop chain was additionally exercised with synthetic `DragEvent`s in
   the harness (`verification.json` records which path ran). Manual pointer
   verification remains part of the owner checklist.
6. Last-opened metadata only exists for pages opened through CofreTabs;
   legacy pages are deliberately excluded from Never Opened/Forgotten until
   they are opened once.

---

## 12. Test & evidence map

- `tests/organize.test.mjs` — hierarchy/cycles/depth/sanitize, tags, smart
  rules, query parser, combined filtering.
- `tests/vault-organization.test.mjs` — nested folders, non-destructive
  delete + snapshot restore, tag lifecycle, bulk ops, pins, manual order,
  open history, panel drill-down, **v1→v2 in-place migration**.
- `tests/undo.test.mjs` — bounded stack, targeted toast undo, failure
  semantics.
- `tests/folder-icons.test.mjs` — icon whitelist, inert SVG, priority chain,
  backup round-trip.
- `tests/performance.test.mjs` — generated 1,500-page/60-folder/40-tag
  collection with measured timings.
- `tests/backup.test.mjs` — schema v2 + legacy v1 acceptance.
- Browser evidence: `docs/screenshots/organization-update/` (24 PNGs +
  `verification.json` with the machine-readable checks per shot).
