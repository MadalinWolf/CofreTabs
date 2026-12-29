# CofreTabs — Final Combined Acceptance Checklist (Phases 3–5)

**For:** the project owner (MadalinWolf)
**Covers:** Productivity (Tasks 017–027) · Private Vault (028–042) ·
Advanced Privacy & Polish (043–054)
**Status:** implemented and automatically verified — **owner acceptance
pending**. Every box starts unchecked.

- Tasks 001–016 are already approved (161/161, 29 Dec 2026) — **do not
  repeat those checks** except the short regression spot-checks in §16.
- The earlier phase checklists remain valid historical records:
  `docs/MANUAL-ACCEPTANCE-CHECKLIST.md` (approved) and
  `docs/PRODUCTIVITY-ACCEPTANCE-CHECKLIST.md` (superseded by this combined
  list for Phases 3–5).
- ⚠️ **Destructive tests (§4–§9): use disposable demo data or a
  disposable browser profile. Never deliberately corrupt your real vault.**
  Export a backup first.
- Automated results (265 tests, build, package, browser harnesses) are in
  the batch reports — this checklist is your personal pass on top.

> ### Preliminary owner testing — recorded 29 December 2026
>
> The owner installed the v2.0.0 development build and personally tested:
> **importing an existing library, creating folders, deleting folders,
> saving website URLs, keyboard shortcuts, theme changes, custom accent
> color changes and the existing library functionality — all reported
> working correctly**, except the UI issues below which were fixed in the
> FIX 001–003 polish pass:
>
> - Keyboard shortcuts configuration moved from the crowded sidebar into a
>   dedicated modal (FIX 001).
> - Custom-accent keycap/button contrast (e.g. Obsidian + `#FF004C`)
>   now WCAG-AA measured (FIX 002).
>
> This is **preliminary** testing of the listed features only — the
> checklist below (especially §§7–12 Private Vault) remains unpassed.

---

## 1. Installation & data safety

- [ ] Export a backup of your current vault; keep the JSON safe.
- [ ] Note your current version in the sidebar footer (should read
      `v2.0.0` after install; latest published release is v1.4.0).
- [ ] Install: extract `CofreTabs-v2.0.0.zip` (or Load unpacked →
      `dist/`) and reload on `chrome://extensions`.
- [ ] After the update: all existing pages, folders, tags, pins, smart
      folders, workspaces, sessions, themes and accents are unchanged.

## 2. Save & Close (Task 017)

- [ ] Panel shows **SAVE THIS TAB** and **SAVE & CLOSE**; SAVE keeps the
      tab open, SAVE & CLOSE closes it only after `SAVED ✓ + TAB CLOSED ✓`.
- [ ] On an already-saved page the secondary button becomes **CLOSE TAB**;
      it never creates a duplicate.
- [ ] A failed save leaves the tab open with `SAVE FAILED`.

## 3. Multiple-tab saving (Task 018)

- [ ] SAVE MULTIPLE lists open tabs with badges; Select Window/All/None
      and the counter work; restricted/incognito tabs are hidden with a note.
- [ ] Destinations: automatic / existing folder / new folder.
- [ ] SAVE SELECTED imports nothing closes; SAVE & CLOSE confirms with the
      exact tab list, warns on window-collapse, and closes only after each
      save succeeds; results are counted honestly.

## 4. Workspaces, sessions, bookmarks (Tasks 019–022)

- [ ] Create/switch/edit/delete a workspace; membership by reference;
      deletion never touches pages; UNDO restores.
- [ ] CAPTURE WINDOW (optional `tabs` permission prompt) → named session;
      edit/reorder/duplicate/delete; SAVE AS SESSION… from a selection.
- [ ] RESTORE: per-entry selection, current/new window, skip/focus/copy,
      confirmation above 10 pages, honest results, session unchanged.
- [ ] Bookmark import from HTML file and from browser (optional
      `bookmarks` permission prompt): preview, hierarchy, destinations,
      duplicate skip, single UNDO; browser bookmarks untouched.

## 5. Palette, shortcuts, statistics (Tasks 023–025)

- [ ] Ctrl+Shift+K palette searches commands + content; Enter runs; Esc
      closes; focus returns.
- [ ] "Save current tab / Save & close": with **several tabs open** you
      get an explicit chooser; cancelling saves and closes nothing.
- [ ] KEYBOARD section: capture a shortcut, see a reserved-key refusal,
      see a conflict, reset; shortcuts never fire while typing.
- [ ] STATS dashboard numbers match a manual spot-count; RESET ACTIVITY
      clears counters only.

## 6. English & Spanish (Tasks 026/050)

- [ ] LANGUAGE: switch to Español — everything translates immediately;
      switching back restores. "1 seleccionada / 2 seleccionadas" reads
      correctly (singular/plural).
- [ ] Your own titles/folders/tags/notes/workspace names are never
      translated; search operators stay canonical.
- [ ] No clipped buttons or overlapping text in either language.

## 7. Private Vault setup & authentication (Tasks 029/041)

- [ ] PRIVATE VAULT → CREATE: password + confirm + strength meter +
      auto-lock choice + recovery option + limitations text.
- [ ] A short password (<10) is refused with guidance; mismatched
      confirmations are refused.
- [ ] After setup: sidebar shows `[ OPEN ]`; the recovery key appears
      **once** (copy + save-to-file work); confirm you stored it.
- [ ] LOCK → `[ LOCKED ]`; wrong password shows "Incorrect password."
      and (after repeated tries) a visible wait countdown. **Data is never
      destroyed by failed attempts.**
- [ ] Unlock with password and (after locking) with the recovery key.
- [ ] CHANGE MASTER PASSWORD: wrong current password refused; after the
      change, old password stops working and protected pages still decrypt.
- [ ] **Disposable-data test:** remove the recovery key, then regenerate —
      old key stops working, new key unlocks.

## 8. Protected pages & folders (Tasks 031/032)

- [ ] EDIT → **PROTECT…** → LOCKED: the row becomes a `[ LOCKED ]`
      placeholder — no title, URL, note or favicon anywhere (inspect the
      row, its tooltip and the DOM via devtools if you like).
- [ ] Protecting a folder encrypts the whole subtree; the folder shows as
      protected and its contents are not readable while locked.
- [ ] Ordinary operations refuse protected items with a clear message
      (try editing, tagging, moving, renaming).
- [ ] **REMOVE PROTECTION…** (while unlocked) restores the original
      title/URL/notes exactly; a page inside a protected folder tells you
      to unprotect the folder instead.
- [ ] **Disposable-data test:** protect → export an *ordinary* backup →
      open the JSON → the protected title/URL must not appear; export a
      *complete* backup → protected rows appear only as ciphertext.

## 9. Ghost Mode (Tasks 033–034/035)

- [ ] Protect something as **GHOST**: it disappears from library, search,
      stats, counts and the panel immediately (check search for its exact
      title — zero results).
- [ ] GHOST nav entry appears only while unlocked; the view shows a
      GHOST MODE banner, folder chips, decrypted rows and GHOST TRASH.
- [ ] Create a **NEW GHOST FOLDER** inside the view; add/protect content
      into it; move ghost pages between ghost folders.
- [ ] Access methods: `alt+shift+g`, typing `/ghost` in the palette, and
      (if enabled) holding the logo 2 seconds — each opens the
      **prompt only** (a wrong password reveals nothing).
- [ ] With "hide /ghost" enabled, the command is absent from ordinary
      palette suggestions but still works when typed.
- [ ] **Emergency Lock** (button / `alt+shift+l` / palette): instantly
      returns to the normal library, hides GHOST, badge shows `[ LOCKED ]`,
      and reopening requires authentication.

## 10. Automatic locking (Task 036)

- [ ] Set auto-lock to 1 minute; use the library actively — it must NOT
      lock while you are interacting; stop interacting for >1 min → locks.
- [ ] Close the library tab and reopen → locked (session does not survive).
- [ ] Restart the browser → locked.

## 11. Encrypted backups & restore (Task 039)

- [ ] EXPORT COMPLETE BACKUP works (no unlock needed) and the file
      contains `privateVault` with ciphertext only — no passwords, no
      plaintext private titles/URLs.
- [ ] **Disposable-profile test:** in a clean browser profile, import the
      complete backup → it asks for the backup master password, verifies,
      then restores normal + protected rows; unlock with the same password
      and confirm the protected content decrypts.
- [ ] Importing a complete backup from a *different* vault while you have
      your own protected data → you get an explicit replace/skip choice;
      merge is refused with a clear message (never silent mixing).
- [ ] An old v1/v2/v3 backup still imports normally.
- [ ] Backup reminder: set an interval; the dashboard shows last-backup
      date/age; an overdue state shows an in-app notice (no browser
      notifications, no network).

## 12. Privacy dashboard & permissions (Task 046)

- [ ] PRIVACY & SECURITY dashboard shows state, auto-lock, ghost access
      toggles, password/recovery actions, backup controls, permission
      explanation and limitations — all understandable.
- [ ] `chrome://extensions` shows required permissions still only
      `activeTab` + `scripting`; `tabs`/`bookmarks` appear only after you
      use those features (test **deny** on the prompt: everything else
      keeps working, the dialog explains and offers retry).

## 13. Accessibility (Task 047)

- [ ] Keyboard-only pass: setup, unlock, protect, ghost view, emergency
      lock, dialogs — focus visible, trapped in dialogs, restored on
      close.
- [ ] Security states are conveyed by text/icon, not color alone.
- [ ] Screen-reader spot-check: vault status, locked placeholders and
      dialog headings announce sensibly.

## 14. Performance (Task 048)

- [ ] With your real collection: library opens snappily; ghost view loads
      quickly after unlock; no perceptible lag on lock/unlock
      (measured: unlock ≈ 0.2 s, encrypt/decrypt ≈ 0.3 ms).

## 15. Browser compatibility (Task 049)

- [ ] Test on your daily Chromium browser (Chrome/Edge/Brave): install,
      save, vault, ghost, backups all work.
- [ ] Note anything unusual — Firefox remains unsupported (documented).

## 16. Regression spot-checks (approved features)

- [ ] Save a page normally; automatic domain folders still file it.
- [ ] Nested drill-down + breadcrumbs; bulk Trash → UNDO; tag rename keeps
      assignments; smart folders/search unchanged.
- [ ] Theme + custom accent still sync to the panel; Grid/List +
      density toggle everywhere.
- [ ] Save & Close, multi-tab save, workspaces, sessions, bookmarks,
      palette, shortcuts, statistics all behave as in §§2–5.

## 17. Security warnings acknowledged

- [ ] I have read `docs/SECURITY-ARCHITECTURE.md` §13 and understand the
      Private Vault does **not** protect against malware, compromised
      devices/profiles or forensics, and is **not independently audited**.
- [ ] I have read `docs/RECOVERY.md` and understand that losing both the
      password and recovery key means unrecoverable data.

## 17A. UI polish fixes — keyboard modal & accent contrast (FIX 001–003)

- [ ] The sidebar shows only a compact **⌨ KEYBOARD SHORTCUTS** button —
      no expanded shortcut list, no truncated names in the sidebar.
- [ ] The modal lists every action (palette, search, folder, multi-save,
      session, undo, workspace, Ghost prompt, Emergency Lock, Open
      CofreTabs) with full name, combo, in-app/browser scope and conflict
      badges.
- [ ] Editing a shortcut, reserved-key refusal, conflict detection and
      **RESET** all still work (your saved assignments survive until you
      change them).
- [ ] Escape closes the modal unless you are mid-capture (Esc then
      cancels the capture); focus is managed; the modal fits narrow
      windows with internal scrolling.
- [ ] Modal reads correctly in English and Spanish.
- [ ] **Contrast spot-check:** set Obsidian + accent `#FF004C` → shortcut
      keycaps and primary buttons show readable dark-on-pink text (measured
      5.36:1). Try `#FFFFFF` (black text, 21:1) and `#000000`
      (readable fill, 5.32:1), plus a very light and a very dark color.
- [ ] Switching themes/reseting accents restores the historical colors;
      library ↔ panel appearance sync still works.

## 18. Final owner approval

- [ ] **I have personally tested Phases 3–5 and approve Tasks 017–054
      for release.**
- [ ] Approved release version: ______________ (recommendation: v2.0.0).
- [ ] (For Private Vault/Ghost Mode) independent security review:
      performed / deferred by my decision — recorded as: ______________
- [ ] Approval granted to commit / push / tag / publish (explicit, per
      action).

---

*Signature of approval:* ______________________  *Date:* ____________

**Nothing may be committed, pushed, tagged, published or deployed for this
batch until section 18 is checked** (owner instruction for Batch 005).
