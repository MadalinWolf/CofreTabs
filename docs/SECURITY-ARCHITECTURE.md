# CofreTabs — Security Architecture & Threat Model

**Status:** living document, introduced with the Private Vault (Batch 005,
Tasks 028–054). **Developer:** MadalinWolf.
**Independent review status:** *not audited.* Automated security tests and an
internal review exist; they do **not** constitute an independent professional
security audit. Private Vault and Ghost Mode remain explicitly pending
independent security review.

This document defines what the Private Vault protects, how, and — with equal
emphasis — what it does not protect against. If any feature or marketing
claim conflicts with a **security invariant** below, the invariant wins.

---

## 1. Protected assets

Ordered by sensitivity:

1. **Private record content:** title, URL, hostname/domain, notes, tags and
   tag associations, favicon references, reading status, Read Later/favorite
   flags, open-history counters, workspace associations and any other field
   that identifies or describes a protected website.
2. **Private folder metadata:** folder names, descriptions, colors, emojis,
   graphical icons and the fact that specific descendants belong to them.
3. **The vault data key (DEK)** and its password-derived wrapping key (KEK).
4. **The recovery secret** (when configured).
5. **Vault configuration:** KDF parameters, salts, key wrappers, privacy
   preferences (opaque; see §8 for what remains visible).

Explicitly **not** protected by the Private Vault (protected only by the
pre-existing local-first design): ordinary (normal) records, which remain
plaintext by design so search, smart folders and statistics work without
keys.

## 2. Trusted and untrusted contexts

### Trusted (may hold decrypted private data and keys)

- The **library page** (`chrome-extension://…/src/library/library.html`) —
  the only key-holding context. Decrypted keys exist only as in-memory
  JavaScript references inside this page's session.
- The **service worker** — trusted for normal vault storage operations, but
  by design it **never receives private keys or decrypted private records**
  (see §4).

### Untrusted (must never receive keys or decrypted private data)

- **Injected panel / content scripts** running inside ordinary web pages.
  The panel receives only scrubbed normal records and locked placeholders.
- **Websites themselves** — no private data is ever written into webpage
  DOM, attributes, labels or messages.
- **Any other extension page** that does not participate in the vault
  session (e.g. `privacy.html`).

### Message boundary rules

- Messages are validated by type, payload shape and operation target in the
  service worker; tab-closing and other privileged operations only ever
  target the sender's own tab or explicit user-selected ids.
- No message may carry a key or decrypted private record to a content
  script. The panel has no code path that can request private data.
- Authentication state is evaluated in the trusted page before any private
  read or write; the service worker does not act as an authentication
  oracle.

## 3. Privacy levels

Every tab and folder record carries `privacy: 'normal' | 'locked | 'ghost'`
(default `normal`; absence of the field means normal for legacy data).

| Level | Visible in ordinary UI | Content stored | Ordinary search/stats |
|---|---|---|---|
| **NORMAL** | yes, full record | plaintext (unchanged CofreTabs behavior) | matches |
| **LOCKED** | yes, as a **generic placeholder** (`[ LOCKED ]`, no title/URL/favicon/tooltips/labels) | AES-256-GCM encrypted | counted as locked; never matches content |
| **GHOST** | **no — absent from every ordinary surface** | AES-256-GCM encrypted | excluded entirely |

### GHOST concealment surface list (must all exclude ghost records)

Library Grid/List, folder contents, breadcrumbs, sidebar, pinned folders,
counts, empty states, search, advanced search, tag views, favorites, Read
Later, reading status, smart folders, statistics, recent activity, command
palette entity search, workspaces (views, counts, membership displays),
session previews, ordinary Trash, the injected panel, duplicate-detection
messages, export/ordinary backups, undo history of normal views, error and
notification text, DOM attributes and accessibility labels.

Concealment is implemented as **query-level exclusion in the storage layer**
(ordinary reads filter `privacy !== 'ghost'`), not CSS hiding. The ghost view
is a separate authenticated surface that reads `privacy === 'ghost'`.

### Deterministic transition rules

- Protecting a folder **cascades explicitly**: every descendant folder and
  tab is encrypted and set to the folder's level in one transaction.
- A child record can never have a lower protection level than its folder:
  creating or moving anything into a protected folder sets it to that level
  (encrypting it on write; blocked with a clear error when the vault is
  locked).
- Moving a protected record out to a normal folder is **blocked** until an
  authenticated "remove protection" conversion is performed.
- Ghost → locked → normal and normal → locked → ghost conversions require
  authentication; plain normal → ghost never happens implicitly.

## 4. Encryption boundaries

- **Algorithm:** AES-256-GCM (Web Crypto, `crypto.subtle`). No invented
  primitives.
- **Nonce:** 12 random bytes from `crypto.getRandomValues` for *every*
  encryption — never reused under the same key (probability of collision at
  these volumes is negligible; documented rather than hand-rolled counters).
- **Ciphertext record format (versioned):**
  `{ v: 1, alg: 'A256GCM', iv: <b64 12B>, ct: <b64 ciphertext||tag> }`.
  Strict structural validation on read; authentication-tag failure is a
  hard error — never ignored, never partially rendered.
- **AAD binding:** every record encryption authenticates
  `JSON.stringify({ v, id, purpose })` where purpose is `tab`, `folder` or
  `vault-wrap`. Moving ciphertext under a different id or purpose fails
  decryption instead of silently decoding.
- **What is encrypted:** the full sensitive payload of a record (§1.1) as
  one JSON object per record.

### What deliberately stays outside ciphertext

Opaque, non-identifying fields required for storage integrity and normal
operation of *non-private* structure:

- `id` (random, not derived from any secret — never a URL hash)
- `privacy` level, `folderId`, `parentId`, `createdAt` / `updatedAt`,
  `deletedAt`, `sortOrder` and other ordering fields
- for locked records: the *existence* of a placeholder (LOCKED is a visible
  level by design; GHOST leaves only the encrypted record row itself)

No plaintext URL, title, hostname, note or tag is retained "for search
convenience". Search over protected content happens only after
authentication, in memory, on decrypted payloads.

## 5. Authentication boundaries

- **Setup (opt-in):** normal CofreTabs works with no master password. The
  Private Vault is enabled voluntarily.
- **Password rules:** minimum 10 characters (no composition rules —
  passphrases encouraged) with live strength guidance. The password is
  never stored, logged, echoed into errors, analytics, screenshots or
  backups. No password hints.
- **Unlock:** password → KEK → authenticated unwrap of the DEK. Wrong
  password = GCM tag failure = clean error. Local rate limiting: attempt
  counter with increasing delay (persisted in `meta` as numbers only).
  *Documented limitation:* this does not stop offline guessing against a
  copied database.
- **Failed attempts never destroy data.**
- **Authentication state** exists only as an in-memory session in the
  trusted library page (§7). Dialogs use native `<modal>` focus trapping,
  accessible labels, password visibility toggle, autofill-friendly inputs.

## 6. Key hierarchy (envelope encryption)

```
master password ──PBKDF2-HMAC-SHA-256(salt, iter)──► KEK ──unwrap──┐
                                                                     ├─► DEK (random 256-bit, non-extractable CryptoKey)
recovery secret ──HKDF-SHA-256(context salt)──────► recovery KEK ──unwrap─┘
                                                                      │
                                              AES-256-GCM(DEK, record payload, AAD=id+purpose) for every protected record
```

- **DEK:** `crypto.getRandomValues(32 bytes)` at setup; imported as a
  **non-extractable** `CryptoKey` (`extractable: false`) after unwrapping.
- **KEK:** derived per unlock; kept only for the unwrap call, then eligible
  for GC. Never persisted.
- **Wrappers:** `{ v, alg:'A256GCM', kdf, iter, salt, iv, ct }` stored in
  `meta.privateVault`. Password change = *rewrap the DEK* under a new
  KEK/salt (one wrapper replacement, no record re-encryption).
- **Key rotation:** distinct from password change; not exposed as a user
  feature (documented; would require per-record re-encryption).

### Key lifecycle rules

- Plaintext keys never touch IndexedDB, localStorage, sync storage, JSON
  backups, session files, logs or extension preferences.
- Decrypted keys are never sent to content scripts or web pages.
- Non-extractable `CryptoKey` objects are used wherever the flow allows.
- JavaScript cannot guarantee memory zeroization; sensitive buffers and
  references are minimized and dropped on lock (documented honestly).

## 7. Manifest V3 lifecycle & session architecture

- MV3 service workers are suspendable/terminable — therefore **the SW never
  holds the unlock session**. The session lives in the library page.
- **Fail closed:** closing/reloading the library page, browser restart, or
  navigation destroys the in-memory session → next visit requires
  re-authentication. No persisted "unlock token" exists.
- **Inactivity auto-lock** (default 15 min; options: on-close, 1/5/15/30/60
  min) measures input only inside trusted CofreTabs interfaces — ordinary
  websites are never observed. Expiry is re-checked by timestamp **before
  every sensitive operation**, not merely by a timer (timers can be
  throttled/suspended).
- **Session generation token:** every lock increments a generation counter;
  in-flight async private operations capture the generation at start and
  are discarded if it changed before applying results (prevents stale
  decrypted UI after Emergency Lock).
- Multiple library windows hold **independent sessions** (each unlocks
  separately) — a deliberate fail-closed choice, documented as such.

## 8. Storage architecture

- **Schema v3 stores unchanged** (no structural migration): privacy is an
  optional record field; vault configuration lives in existing `meta`
  (`privateVault`, `vaultLock`, …). Legacy rows without `privacy` read as
  normal — non-destructive by construction.
- Ordinary reads filter at the storage layer (§3). Ordinary `findByUrl`
  cannot match protected records because their `urlKey` is scrubbed to `''`
  — duplicate detection has no oracle over private membership (§9).
- **Intentional minimal exposure (documented, not hidden):**
  - LOCKED: existence of a placeholder (by design), its folder membership,
    record count, timestamps.
  - GHOST: existence of *some* encrypted rows and their approximate storage
    size to someone inspecting the browser profile; nothing else. Ids are
    random and not URL-derived.

## 9. Duplicate detection policy (privacy-preserving)

Saving a URL that exists as a ghost/locked record behaves as if no record
existed: a **new normal record is created** (one-active-per-URL applies only
to normal records). CofreTabs never answers "already saved in Ghost Mode"
or any equivalent oracle. There are **no persistent unsalted URL hashes** or
similar guessable identifiers. This trade-off (a user may hold both a normal
copy and a private copy of the same URL) is deliberate and documented.

## 10. Backup architecture

Three conceptually distinct artifacts (two implemented):

1. **Ordinary backup** (v4 JSON): normal records only. **Never** contains
   decrypted private records; protected records are excluded entirely and
   the UI says so.
2. **Complete backup** (v4 JSON, `privateVault` section): normal records
   **plus encrypted** protected records, vault config (KDF params, salts,
   wrappers) — restorable only with the master password or recovery key.
   No plaintext password, no plaintext DEK, no recovery secret.
3. **Fully encrypted whole-file backup:** *not implemented* (documented
   scope decision; type 2 already never contains plaintext private data).

Restore rules: schema ≤ supported version only (`INCOMPATIBLE_SCHEMA`
otherwise); for complete backups the vault wrapper must **unwrap
successfully before any data is written** (validate-then-transactional-
import; never destroy an existing vault on failure). When a complete backup
carries a *different* vault configuration than the local one, restore
requires an explicit choice (replace local private vault / cancel) —
ciphertext under unknown keys is never silently mixed. v1/v2/v3 ordinary
backups keep importing unchanged.

## 11. Recovery architecture

- Optional **recovery key:** 32 random bits… no — 256 random bits generated
  with `crypto.getRandomValues`, encoded as Crockford-style base32 groups
  with a checksum (typo detection), shown once during setup/authorized
  regeneration, copied only by explicit user action.
- It protects an *additional* GCM wrapper of the same DEK (via an HKDF-
  derived recovery KEK with a vault-specific context salt). It does not
  weaken the password path: no record is encrypted under it.
- The plaintext recovery secret is never stored in extension storage,
  never transmitted, never included in ordinary backups.
- **Lost password + lost recovery key = data unrecoverable.** No backdoors,
  no universal passwords, no remote reset — by design.
- **Revocation limitation (stated to the user):** regenerating the recovery
  key cannot invalidate copies of old backups that contain the old wrapper.

## 12. Metadata exposure summary (honest ledger)

| Surface | Normal | Locked | Ghost |
|---|---|---|---|
| Library/panel/search/stats/palette/workspaces/sessions/trash/export | full | generic placeholder, counted | absent |
| Encrypted row in IndexedDB | n/a | yes (ciphertext) | yes (ciphertext) |
| Existence visible to profile inspector | yes | yes | row + size only |
| Browser history / downloads / open tabs / cookies | unaffected by vault (external evidence — see §13) | same | same |

## 13. Threat model — what the Private Vault does NOT protect against

The Private Vault protects against **casual unauthorized access**: another
person picking up the unlocked-profile device and browsing CofreTabs while
the vault is locked, and inspection of the encrypted stored records without
the password/recovery key.

It does **not** protect against, and this document makes no claim about:

- Malware, spyware or anything running with the user's privileges
- A compromised operating system, kernel or hypervisor
- A compromised browser profile (an attacker with profile access can
  modify CofreTabs source itself)
- Malicious extensions with sufficient privileges (e.g. broad host
  permissions reading pages while you browse)
- Modified/tampered CofreTabs source code (integrity of the extension
  itself is not attested)
- Sessions while the vault is **unlocked** (decrypted data exists in
  memory and on screen)
- **Browser history** — ghost mode does not erase where you navigated
- **Browser downloads** — downloaded files remain
- **Open browser tabs** — already-open pages remain open and visible
- Website cookies and authentication state
- Operating-system traces (swap, hibernation, thumbnails, previews)
- Storage-level forensic recovery of old database pages or *previous
  unencrypted copies* of data (including backups made before protection)
- Memory inspection / cold-boot style attacks against the running machine
- Browser or OS-level backups containing old plaintext
- Network-level observation of sites visited while browsing (the vault
  never sends data; browsing itself is external)

**Ghost Mode is application-level concealment inside CofreTabs.** It is not
forensic invisibility, not anonymity, not "untraceable browsing", and it
does not erase external browsing evidence. Encrypted rows and their sizes
may reveal that private storage exists to someone inspecting the profile.

## 14. Migration strategy

- Enabling the Private Vault adds only `meta` entries — no store changes,
  no data rewrite. Normal data is never encrypted without an explicit,
  authenticated user action (per record, per folder).
- Protection migration = **one transaction per operation**: encrypt →
  verify (decrypt check of the produced ciphertext) → scrub plaintext →
  reconcile references (workspace/tag associations moved into the encrypted
  payload) → commit. On any failure the transaction aborts, leaving the
  record unchanged (recoverable state; no half-protected records).
- Unprotection is the reverse and requires authentication.
- We do **not** claim secure physical erasure of old IndexedDB pages or of
  previously created backups — stated to the user at protection time.
- Backup schema v4 is additive: v1–v3 import unchanged; newer files are
  rejected with `INCOMPATIBLE_SCHEMA`.

## 15. Security invariants (tested throughout)

1. **I-PLAIN:** No protected payload field (canary URL/title/note/tag/
   folder-name) ever appears in any ordinary plaintext representation:
   storage fields, ordinary queries, UI, DOM, a11y labels, logs, errors,
   notifications, ordinary exports or messages to content scripts.
2. **I-KEY:** No key material (DEK, KEK bytes, recovery secret, password)
   is ever persisted, logged, exported, or sent to an untrusted context.
3. **I-AUTH:** Every private read/write is preceded by a valid
   authentication check for the current session generation.
4. **I-FAIL:** Any authentication/ciphertext failure fails closed — no
   partial plaintext, no ignored tags, no silent fallback.
5. **I-LOCK:** Lock/Emergency Lock invalidates the session generation;
  stale async results carrying an older generation are discarded.
6. **I-GHOST:** Ghost records are absent from every ordinary surface
   listed in §3, enforced in the storage layer.
7. **I-ORACLE:** No ordinary operation reveals whether a URL exists as a
   protected record.
8. **I-TRANSACTION:** Protection state changes are all-or-nothing; an
   interrupted migration never leaves a record's content exposed while
   marked protected (or vice versa).
9. **I-BOUND:** Untrusted KDF parameters from backups are bounded before
   use (no resource-exhaustion DoS).
10. **I-RESTORE:** Existing data is never destroyed before a replacement
    backup has been validated and authenticated.

If a proposed feature conflicts with an invariant, the invariant takes
priority and the feature is redesigned or deferred.

## 16. Known security limitations (consolidated)

- No protection on a compromised device/profile; no integrity attestation
  of the extension code.
- Local rate limiting ≠ offline brute-force resistance.
- JavaScript cannot guarantee zeroization of secret memory.
- Ghost rows and sizes are visible to profile-level inspection.
- Previous plaintext copies (old backups, old DB pages) are not erased.
- External browsing evidence (history, downloads, open tabs) is out of
  scope by design.
- Whole-file encrypted backup (type 3) not implemented.
- Passkey-assisted unlocking is subject to Task 043 feasibility findings —
  never simulated.
- This is an **internal** review; independent security audit pending.
