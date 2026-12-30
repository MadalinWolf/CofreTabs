# Changelog

All notable changes to CofreTabs are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

UI polish and acceptance fixes after the owner's first manual pass on
v2.0.0 (FIX 001–003), plus the showcase/trailer media batch.

### Added

- **Showcase screenshot set (docs only):** 31 fresh shots in
  `docs/screenshots/showcase/` covering the full feature surface in
  different colors — seven themes, custom accents (gold/magenta), search +
  filter chips, smart-folder builder, edit dialog with tags, folder
  customization, bulk selection + undo toast, command palette,
  statistics, sessions + restore, multi-save, bookmark import preview,
  workspace scoping, side-panel save/drill-down, vault setup, protect
  dialog, locked placeholder, ghost view (dark + porcelain), security
  dashboard, Spanish UI, compact density and a 460 px responsive view —
  captured from the built extension with **0 console errors**
  (`verification.json` alongside the shots).
- **Video trailer (docs only):** `docs/media/cofretabs-trailer-v2-40s.mp4`
  — 40.000 s, 1440×900, H.264 + AAC, showing the app actually being used
  (panel SAVE & CLOSE, search, all seven themes, accents, folders, tags,
  sessions, vault unlock, ghost, emergency lock, palette, statistics).
  Soundtrack `docs/media/trailer-song.wav` is an original, fully
  synthesized loop (no samples — free of copyright). See
  `docs/TRAILER-STORYBOARD.md`. Not published — local until the owner
  approves.

### Changed

- **Keyboard shortcuts moved into a dedicated modal (FIX 001):** the
  sidebar now shows a single compact `⌨ KEYBOARD SHORTCUTS` button; the
  full configuration (all actions, combos, scopes, capture, conflict
  badges, reset, browser-settings link) lives in a responsive, internally
  scrollable dialog with no truncated action names. Escape closes it
  unless a capture is active; shortcuts stay inert while any dialog is
  open; the palette command opens the same modal. Editing, validation,
  conflict detection, reserved-key protection, defaults and saved
  assignments are unchanged.
- **Dynamic accent foreground contrast (FIX 002):** every element whose
  background is the user's accent now renders with the WCAG-measured ink
  token (`--btn-primary-text` from `deriveAccentVars` → `inkOn()` —
  relative-luminance comparison of black vs white, highest ratio wins,
  guaranteed ≥4.58:1 for any solid color): shortcut keycaps, primary
  buttons, filter chips, file buttons, folder icon toggles, row monograms
  and the keycap focus ring. Translucent default fills keep their
  historical colors; semantic warning/error/success colors are untouched.

### Fixed

- Keycaps and primary buttons on custom accents (e.g. Obsidian +
  `#FF004C`) were accent-on-accent and unreadable; now measured
  ≥4.5:1 against the actual composited background (browser-verified:
  `#FF004C` 5.36:1, `#FFFFFF` 21:1, `#000000` 5.32:1).
- **English UI no longer shows Spanish reading-status labels:** the `en`
  dictionary mapped `Unread`/`In progress`/`Completed` to their Spanish
  values (copy-paste from `es`, in both duplicate occurrences), so
  `applyLanguage()` painted "No leído / En curso / Completado" into static
  English markup — visible in the edit dialog's READING STATUS select.
  The English-source keys are identity again; the `es` dictionary is
  untouched and en/es parity tests still pass (265/265).

### Tests

- `tests/appearance.test.mjs`: ink selection for the required palette,
  mathematical AA bound across a 2,979-color sweep, deriveAccentVars ink
  emission. `tests/keyboard-modal.test.mjs`: sidebar/modal structure,
  all action labels localized, modal CSS guarantees, launcher wiring.
  Full suite: **265/265**.

## [2.0.0] - 29 December 2026

The **Private Vault + Advanced Privacy Update (Tasks 028–054)**, published
by explicit owner approval. Manual owner acceptance of Tasks 017–054 is
recorded in `docs/FINAL-ACCEPTANCE-CHECKLIST.md`; an independent security
review of the Private Vault has not been performed (see
`docs/SECURITY-VERIFICATION.md`).

### Added

- **Private Vault (optional):** master password + AES-256-GCM envelope
  encryption (PBKDF2-HMAC-SHA-256, 1M iterations, non-extractable session
  key), setup/unlock/change-password dialogs, local rate limiting (never
  destructive), auto-lock (window-close/1/5/15/30/60 min, timestamp-
  rechecked), Emergency Lock with session-generation invalidation, and a
  PRIVACY & SECURITY settings dashboard.
- **LOCKED records:** encrypted pages/folders shown as generic
  placeholders — title, URL, notes, tags, favicon and reading metadata are
  ciphertext; ordinary writes to protected rows are refused.
- **GHOST records + Ghost view:** excluded from every ordinary surface by
  storage-level query filtering (library, search, stats, palette,
  workspaces, panel, trash, counts); authenticated Ghost view with folder
  chips, ghost trash and already-encrypted folder creation.
- **Secret access:** `alt+shift+g` prompt shortcut, `/ghost` palette
  command (concealable from suggestions), optional 2-second logo-hold, and
  a documented settings route. All open the prompt only — never content.
- **Recovery key:** optional256-bit Crockford-base32 key with checksum,
  wrapping the same vault DEK via HKDF; generate/show-once/copy/save-to-
  file/regenerate/revoke with explicit revocation limitations.
- **Encrypted backups:** EXPORT COMPLETE BACKUP (normal rows + encrypted
  protected rows + key wrappers); import verifies decryptability before
  writing and refuses to merge ciphertext from a different vault
  (`PRIVATE_POLICY`); ordinary backups contain normal records only.
- **Backup reminders:** weekly/biweekly/monthly/off intervals with last-
  backup state and an in-app overdue notice (no new permissions).
- **Command palette:** `/ghost`, Emergency Lock and Privacy & security
  commands; keyboard shortcuts `alt+shift+g` / `alt+shift+l`.
- Security docs: `SECURITY-ARCHITECTURE.md`, `PRIVATE-VAULT.md`,
  `GHOST-MODE.md`, `RECOVERY.md`, `SECURITY-VERIFICATION.md`.

### Changed

- **Backup schema v4** (additive `privateVault` section; v1–v3 import
  unchanged; newer files rejected with `INCOMPATIBLE_SCHEMA`).
- Shortcut validation now accepts Ctrl **or** Alt as the page-safe anchor;
  Chrome's `ctrl+shift+h/j/u` added to the reserved table.
- Palette "Save current / Save & close current" no longer uses a window
  heuristic: one unambiguous target is used directly, multiple targets
  open an explicit chooser, cancel means nothing happens.
- Spanish pluralization fixed for selection counters ("1 seleccionada").

### Security notes

- Internal verification only — **independent security audit pending**;
  see `SECURITY-VERIFICATION.md` for scope and residual risks.
- Threat model and limitations: `docs/SECURITY-ARCHITECTURE.md`.

## [1.4.0] - 29 December 2026

The **Productivity Update (Tasks 017–027)** — released as v1.4.0 together
with the previously approved Personalization and Organization phases.
Manual owner acceptance of Tasks 017–027 remains tracked in
`docs/PRODUCTIVITY-ACCEPTANCE-CHECKLIST.md`.

### Added

- **Save & Close:** a secondary panel action that stores the page first and
  only then closes the originating tab (URL re-validated; duplicates are
  never closed automatically — an explicit CLOSE TAB is offered instead).
  Distinct outcomes for saved+closed, saved+close-failed and not-saved.
- **Save multiple tabs:** library dialog listing open tabs (titles, current-
  window and already-saved badges), Select Window/All/None, destination
  (automatic domain folders, an existing folder or a new folder), SAVE and
  SAVE & CLOSE with confirmation, a window-collapse warning and honest
  saved/already/failed/closed/close-failed counts. Driven by the optional
  `tabs` permission, requested only when the feature is used; incognito and
  restricted pages are never listed.
- **Workspaces:** project-scoped views that reference existing pages and
  folders (never copy them), with a sidebar switcher, workspace dialog
  (name/description/color/emoji/icon), folder-membership management, a bulk
  WORKSPACE… action, scoped empty states and panel workspace chips.
- **Browsing sessions:** save the current window (order, pinned and active
  state preserved) or any selection as a named, described, workspace-linked
  session; edit/reorder/remove entries, duplicate, delete (undoable), and
  restore into the current or a new window with skip/focus/copy handling for
  already-open pages, batched creation and per-outcome results. Sessions
  store URLs only — never cookies, logins or form state.
- **Bookmark import:** HTML file import (hostile-input-safe Netscape parser)
  and direct browser import via the optional `bookmarks` permission, with a
  preview (counts, invalid entries, duplicates, checkable folder tree),
  destination modes (keep hierarchy / by domain / existing folder / new
  root), depth-safe flattening and a single undo of exactly the imported
  records. Browser bookmarks are never modified.
- **Command palette:** `Ctrl+Shift+K` or the topbar launcher; ranked fuzzy
  results across commands, workspaces, sessions, folders, tags, smart
  folders and saved pages, with keyboard navigation and a whitelisted
  registry that dispatches the same validated actions as the normal UI.
- **Configurable internal shortcuts:** palette, search, new folder, multi-
  save, save session, undo and workspace cycling — validated (browser-
  reserved keys refused), conflict-detected, resettable, never firing while
  typing; browser-global shortcuts open the browser's own settings page.
- **Local statistics:** a STATS dashboard with summary cards, reading-status
  distribution, top domains, largest folders and local activity (opened via
  CofreTabs, never-opened vs unknown-history shown separately, session/
  bulk/bookmark counters) with a counters-only reset. Derived purely from
  existing records — no event log, no telemetry.
- **English + Spanish:** a lightweight local translation layer with exact
  en/es parity (~700 keys), runtime translation of the static library DOM,
  immediate language switching in the library (panel picks it up on next
  open), and completeness tests covering code keys, error codes and static
  markup.

### Fixed

- **List-row grid columns:** the selection checkbox added in the Organization
  Update left the row grid with an implicit extra column (title/actions
  misplaced); rows now declare all four columns explicitly.
- **Save/close permission flow:** the multi-tab dialog checks for an already
  granted `tabs` permission before requesting one, so granted installs never
  depend on a gesture.
- **Schema migration portability:** version-change bookkeeping uses the
  versionchange transaction (`event.target.transaction`) instead of
  `db.objectStore()` during upgrade.
- **Advanced search folder filter** resolves against the folder index (Map)
  instead of object indexing.

## [1.3.0] - 29 December 2026

### Added

- **Accent colors (per theme):** eight presets, a custom color picker, a
  validated HEX input, live status feedback and a Reset control. Accents are
  stored independently per theme and applied to primary buttons, links, focus
  rings, selected navigation and highlights with derived shades that preserve
  WCAG AA contrast. Semantic colors (error/warn/success) are untouched.
- **Theme preview chips:** a compact visual preview for all seven themes in
  the sidebar, selectable directly, alongside the existing accessible selector.
- **Folder customization:** per-folder color (accessible palette + custom
  HEX), emoji icon presets and a validated custom emoji input, integrated into
  the existing folder create/edit dialog. Applied across sidebar, cards, tab
  tags, menus and the injected panel; persisted with the folder and included
  in JSON backup/restore. Legacy folders and backups are unaffected.
- **Grid view:** a card grid alternative to the list view for saved links,
  reusing the same row actions and rendering helpers.
- **Density modes:** Comfortable (default, unchanged) and Compact for the
  library, with a matching compact mode in the injected panel.

- **Nested folders:** folders can live inside other folders (up to 6 levels)
  with parent selection in the folder dialog, an expandable persisted sidebar
  tree, breadcrumb navigation, subfolder blocks in folder views, cycle/depth
  guards, and panel drill-down with a path bar. Folder deletion is
  non-destructive: direct tabs go to recoverable Trash, subfolders are lifted
  to the deleted folder's parent, and the whole operation is undoable.
- **Tags:** multi-tag assignment per page with a dedicated store, id-based
  associations (renames keep every link), sidebar management with counts and
  inline rename/delete, suggestions in the edit dialog, compact chips in
  Grid/List rows, search (`tag:name`) and filter integration, bulk
  assign/remove, and tag-delete undo.
- **Drag & drop organization:** drag pages into/between folders, drag folders
  into other folders or back to the root, and reorder pages/folders manually
  with a new **Manual order** sort. Valid/invalid drop indicators plus
  keyboard-accessible MOVE menus, Parent select and ↑/↓ buttons everywhere.
- **Multiple selection & bulk actions:** checkboxes with Ctrl/Cmd and
  Shift-range selection, Escape to clear, an "all results" scope selector and
  a contextual toolbar for move, tag/untag, status, favorites, Read Later,
  open (with confirmation and a 25-tab cap), Trash/Restore and acknowledged
  permanent deletion — all as single transactions with grouped undo.
- **Pinned folders:** pin/unpin from any folder representation, a compact
  sidebar section and panel chips, manual pin order, stored as references on
  the folder record (no duplicate rows).
- **Smart folders:** seven built-ins (Recently Saved, Recently Opened, Never
  Opened, Untagged, Forgotten, With Notes, Read Later) plus a custom rule
  builder with structured, validated conditions (folder, domain, tag,
  favorite, status, Read Later, notes, dates, text) combined with AND/OR —
  never evaluated as code. Open-history metadata (`lastOpenedAt`,
  `openedCount`) is local-only and tracks only pages opened through CofreTabs.
- **Read Later & reading status:** Unread/In progress/Completed with
  glyph+word indicators, an independent Read Later flag, row/pill/dialog/
  bulk controls, and no automatic completion on open.
- **Undo:** session-scoped bounded undo stack surfaced as “action — UNDO”
  toasts for trash/move/favorite/status/later/pin/reorder/tag/folder/smart
  and bulk operations, with honest failure messages; permanent deletion stays
  explicitly non-undoable.
- **Advanced search & visual filters:** documented query syntax
  (`tag:`, `domain:`, `folder:`, `is:`, `status:`, `has:`, `saved:`,
  `opened:`, quoted values) with graceful plain-text fallback, removable
  filter chips with Clear All, and one shared filter predicate used by
  search, chips and smart folders so Grid/List/smart results always agree.
- **Graphical folder icons:** a curated, whitelisted collection of 20 local
  SVG icons (default, dev, work, gaming, education, shopping, music, movies,
  photo, art, travel, fitness, finance, books, tools, personal, research,
  documents, entertainment, favorites) selectable alongside emoji and the
  default glyph, rendered only from validated ids and included in backups.
- **Folder Grid/List views:** the folders view now honors the Grid/List
  toggle with full support for nesting, customization, pins, actions and
  accessible reordering controls.
- **Organizer documentation:** `docs/ORGANIZATION.md` records hierarchy,
  ordering, smart-folder, search, undo and migration semantics; a combined
  owner checklist lives at `docs/MANUAL-ACCEPTANCE-CHECKLIST.md`.

### Fixed

- **Theme synchronization divergence:** startup reconciliation now pushes
  fresh local preferences to the vault mirror (never stale in-memory state)
  and the service-worker round trip has a timeout with a direct-write
  fallback, so the panel can no longer miss a theme/accent/density change.
- **Folder creation:** the New Folder button referenced a function that did
  not exist; creating folders from the sidebar or folders view now works and
  is covered by automated checks.
- A module-initialization error that could prevent the library from loading
  after the accent feature was introduced (temporal dead zone).
- **List-row layout with selection:** the row grid kept its original
  three-column template after the selection checkbox was added, pushing the
  title/actions into the wrong columns; the row now defines all four columns
  explicitly and the action group fits on one line again.
- **Schema v1→v2 upgrade:** the guarded `tags` migration now writes its meta
  bookkeeping through the versionchange transaction (`event.target
  .transaction`), which fails on IndexedDB implementations that do not expose
  `db.objectStore()` during `upgradeneeded`; covered by a legacy-database
  migration test.
- **Advanced search parsing:** malformed or unknown filter values (bad
  dates, unknown `is:`/`status:` keywords) now fall back to plain text
  instead of being silently swallowed, and folder filters resolve correctly
  against the folder index.

### Changed

- Backup files now use **schema v2** (hierarchy, ordering, pins, icons, tags
  and associations, reading metadata, smart-folder definitions, appearance
  snapshot). v1 files still import unchanged; newer files are rejected by
  older builds with an explicit `INCOMPATIBLE_SCHEMA` message instead of
  silently dropping data.
- The IndexedDB schema moved to **v2** with a single additive, guarded,
  idempotent migration (the `tags` store). No existing rows are rewritten.
- The injected panel's folder tiles now drill down inside the panel (path
  bar + up control + library link) instead of always jumping to the library.

### Notes

- No new permissions, network requests, dependencies or telemetry; open
  history is written only for pages opened through CofreTabs and never reads
  browser history.
- Storage schema additions are optional fields with safe defaults; legacy
  records and backups remain fully supported (see `docs/ORGANIZATION.md`).
- Owner acceptance for both updates is tracked in
  `docs/MANUAL-ACCEPTANCE-CHECKLIST.md`; nothing here is released yet.

## [1.2.0] — 28 December 2026

### Added

- **Blush and Obsidian themes**: two new selectable palettes for the library and
  injected panel, with shared design tokens, accessible contrast, rounded Blush
  surfaces and monochrome Obsidian styling.
- **Live theme synchronization**: an open panel follows library theme changes
  immediately through local extension messaging.
- **Palette preview**: the library selector shows the active theme's four core
  colors.
- **CofreTabs website page**: a themed static page prepared for
  `https://madwolfstudios.com/projects/cofretabs`, with Dark, Light, Blush and Obsidian
  choices in the header next to the navigation.
- **Early theme bootstrap**: saved preferences apply before first paint to reduce
  wrong-theme flashes.

### Changed

- Branding standardized to **MadalinWolf** across source, documentation, release
  copy and website pages.
- Website links were removed from the in-app library and privacy navigation;
  the app links only to its local privacy page and GitHub repository.
- Download links now target the v1.2.0 release while v1.1.0 and v1.0.0 remain
  available as previous releases.
- Website metadata and package authorship now identify MadalinWolf.

### Security

- No permissions, remote resources, analytics or telemetry were added. Theme
  selection writes only the existing localStorage key and vault metadata.

## [1.1.0] — 25 October 2026

### Added

- **Favorites**: a built-in, virtual Favorites collection with a heart toggle on
  every saved tab (library and panel). Favoriting is non-destructive — the tab
  keeps its folder — and is persisted, de-duplicated and counted in stats.
- **Custom folders**: create, rename and delete your own folders from the
  library. Deleting a folder is safe: its active tabs move to Trash (restorable)
  instead of being destroyed. Favorites cannot be deleted.
- **Move tabs between folders**: an inline MOVE folder-selector on each row
  re-files a saved tab immediately, preserving title, URL, favicon and notes.
- **Light and dark themes**: a theme selector in the library sidebar. The choice
  is persisted (localStorage + vault meta), restored on launch, applied to both
  the library and the injected panel, and defaults to the system preference when
  unset. No wrong-theme flash.
- **Folder grid redesign (panel)**: the folder popup is now a compact 3×3 grid
  showing up to 9 folders with icons, names, counts, hover and active states.
  Folders get stable personalities: site SVGs, a heart for Favorites and a
  deterministic playful ASCII glyph for custom folders.
- **Folder grid pagination**: with more than 9 folders, accessible up/down
  controls step one row (3 folders) at a time, clamped to the final page, with a
  live position readout and a stable partial last page.
- **Outside-click close**: clicking anywhere outside the panel closes it;
  inside clicks, folders, URLs and navigation keep working. Escape also closes,
  listeners are removed on close, and focus is restored.
- **Update notifications**: the library checks the official GitHub releases feed
  (at most once every 12 hours) and shows a dismissible banner when a newer
  version exists. Offline, rate-limit and malformed responses are silent no-ops;
  installing stays a manual, user-approved step on the release page.

### Changed

- Branding text standardized to **MADALINWOLF** in the library footer and
  privacy page.
- The GitHub profile link was removed from the fullscreen library interface.
- Backup format (still schema 1) now round-trips the `favorite` flag and folder
  `type` (`site` / `custom`); older backups import cleanly with defaults.

### Security

- Favorites and folder moves reuse the existing sanitised write paths; no new
  permissions, no network writes, and the update check contacts only the public
  GitHub releases endpoint with no vault data.

## [1.0.0] — 25 October 2026

### Added

- Manifest V3 extension with a toolbar-triggered, right-side slide-over panel.
- Explicit `SAVE THIS TAB` flow with real IndexedDB progress, duplicate
  detection, in-flight locking and truthful success/failure states.
- Local IndexedDB vault (schema v1) for tabs, folders, notes and Trash.
- Automatic website folders using a bundled ICANN Public Suffix List snapshot
  (6,949 rules); `www`, subdomains, ccTLDs, IP literals and malformed URLs are
  handled.
- Library page with search across title/URL/host/folder/note, sorting, folder
  filters, Trash view, manual URL add, title/note editing and folder moves.
- Folder rename and safe deletion (tabs move to Trash; permanent deletion is
  Trash-only and confirmed).
- Restore from Trash with URL-based re-filing when the original folder is gone.
- Versioned JSON export/import (`cofretabs-backup`, schema 1) with full-file
  validation, merge and replace modes, and duplicate counts.
- Bundled offline privacy policy at `src/library/privacy.html`.
- Retro terminal UI scoped in Shadow DOM for the panel, reduced-motion support,
  live-region announcements and keyboard/focus handling.
- Pixel-art PNG icons (16/32/48/128/512), SVG logo and favicon.
- Dependency-free build, ZIP packager, PSL generator and icon generator.
- Unit/DOM test suites for domain logic, storage, backups, panel behaviour,
  manifest and release packaging.
- MIT license, README, contributing guide, code of conduct, security policy,
  QA checklist, store copy, architecture and third-party notices.
- Static landing-page package in `website/` (not deployed).

### Security

- Permissions limited to `activeTab` and `scripting`; no host permissions.
- No remote code, fonts, styles or favicon requests at runtime.
- Untrusted saved text rendered via DOM text nodes; no `innerHTML`, `eval` or
  `new Function`.
- Only inline `data:image/*` favicons are persisted.
- Build validator rejects forbidden permissions, remote resources, inline
  scripts/handlers and dangerous runtime patterns.

### Known limitations

- Restricted Chromium pages cannot be injected; the library opens instead.
- No sync between devices; backups are manual.
- Only `http(s)` pages can be saved.
- Not published to GitHub or the Chrome Web Store; website not deployed.
- Donation URL not configured (`TODO: ADD DONATION LINK`).

[Unreleased]: https://github.com/MadalinWolf/CofreTabs/compare/v2.0.0...HEAD
[2.0.0]: https://github.com/MadalinWolf/CofreTabs/compare/v1.4.0...v2.0.0
[1.4.0]: https://github.com/MadalinWolf/CofreTabs/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/MadalinWolf/CofreTabs/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/MadalinWolf/CofreTabs/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/MadalinWolf/CofreTabs/compare/49958da6d0c971ea819c034650cf3a5d2caebfde...v1.1.0
[1.0.0]: https://github.com/MadalinWolf/CofreTabs/tree/49958da6d0c971ea819c034650cf3a5d2caebfde
