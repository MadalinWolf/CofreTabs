# CofreTabs — Private Vault (User & Technical Guide)

**Developer:** MadalinWolf · **Status:** implemented, owner testing pending ·
**Security review status:** internal verification only — *independent audit
pending*. See `SECURITY-ARCHITECTURE.md` for the threat model and
`SECURITY-VERIFICATION.md` for what was tested.

The Private Vault is **optional**. CofreTabs works exactly as before without
it; nothing is encrypted until you explicitly protect something.

## What it does

- Encrypts the sensitive fields of individual pages and whole folder trees
  with **AES-256-GCM** using a key derived from your **master password**
  (PBKDF2-HMAC-SHA-256, 1,000,000 iterations, unique random salt).
- **LOCKED** items stay visible as generic `[ LOCKED ]` placeholders —
  existence and folder membership only; title, URL, hostname, notes, tags,
  favicon, reading status and open-history are ciphertext.
- **GHOST** items disappear from every ordinary surface (library, search,
  stats, palette, workspaces, panel, trash, counts) until you unlock Ghost
  Mode.
- Keys live only in the library page's memory while unlocked. Closing the
  page, restarting the browser, auto-lock or Emergency Lock destroys them
  (fail closed).

## Setting up

1. Sidebar → **PRIVATE VAULT → CREATE PRIVATE VAULT** (or the palette
   command *Privacy & security settings*).
2. Choose a master password (10+ characters — a long passphrase is best;
   there is **no hint and no recovery** if you forget it).
3. Optionally generate the **recovery key** — shown once; copy it or save
   it to a file and store it like a password.
4. Pick an auto-lock interval (default: 15 minutes of inactivity inside
   CofreTabs windows only).

## Daily use

- **Protecting:** open a page's EDIT dialog → **PROTECT…** → choose
  LOCKED or GHOST. Protecting a folder encrypts the folder *and everything
  inside it* in one transaction.
- **Unlocking:** sidebar UNLOCK, `alt+shift+g`, the `/ghost` palette
  command, or (optionally) holding the logo for 2 seconds. These only open
  the prompt — they never unlock by themselves.
- **Ghost view:** the GHOST nav entry appears while unlocked; it has its
  own banner, folder chips, rows and trash. **EMERGENCY LOCK** (button,
  `alt+shift+l`, palette) instantly clears all decrypted state.
- **Removing protection:** EDIT dialog → **REMOVE PROTECTION…** (requires
  the vault to be unlocked). A page inside a protected folder tells you to
  unprotect the folder instead — conversion is always explicit.

## Backups

| Type | Contents | Needs password to restore? |
|---|---|---|
| **EXPORT BACKUP** | normal records only — *never* protected rows | no |
| **EXPORT COMPLETE BACKUP** | normal records **+ encrypted** protected rows + key wrappers | yes (master password or recovery key) |

Importing a complete backup **verifies it decrypts before anything is
written**. If it carries a *different* vault than your local one you get an
explicit choice: replace your local Private Vault, or import normal data
only. Merging ciphertext under different keys is never done silently.
Older backups (schema v1–v3) still import; they simply contain no private
data.

## What the Private Vault does NOT do

- Does not protect against malware, a compromised OS/browser profile,
  malicious extensions, modified CofreTabs code, or forensic disk
  inspection.
- Does not erase previous plaintext copies (old backups, old database
  pages).
- Does not hide browsing evidence: history, downloads and open tabs are
  untouched by design.
- Rate limiting is local and does not stop offline password guessing
  against a copied database.
- Local rate limiting never destroys data after failed attempts.

If both the master password and the recovery key are lost, encrypted data
is **unrecoverable** — by design; there is no backdoor and no remote
reset.
