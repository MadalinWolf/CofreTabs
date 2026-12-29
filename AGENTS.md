# AGENTS.md — CofreTabs project instructions

## Developer identity (permanent)

The official and permanent developer identity is **MadalinWolf**.

- Use `MadalinWolf` for all first-party developer attribution: README,
  manifests, source headers, changelogs, release notes and application UI.
- **Retired branding:** "Madwolf Studios", "Mad Wolf Studios", "MADWOLF
  STUDIOS" and every variation is retired and must never be used as the
  developer identity again.
- Preserve third-party copyright notices, licenses and contributor
  attribution exactly as they are.
- Do not rename technical identifiers (repository URLs, `madwolfstudios.com`
  domain, extension IDs, storage keys, backup schema fields) merely for
  cosmetic branding consistency — doing so can break compatibility, installs
  or user data.

## Approval rules

- Never commit, push, create tags, publish releases or submit to extension
  stores without explicit owner approval for that specific work.
- Owner approval of a task is separate from implementation completion.

## Architecture notes (Personalization Update, Tasks 001–006)

- **Themes/appearance:** seven themes share `src/styles/themes.css` token
  blocks; `src/lib/theme.js` owns normalization/persistence;
  `src/lib/theme-bootstrap.js` applies the saved theme before paint.
- **Accent/layout preferences:** `src/lib/appearance.js` is the single
  source of truth for validation, contrast derivation and preference
  storage. localStorage is authoritative; vault meta (`theme`, `density`,
  `accents`) is a mirror for the injected panel. The library is the only
  writer of the mirror (local → meta, never reversed) — do not add writes
  from the panel or worker or a synchronization loop will result.
- **Panel** is a classic content script: it receives pre-derived values via
  `PANEL_INIT` / `THEME_CHANGED` messages and applies them with whitelisted
  CSS property assignment only.
- **Folder customization:** optional `color` and `emoji` fields on folder
  records, sanitized in `src/lib/folders.js`, round-tripped through
  `src/lib/backup.js`. Legacy records/backups without these fields must
  keep working.

## Architecture notes (Organization Update, Tasks 007–016)

- **Shared logic first:** hierarchy validation, tag normalization,
  smart-folder rules and the advanced query parser live in
  `src/lib/organize.js`; undo lives in `src/lib/undo.js`. The library, the
  service worker and the tests must all go through these modules — never
  re-implement filtering, hierarchy or validation rules locally.
- **Storage:** `SCHEMA_VERSION = 2` (additive, guarded, idempotent `tags`
  store only — never rewrite existing rows in a migration). New fields are
  optional on existing records and normalize to safe defaults on read:
  folders `parentId/sortOrder/pinned/pinnedOrder/icon`, tabs
  `tags/sortOrder/readingStatus/readLater/lastOpenedAt/openedCount`.
  `openedCount: null` means "unknown history" (legacy) and must never be
  presented as "never opened".
- **Backup:** `BACKUP_SCHEMA_VERSION = 2`. v1 imports unchanged; newer files
  are rejected with `INCOMPATIBLE_SCHEMA`. Imported hierarchy is repaired via
  `sanitizeHierarchy` (dangling/cycle/depth → root), invalid smart
  definitions are skipped, unknown tag ids are dropped from associations.
- **Folder deletion is non-destructive:** direct tabs → recoverable Trash,
  subfolders lifted to the deleted parent (optional `trashDescendants`), and
  the returned `undoSnapshot` must remain sufficient for
  `restoreFolderSnapshot` to reverse the whole operation exactly.
- **Tags are id-based:** associations store tag ids so renames are safe;
  deleting a tag must return enough state (`deletedTagRecord`,
  `associations`) to restore it with the original id.
- **Smart folders are definitions in vault meta** (JSON), never records;
  rules are structured data that is validated, never evaluated as code or
  regex. Open history is written only for pages opened through CofreTabs.
- **Undo is session-scoped and bounded** (`createUndoStack`, limit 50);
  grouped bulk operations push one entry; toast UNDO runs that specific
  entry; permanent actions must never offer undo.
- **One filter engine:** `matchesEntryFilters`/`parseQuery` serve typed
  search, visual filter chips and smart folders alike, so Grid, List and
  smart views cannot disagree.
- **Panel drill-down:** `getPanelSnapshot(recent, folder, { folderId })`
  returns a folder-scoped payload (`folderMode`, `path`, `currentFolder`);
  the panel only reads and writes through existing messages.

## Architecture notes (Productivity Update, Tasks 017–027)

- **Storage:** `SCHEMA_VERSION = 3` — guarded, additive `workspaces` and
  `sessions` stores only; `BACKUP_SCHEMA_VERSION = 3` (v1/v2 import
  unchanged, newer rejected with `INCOMPATIBLE_SCHEMA`). Preferences live in
  `meta`: `language`, `shortcuts`, `activity`.
- **Workspaces reference, never copy:** membership is `tabIds[]`/`folderIds[]`
  on the workspace record; `workspaceTabIds`/`workspaceFolderIds`
  (lib/productivity.js) compute the effective scope (folder assignment pulls
  its subtree; ancestors stay reachable). References are reconciled only on
  permanent deletion — Trash/restore keeps them.
- **Sessions are URL snapshots** (`entries[{url,title,pinned,active,
  windowIndex}]`); restoring never mutates the stored session. Cookies and
  page state are deliberately not captured.
- **Tab-closing safety:** closing always happens after the storage write is
  acknowledged, always targets a fixed tab id (sender's own tab or an id the
  user selected), and re-validates the URL before closing. Duplicates are
  never closed implicitly. Multi-tab runs confirm first and warn when a
  window would lose every tab.
- **Optional permissions:** `tabs` (titles/URLs for multi-save, session
  capture and duplicate detection) and `bookmarks` (direct import) are
  requested only from an explicit user action and only when the feature is
  used; `chrome.permissions.contains()` is checked before requesting.
  Nothing else may depend on them.
- **Command registry:** `src/lib/commands.js` is a whitelist of command ids
  dispatched to the *existing* validated actions — never a second
  implementation, never user-supplied code. Shortcuts come from
  `validateShortcutMap` (browser-reserved combos rejected, conflicts
  surfaced) and never fire while an input/textarea/contenteditable has focus.
- **Statistics are derived**, not logged: `computeStats` reads existing
  records only; `meta.activity` holds four whitelisted counters with a
  reset that never touches records.
- **i18n:** `src/lib/i18n.js` owns en/es dictionaries with exact parity.
  Stable snake_case keys for dynamic strings (`t()`/`tr()`); English-source
  keys for legacy static markup, applied by `applyLanguage()` at runtime
  over non-dynamic regions only — user-generated content is never
  translated. The panel receives `lang` + `strings` via PANEL_INIT and
  applies them on next open. Error codes map through `errorMessage()`.
- **Screenshot harnesses** live in `%TEMP%\opencode\` (never committed);
  they load the built `dist/` unpacked in a disposable Playwright Chromium
  profile with demo data only. The shipped manifest must never gain capture
  patches (`host_permissions` is added to the copy only).

## Architecture notes (Private Vault + Advanced Privacy, Tasks 028–054)

- **Trusted key-holding context:** `src/lib/private-vault.js` is imported
  ONLY by the library page. The service worker and content scripts have no
  code path to keys or decrypted private data; the panel receives scrubbed
  normal records and locked placeholders only. Sessions are in-memory and
  fail closed (page close / browser restart / lock / auto-lock).
- **Crypto:** `src/lib/vault-crypto.js` — AES-256-GCM, PBKDF2-HMAC-SHA-256
  (1,000,000 iterations, bounds 500k–10M on read), envelope encryption with
  a non-extractable session DEK, per-record AAD (`ctf:v1:<purpose>:<id>`),
  Crockford-base32 recovery keys with checksum. Never persist keys.
- **Privacy levels:** `privacy: 'normal'|'locked'|'ghost'` on tabs/folders.
  Ordinary reads filter at the storage layer (`inPrivacyScope`); GHOST is
  excluded everywhere ordinary (I-GHOST). LOCKED renders as a generic
  placeholder (`isLockedPlaceholder` in the library).
- **Transitions:** `vault.applyPrivacyChanges()` is the ONLY way privacy
  changes are written — one transaction, whitelisted scrub/restore fields,
  workspace-ref strip/restore (I-TRANSACTION). Encrypt → decrypt-verify →
  commit happens in the orchestrator (library) with generation checks
  (I-LOCK via `assertGen`).
- **Backups:** schema **v4** — ordinary backups contain normal rows only;
  complete backups add `privateVault { config, tabs, folders }` (ciphertext
  + wrappers, never plaintext). Restore proves decryptability BEFORE any
  write; a differing vault config refuses merge (`PRIVATE_POLICY`) and
  requires explicit replace (I-RESTORE).
- **Duplicate detection:** protected records keep no plaintext `urlKey`
  and are skipped by `findByUrl` — saving a protected URL creates a normal
  copy; never an oracle (I-ORACLE). No URL hashes anywhere.
- **Shortcut anchor:** `normalizeShortcut` accepts Ctrl OR Alt; reserved
  table includes Chrome's `ctrl+shift+h/j/u`. Ghost = `alt+shift+g`,
  Emergency Lock = `alt+shift+l`.
- **Palette save targeting:** one unambiguous candidate outside the
  library window is used directly; multiple candidates open an explicit
  picker — never a heuristic close (Task 053).
- **i18n:** all new UI has en/es parity (test-enforced); dynamic keys use
  `tn()` plural forms (e.g. `multi_count_one/_other`).
- **Versioning:** local test build is `2.0.0`; NO tag/release/deploy
  without explicit owner approval. Security docs:
  `docs/SECURITY-ARCHITECTURE.md`, `PRIVATE-VAULT.md`, `GHOST-MODE.md`,
  `RECOVERY.md`, `SECURITY-VERIFICATION.md`.
- Run `npm test` (full suite), `npm run build` and `npm run package` before
  declaring work complete; report only executed results.
