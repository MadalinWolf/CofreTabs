# CofreTabs v1.4.0 — Release Notes

**Release date:** 2026-12-29
**Package:** `CofreTabs-v1.4.0.zip` → `CofreTabs-v1.4.0/` (load unpacked)
**Manifest:** v3, Chrome 102+, local-only. No build step, no server, no accounts.

CofreTabs v1.4.0 ships the complete **Productivity Update (Tasks 017–027)**
on top of the approved Personalization and Organization phases: Save & Close,
multi-tab saving, workspaces, browsing sessions, bookmark import, a command
palette, configurable shortcuts, local statistics and full English + Spanish
support — still 100% local, with no new required permissions.

## Highlights

### Save & Close

- The panel's secondary action stores the page **first**, then closes that
  browser tab — the tab id is fixed when the message arrives and the URL is
  re-validated before closing, so a page that navigated mid-save stays open.
- Already saved? The button becomes an explicit **CLOSE TAB** — duplicates
  are never closed or written silently.
- Three honest outcomes: saved + closed, saved + close failed (tab left
  open), not saved (tab left open).

### Save multiple tabs

- Pick open tabs with checkboxes — titles, domains, current-window and
  already-saved badges; Select Window / All / None; a live counter.
- Destination: automatic domain folders, any existing (nested) folder, or a
  new one. Save, or Save & Close with a confirmation that lists exactly which
  tabs will close and warns when a window would lose every tab.
- Incognito and restricted pages are never listed; failed saves leave their
  tabs open; results report saved / already / failed / closed / close-failed
  separately.
- Uses the **optional `tabs` permission**, requested only when the feature is
  used. Everything else works without it.

### Workspaces

- Create project scopes (Game Development, University, Work…) with name,
  description, color, emoji and graphical icon; switch from the sidebar or
  the panel's chips; the active choice persists.
- Membership is **by reference** — pages and folders are never copied.
  Deleting a workspace never deletes a page; Trash and restore keep
  associations; permanent deletion reconciles them.

### Browsing sessions

- Capture the current window (title, URL, order, pinned and active state
  preserved) or any selection as a named, described, workspace-linked
  session. Optional confirmed close-after-save.
- Edit entries (remove, reorder), rename, duplicate, delete (undoable).
- Restore into the current or a new window with skip / focus existing / open
  another copy handling for already-open pages, batched tab creation, a
  confirmation above 10 pages and honest per-outcome results. Restoring never
  modifies the stored session.
- Sessions store **URLs only** — never cookies, logins or form contents.

### Bookmark import

- Import from an exported HTML file (hostile-input-safe parser) or directly
  from the browser via the **optional `bookmarks` permission**.
- Preview first: bookmark/folder counts, unsupported entries, duplicates
  already in your vault, and a checkable folder tree.
- Destinations: keep the original hierarchy, organize by domain, import into
  an existing folder, or create a new root folder. Over-deep nesting flattens
  non-destructively. Undo removes exactly what the import added.
- Your browser bookmarks are never modified — this is an import, not a sync.

### Command palette and shortcuts

- `Ctrl+Shift+K` (or the topbar button) opens a fuzzy-search palette across
  commands, saved pages, folders, tags, smart folders, workspaces and
  sessions, with keyboard navigation and category badges. It dispatches the
  same validated actions as the normal UI — a whitelist, never user code.
- Configurable in-app shortcuts (palette, search, new folder, multi-save,
  save session, undo, switch workspace) with reserved-key rejection, conflict
  detection and reset. Shortcuts never fire while you are typing;
  browser-global shortcuts open the browser's own shortcuts page.

### Local statistics

- A STATS dashboard: totals, nested folders, reading-status distribution,
  top domains, largest folders, reading progress and local activity —
  opened via CofreTabs, never-opened vs unknown history shown separately
  (legacy records are never presented as zero), most-opened pages and
  session/bulk/bookmark counters.
- Derived from existing records — no event log, no telemetry. Optional
  counters can be reset without touching any data.

### English + Español

- The complete interface translates at runtime with exact en/es dictionary
  parity (~700 keys), a System language option, immediate switching in the
  library and the panel picking the language up on its next open.
- Your own titles, folders, tags, notes, workspace and session names are
  never translated; canonical search operators stay English in both
  languages; error codes map to translated messages.

## Under the hood

- **Storage schema v3** — guarded, additive `workspaces` and `sessions`
  stores; idempotent, non-destructive, existing rows never rewritten.
- **Backup schema v3** — workspaces, sessions, language, shortcuts and
  activity counters travel with your backup. v1 and v2 backups still import;
  newer files are rejected with a clear message instead of partial loads.
- **Permissions** — the required set is unchanged (`activeTab` +
  `scripting`). New optional permissions: `tabs` and `bookmarks`, each
  requested only from an explicit user action when that feature is used.
- **220 automated tests**, zero failures; browser-verified with 21
  screenshots and machine-readable checks (zero console errors, no
  horizontal overflow at any tested width).

## Install

1. Download `CofreTabs-v1.4.0.zip` and extract it.
2. Open `chrome://extensions` and enable **Developer mode**.
3. **Load unpacked** → select the extracted `CofreTabs-v1.4.0/` folder.

Updating from an older version? Your data stays — schema upgrades are
additive. Export a backup first for extra peace of mind.

---

**Developer:** MadalinWolf · MIT license · https://madwolfstudios.com/projects/cofretabs
