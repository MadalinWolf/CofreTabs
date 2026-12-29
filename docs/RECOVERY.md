# CofreTabs — Recovery Key

**Developer:** MadalinWolf · **Status:** implemented, owner testing pending.

## What it is

An optional, local recovery mechanism for the Private Vault: a **256-bit
cryptographically random secret** (`crypto.getRandomValues`) encoded as 8
groups of 4 Crockford-base32 characters with a checksum
(`XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`). Look-alike characters
normalize (O→0, I/L→1) and the checksum catches typos **before** any key
derivation runs.

## How it protects the vault key

The recovery key does **not** encrypt records directly. It protects an
*additional* AES-256-GCM wrapper of the same vault data key (DEK), derived
through HKDF-SHA-256 with a vault-specific random salt and a fixed context
string. Records are always encrypted under the DEK, so:

- the recovery path adds no weaker encryption anywhere;
- regenerating it changes only the wrapper, never the records;
- the primary password path is completely unaffected.

## Lifecycle

| Action | Auth required | Effect |
|---|---|---|
| Generate during setup | setup flow | key shown **once**; copy or save-to-file explicitly |
| Generate / regenerate later | master password re-entry (the session DEK is non-extractable) | new key; **old key stops working here** |
| Remove | confirmation (session unlocked) | recovery path refused cleanly; password still works |
| Unlock with recovery key | the key itself | normal unlock; failure counts toward local rate limiting |

The plaintext recovery secret is **never** stored in extension storage,
**never** transmitted, and **never** included in ordinary backups (complete
backups contain only the *wrapped* DEK under the recovery key).

## Lost credentials

- Forgot the **password** → recovery key unlocks the vault, then change
  the password (Security dashboard → CHANGE MASTER PASSWORD).
- Forgot the **recovery key** → the password still works; generate a new
  key.
- Lost **both** → encrypted data is **unrecoverable**. There are no
  backdoors, universal recovery passwords or remote reset mechanisms —
  by design.

## Revocation limitation (stated honestly)

Regenerating or removing the recovery key affects **this vault only**.
Copies of older complete backups still contain the *old* key wrapper, and
that old key still decrypts those copies. Revocation cannot reach backward
into files you have already downloaded — store and destroy backups with
the same care as the key itself.

## Recommended practice

1. Generate the key during setup.
2. Copy it (or use SAVE TO FILE) and store it in a password manager or a
   printed copy in a safe place.
3. Confirm "I HAVE STORED IT SAFELY".
4. Regenerate it if it may have been exposed — and delete old backup
   files that contain the previous wrapper if you no longer need them.
