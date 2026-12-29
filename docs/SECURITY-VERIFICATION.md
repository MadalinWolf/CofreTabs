# CofreTabs — Security Verification Report (Batch 005)

**Developer:** MadalinWolf · **Date:** 29 December 2026 ·
**Scope:** Private Vault + Ghost Mode (Tasks 028–042, 053).

> **This is an internal verification report, NOT an independent security
> audit.** It was produced by the implementation team. Private Vault and
> Ghost Mode remain **pending independent security review**.

## 1. Automated tests (all executed, all passing)

Full suite: **`npm test` → 258 passed / 0 failed / 0 skipped** (Node 24,
fake-indexeddb for storage tests, jsdom for DOM tests).

Security-relevant suites:

| Suite | Count | Covers |
|---|---|---|
| `tests/vault-crypto.test.mjs` | 13 | AES-GCM round-trips, **nonce uniqueness**, AAD binding (wrong id/purpose), tampered ciphertext/iv/structure, wrong-key decryption, KDF bounds (I-BOUND), password rewrap, recovery typo/regenerate/disable, no-secrets-in-config, attempt delays |
| `tests/private-vault-session.test.mjs` | 8 | setup/unlock/lock lifecycle, wrong passwords + rate limiting (never destructive), **timestamp auto-lock**, generation guards, password change preserves records, recovery lifecycle, prefs validation, no plaintext secrets in storage |
| `tests/private-vault-storage.test.mjs` | 6 | **I-GHOST** scoping (library/search/stats/counts/folders/panel/findByUrl), duplicate-detection **no-oracle** (I-ORACLE), write guards (`PROTECTED_RECORD`), **all-or-nothing transitions** (I-TRANSACTION), workspace ref strip/restore, ghost-folder creation rules |
| `tests/security-verification.test.mjs` | 6 | hostile backups (KDF DoS bound, malformed private rows, wrong types, newer schema), **corrupted stored ciphertext fails closed** (I-FAIL), session-generation staleness across lock (I-LOCK), legacy v1-schema migration with privacy fields, **ordinary backup purity** (canary title/URL/config absent), restore policy `PRIVATE_POLICY` + explicit replace (I-RESTORE) |
| `tests/i18n.test.mjs` | 7 | en/es exact parity for all new strings, error-code coverage incl. new vault codes, static-markup coverage, no-HTML safety |

Also enforced: `tests/manifest.test.mjs` (required permissions unchanged;
`tabs`/`bookmarks` remain **optional** only).

## 2. Real-browser verification (Playwright Chromium, disposable profile)

Harness: `%TEMP%\opencode\capture-private-vault.mjs` against the **real
built extension** (`dist/`, v2.0.0) in a throwaway profile with a demo
vault. Evidence: `docs/screenshots/private-vault-update/`
(15 PNGs + `verification.json`) and `docs/screenshots/final-polish/`
(6 PNGs).

Machine-checked results (from `verification.json`, **0 console errors**):

- **Setup → recovery key shown once → [ OPEN ] state** ✔
- **Locked placeholder:** `[ LOCKED ]` row rendered, `hasSecretUrl: false`
  (the canary URL never appears in the DOM) ✔
- **Wrong password:** "Incorrect password." + local delay ✔
- **Ghost concealment:** the ghosted page title *and* hostname are absent
  from ordinary library DOM (`statementVisible:false`, `bankVisible:false`)
  while unlocked; Emergency Lock then hides the GHOST nav, shows
  `[ LOCKED ]` and clears the toast-informed state ✔
- **Ghost view:** banner, folder chips, decrypted row (real title/URL),
  EMERGENCY LOCK present ✔
- **Emergency Lock:** badge `[ LOCKED ]`, ghost nav hidden, private content
  absent ✔
- **Security dashboard:** state, 6 auto-lock options (default 15), 4
  reminder options, emergency enabled ✔
- **Spanish:** `PRIVACIDAD Y SEGURIDAD` / `Desbloqueado`, `lang="es"` ✔
- **Responsive:** no horizontal overflow at 768 px ✔
- **Permission denial:** prompt shown, body hidden, denial note shown
  *(mocked denial — see §4)* ✔
- **Perf (real browser):** unlock 201–230 ms (PBKDF2 1M), encrypt 0.33 ms,
  decrypt 0.31 ms, emergency lock 0.01 ms, getLibrary 1 ms, complete
  backup 2–3 ms, ordinary backup 2 ms ✔

Bugs found and fixed during browser verification:

1. `assertGen` was used but not imported → protect flow crashed (caught by
   harness).
2. Unlock dialog left `submit` disabled after a successful unlock →
   reopening the dialog produced a dead button (real UX bug).
3. Ghost-scope stats leaked into ordinary sidebar counts while in the
   ghost view (cosmetic cross-scope display).
4. Auto-lock activity only tracked private operations — now tracks input
   inside the trusted library page (documented scope).
5. Flaky recovery-key test (last character could already be the mutation).

## 3. Source-code review (manual, by the implementer)

- **Primitives:** AES-256-GCM + PBKDF2-HMAC-SHA-256 (1,000,000 iters,
  measured) + HKDF-SHA-256 for recovery — all native Web Crypto; no
  custom crypto, no new dependencies (supply-chain surface unchanged).
- **Nonce:** 12 CSPRNG bytes per encryption; no counters or reuse paths.
- **Key hierarchy:** envelope encryption; session DEK is a **non-
  extractable** CryptoKey; password change rewraps without touching
  records; recovery is an additional wrapper of the same DEK.
- **Trusted boundary:** `private-vault.js` is imported only by the library
  page; SW and content scripts have no code path to keys or decrypted
  private data. `getPanelSnapshot` hard-filters ghost records.
- **Write guards:** every ordinary write path (`updateTab`,
  `bulkUpdateTabs`, `setTabTags`, `renameFolder`, `customizeFolder`,
  `saveTab`, `emptyTrash`) rejects or skips protected records —
  verified by tests.
- **KDF bounds, backup validation, validate-then-write restore** — as
  specified in `SECURITY-ARCHITECTURE.md`.

## 4. Honest limitations / unverified behavior

- **Permission prompts:** the *denied* path is verified with a **mocked**
  `chrome.permissions.contains/request` (forced false) in the automated
  profile (which pre-grants `tabs`). The real browser prompt UI (grant
  click-through) is **not** verified headlessly → manual test item in the
  acceptance checklist.
- **WebAuthn / passkeys (Task 043):** in the extension origin
  (`chrome-extension://…`) `PublicKeyCredential` **exists** and
  `isUserVerifyingPlatformAuthenticatorAvailable()` returned `true`, but
  `navigator.credentials.create()` could not complete in the headless
  environment (no authenticator UI) and `credProps` was unavailable, so
  **PRF extension support could not be demonstrated**. → **Task 044 is
  DEFERRED**: no secure passkey-to-key-wrapping path can be claimed
  without a verified `prf` result on a real authenticator. No placeholder
  UI ships.
- **Screenshot spot-checks:** the local image-viewer tool intermittently
  serves stale bytes; key shots were verified visually where possible and
  all claims rest on the harness's machine assertions.
- **Firefox:** not tested — the architecture (MV3 service worker,
  `chrome.*` APIs) targets Chromium; see browser-support notes in
  `README.md`.
- **Not covered:** side-channel resistance, memory forensics, malicious
  extension adversaries, protection against an attacker who can modify
  extension source — explicitly out of scope in the threat model.

## 5. Residual risks (accepted and documented)

1. Local rate limiting does not stop offline password guessing against a
   copied database (documented in UI + docs).
2. Ghost/locked ciphertext and row sizes are visible to profile-level
   inspection (documented).
3. Previous plaintext copies (old backups, old DB pages) are not erased
   (stated at protection time).
4. JavaScript cannot guarantee zeroization of secret memory.
5. Old complete backups keep their old recovery wrapper until deleted by
   the user (stated in RECOVERY.md).
6. Independent security audit: **not performed — pending**.

## 6. Verdict

No critical known security defects remain open. All security invariants
I-1…I-10 have at least one automated test or browser check backing them.
**Release readiness for Private Vault/Ghost Mode is conditional on (a)
owner manual acceptance and (b) an independent security review.**
