# CofreTabs — Combined Manual Acceptance Checklist (Tasks 001–016)

> ## ✅ OWNER ACCEPTANCE RECORDED — 29 December 2026
>
> The owner personally installed and tested the combined Personalization and
> Organization updates: **Tasks tested: 001–016 · Passed: 161/161 · Failed: 0 ·
> Pending: 0 · Bug reports: none · Owner approval: GRANTED** for the
> functionality of Tasks 001–016.
>
> The per-item checkboxes below are preserved unchanged as the historical
> record of what the checklist covered; the summary above reflects the
> owner's approved acceptance report. Automated verification (178 tests,
> build, packaging, browser captures) remains recorded separately in the
> batch reports and ROADMAP.md. Publication of these phases occurred only
> under separate explicit owner instruction (v1.3.0).
>
> New-productivity acceptance lives in
> [`docs/PRODUCTIVITY-ACCEPTANCE-CHECKLIST.md`](PRODUCTIVITY-ACCEPTANCE-CHECKLIST.md).

**For:** the project owner (MadalinWolf)
**Scope:** Personalization Update (Tasks 001–006) **and** Organization Update
(Tasks 007–016), including the outstanding Personalization items (Task 16.1).
**Rule:** nothing may be committed, pushed, tagged or published until every
section below is checked and you give explicit approval.

- Automated verification (unit/integration tests, build, packaging, headless
  browser checks) is already recorded in the final batch report — this
  checklist is **your personal acceptance** on top of it.
- Leave every box unchecked until you have actually performed the step.
- Nothing here is pre-approved. Implementation complete ≠ owner approved.

---

## 0. Installation & backup precautions

- [ ] **Export a backup first** (library → EXPORT BACKUP) and keep the JSON
      somewhere safe. This is your rollback for every test below.
- [ ] Note your current version (sidebar footer, e.g. `v1.3.0`) and that your
      existing data (folders, favorites, notes, trash, themes) is present
      before you start.
- [ ] Install by **overwriting the extension folder** (or Load unpacked from
      `dist/`) and pressing ↻ reload on `chrome://extensions`. Do **not**
      delete your browser profile — all data lives in IndexedDB.
- [ ] After the update, open the library and confirm your previous websites,
      folders, favorites, notes, trash and theme all appeared unchanged.

## 1. Existing functionality (regression)

- [ ] Save a website with the panel button → it lands in its automatic
      domain folder; badge count updates.
- [ ] Save via manual URL entry in the library (ADD TAB) → duplicate
      detection still warns on an existing URL.
- [ ] Edit a title and a note → both persist after reload.
- [ ] Favorite / unfavorite a page → stays in its folder (Favorites is still
      a virtual collection).
- [ ] Move a page to Trash → restore it from Trash → it returns to its
      folder. Empty Trash asks for confirmation and warns it is permanent.
- [ ] Export JSON backup → import with *merge* → duplicates are skipped, no
      data changes. Import with *replace* → vault matches the file.
- [ ] A **v1 (old) backup file** still imports cleanly (no hierarchy/tags
      required in the file).
- [ ] A **backup from this newer build imported into an old install** is
      rejected with a clear "newer version" message (test only if you keep an
      old copy; otherwise skip).

## 2. Themes, accents, previews (Tasks 001–003)

- [ ] All **seven themes** (Dark, Light, Blush, Obsidian, Porcelain,
      Lavender, Midnight) apply in library **and** injected panel.
- [ ] Theme choice persists across browser restart.
- [ ] Per-theme **custom accent** colors apply (buttons, links, focus rings,
      selection) and each theme keeps its own accent memory.
- [ ] Invalid HEX input is rejected with a visible error; RESET restores the
      theme default.
- [ ] **Theme preview chips** in the sidebar switch themes and show the
      pressed state.

## 3. Folder colors, graphical icons, emojis (Tasks 004/16.1)

- [ ] Edit a folder: pick a **color** → it shows in sidebar, folder cards/
      rows, tab folder tags and the panel.
- [ ] Pick an **emoji** (presets and custom input) → same surfaces.
- [ ] Pick a **graphical icon** from the icon grid (20 icons) → the folder
      renders that SVG in sidebar, folders view (Grid **and** List) and panel.
- [ ] Priority is emoji > graphical icon > default (set two and confirm).
- [ ] An invalid/hostile value typed into the emoji field is sanitized, not
      rendered as HTML.
- [ ] Color, emoji and icon survive export → import (replace) and a browser
      restart.

## 4. Layout modes & density (Tasks 005/16.1)

- [ ] Grid ⇄ List toggle works for saved pages **and** for the folders view.
- [ ] Comfortable ⇄ Compact density applies to library and panel and
      persists.
- [ ] Both folder presentations still support: nested folders (subfolder
      block), colors/icons/emojis, pin/rename/delete, ↑/↓ ordering and drag.

## 5. Theme & panel synchronization (Task 006 / 16.1)

- [ ] In an isolated profile: change theme in the library → an already-open
      injected panel updates within ~1s (no reload).
- [ ] Change density and accent → panel follows.
- [ ] Restart the browser → library and panel agree on theme/accent/density.
- [ ] *(This retest was verified headlessly only — do not consider it proven
      in your personal browser until you do it yourself.)*

## 6. Nested folders (Task 007)

- [ ] Create a root folder, then a subfolder inside it (folder dialog →
      PARENT), then a third level.
- [ ] Sidebar tree expands/collapses; expansion state survives reload.
- [ ] Breadcrumbs navigate: click a parent crumb to go up; FOLDERS returns to
      root.
- [ ] A folder view shows its subfolder block above its own pages.
- [ ] Moving a folder to another parent and back to root works (dialog
      PARENT select); a folder **cannot** be placed inside itself or its own
      descendant (try it — you get a clear error, no corruption).
- [ ] Nesting deeper than 6 levels is refused with a clear message.
- [ ] Delete a folder that has subfolders → confirm dialog explains that
      subfolders are lifted and tabs go to Trash; subfolders and their pages
      still exist afterwards; **UNDO** restores everything (folder, children,
      tabs).
- [ ] The optional "also trash subfolder tabs" checkbox works when offered.
- [ ] Automatic domain folders can be moved into a hierarchy; saving another
      page from that domain afterwards re-uses the same folder (no
      duplicates, arrangement unchanged).
- [ ] Panel: tapping a folder drills down, path bar + ↑ work, LIBRARY →
      opens the same folder in the library.

## 7. Tags (Task 008)

- [ ] Create a tag from a tab's EDIT dialog (existing suggestion or new
      name); assign **multiple** tags; remove one with ×.
- [ ] Tags appear on rows/cards in Grid **and** List (max 3 + `+N` overflow).
- [ ] Sidebar TAGS section lists tags with counts; inline **rename** keeps
      every assignment; **delete** removes the tag from pages but never the
      pages (and offers UNDO).
- [ ] Duplicate names differing only by case are rejected/merged; whitespace
      is normalized; a `<script>`-style tag name is sanitized to plain text.
- [ ] Tags persist across: reload, editing, moving folders, Trash + restore,
      JSON export/import.
- [ ] Search `tag:name` finds the pages (also after a rename, using the new
      name).

## 8. Drag & drop (Task 009)

- [ ] Drag a page onto a folder (sidebar tree, subfolder block or folders
      view) → it moves; green dashed outline shows valid targets, red shows
      invalid ones.
- [ ] Drag a folder into another folder and back to the folders-view
      background (root) → hierarchy updates; dragging a folder into its own
      descendant does nothing.
- [ ] With **Manual order** selected, dragging rows reorders them and the
      order persists after reload; other sort options are unaffected.
- [ ] Every drag action has a working non-drag alternative (MOVE menu,
      Parent select, ↑/↓ buttons).
- [ ] A cancelled drag (release outside a target) changes nothing.
- [ ] Dragging never triggers a link navigation or interferes with text
      selection/buttons.

## 9. Multiple selection & bulk actions (Task 010)

- [ ] Checkboxes select rows/cards in Grid and List; counter shows the
      count; selected rows are visually distinct from hover/focus.
- [ ] Ctrl/Cmd-click toggles, Shift-click selects a range, Escape clears,
      ALL RESULTS selects only what is currently listed, NONE clears.
- [ ] Bulk: Move, Tag…, Untag…, Status, Favorite, Read Later, Trash, Restore
      all apply to every selected page in one step.
- [ ] Opening >3 selected tabs asks for confirmation (cap 25).
- [ ] Bulk Trash → UNDO in the toast restores exactly those pages.
- [ ] DELETE FOREVER requires ticking the acknowledgement checkbox and gives
      no undo.
- [ ] Selection stays consistent after moving/deleting/filtering (no stale
      highlighted rows).

## 10. Pinned folders (Task 011)

- [ ] PIN a folder from its card/row → it appears in the sidebar PINNED
      section; UNPIN removes it; section hides when empty.
- [ ] Pinned state persists across restart and shows in the panel as chips.
- [ ] Renaming/recoloring/moving a pinned folder updates the pin (one
      record, no stale copy). Deleting the folder removes the pin cleanly.
- [ ] Favorites still behaves separately and cannot be pinned.

## 11. Smart folders (Task 012)

- [ ] Each built-in opens with sensible results: Recently Saved (7d),
      Recently Opened (14d), Never Opened, Untagged, Forgotten (30d),
      With Notes, Read Later.
- [ ] Legacy pages (saved before this update, never opened through CofreTabs)
      are **not** listed under Never Opened/Forgotten (unknown ≠ never).
- [ ] Create a custom smart folder with the rule builder (e.g. tag has X +
      favorite is Yes, ANY/ALL) → correct live results; it updates when you
      tag/favorite/edit a page.
- [ ] Deleting a smart folder asks for confirmation, states that no pages are
      deleted, and UNDO brings the definition back.
- [ ] Smart folders are clearly separate from real folders and never move or
      copy pages.

## 12. Read Later & reading status (Task 013)

- [ ] Status pill cycles Unread → In progress → Completed (glyph + word, not
      color alone) and persists; **opening a page never auto-completes it**.
- [ ] LATER toggles independently (a page can be favorite + later + in
      progress at once) and appears in the Read Later smart folder.
- [ ] Bulk status changes work; everything survives Trash/restore, reload and
      backup.

## 13. Undo (Task 014)

- [ ] After a trash/move/favorite/status/later/pin/reorder/tag/folder action
      the toast offers UNDO; pressing it reverses **that** action (even if
      you performed other actions after it).
- [ ] Bulk operations undo as **one** action.
- [ ] A failed undo (if you can construct one) shows an explanation instead
      of pretending success.
- [ ] Permanent deletions state clearly that they cannot be undone.
- [ ] Undo history is session-scoped: after a reload it starts empty (this
      is documented behavior, not a bug).

## 14. Advanced search & filters (Task 015)

- [ ] Plain text search still works (title, URL, hostname, folder, note).
- [ ] Typed filters work: `tag:python`, `domain:github.com`,
      `is:favorite`, `status:unread`, `has:notes`, `is:readlater`,
      `folder:Name`, `saved:7d` — alone and combined with plain words.
- [ ] Quoted values (`tag:"machine learning"`) work; unknown/garbage
      expressions degrade to plain text without errors (nothing is treated
      as code/regex).
- [ ] Sidebar tag clicks produce removable filter chips + CLEAR ALL; chips
      and typed filters combine (AND) and Grid/List/smart results agree.
- [ ] Search stays responsive with your real collection (automated: ~1,500
      generated pages search in ~16 ms — see report).

## 15. Backup, data preservation & persistence (Tasks 016.3)

- [ ] Export a backup of your real collection → inspect the JSON: it
      contains hierarchy (`parentId`), `sortOrder`, pins, icons, `tags` +
      tag ids, reading status, read-later, open metadata and smart-folder
      definitions.
- [ ] Replace-import that file into a clean profile → full structure
      restored (nested folders, pins, tags, statuses, smart folders).
- [ ] Merge-import into a populated vault → no duplicates, no lost tags.
- [ ] All previous data (from section 0) still intact after every test above.
- [ ] Browser restart: everything (folders, order, pins, tags, statuses,
      smart folders, theme/accent/density) persists.

## 16. Responsive layouts (Task 16.1)

- [ ] Library at **1920px**, **1280px**, **1024px**, **768px** and a narrow
      window (~420px): no horizontal scrolling, no clipped/overlapping
      controls, sidebar and content both usable, bulk bar wraps sensibly.
- [ ] Injected panel at its actual size: pinned chips, path bar, items and
      footer all fit without overlap.
- [ ] *(Automated overflow checks passed at all five widths — your visual
      confirmation is still required; see screenshots.)*

## 17. Accessibility (Task 16.5)

- [ ] Keyboard: tabs into sidebar, rows, dialogs; Escape closes dialogs and
      clears selection; focus is visible everywhere.
- [ ] Every icon-only control has an accessible label (spot-check rows,
      tree toggles, pin/unpin, status pills).
- [ ] Drag alternatives (MOVE, Parent select, ↑/↓) are reachable by keyboard.
- [ ] Dialogs open with focus inside and return focus on close.
- [ ] Selection, status, pins and drop states are not conveyed by color
      alone.
- [ ] Reduced-motion setting is respected (no forced animation).
- [ ] Long folder names, long titles, big tag lists and deep trees truncate
      or wrap without breaking layout (try a 60-char folder name).

## 18. Branding & policy

- [ ] Developer identity reads **MadalinWolf** everywhere it appears
      (README, UI, manifests, changelog); no retired "Madwolf/Mad Wolf
      Studios" identity anywhere.
- [ ] No accounts, cloud, telemetry, analytics, paid features or new
      permissions were introduced (check `manifest.json` + privacy policy).
- [ ] All seven themes and folder customization still work after the update
      (spot-check one theme + one customized folder end-to-end).

## 19. Automated verification (for reference — already executed)

- [ ] I have read the final report's test/build/package results
      (`npm test`, `npm run build`, `npm run package` + SHA-256) and the
      screenshot evidence in `docs/screenshots/organization-update/`.

## 20. Final owner approval

- [ ] **I have personally tested both updates together and approve the
      combined release.**
- [ ] Approved release version: ______________ (see the report's
      recommendation; no tag exists until I approve).
- [ ] Approval granted to commit / push / tag / publish (explicit, per
      action).

---

*Signature of approval:* ______________________  *Date:* ____________

**Nothing may be committed, pushed, tagged or published until section 20 is
checked.**
