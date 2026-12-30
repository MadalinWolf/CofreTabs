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

**Status:** Implemented - owner-approved 29 December 2026 (combined Tasks 001-016 acceptance; manual verification outstanding items closed by the owner report).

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

**Status:** Implemented - automated verification complete; owner-approved 29 December 2026 (combined Tasks 001-016 acceptance).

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

**Status:** Implemented - automated verification complete; owner-approved 29 December 2026 (combined Tasks 001-016 acceptance).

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

**Status:** Implemented - automated verification complete; owner-approved 29 December 2026 (combined Tasks 001-016 acceptance).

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

**Status:** Automated QA and local build complete - owner-approved 29 December 2026 (combined Tasks 001-016 acceptance).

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

**Status:** Implemented, verified automatically and **owner-approved on
29 December 2026** (combined Tasks 001-016 acceptance). Publication remains a
separate owner decision.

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

### Owner acceptance (recorded)

**Owner report, 29 December 2026:** Tasks 001-016 personally installed and
tested - **161 passed / 0 failed / 0 pending, no bug reports. Owner approval
GRANTED** for the functionality of Tasks 001-016. Publication of these phases
is still pending a separate owner decision (the v1.3.0 code and release were
authorized separately by the owner afterwards).

- [x] Tasks 001-016 manually tested and approved (owner report: 161/161).
- [x] Outstanding Personalization items (graphical icons, folder Grid/List,
      responsive verification, theme-sync retest) personally confirmed.
- [x] Combined release version approved by the owner (v1.3.0, published by
      explicit owner instruction).
- [x] Publication of the combined batches - owner-authorized and executed
      (commit `f91f6b4`, tag `v1.3.0`).

Automated verification and owner manual testing remain recorded separately
above; no individual historical test results are inferred beyond this report.

## Batch 004 — Productivity Update (Tasks 017–027) — in progress

**Owner acceptance recorded (29 December 2026):** Tasks 001–016 tested
161/161 passed, 0 failed, 0 pending — approval granted for functionality.

### Completed so far

- [x] Foundations: `src/lib/productivity.js` (session validation, Netscape
      bookmark HTML parser, shortcut validation/conflicts, fuzzy matching,
      workspace membership scoping, local statistics), `src/lib/commands.js`
      (whitelisted command registry + ranking).
- [x] Storage schema **v3**: guarded additive `workspaces` + `sessions`
      stores; workspace membership by reference (canonical records, never
      copied); reconcile on permanent tab/folder delete (Trash/restore keeps
      associations); sessions with URL snapshots; local activity counters,
      language preference and validated internal shortcuts in `meta`.
- [x] Backup schema **v3**: workspaces, sessions, language, shortcuts,
      activity; v1/v2 still import; newer files rejected with
      `INCOMPATIBLE_SCHEMA`.
- [x] Permissions: manifest gains `optional_permissions: ["tabs","bookmarks"]`
      (requested only when multi-tab save/session capture or direct bookmark
      import is explicitly used). No host permissions, no history access.
- [x] `getLibrary` / `getPanelSnapshot` accept `workspaceId` scope (effective
      tabs = direct members + assigned folder subtrees; folder scope includes
      ancestors so nested assignments stay reachable; virtual Favorites is
      global-only).
- [x] Tests: `npm test` → **202/202** (new: `productivity.test.mjs`,
      `vault-productivity.test.mjs`).
- [x] **Task 017 Save & Close:** panel SAVE & CLOSE button (secondary
      action), atomic save-then-close in `handleSaveTab` (sender-tab only,
      URL re-validated before close, duplicates never auto-closed → explicit
      CLOSE TAB), distinct outcomes (saved+closed / saved+close failed / not
      saved), `CLOSE_TAB` message;6 new panel tests.
- [x] **Task 018 Save multiple tabs:** library dialog with optional `tabs`
      permission request on gesture (denial degrades gracefully), per-tab
      checkboxes + current-window/saved badges, Select Window/All/None,
      destination (automatic / existing folder / new folder), SAVE and SAVE
      & CLOSE with confirmation + window-collapse warning, per-tab
      save-before-close ordering, honest result counts (saved/already/failed/
      closed/close-failed), incognito and restricted tabs excluded, bulk
      activity counter; panel link opens the dialog via `?action=multi`.
- [x] i18n infrastructure: `src/lib/i18n.js` (stable keys, English fallback,
      error-code table, plural/number/date helpers), library `t()/errText()`
      + `applyLanguage()`, LANGUAGE settings section, panel receives
      `lang`+`strings` with PANEL_INIT (documented: panel applies new
      language on next open).
- [x] Tests: `npm test` → **211/211**.
- [x] **Task 019 Workspaces:** sidebar switcher (All + per-workspace scope,
      persisted preference), scoped `getLibrary` views with workspace kicker
      and reassuring empty state, workspace dialog (name/description/color/
      emoji/icon), folder-membership dialog, bulk WORKSPACE… picker with
      undo, delete-with-undo (never touches pages/folders), panel workspace
      chips scoped through `PANEL_SNAPSHOT {workspaceId}`.
- [x] **Task 020 Session saving:** SESSIONS view + nav item, CAPTURE WINDOW
      (optional `tabs` permission, incognito excluded, order/pinned/active
      preserved), SAVE AS SESSION… from any selection, save dialog with
      workspace + optional close-after-save (confirmed, saved first),
      edit dialog (rename/description/workspace, remove + reorder entries
      with undo), duplicate, delete with undo.
- [x] **Task 021 Session restoration:** restore dialog with per-entry
      selection, current/new window destination, skip/focus/copy duplicate
      modes (permission requested only when needed), >10-page confirmation,
      batched tab creation, active-tab and pinned restoration, honest
      per-outcome results, `sessionsRestored` counter; session records are
      never modified by restoring.
- [x] **Task 022 Bookmark import:** HTML file import (Netscape parser,
      hostile input safe) and direct browser import (optional `bookmarks`
      permission on press), preview with counts/invalid/duplicates,
      checkable folder tree, destinations (preserve hierarchy / by domain /
      existing folder / new root), duplicate skip, depth-flatten fallback,
      single-undo of exactly the imported records, `bookmarksImported`
      counter; original browser bookmarks never touched.
- [x] Tests: `npm test` → **213/213**.
- [x] **Task 023 Command palette:** topbar launcher + Ctrl+Shift+K, ranked
      fuzzy results across commands/workspaces/sessions/folders/tags/smart/
      saved pages with category badges, keyboard navigation (↑↓/Enter/Esc),
      focus restoration, whitelist registry dispatching existing actions
      (save-current/save-close reuse the same validated paths), no
      destructive commands.
- [x] **Task 024 Shortcuts:** engine wired to a validated map from
      `vault.getShortcuts()` (reserved browser combos rejected, conflicts
      detected), settings section with per-action capture (Esc cancels,
      reserved keys refused with explanation), conflict badges, reset,
      browser-managed global shortcut opened via `chrome://extensions/
      shortcuts`, never intercepts typing in inputs/textareas.
- [x] **Task 025 Statistics:** STATS view with summary cards, reading-status
      bars, top domains, largest folders, local activity (opened via
      CofreTabs, never-opened vs unknown-history shown separately, most
      opened, session/bulk/bookmark counters) and a counters-only reset;
      everything derived from existing records — no event log, no telemetry.
- [x] Tests: `npm test` → **213/213**.
- [x] **Task 026 Multilingual (en/es):** `src/lib/i18n.js` grew to ~700
      keys with exact en/es parity (stable snake_case keys for new UI +
      English-source keys for legacy strings, documented convention);
      `applyLanguage()` translates the static library DOM at runtime (with
      originals remembered for switching back) and skips all dynamic/user
      content regions; ~190 wrapped `t()`/`tr()` call sites across
      library.js/panel.js; parameterized toasts converted; error codes map
      through `errorMessage()`; LANGUAGE settings section applies immediately
      in the library (panel receives `lang`+`strings` with PANEL_INIT and
      applies on next open — documented limitation). New tests:
      `tests/i18n.test.mjs` (parity, code-key coverage, error-code coverage,
      static-markup coverage, fallback/no-HTML safety).
- [x] Tests: `npm test` → **220/220**.
- [x] **Task 027 Integrated QA:**
      - regression: full suite green (220 tests) incl. updated panel/
        manifest/website assertions; owner-approved Tasks 001–016 recorded
        as 161/161 in this ROADMAP + the original checklist header;
      - storage: schema **v3** (guarded `workspaces`/`sessions` stores) and
        backup **v3** (v1/v2 import unchanged, newer rejected), documented
        in ARCHITECTURE.md + BACKUP-FORMAT.md;
      - permissions: required set still only `activeTab`+`scripting`;
        `tabs`/`bookmarks` optional and requested on feature use (the
        capture copy pre-grants them for headless verification — the
        shipped manifest is unchanged and tests assert that);
      - browser harness: **21 screenshots** + `verification.json` under
        `docs/screenshots/productivity-update/` (Save & Close, multi-tab +
        destination, workspace switcher and overview, session list/create/
        preview/restore, bookmark preview and results, palette + search,
        keyboard settings, statistics, English, Spanish, language settings,
        responsive 768/420 in Spanish, panel features) — zero console
        errors, no horizontal overflow at any tested width;
      - docs: README feature set, CHANGELOG `[Unreleased]` (the
        Productivity Update is unpublished), this ROADMAP, AGENTS
        architecture notes and `docs/PRODUCTIVITY-ACCEPTANCE-CHECKLIST.md`
        (all owner boxes unchecked);
      - `npm run build` + `npm run package` → `release/CofreTabs-v1.4.0.zip`
        + SHA-256 (version bumped to **1.4.0** on owner instruction for the
        three-phase release).

**Batch status: complete and released as v1.4.0** (commit `48ee114` + tag
`v1.4.0` + GitHub Release published under explicit owner instruction on
29 December 2026). **Owner approval of the delivery and publication
recorded 29 December 2026** ("yes i approve everything — push and commit,
github and website"). The per-item manual checklist in
`docs/PRODUCTIVITY-ACCEPTANCE-CHECKLIST.md` stays available for the owner's
detailed test report.

## Batch 005 — Private Vault + Advanced Privacy (Tasks 028–054) — in progress

**Actual git state at start (differs from the batch brief):** HEAD `414be58`
on `main`, in sync with origin — Batch 004 was committed, tagged **v1.4.0**
and published as a GitHub Release under separate owner instruction, and the
website was deployed to madwolfstudios.com/projects/cofretabs. Working tree
clean except the personal `OLD README FROM GITHUB 25.10.26.txt` (untracked,
never touched). Nothing from Batch 005 may be committed, tagged, pushed,
published or deployed.

**Scope:** Phase 4 Private Vault (Tasks 028–042) + Phase 5 Advanced Privacy
& Polish (Tasks 043–054). Phase 3 owner acceptance remains deferred; all
phases will be tested together by the owner after this batch.

### Architecture decisions (recorded as made)

- **Trusted key-holding context:** decrypted keys live ONLY in the library
  page's memory (trusted extension page). The service worker never holds
  keys; the injected panel never receives decrypted private data or keys.
  Browser restart or closing the library page destroys the session (fails
  closed). Each library window holds an independent session (documented).
- **Crypto:** AES-256-GCM (Web Crypto), envelope encryption (random vault
  data key wrapped by a PBKDF2-HMAC-SHA-256 password key; optional recovery
  wrapper), unique 12-byte random nonce per encryption, versioned ciphertext
  records with AAD binding id + purpose + format.
- **Privacy levels:** `normal | locked | ghost` stored per tab/folder.
  Locked = visible generic placeholder, content encrypted. Ghost = excluded
  from every ordinary surface (queries filter at the storage layer), content
  encrypted, only reachable through the authenticated ghost view.
- **Backups:** type 1 ordinary (normal records only) and type 2 complete
  (normal + ENCRYPTED private vault + key wrappers). Never plaintext private
  data in JSON. Restore validates decryptability before touching data.
- **Local test version:** will be set to `2.0.0` locally for a
  distinguishable test package; NO tag/release — publication stays owner-
  approved only (recommendation to be reported at the end).

### Completed so far (checkpoint 1 — crypto + storage + session foundations)

- [x] **T028** `docs/SECURITY-ARCHITECTURE.md` — threat model, trusted/
      untrusted contexts, privacy levels, key lifecycle, backup/recovery
      architecture, metadata exposure ledger, 10 security invariants.
- [x] **T030 crypto core** `src/lib/vault-crypto.js` — AES-256-GCM,
      PBKDF2-HMAC-SHA-256 at **1,000,000 iterations** (measured; bounds
      500k–10M for untrusted configs), envelope encryption (random DEK,
      non-extractable session key, per-purpose AAD), Crockford-base32
      recovery keys with checksum, password rewrap. Tests: 13/13
      (`tests/vault-crypto.test.mjs`) incl. tamper/wrong-key/version/bounds.
- [x] **Storage privacy layer** (`src/storage/vault.js`): `normal|locked|
      ghost` per row; query-level I-GHOST scoping on getLibrary/search/
      getStats/getTabCounts/listFolders/listWorkspaces/findByUrl/panel/
      emptyTrash; `applyPrivacyChanges` (atomic, whitelist fields, workspace
      ref strip/restore); `createProtectedTab`; guards on updateTab/
      renameFolder/customizeFolder/saveTab; backup export/import policy
      hooks (ordinary = normal rows only; complete = encrypted rows + config;
      merge across different vault configs refused with PRIVATE_POLICY).
- [x] **Backup schema v4** (`src/lib/backup.js`) — `privateVault` section
      structurally validated; v1–v3 import unchanged. Tests updated.
- [x] **Session layer** `src/lib/private-vault.js` — in-memory DEK only in
      the library page, generation tokens, timestamp-based auto-lock,
      local rate limiting (never destructive), setup/unlock/password-change/
      recovery ops, prefs. Tests: 8/8 (`tests/private-vault-session.test.mjs`).
- [x] Privacy storage tests 6/6 (`tests/private-vault-storage.test.mjs`).
- [x] Full suite: **246/246 green** (238 + 6 + …; see npm test).

### Completed so far (checkpoint 2 — Private Vault UI + Ghost Mode wired)

- [x] **T029/035/036/037 UI:** sidebar PRIVATE VAULT section (status +
      setup/unlock/lock), setup dialog (strength guidance, confirm,
      auto-lock choice, recovery option, limitations), unlock dialog
      (password/recovery modes, rate-limit countdown), change-password
      dialog, recovery-key dialog (show-once/copy/save-to-file/regenerate/
      disable with re-auth), auto-lock watchdog (5s + timestamp recheck),
      Emergency Lock (ghost banner + security dashboard + palette +
      alt+shift+l), logo-hold 2s gesture (discovery only), palette
      commands `/ghost`, lock-vault, security (with conceal preference).
- [x] **T031–034 flows:** PROTECT… / REMOVE PROTECTION… in the edit
      dialog; protect orchestration = encrypt → decrypt-verify → scrub →
      ONE transaction (tab + full folder cascade incl. descendants);
      unprotect restores plaintext + workspace refs with folder-first rules;
      ghost view (banner, folder chips, decrypted rows via renderTabCollection,
      ghost trash, new ghost folders created already-encrypted in one tx).
- [x] **T039 backups:** EXPORT COMPLETE BACKUP (encrypted rows + config,
      no unlock needed), ordinary export records last-backup time; import
      detects `privateVault`, requires the backup password, proves
      decryptability (wrapper + sample row) BEFORE any write, explicit
      replace-vs-skip policy for a differing local vault.
- [x] **T045 reminders:** interval pref (weekly/biweekly/monthly/off),
      last-backup state in dashboard, overdue in-app notice.
- [x] **T046 dashboard:** PRIVACY & SECURITY dialog (state, auto-lock,
      ghost access prefs, password/recovery, backup types + reminder,
      permissions note, honest limitations, emergency lock).
- [x] **T050 fixes:** Spanish plural `multi_count_one/_other` via `tn()`
      (fixes "1 seleccionadas"); all new strings en+es with parity.
- [x] **T053 fix #1:** palette save/save-close no longer uses a window
      heuristic — one unambiguous candidate is used, multiple candidates
      open an explicit radio picker (cancel = nothing saved/closed).
- [x] Shortcut anchor rule now accepts Ctrl OR Alt (alt+shift+g/l valid);
      Chrome's ctrl+shift+h/j/u added to the reserved table.
- [x] Full suite: **252/252 green**.

### Next concrete action

None — implementation complete. Final steps executed: security
verification report, acceptance checklist, release-notes draft, trailer
storyboard, local website preview section (not deployed), production
build + package. Awaiting owner review.

### Final status (Batch 005 complete)

- [x] Tasks 028–042 (Private Vault) — implemented + verified.
- [x] Task 043 passkey feasibility — probed in a real extension page:
      `PublicKeyCredential` exists and a platform authenticator is
      reported available at the `chrome-extension://` origin, but
      credential creation cannot complete in the headless environment and
      PRF support could not be demonstrated → **Task 044 DEFERRED** with
      the precise reason (no placeholder UI ships).
- [x] Tasks 045–047 (reminders, dashboard, accessibility review).
- [x] Task 048 performance — measured in-browser (unlock ≈201–230 ms,
      encrypt/decrypt ≈0.3 ms, emergency lock 0.01 ms, library reads
      1–3 ms).
- [x] Task 049 cross-browser — documented in the final report
      (Chromium tested; Chrome/Edge/Brave source-compatible; Firefox
      unsupported by architecture).
- [x] Task 050 localization — full en/es parity (test-enforced), plural
      fixes.
- [x] Task 051 docs — SECURITY-ARCHITECTURE, PRIVATE-VAULT, GHOST-MODE,
      RECOVERY, SECURITY-VERIFICATION, BACKUP-FORMAT v4, CHANGELOG
      [Unreleased], README, AGENTS, local website preview section
      (**not deployed**).
- [x] Task 052 screenshots — 15 private-vault + 6 final-polish shots +
      `verification.json` + trailer storyboard (video not recorded).
- [x] Task 053 QA — palette targeting fixed (explicit chooser),
      permission-denied verified (mocked, documented), Spanish reviewed,
      zero console errors, 258/258 tests.
- [x] Task 054 — FINAL-ACCEPTANCE-CHECKLIST (all boxes unchecked),
      RELEASE-NOTES-v2.0.0-DRAFT, local version **2.0.0** test build
      (no tag, no release, no deploy), build + package.

**Nothing committed, pushed, tagged, published or deployed for Batch 005
at report time.** Owner subsequently approved publication ("push, commit
and release it on my github and publish it on my website too") — executed
under that explicit instruction; see the final delivery report.

### Post-release UI polish (FIX 001–003, local-only)

- **FIX 001:** keyboard shortcuts configuration moved from the sidebar
  into a dedicated responsive modal (`dialog-keyboard`); compact
  `⌨ KEYBOARD SHORTCUTS` launcher in the sidebar; shortcuts inert while
  any dialog is open (capture still owns Esc); palette command opens the
  modal. Editing/validation/conflicts/reset/defaults untouched.
- **FIX 002:** dynamic accent foreground — accent-background elements
  (keycaps, primary buttons, filter chips, file buttons, folder icon
  toggles, monograms, keycap focus ring) now use the WCAG-measured ink
  token from the existing `deriveAccentVars`/`inkOn` infrastructure
  (relative luminance, black vs white by highest contrast, ≥4.58:1
  guaranteed for any solid color, composited evaluation for translucent
  fills). Browser-verified: Obsidian `#FF004C` 5.36:1, `#FFFFFF` 21:1,
  `#000000` 5.32:1.
- **FIX 003:** 7 screenshots + `verification.json` under
  `docs/screenshots/final-polish/ui-fixes/` (sidebar, modal, three
  accents, Spanish, narrow window); new tests in
  `tests/appearance.test.mjs` (ink selection, 2,979-color AA sweep,
  deriveAccentVars emission) and `tests/keyboard-modal.test.mjs`
  (structure, localization, CSS guarantees, wiring). Full suite:
  **265/265**.
- Owner preliminary testing recorded in
  `docs/FINAL-ACCEPTANCE-CHECKLIST.md` (library import, folder
  create/delete, URL saving, shortcuts, themes, custom accents, existing
  library — reported working; checklist §§7–12 still unpassed).
- Version unchanged: **2.0.0**. The owner later ordered the commit/push
  of this pass, which landed as `9360e50` (no tag, release or store
  submission).

### Showcase media batch (local-only)

- **31 showcase screenshots** in `docs/screenshots/showcase/` (+
  `verification.json`, 0 console errors): every major feature in
  different colors — seven themes, gold/magenta custom accents, search,
  smart builder, tags/edit, folder customization, bulk + undo, palette,
  statistics, sessions, multi-save, bookmark import, workspace scoping,
  side panel, vault setup/protect/locked/ghost, security dashboard,
  Spanish, compact density, 460 px responsive.
- **40 s video trailer** `docs/media/cofretabs-trailer-v2-40s.mp4`
  (40.000 s, 1440×900, H.264+AAC): the app actually being used — panel
  SAVE & CLOSE, search, all seven themes, accents, folders, tags,
  sessions, vault unlock, ghost, emergency lock, palette, statistics —
  assembled from real CDP screencast frames of the built extension.
  Soundtrack `docs/media/trailer-song.wav` is an original synthesized
  loop (no samples → free of copyright). Details in
  `docs/TRAILER-STORYBOARD.md`.
- **i18n fix found during trailer verification:** the `en` dictionary
  mapped `Unread`/`In progress`/`Completed` to Spanish (copy-paste from
  `es`), painting Spanish labels into English static markup (edit
  dialog's READING STATUS). English-source keys are identity again; `es`
  untouched; full suite **265/265**.
- Version unchanged: **2.0.0**. Nothing tagged, released, published or
  deployed; promotional media stays local until the owner approves
  publication.

## Future tasks

No future roadmap features are marked complete. Encryption, passkeys, Ghost
Mode, hidden folders and unrelated redesigns remain out of scope for these
batches. (Nested folders, tags, custom folder icons, workspaces, sessions,
bookmark import, the command palette, shortcuts, statistics and bilingual
support were delivered by Tasks 007–027 above and are no longer pending.)
