# CofreTabs Development Roadmap

This file tracks incremental, review-gated development tasks. Future tasks are
added here as they are authorized; completed work is recorded only after it has
been implemented and verified.

## Task 001 — Personalization Update: Blush and Obsidian

**Status:** Approved and released as v1.2.0.

Added two selectable themes without changing the existing Dark/Light defaults,
permissions, storage model, or core vault behavior.

### Acceptance criteria

- [x] Blush theme implemented.
- [x] Obsidian theme implemented.
- [x] Existing themes preserved.
- [x] Theme selection and persistence working.
- [x] Library and panel theme synchronization working.
- [x] Existing functionality unaffected.
- [x] Automated checks passed.
- [x] Visual review completed.
- [x] Owner approval received.

### Verification evidence

- `npm test` — 110 tests passing, including new theme persistence, contrast,
  selector, reduced-motion, panel broadcast and vault-metadata checks.
- `npm run build` — successful deterministic build into `dist/`.
- Actual unpacked-extension checks in Chrome 159: selection, IndexedDB
  persistence across restarts, live panel theme broadcasts, and demo
  search/favorite/edit flows.
- Screenshots and machine-readable checks: [`docs/screenshots/task-001/`](docs/screenshots/task-001/).

Owner approval was received on 28 December 2026. The implementation was
versioned as v1.2.0 for release.

## Task 002 — Theme Collection Expansion

**Status:** Implemented — owner approval pending (manual verification outstanding).

Added three selectable themes (Porcelain, Lavender Dream, Midnight) on top of
the Task 001 architecture, without touching persistence, synchronization,
permissions, or the existing Dark/Light/Blush/Obsidian themes.

### Acceptance criteria

- [x] Porcelain theme implemented.
- [x] Lavender Dream theme implemented.
- [x] Midnight theme implemented.
- [x] All three added to the theme selector (library + preview swatches).
- [x] Existing themes and user preferences preserved.
- [x] Theme selection persists (localStorage + vault meta) and synchronizes to
      the injected panel.
- [x] Readable contrast and visible interaction states (WCAG AA verified).
- [x] Existing functionality unaffected.
- [x] No dependencies, permissions, network requests or telemetry added.
- [x] Automated checks passed.
- [x] Visual review completed.
- [ ] Owner approval received.

### Verification evidence

- `npm test` — 110 tests passing; the theme selector, WCAG AA contrast and
  scanline checks were extended to cover all five custom themes.
- `npm run build` — successful deterministic build into `dist/`.
- Actual unpacked-extension captures in Chromium (headless): each new theme
  selected in the library, persisted to vault meta, applied to the injected
  panel live, plus a dialog state capture.
- Screenshots and machine-readable checks:
  [`docs/screenshots/task-002/`](docs/screenshots/task-002/)
  (library + panel for each theme, `verification.json` records
  root/localStorage/vault-meta agreement and panel colors per theme).

### Notes

- Palettes were adjusted from the suggested values where needed for WCAG AA:
  Porcelain secondary text `#6E6E73` (was `#777777`), Lavender primary accent
  `#7048B6` (was `#8863C7`, used as the secondary accent), Midnight uses
  `#0C1426` text on the `#64A9FF` primary button.
- Not yet committed, tagged or released; version remains 1.2.0.

## Task 003 — Custom Accent Colors and Theme Previews

**Status:** Implemented — automated verification complete; owner approval pending.

### Acceptance criteria

- [x] Preset accent swatches, custom color picker, validated HEX input.
- [x] Live preview + status feedback + Reset to theme default.
- [x] Independent accent preference per theme (persisted).
- [x] Applied across library and injected panel (buttons, links, focus,
      selected navigation, highlights, logo accents).
- [x] Semantic colors (error/warn/success/favorites) preserved.
- [x] Contrast safeguards: derived accent reaches WCAG AA against the theme
      background; button labels reach WCAG AA against the button fill.
- [x] Safe CSS assignment (whitelisted properties + value pattern only).
- [x] Theme preview chips for all seven themes without bloating the selector.
- [x] Synchronization via the fixed appearance pipeline (no loops).
- [x] Automated checks passed.

### Verification evidence

- `npm test` — suite passing, including new `tests/appearance.test.mjs`
  (validation, per-theme persistence/reset, corrupt-pref fallback, derived
  contrast for every theme × color sample, safe-var filtering, startup
  reconciliation incl. the stale-state regression case).
- Headless Chromium capture: `docs/screenshots/personalization-update/`
  (`01-theme-chips.png`, `02-accent-ocean-obsidian.png`) with
  `verification.json` recording applied vars, invalid-HEX rejection and
  restore-after-reload.

### Known limitations

- Accent tints (hover rows, tag backgrounds) intentionally keep their theme
  tints; only accent-driven tokens are overridden.
- Owner manual verification pending.

## Task 004 — Custom Folder Icons, Emojis and Colors

**Status:** Implemented — automated verification complete; owner approval pending.

### Acceptance criteria

- [x] Color palette (9 accessible colors + theme default) and custom HEX.
- [x] Curated local emoji set (19 categories) + validated custom emoji input
      (markup stripped, length-capped, rendered as text only).
- [x] Integrated into the existing folder create/edit dialog — no new dialog.
- [x] Preview + reset (Theme default / Default icon controls).
- [x] Applied to sidebar, folder cards, tab tags, move/edit menus and the
      injected panel; colors contrast-adjusted per theme.
- [x] Persisted on the folder record; legacy folders/backups unaffected;
      backup export/import round-trips the new fields; hostile values
      sanitized on import.
- [x] Automatic domain folders and custom folders both customizable;
      Favorites protected.
- [x] No nested folders (out of scope).
- [x] Automated checks passed.

### Verification evidence

- `tests/folder-customization.test.mjs` — persistence, sanitization,
  rename-preservation, protected folders, backup round-trip, legacy backup
  import, hostile-input import.
- Captures: `03-folder-customization.png`, `04-folder-dialog.png` and the
  dialog-driven create flow asserted in `verification.json`
  (`folderCreatedViaDialog`).

### Known limitations

- Owner manual verification pending.

## Task 005 — Compact Layouts, Grid and List Views

**Status:** Implemented — automated verification complete; owner approval pending.

### Acceptance criteria

- [x] Comfortable (default, unchanged) and Compact density modes.
- [x] Grid view (cards) and List view (classic rows) for saved links,
      sharing the same action helpers and event delegation — no duplicated
      business logic.
- [x] Toolbar icon toggles with accessible labels, titles and pressed
      states; grid toggle hidden where it makes no sense (folders view).
- [x] Preferences persisted (localStorage) and restored on reload; panel
      follows density through the vault mirror (shared density preference —
      documented decision: density is a personal spacing preference, view
      mode is library-only).
- [x] Responsive grid (`auto-fill`, single column ≤560px), clamped titles,
      ellipsized URLs — no horizontal overflow observed at 1440/1280 widths.
- [x] All existing actions functional in both views (verified in capture).
- [x] Automated checks passed.

### Verification evidence

- `05-grid-compact.png` + `verification.json` (`layout`, including action
  counts per card and restore-after-reload assertions).

### Known limitations

- Narrower widths (≤768px) verified by CSS rules only, not captured.
- Owner manual verification pending.

## Task 006 — Final QA, Polish and Release Preparation

**Status:** Automated QA and local build complete — owner approval pending.

### Completed

- [x] Visual review across themes × accents × folder customization ×
      views × density (six representative captures + Task 001/002 sets).
- [x] Accessibility checks: derived-contrast tests, focus rules,
      pressed/label states, reduced-motion preserved, user input sanitized.
- [x] Data integrity: legacy folders/backups import cleanly; hostile
      backup values sanitized; export/import round-trips customization.
- [x] Privacy/security: no permissions added (manifest still
      `activeTab` + `scripting`), no network requests/dependencies, all
      user-controlled values validated before CSS/storage.
- [x] Full test suite passing (121/121) and production build + ZIP
      prepared locally (not published).
- [x] Branding recorded in `AGENTS.md`; README and CHANGELOG updated.
- [x] Known theme synchronization issue **resolved** (fresh-read
      reconciliation + timeout fallback + single-writer mirror), covered by
      `planAppearanceSync` regression tests.
- [x] Bugs found and fixed during QA: broken New Folder flow
      (`openFolderCreate` was never defined), library TDZ crash, panel
      accent shadowing, file-encoding corruption in `library.js`.

### Pending

- [ ] Owner manual acceptance (install, review checklist).
- [ ] Publication criteria (commit/push/tag/release) — owner approval only.

## Tasks 007–016 — Organization Update (Batch 003)

**Status:** Implemented and verified automatically — **owner approval
pending** (manual acceptance outstanding). Nothing has been committed.

### Completed work (implementation record)

- [x] **007 Nested folders:** `parentId` hierarchy (depth cap 6), cycle/self/
      depth guards, expandable persisted sidebar tree, breadcrumbs, subfolder
      blocks, non-destructive folder deletion (tabs → Trash, subfolders
      lifted, optional descendant trashing, snapshot undo), automatic domain
      folder identity preserved, panel drill-down.
- [x] **008 Tags:** `tags` store (schema v2), id-based associations,
      normalization/dedupe, sidebar management (counts, inline rename,
      delete + undo), edit-dialog entry with suggestions, Grid/List chips
      with overflow, bulk assign/remove, `tag:` search.
- [x] **009 Drag & drop:** tab→folder, folder→folder, folder→root, manual
      reorder with a new Manual sort, valid/invalid drop indicators, shared
      hierarchy validation, accessible MOVE/Parent/↑↓ alternatives, drag
      guards (buttons/inputs/selection never start drags).
- [x] **010 Multi-select & bulk:** checkboxes, Ctrl/Shift range, Escape,
      "all results" scope, contextual toolbar, single-transaction bulk
      move/tag/status/favorite/later/trash/restore/delete, open safeguard
      (confirm >3, cap 25), acknowledged permanent deletion, grouped undo.
- [x] **011 Pinned folders:** reference fields on the folder record, sidebar
      section, panel chips, manual pin order, protected Favorites, self-
      reconciling on rename/move/delete.
- [x] **012 Smart folders:** seven built-ins with legacy-history rules,
      custom structured rule builder (AND/OR, validated, never executable),
      definitions in vault meta, local-only open history (`lastOpenedAt`,
      `openedCount`; legacy `null` distinguished from never-opened).
- [x] **013 Read Later & reading status:** unread default, glyph+word pills,
      independent Read Later flag, row/dialog/bulk controls, no auto-complete
      on open, Trash/backup survival.
- [x] **014 Undo:** bounded session-scoped stack (50), toast UNDO wired to
      the specific action, grouped bulk entries, failure explanations,
      permanent deletion explicitly excluded.
- [x] **015 Advanced search & filters:** documented query syntax with
      graceful plain-text fallback, removable filter chips + Clear All, one
      shared predicate for search/chips/smart folders, documented semantics
      (`docs/ORGANIZATION.md`).
- [x] **016 Integrated QA:** graphical icon collection (20 whitelisted SVGs),
      folder Grid/List views, real responsive verification at
      1920/1280/1024/768/420 with automated overflow checks, isolated-profile
      theme-sync retest, v1→v2 migration tests, privacy/accessibility review,
      performance measurements, extended test suite,24 screenshots +
      `verification.json`, documentation set, combined acceptance checklist,
      production build + ZIP + SHA-256 (version bumped to **1.3.0** on owner
      instruction).

### Verification evidence (executed)

- `npm test` → **178/178 passing** (new suites: organize, vault-
  organization, undo, folder-icons, performance; extended backup/panel tests).
- `npm run build` → deterministic build, 34 files.
- `npm run package` → `release/CofreTabs-v1.3.0.zip` + SHA-256 (version
      bumped to **1.3.0** on owner instruction; regenerated).
- Browser harness (Playwright Chromium, disposable profile, demo vault):
  [`docs/screenshots/organization-update/`](docs/screenshots/organization-update/)
  — 24 PNGs covering all required evidence areas plus machine-readable
  `verification.json` (zero console errors; no horizontal overflow at any
  tested width).
- Performance (generated data, `tests/performance.test.mjs`): import of
  1,500 pages/60 folders/40 tags ≈156 ms; text search ≈16 ms; advanced query
  ≈14 ms; built-in/custom smart ≈12–16 ms; listTags ≈11 ms; panel snapshot
  ≈20 ms.

### Owner acceptance (all pending — check during manual testing)

- [ ] Tasks 007–016 manually tested and approved (see
      [`docs/MANUAL-ACCEPTANCE-CHECKLIST.md`](docs/MANUAL-ACCEPTANCE-CHECKLIST.md)).
- [ ] Outstanding Personalization items (graphical icons, folder Grid/List,
      responsive verification, theme-sync retest) personally confirmed.
- [ ] Combined release version approved (recommendation in the batch report).
- [ ] Publication criteria (commit/push/tag/release) — owner approval only.

## Future tasks

No future roadmap features are marked complete. Encryption, passkeys, Ghost
Mode, hidden folders, workspaces, languages, and unrelated redesigns remain
out of scope for these batches. (Nested folders, tags and custom folder
icons were delivered by Tasks 007/008/16.1 above and are no longer pending.)
