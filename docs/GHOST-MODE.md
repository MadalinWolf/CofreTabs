# CofreTabs — Ghost Mode

**Developer:** MadalinWolf · **Status:** implemented, owner testing pending ·
**Security review status:** internal verification only — *independent audit
pending*.

Ghost Mode hides selected pages and folders from ordinary CofreTabs while
protecting them with the Private Vault's encryption. It is
**application-level concealment inside the extension** — not forensic
invisibility, not anonymity, not "untraceable browsing".

## Privacy levels and inheritance

| Level | Ordinary library | Encrypted | Notes |
|---|---|---|---|
| NORMAL | full record | no | unchanged CofreTabs behavior |
| LOCKED | generic `[ LOCKED ]` placeholder | yes | existence + folder membership visible by design |
| GHOST | **absent everywhere** | yes | only the authenticated GHOST view shows it |

Rules (deterministic, enforced in the storage layer):

- Protecting a folder **cascades** to every descendant folder and page in
  one all-or-nothing transaction.
- A child can never be less protected than its folder: creating or moving
  anything into a protected folder encrypts it at that level; moving
  protected content out requires explicit authenticated removal of
  protection.
- Ghost pages must live in Ghost folders; new Ghost folders are created
  **already encrypted** (plaintext never exists, even for an instant).
- Ordinary `emptyTrash` never touches Ghost records; Ghost trash lives in
  the Ghost view.

## What is excluded while Ghost Mode is inactive

Enforced by query-level filtering in `src/storage/vault.js` (not CSS):

Grid/List library, folder contents, breadcrumbs, sidebar, pinned folders,
counts, empty states, search, advanced search, tags, favorites, Read
Later, reading status, smart folders, statistics, recent activity,
command-palette entity results, workspaces (views and counts), session
previews, ordinary Trash, the injected panel, duplicate detection,
ordinary exports/backups, undo of normal views, notifications, error
text, DOM attributes and accessibility labels.

**Duplicate detection is privacy-preserving:** saving a URL that exists
only as a Ghost/Locked record behaves as if nothing existed (a new normal
record is created). There is no "already saved in Ghost Mode" oracle and
no persistent URL hashes that would allow guessing.

## Access methods (never authentication by themselves)

1. **Sidebar** — PRIVATE VAULT section (status + UNLOCK).
2. **Keyboard shortcut** — default `alt+shift+g` (configurable under
   KEYBOARD).
3. **Command palette** — `/ghost` (can be hidden from ordinary suggestions
   via the conceal preference; typing it exactly still works).
4. **Logo-hold** — hold the header logo 2 seconds (optional, can be
   disabled).
5. **Settings route** — PRIVACY & SECURITY dashboard always reachable
   (prevents lockout from forgotten shortcuts).

All of these open the **authentication prompt only**. Only a correct
master password or recovery key decrypts anything.

## Emergency Lock

Available as a button in the Ghost banner, in the security dashboard, via
`alt+shift+l` and as a palette command. It:

- invalidates the session generation (in-flight async operations are
  discarded, never applied late),
- drops key references and all decrypted Ghost state,
- returns to the ordinary library,
- requires fresh authentication to reopen private content.

It does **not** close unrelated tabs, delete history/downloads/records,
or destroy keys — and it cannot remove evidence from websites or
already-open tabs.

## Honest limitations

- Encrypted rows and their storage sizes may reveal that private storage
  exists to someone inspecting the browser profile.
- Ghost Mode never erases browser history, downloads, cookies or open
  tabs.
- Not independently audited.
