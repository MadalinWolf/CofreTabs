/**
 * Private Vault cryptography (Batch 005, Tasks 029/030/040/041).
 *
 * Pure Web Crypto — no dependencies, no invented primitives.
 *
 *   master password ──PBKDF2-HMAC-SHA-256(salt, 1e6)──► KEK ──unwrap──┐
 *   recovery secret ──HKDF-SHA-256(vault salt, info)──► rKEK ─unwrap──┼─► DEK
 *                                                                     │
 *                          AES-256-GCM(DEK, payload, aad=id+purpose) ◄┘
 *
 * Design rules (see docs/SECURITY-ARCHITECTURE.md):
 *  - Nonce: 12 fresh CSPRNG bytes for EVERY encryption (never reused).
 *  - Ciphertext records are versioned and strictly validated.
 *  - AAD binds record identity + purpose + format version.
 *  - Authentication failures always throw (never ignored).
 *  - Untrusted KDF parameters are bounded (I-BOUND) before any derivation.
 *  - Keys are never persisted here; this module is stateless.
 */
import { cleanText } from './sanitize.js';

export const CIPHER_V = 1;
export const ALG = 'A256GCM';
export const KDF_NAME = 'PBKDF2-HMAC-SHA-256';
export const RECOVERY_KDF = 'HKDF-SHA-256';

/** Generated configs use this many iterations (measured ~190ms on the dev
 *  machine, ~250-400ms in a typical browser extension page — above the
 *  OWASP 600k baseline for PBKDF2-HMAC-SHA-256). */
export const KDF_ITERATIONS = 1_000_000;
/** Bounds for ANY kdf config read from storage/backups (I-BOUND): below
 *  500k is refused outright, above 10M is refused to prevent derivation
 *  DoS from a malicious backup. */
export const MIN_KDF_ITERATIONS = 500_000;
export const MAX_KDF_ITERATIONS = 10_000_000;

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 512;

export const VAULT_WRAP_AAD = `ctf:${CIPHER_V}:vault-wrap:pw`;
export const RECOVERY_WRAP_AAD = `ctf:${CIPHER_V}:vault-wrap:rc`;
const RECORD_AAD_PREFIX = `ctf:${CIPHER_V}`;

const INFO_RECOVERY = new TextEncoder().encode('cofretabs-recovery-kek-v1');

export class VaultCryptoError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'VaultCryptoError';
    this.code = code;
  }
}

// --------------------------------------------------------------- encoding

const B64_CHUNK = 0x8000;

export function bytesToB64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += B64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + B64_CHUNK));
  }
  return btoa(binary);
}

export function b64ToBytes(b64) {
  if (typeof b64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) {
    throw new VaultCryptoError('BAD_ENCODING', 'Invalid base64 data.');
  }
  let binary;
  try {
    binary = atob(b64);
  } catch {
    throw new VaultCryptoError('BAD_ENCODING', 'Invalid base64 data.');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const utf8 = new TextEncoder();
const utf8Decode = new TextDecoder();

function randomBytes(n) {
  return crypto.getRandomValues(new Uint8Array(n));
}

// ------------------------------------------------------- recovery key codec

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 19 random bytes + 1 checksum byte → 32 Crockford base32 chars (8×4). */
export function encodeRecoveryKey(secret19) {
  if (!(secret19 instanceof Uint8Array) || secret19.length !== 19) {
    throw new VaultCryptoError('BAD_RECOVERY', 'Recovery secret must be 19 bytes.');
  }
  const withChecksum = new Uint8Array(20);
  withChecksum.set(secret19, 0);
  let sum = 0;
  for (const b of secret19) sum = (sum + b) & 0xff;
  withChecksum[19] = sum;

  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of withChecksum) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += CROCKFORD[(value << (5 - bits)) & 31];
  return (out.match(/.{1,4}/g) || []).join('-');
}

/** Normalizes user input (case/dashes/look-alikes) → validated 19-byte secret.
 *  Throws BAD_RECOVERY on any typo (checksum) or malformed input. */
export function decodeRecoveryKey(input) {
  const normalized = cleanText(String(input ?? ''), 64)
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (normalized.length !== 32 || /[^0-9A-HJKMNP-TV-Z]/.test(normalized)) {
    throw new VaultCryptoError('BAD_RECOVERY', 'That recovery key is not valid.');
  }
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of normalized) {
    value = (value << 5) | CROCKFORD.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  if (bytes.length !== 20) {
    throw new VaultCryptoError('BAD_RECOVERY', 'That recovery key is not valid.');
  }
  let sum = 0;
  for (let i = 0; i < 19; i += 1) sum = (sum + bytes[i]) & 0xff;
  if (sum !== bytes[19]) {
    throw new VaultCryptoError('BAD_RECOVERY', 'That recovery key has a typo.');
  }
  return Uint8Array.from(bytes.slice(0, 19));
}

export function generateRecoveryKey() {
  return encodeRecoveryKey(randomBytes(19));
}

// ----------------------------------------------------------- password/KDF

export function validatePassword(password) {
  const pw = String(password ?? '');
  if (pw.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, code: 'PASSWORD_SHORT' };
  }
  if (pw.length > MAX_PASSWORD_LENGTH) {
    return { ok: false, code: 'PASSWORD_LONG' };
  }
  return { ok: true };
}

/** Coarse strength guidance (0-4). Never a composition gate — only advice. */
export function passwordStrength(password) {
  const pw = String(password ?? '');
  if (!pw) return { score: 0, labelKey: 'pw_strength_empty' };
  let score = 0;
  if (pw.length >= 10) score += 1;
  if (pw.length >= 16) score += 1;
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(pw)).length;
  if (classes >= 2) score += 1;
  if (classes >= 3 || pw.length >= 20) score += 1;
  if (/^(.)\1+$/.test(pw) || /^(?:0123|1234|abcd|qwerty)/i.test(pw)) score = Math.min(score, 1);
  const labelKey = ['pw_strength_empty', 'pw_strength_weak', 'pw_strength_fair', 'pw_strength_good', 'pw_strength_strong'][score];
  return { score, labelKey };
}

/** Increasing delay after consecutive failed unlocks (never destroys data). */
export function attemptDelayMs(attempts) {
  const n = Math.max(0, Math.floor(Number(attempts) || 0));
  if (n <= 2) return 0;
  return Math.min(30_000, 1000 * 2 ** (n - 3));
}

async function deriveKek(password, saltB64, iterations, usages) {
  assertIterations(iterations);
  const salt = b64ToBytes(saltB64);
  if (salt.length < 16 || salt.length > 64) {
    throw new VaultCryptoError('BAD_CONFIG', 'Invalid key-derivation salt.');
  }
  const base = await crypto.subtle.importKey('raw', utf8.encode(String(password)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

function assertIterations(iterations) {
  if (!Number.isInteger(iterations) || iterations < MIN_KDF_ITERATIONS || iterations > MAX_KDF_ITERATIONS) {
    throw new VaultCryptoError('BAD_KDF_PARAMS', 'Unsupported key-derivation parameters.');
  }
}

async function recoveryKek(secret19, saltB64, usages) {
  const salt = b64ToBytes(saltB64);
  if (salt.length < 16 || salt.length > 64) {
    throw new VaultCryptoError('BAD_CONFIG', 'Invalid recovery salt.');
  }
  const base = await crypto.subtle.importKey('raw', secret19, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: INFO_RECOVERY },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

// ----------------------------------------------------- ciphertext records

function recordAad(id, purpose) {
  if (typeof id !== 'string' || !id || typeof purpose !== 'string' || !purpose) {
    throw new VaultCryptoError('BAD_RECORD', 'Encrypted records need an id and purpose.');
  }
  return `${RECORD_AAD_PREFIX}:${purpose}:${id}`;
}

/** Encrypts a payload object → versioned ciphertext record. */
export async function encryptPayload(dek, { id, purpose, payload }) {
  if (!payload || typeof payload !== 'object') {
    throw new VaultCryptoError('BAD_RECORD', 'Nothing to encrypt.');
  }
  const iv = randomBytes(12);
  const aad = utf8.encode(recordAad(id, purpose));
  const plaintext = utf8.encode(JSON.stringify(payload));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, dek, plaintext));
  return { v: CIPHER_V, alg: ALG, iv: bytesToB64(iv), ct: bytesToB64(ct) };
}

/** Strictly validates + decrypts a ciphertext record. Any failure throws
 *  (I-FAIL): tampered data, wrong key, wrong id/purpose, bad version. */
export async function decryptPayload(dek, record, { id, purpose }) {
  const err = new VaultCryptoError('DECRYPT_FAILED', 'Encrypted data could not be verified.');
  if (!record || typeof record !== 'object') throw err;
  if (record.v !== CIPHER_V || record.alg !== ALG) {
    throw new VaultCryptoError('UNSUPPORTED_VERSION', 'This encrypted data uses an unsupported format.');
  }
  let iv;
  let ct;
  try {
    iv = b64ToBytes(record.iv);
    ct = b64ToBytes(record.ct);
  } catch {
    throw err;
  }
  if (iv.length !== 12 || ct.length < 17) throw err;
  const aad = utf8.encode(recordAad(id, purpose));
  let plaintext;
  try {
    plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad }, dek, ct);
  } catch {
    throw err; // authentication tag failure — never ignored
  }
  try {
    const payload = JSON.parse(utf8Decode.decode(plaintext));
    if (!payload || typeof payload !== 'object') throw err;
    return payload;
  } catch (error) {
    if (error instanceof VaultCryptoError) throw error;
    throw err;
  }
}

// -------------------------------------------------------- vault lifecycle

async function wrapDek(dekRaw, kek, aad) {
  const iv = randomBytes(12);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8.encode(aad) }, kek, dekRaw),
  );
  return { alg: ALG, iv: bytesToB64(iv), ct: bytesToB64(ct) };
}

async function unwrapDekToKey(wrapRecord, kek, aad) {
  const err = new VaultCryptoError('BAD_PASSWORD', 'Incorrect password.');
  if (!wrapRecord || wrapRecord.alg !== ALG) {
    throw new VaultCryptoError('BAD_CONFIG', 'Invalid vault key wrapper.');
  }
  let iv;
  let ct;
  try {
    iv = b64ToBytes(wrapRecord.iv);
    ct = b64ToBytes(wrapRecord.ct);
  } catch {
    throw new VaultCryptoError('BAD_CONFIG', 'Invalid vault key wrapper.');
  }
  if (iv.length !== 12 || ct.length < 17) throw new VaultCryptoError('BAD_CONFIG', 'Invalid vault key wrapper.');
  try {
    // Directly into a NON-EXTRACTABLE session key (I-KEY).
    return await crypto.subtle.unwrapKey(
      'raw',
      ct,
      kek,
      { name: 'AES-GCM', iv, additionalData: utf8.encode(aad) },
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } catch {
    throw err;
  }
}

async function unwrapDekRaw(wrapRecord, kek, aad) {
  // Intermediate extractable key used ONLY to rewrap (password change /
  // recovery regeneration) inside the trusted page; dropped immediately.
  const err = new VaultCryptoError('BAD_PASSWORD', 'Incorrect password.');
  if (!wrapRecord || wrapRecord.alg !== ALG) throw new VaultCryptoError('BAD_CONFIG', 'Invalid vault key wrapper.');
  let iv;
  let ct;
  try {
    iv = b64ToBytes(wrapRecord.iv);
    ct = b64ToBytes(wrapRecord.ct);
  } catch {
    throw new VaultCryptoError('BAD_CONFIG', 'Invalid vault key wrapper.');
  }
  if (iv.length !== 12 || ct.length < 17) throw new VaultCryptoError('BAD_CONFIG', 'Invalid vault key wrapper.');
  try {
    const temp = await crypto.subtle.unwrapKey(
      'raw',
      ct,
      kek,
      { name: 'AES-GCM', iv, additionalData: utf8.encode(aad) },
      { name: 'AES-GCM', length: 256 },
      true, // extractable — rewrap only, see above
      ['wrapKey'],
    );
    return new Uint8Array(await crypto.subtle.exportKey('raw', temp));
  } catch {
    throw err;
  }
}

/** Validates an untrusted vault config (storage or backup) before use (I-BOUND). */
export function validateVaultConfig(raw) {
  const fail = (code, msg) => {
    throw new VaultCryptoError(code, msg);
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('BAD_CONFIG', 'Vault configuration is missing.');
  if (raw.v !== CIPHER_V) {
    fail('UNSUPPORTED_VERSION', 'This vault was created by an unsupported CofreTabs version.');
  }
  if (!raw.kdf || raw.kdf.name !== KDF_NAME) fail('BAD_CONFIG', 'Unsupported key-derivation function.');
  assertIterations(raw.kdf.iterations);
  if (typeof raw.kdf.salt !== 'string') fail('BAD_CONFIG', 'Missing key-derivation salt.');
  b64ToBytes(raw.kdf.salt); // throws BAD_ENCODING on garbage
  if (!raw.wrap || raw.wrap.alg !== ALG) fail('BAD_CONFIG', 'Invalid vault key wrapper.');
  const wrapIv = b64ToBytes(raw.wrap.iv);
  const wrapCt = b64ToBytes(raw.wrap.ct);
  if (wrapIv.length !== 12 || wrapCt.length < 17) fail('BAD_CONFIG', 'Invalid vault key wrapper.');
  if (raw.recovery != null) {
    const r = raw.recovery;
    if (typeof r !== 'object' || r.alg !== ALG || r.kdf !== RECOVERY_KDF) fail('BAD_CONFIG', 'Invalid recovery wrapper.');
    if (typeof r.salt !== 'string' || typeof r.iv !== 'string' || typeof r.ct !== 'string') {
      fail('BAD_CONFIG', 'Invalid recovery wrapper.');
    }
    b64ToBytes(r.salt);
    const rIv = b64ToBytes(r.iv);
    const rCt = b64ToBytes(r.ct);
    if (rIv.length !== 12 || rCt.length < 17) fail('BAD_CONFIG', 'Invalid recovery wrapper.');
  }
  return true;
}

/**
 * Enables the Private Vault: creates the DEK, wraps it under a KEK derived
 * from `password`, optionally under a fresh recovery key too.
 * Returns { config, recoveryKey? }. The DEK raw bytes are zeroized
 * (best-effort) and never returned.
 */
export async function createVault({ password, withRecovery = false, iterations = KDF_ITERATIONS } = {}) {
  const check = validatePassword(password);
  if (!check.ok) throw new VaultCryptoError(check.code, 'Password is too short.');
  assertIterations(iterations);

  const dekRaw = randomBytes(32);
  const salt = bytesToB64(randomBytes(16));
  const kek = await deriveKek(password, salt, iterations, ['encrypt']);
  const wrap = await wrapDek(dekRaw, kek, VAULT_WRAP_AAD);

  const config = {
    v: CIPHER_V,
    kdf: { name: KDF_NAME, iterations, salt },
    wrap,
    recovery: null,
    createdAt: Date.now(),
  };

  let recoveryKey;
  if (withRecovery) {
    const secret = randomBytes(19);
    recoveryKey = encodeRecoveryKey(secret);
    const rSalt = bytesToB64(randomBytes(16));
    const rKek = await recoveryKek(secret, rSalt, ['encrypt']);
    config.recovery = { alg: ALG, kdf: RECOVERY_KDF, salt: rSalt, ...(await wrapDek(dekRaw, rKek, RECOVERY_WRAP_AAD)) };
    secret.fill(0);
  }
  dekRaw.fill(0);
  validateVaultConfig(config);
  return { config, recoveryKey };
}

/** Unlocks with the master password → non-extractable DEK CryptoKey. */
export async function unlockVault(config, password) {
  validateVaultConfig(config);
  const check = validatePassword(password);
  if (!check.ok) throw new VaultCryptoError(check.code, 'Password is too short.');
  const kek = await deriveKek(password, config.kdf.salt, config.kdf.iterations, ['unwrapKey']);
  return unwrapDekToKey(config.wrap, kek, VAULT_WRAP_AAD);
}

/** Unlocks with the recovery key (typo-checked before any KDF work). */
export async function unlockWithRecovery(config, recoveryInput) {
  validateVaultConfig(config);
  if (!config.recovery) {
    throw new VaultCryptoError('NO_RECOVERY', 'No recovery key is configured for this vault.');
  }
  let secret;
  try {
    secret = decodeRecoveryKey(recoveryInput);
  } catch (error) {
    throw error.code === 'BAD_RECOVERY'
      ? new VaultCryptoError('BAD_RECOVERY', 'That recovery key is not valid.')
      : error;
  }
  const kek = await recoveryKek(secret, config.recovery.salt, ['unwrapKey']);
  try {
    return await unwrapDekToKey(config.recovery, kek, RECOVERY_WRAP_AAD);
  } finally {
    secret.fill(0);
  }
}

/**
 * Re-wraps the DEK under a new password (Task 041). Requires the CURRENT
 * password; record ciphertext is untouched (same DEK → no re-encryption).
 * Atomic from the caller's perspective: returns a complete new config; the
 * caller replaces the stored config only after this resolves.
 */
export async function changePassword(config, currentPassword, newPassword) {
  validateVaultConfig(config);
  const check = validatePassword(newPassword);
  if (!check.ok) throw new VaultCryptoError(check.code, 'Password is too short.');
  const currentKek = await deriveKek(currentPassword, config.kdf.salt, config.kdf.iterations, ['unwrapKey']);
  const dekRaw = await unwrapDekRaw(config.wrap, currentKek, VAULT_WRAP_AAD);

  const iterations = KDF_ITERATIONS;
  const salt = bytesToB64(randomBytes(16));
  const newKek = await deriveKek(newPassword, salt, iterations, ['encrypt']);
  const wrap = await wrapDek(dekRaw, newKek, VAULT_WRAP_AAD);
  dekRaw.fill(0);

  const next = { ...config, kdf: { name: KDF_NAME, iterations, salt }, wrap };
  validateVaultConfig(next);
  return next;
}

/**
 * Adds/replaces the recovery wrapper (Task 040), or disables it. The DEK is
 * non-extractable in the session, so regenerating requires re-entering the
 * master password (an explicit re-authentication) — never stored. A fresh
 * 256-bit secret is always minted; user-supplied secrets are refused.
 */
export async function setRecovery(config, { enable, password } = {}) {
  validateVaultConfig(config);
  if (!enable) {
    const next = { ...config, recovery: null };
    validateVaultConfig(next);
    return { config: next, recoveryKey: null };
  }
  const check = validatePassword(password);
  if (!check.ok) throw new VaultCryptoError(check.code, 'Password is too short.');
  const kek = await deriveKek(password, config.kdf.salt, config.kdf.iterations, ['unwrapKey']);
  const dekRaw = await unwrapDekRaw(config.wrap, kek, VAULT_WRAP_AAD);
  const secret = randomBytes(19);
  const recoveryKey = encodeRecoveryKey(secret);
  const rSalt = bytesToB64(randomBytes(16));
  const rKek = await recoveryKek(secret, rSalt, ['encrypt']);
  const wrapRec = await wrapDek(dekRaw, rKek, RECOVERY_WRAP_AAD);
  secret.fill(0);
  dekRaw.fill(0);

  const next = { ...config, recovery: { alg: ALG, kdf: RECOVERY_KDF, salt: rSalt, ...wrapRec } };
  validateVaultConfig(next);
  return { config: next, recoveryKey };
}
