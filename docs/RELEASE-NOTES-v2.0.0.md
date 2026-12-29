# CofreTabs v2.0.0 — Release Notes

> Published by explicit owner approval on 29 December 2026. An independent
> security review of the Private Vault has not been performed — see
> `docs/SECURITY-VERIFICATION.md`.

**Package:** `CofreTabs-v2.0.0.zip` → `CofreTabs-v2.0.0/` (load unpacked)
**Manifest:** v3, Chrome 102+, local-only. Required permissions unchanged
(`activeTab`, `scripting`); optional (`tabs`, `bookmarks`) requested only
when those features are used.

CofreTabs v2.0.0 adds the **Private Vault** and **Ghost Mode** on top of
the released v1.4.0 feature set (Personalization, Organization and
Productivity phases) — still 100% free, open source, local-first, with no
accounts, cloud, telemetry or tracking.

## Highlights

### Private Vault (optional)

- Enable it voluntarily with a **master password** (10+ characters, no
  composition rules, no hints). Normal CofreTabs works with or without it.
- **AES-256-GCM envelope encryption**: random vault key wrapped by a
  PBKDF2-HMAC-SHA-256 key (1,000,000 iterations, unique salt); session
  keys are non-extractable and live only in the library page's memory.
- **LOCKED items** stay visible as generic `[ LOCKED ]` placeholders —
  title, URL, hostname, notes, tags, favicon and reading metadata are
  ciphertext; every ordinary write path refuses protected records.
- **Auto-lock** (window close / 1/5/15/30/60 min, default 15) with
  timestamp re-checks, and **Emergency Lock** (button, `alt+shift+l`,
  palette) that invalidates in-flight operations via session generations.
- **Recovery key** (optional): 256-bit Crockford-base32 with checksum,
  shown once, regenerate/revoke while authenticated — with honest
  revocation limitations.
- **Password change** rewraps the key without re-encrypting records.

### Ghost Mode

- Ghost pages and folders vanish from **every ordinary surface** —
  library, search, statistics, palette, workspaces, panel, trash, counts
  and duplicate detection — enforced in the storage layer, not CSS.
- Dedicated authenticated **GHOST view** with folder chips, its own trash
  and already-encrypted folder creation.
- Secret access: `alt+shift+g`, `/ghost` palette command (can be hidden
  from suggestions), optional 2-second logo hold, and a settings route —
  all open the prompt only; none unlocks by itself.

### Backups & recovery

- **Ordinary backup** = normal records only (never protected rows).
- **Complete backup** = normal records + *encrypted* Private Vault rows +
  key wrappers — no plaintext private data, no passwords.
- Import **proves the backup decrypts before writing anything**; a
  different vault requires an explicit replace decision (ciphertext under
  unknown keys is never mixed). v1–v3 backups still import.
- Configurable **backup reminders** (weekly/biweekly/monthly/off) with an
  in-app overdue notice.

### Privacy & Security dashboard

One coherent settings area: vault state, auto-lock, ghost access
preferences, password/recovery management, backup controls, browser
permission explanation and an honest limitations statement.

### Polish

- Command palette: `/ghost`, Emergency Lock, Privacy & security settings.
- Spanish pluralization fixes and full en/es parity for all new strings.
- Palette "save current tab" now picks the target explicitly when several
  tabs are open — closing never runs on a heuristic.

## Security limitations (read before installing)

The Private Vault protects against **casual access while locked**. It does
NOT protect against malware, compromised devices or browser profiles,
malicious extensions, modified extension code, forensic disk inspection,
or previous plaintext copies of your data. Ghost Mode never erases browser
history, downloads or open tabs. If you lose both your master password and
recovery key, encrypted data is unrecoverable — by design. **Not
independently audited — security review pending.** Full details:
`docs/SECURITY-ARCHITECTURE.md`.

## Upgrading

Extract over your existing install (or Load unpacked → `dist/`) and reload
on `chrome://extensions`. Storage stays at schema v3 (additive fields
only); backups stay at schema v4 (v1–v3 import unchanged). Export a
backup before upgrading, as always.

---

**Developer:** MadalinWolf · MIT license ·
https://madwolfstudios.com/projects/cofretabs
