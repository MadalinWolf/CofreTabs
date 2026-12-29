# CofreTabs — Productivity Update Manual Acceptance Checklist (Tasks 017–027)

**For:** the project owner (MadalinWolf)
**Scope:** the **Productivity Update** on top of the approved Personalization
(Tasks 001–006) and Organization (Tasks 007–016) updates.
**Status:** implemented and automatically verified — **owner acceptance
pending**. Every box below starts unchecked.

- Tasks 001–016 were already approved by you on 29 December 2026
  (161/161). You do **not** need to repeat those checks — only the short
  regression spot-checks in §14, which cover the places this batch touched.
- Destructive tests (§4–§9): use **disposable demo data** or export a
  backup first. Nothing here requires your real collection.
- Automated results (220 tests, build, packaging, browser harness) are in
  the batch report — this checklist is your personal pass on top.

---

## 1. Installation & backup precautions

- [ ] Export a backup of your current vault and keep the JSON somewhere safe.
- [ ] Note your current version in the sidebar footer (`v1.3.0`).
- [ ] Install by overwriting the extension folder (or **Load unpacked** →
      `dist/`) and pressing ↻ on `chrome://extensions`. Your IndexedDB data
      is untouched — schema upgrades are additive and non-destructive.
- [ ] After the update: folders, tags, pins, smart folders, sessions from
      earlier tests, themes and accents all appear unchanged.

## 2. Save & Close (Task 017)

- [ ] Open a normal web page → panel shows **SAVE THIS TAB** and a secondary
      **SAVE & CLOSE** button.
- [ ] Press SAVE & CLOSE → the page is filed in its automatic domain folder,
      then the browser tab closes (terminal shows `SAVED ✓ + TAB CLOSED ✓`
      if you reopen the panel quickly on another copy).
- [ ] SAVE still saves and keeps the tab open (unchanged behavior).
- [ ] On an **already saved** page: the secondary button becomes **CLOSE
      TAB** — pressing it closes the page without creating a duplicate.
- [ ] Duplicate handling: SAVE & CLOSE on an already saved page never
      writes a second record; the terminal says nothing was duplicated.
- [ ] Failed-save safety: simulate a failure (e.g. point the save at a
      restricted page or temporarily fill storage) — **the tab must stay
      open** and the terminal shows `SAVE FAILED`.
- [ ] Close-failure path: if the browser refuses to close (or the page
      navigates during the save), you get `SAVED ✓ — CLOSE FAILED/LEFT
      OPEN` and the tab remains open.
- [ ] Repeated double-clicks on SAVE & CLOSE do not double-save or crash
      (the button locks while busy).

## 3. Multiple-tab saving (Task 018)

- [ ] Sidebar → **SAVE MULTIPLE** opens the dialog listing your open tabs
      with titles, domains, current-window badges and already-saved badges.
- [ ] Restricted pages (chrome://, new tab) and incognito tabs are hidden,
      with a note counting them.
- [ ] SELECT WINDOW / SELECT ALL / NONE work; the counter matches the
      checkboxes; Escape/Cancel leaves everything untouched.
- [ ] Destination options work: automatic domain folders, an existing
      (nested) folder, and **+ New folder…** (creates the folder and files
      everything under it).
- [ ] **SAVE SELECTED** imports only — nothing closes; the results panel
      shows Saved / Already saved / Failed accurately.
- [ ] **SAVE & CLOSE** asks for confirmation listing the tabs that will
      close; after confirming, only selected tabs close, and only after
      their save succeeded.
- [ ] A tab whose save fails stays open; already-saved tabs stay open
      unless “Also close tabs that are already saved” is ticked.
- [ ] The window-collapse warning appears when your selection would close
      every tab of a window.
- [ ] After a run, closed tabs disappear from the list and saved badges
      update; `SESSIONS`/counts refresh.

## 4. Workspaces (Task 019)

- [ ] Create a workspace (+ in the WORKSPACE section): name, description,
      color, emoji, icon.
- [ ] The switcher lists **All workspaces** plus each workspace with its
      count; picking one scopes the library (kicker shows
      `WORKSPACE / NAME`) and the sidebar/pinned sections stay usable.
- [ ] Add pages: select rows → bulk **WORKSPACE…** → they appear only in
      that workspace view; **UNDO** in the toast reverses it.
- [ ] Add folders: **FOLDERS** button → check folders (incl. nested) →
      their pages belong to the workspace too.
- [ ] Switching workspaces never hides your data from **All workspaces**,
      and an empty workspace shows a reassuring empty state with a way back.
- [ ] Edit workspace appearance → updates everywhere (switcher, panel
      chip). **DELETE** asks first and states that pages/folders are not
      touched — verify they are all still there afterwards, then UNDO.
- [ ] Deleting a folder or page permanently removes it from workspace
      references without errors; Trash/restore keeps references.

## 5. Session saving (Task 020)

- [ ] SESSIONS view → **CAPTURE WINDOW** asks for the optional `tabs`
      permission once (denial shows a clear message; everything else keeps
      working) and opens the save dialog with the window's tab count.
- [ ] Save a named session (optional description + workspace) → it appears
      in SESSIONS with count and date; the “close these tabs after saving”
      option (when captured from a window) asks before closing and never
      closes before the session is stored.
- [ ] Select saved pages → bulk **SAVE AS SESSION…** creates a session from
      that selection (no browser permission needed).
- [ ] **EDIT** a session: rename, change description/workspace, remove an
      entry, reorder with ↑/↓ → SAVE persists (UNDO available for the
      previous contents).
- [ ] **DUPLICATE** and **DELETE** (with confirmation + UNDO) work;
      deleting a session never affects library pages.

## 6. Session restoration (Task 021)

- [ ] **RESTORE** opens the options dialog: per-entry checkboxes, Current
      window / New window, and Skip / Focus existing / Open another copy.
- [ ] Restoring >10 pages asks for confirmation with the count.
- [ ] Pages open in session order; the intended active tab becomes active;
      pinned entries restore pinned (new-window mode).
- [ ] With **Skip**: pages already open are reported as skipped, not
      duplicated. With **Focus**: the existing tab is focused instead.
      With **Copy**: a second copy opens.
- [ ] The results panel reports Opened / Focused / Skipped / Failed
      honestly; a partial restore says so; the session record itself is
      unchanged (reopen the dialog — same entries).
- [ ] An invalid/unsupported URL in a session fails only that entry.

## 7. Bookmark import (Task 022)

- [ ] **CHOOSE HTML FILE**: export bookmarks from your browser (HTML), pick
      the file → preview shows counts of bookmarks/folders/unsupported and
      the duplicate note; the checkable tree reflects your folder hierarchy.
- [ ] Untick folders/bookmarks you do not want → only checked items import.
- [ ] Destinations: keep original hierarchy (new folders are created under
      each other), organize by domain, import into an existing folder, or a
      new root folder (name it).
- [ ] Duplicates against your vault are skipped (your existing notes/tags/
      favorites are never overwritten); the results panel shows imported /
      skipped / failed / folders created; **UNDO** removes exactly what the
      import added and nothing else.
- [ ] **IMPORT FROM BROWSER** asks for the optional `bookmarks` permission
      (denial → clear message, file import still works) and shows the same
      preview from your live bookmarks.
- [ ] A hostile/malformed HTML file is rejected or sanitized — no scripts
      run, no raw HTML appears in the UI.
- [ ] Your browser bookmarks are unchanged after importing (this is an
      import, not a sync).

## 8. Optional permissions (Task 027.4)

- [ ] The shipped `manifest.json` still declares only `activeTab` +
      `scripting` as required permissions, with `tabs` and `bookmarks`
      **optional**.
- [ ] With permissions denied: Save & Close, folders, tags, smart folders,
      undo, backup, themes — all still work; only multi-tab listing, session
      capture/restore-skip and direct bookmark import explain themselves and
      offer retry.

## 9. Command palette (Task 023)

- [ ] Topbar ⌘-style button and **Ctrl+Shift+K** open the palette; input
      focused; ↑/↓ move the selection; Enter runs; Esc closes and focus
      returns to where you were.
- [ ] Empty query shows commands; a query ranks commands + saved pages +
      folders + tags + workspaces + sessions + smart folders with category
      badges; no matches shows a friendly empty state.
- [ ] Run several commands: Create folder, Save multiple tabs, Search
      library, Change theme, Export backup, Undo — each performs the same
      action as its normal control (including confirmations).
- [ ] “Save current tab / Save and close current tab” save the active page
      outside the library (asks for `tabs` permission) or explain that no
      suitable tab exists.

## 10. Keyboard shortcuts (Task 024)

- [ ] The KEYBOARD section lists every action with its scope badge
      (in-app/browser), current combo and conflict badges (none by default).
- [ ] Click a combo → “press keys…” capture: a valid combo saves and
      displays; a browser-reserved combo (e.g. Ctrl+T) is refused with an
      explanation; Esc cancels.
- [ ] Assigning a combo already used by another action shows a conflict and
      keeps the old assignment.
- [ ] ↺ resets everything to defaults; the reset survives reload.
- [ ] Shortcuts never fire while typing in inputs/textareas (try typing
      `ctrl+shift+m`-like text in search — nothing triggers).
- [ ] The browser shortcut row opens `chrome://extensions/shortcuts` and
      the page explains that browser-global shortcuts are managed there.
- [ ] Spot-check one working shortcut live (e.g. Ctrl+Shift+K palette).

## 11. Local statistics (Task 25/025)

- [ ] STATS view shows cards (pages, folders, tags, favorites, Read Later,
      workspaces, sessions, this week, trash, untagged, with notes,
      reading progress) and bars for reading status, top domains and
      largest folders — numbers match a manual spot-count of your vault.
- [ ] Activity section separates **opened via CofreTabs**, **never opened**
      and **unknown history** (legacy pages are not counted as zero).
- [ ] Open a saved page through CofreTabs twice → the counters move.
- [ ] **RESET ACTIVITY** clears only the counters (asks first); pages,
      folders, tags, workspaces and sessions are untouched.

## 12. English & Spanish (Task 026)

- [ ] LANGUAGE section: switch to **Español** → navigation, buttons,
      dialogs, settings, toasts, empty states and error messages are in
      Spanish immediately; switching back to English restores everything.
- [ ] The panel picks up the language the next time it opens (documented
      behavior).
- [ ] User content is never translated: your folder names, tags, notes,
      workspace/session names and page titles stay exactly as you typed
      them (spot-check one of each).
- [ ] Advanced search operators stay English in both languages
      (`tag:`, `domain:`, `is:` … still work) and visual filter labels are
      translated.
- [ ] Spanish layouts do not clip or overlap: check a dialog with long
      Spanish text, the bulk toolbar and the sidebar (also at narrow widths,
      §16).

## 13. Backup, data preservation & persistence (Task 027.3)

- [ ] Export a backup now → it contains `workspaces`, `sessions`,
      `language`, `shortcuts`, `activity` alongside all earlier metadata
      (schema `3`).
- [ ] Replace-import it into a clean profile → workspaces (with
      memberships), sessions (with entries and workspace links), language
      and shortcuts all restore.
- [ ] **v1 and v2 backups still import** (spot-check: your §1 backup, or an
      older file) — older files simply lack the new fields.
- [ ] A backup from this build imported into an older CofreTabs version is
      rejected with the clear “newer version” message (test only if you keep
      an old copy).
- [ ] Browser restart: workspaces, sessions, language, shortcuts and the
      active-workspace preference persist.

## 14. Regression spot-checks (existing approved features)

Only the areas this batch touched — not the full161:

- [ ] Save a page normally (panel) and via ADD TAB; automatic domain
      folders still file correctly.
- [ ] Nested folder drill-down + breadcrumbs still work (the library view
      layer was extended for workspaces).
- [ ] Bulk Trash → UNDO still restores exactly; tag rename still keeps
      assignments (selection/bulk code was touched).
- [ ] Smart folders and search still return the same results
      (`documentation tag:godot` style query).
- [ ] A theme + custom accent still apply to library **and** panel, and the
      new UI (bulk bar, palette, dialogs) respects them in all seven themes.
- [ ] Grid/List + Comfortable/Compact still toggle everywhere, including
      the folders view.

## 15. Responsive layouts (Task 027.6)

- [ ] Library at **1920 / 1280 / 1024 / 768 / ~420 px** with Spanish
      active: no horizontal scrolling, no clipped dialogs or buttons, the
      sidebar and bulk bar behave (automated overflow checks passed —
      confirm visually).
- [ ] The injected panel at its real size: save buttons, workspace chips,
      path bar and items fit without overlap.
- [ ] Long inputs (60-char folder/workspace/session names) truncate
      gracefully.

## 16. Accessibility (Task 027.6)

- [ ] Keyboard-only run: open palette, create a folder, switch workspace,
      start a session restore, close every dialog — focus stays visible and
      returns correctly.
- [ ] New controls have accessible labels (spot-check: shortcut rows,
      session buttons, bookmark checkboxes, workspace chips in the panel).
- [ ] Status/results use live regions (bulk counter, session/bookmark
      results, restore results announce without stealing focus).
- [ ] Reduced-motion setting is respected (no forced animation in the new
      dialogs).

## 17. Branding & policy

- [ ] Developer identity is **MadalinWolf** everywhere; no retired
      branding; theme names stay branded.
- [ ] No accounts, cloud, telemetry, analytics or new required permissions
      (see §8); privacy page still accurate.
- [ ] English and Spanish both read naturally (report any awkward
      translation you find — it is a defect).

## 18. Final owner approval

- [ ] **I have personally tested the Productivity Update and approve Tasks
      017–027 for release.**
- [ ] Approved release version for all three phases: ______________
      (recommendation in the batch report; no tag exists until I approve).
- [ ] Approval granted to commit / push / tag / publish (explicit, per
      action).

---

*Signature of approval:* ______________________  *Date:* ____________

**Nothing may be committed, pushed, tagged or published for this batch
until section 18 is checked.**
