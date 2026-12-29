# CofreTabs v1.3.0 — Release Notes

**Release date:** 2026-12-29
**Package:** `CofreTabs-v1.3.0.zip` → `CofreTabs-v1.3.0/` (load unpacked)
**Manifest:** v3, Chrome 102+, local-only. No build step, no server, no accounts.

CofreTabs v1.3.0 combines the Personalization Update additions and the complete
**Organization Update (Tasks 007–016)**: folders that nest, tags, drag & drop,
bulk actions, pinned folders, smart folders, reading status, undo and advanced
search — all still100% local.

## Highlights

### Nested folders

- Folders inside folders up to six levels deep, with guards against loops,
  self-parenting and over-deep moves.
- Expandable sidebar tree (expansion persists), breadcrumb navigation and a
  subfolder block inside folder views.
- Deleting a folder never destroys content: its tabs go to recoverable Trash,
  its subfolders are lifted to the deleted folder's parent, and the whole
  operation is undoable.
- Automatic domain folders keep their identity when moved into the hierarchy —
  saving the same domain again re-uses the folder.

### Tags

- Multiple tags per page, stored by id so renames keep every assignment.
- Sidebar management with usage counts, inline rename and safe delete (undoable).
- Chips on every row and card (Grid and List) with compact `+N` overflow.
- Search with `tag:name`, visual filter chips and bulk assign/remove.

### Drag & drop and manual ordering

- Drag pages into folders, folders into other folders, and folders back to the
  root; valid targets glow green, invalid ones red.
- New **Manual order** sort with persistent per-record ordering and ↑/↓ buttons
  as the keyboard-accessible alternative everywhere.

### Multi-select and bulk actions

- Checkboxes with Ctrl/Cmd toggle, Shift range, Escape to clear and an
  "all results" selector.
- One contextual toolbar: move, tag/untag, reading status, favorites, Read
  Later, open (confirmed above 3, capped at 25), Trash/Restore and acknowledged
  permanent deletion — each a single transaction with grouped undo.

### Pinned folders

- Pin any folder for quick access; sidebar section and panel chips, manual pin
  order, stored as references so renames and moves are always reflected.

### Smart folders

- Built-ins: Recently Saved, Recently Opened, Never Opened, Untagged,
  Forgotten, With Notes, Read Later.
- Custom rule builder: folder, domain, tag, favorite, reading status, Read
  Later, notes, saved/opened dates and text — combined with AND/OR.
- Rules are structured, validated data. Nothing is ever executed as code.
- Local-only open history (`lastOpenedAt`, `openedCount`) tracks only pages
  opened through CofreTabs; legacy records are never presented as
  "never opened".

### Read Later and reading status

- Unread → In progress → Completed with glyph **and** word indicators; opening
  a page never marks it read.
- Read Later stays independent of favorites and status; both survive Trash,
  restarts and backups.

### Undo

- Session-scoped, bounded undo surfaced as "… — UNDO" toasts for trashes,
  moves, favorites, status, pins, reordering, tags, folder deletion, smart
  folders and every bulk variant. Permanent deletions are clearly final.

### Advanced search and visual filters

- `documentation tag:python is:favorite status:unread has:notes domain:github.com saved:7d`
  with quoted values and graceful plain-text fallback for anything unknown.
- Removable filter chips with Clear All; one shared engine keeps Grid, List
  and smart-folder results identical.

### Outstanding Personalization items

- **Graphical folder icons:**20 curated, whitelisted local SVG icons next to
  emoji and the default glyph — only validated ids are ever rendered.
- **Folder Grid/List:** the folders view honors the layout toggle with full
  nesting, customization, pins and reorder controls.
- **Responsive layouts:** verified in a real browser at 1920/1280/1024/768/420
  px with automated overflow checks.
- **Theme synchronization:** retested in an isolated profile — library theme,
  per-theme accent and density reach the injected panel live.

## Data, migration and compatibility

- IndexedDB **schema v2**: a single additive, guarded, idempotent migration
  (the `tags` store). No existing row is rewritten; every new field defaults
  safely for legacy records.
- Backup **schema v2** with hierarchy, manual order, pins, icons, tags and
  associations, reading metadata, smart-folder definitions and an appearance
  snapshot. **v1 backups import unchanged**; newer files are refused with a
  clear `INCOMPATIBLE_SCHEMA` message instead of silent data loss.

## Verification

- **178/178 automated tests**, including hierarchy/cycle guards, tag
  lifecycle, bulk transactions, pins, smart rules, search parsing, undo
  semantics, icon whitelisting, v1→v2 migration and a performance suite over
  generated collections (≈16 ms text search on1,500 pages).
- Browser-verified screenshot evidence plus machine-readable checks in
  `docs/screenshots/` (zero console errors; no horizontal overflow at any
  tested width).
- SHA-256 of the package is recorded in `CofreTabs-v1.3.0.json` and attached
  to the GitHub release.

## Install

1. Download `CofreTabs-v1.3.0.zip` and extract it.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Choose **Load unpacked** and select the extracted folder (or `dist/` from a
   source build).

Your existing vault upgrades in place — nothing is reset. Export a backup
first if you want a rollback point.
