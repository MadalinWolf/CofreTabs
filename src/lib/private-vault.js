/**
 * Private Vault session (Tasks 029/035/036/037) — the trusted key-holding
 * context. THIS MODULE IS LOADED ONLY IN THE LIBRARY PAGE (trusted extension
 * page). The service worker and content scripts never import it, so
 * decrypted keys can never reach them (see docs/SECURITY-ARCHITECTURE.md §7).
 *
 * Session model (fails closed):
 *  - The DEK lives only as an in-memory CryptoKey here. Closing/reloading the
 *    page, restarting the browser, or lock()/emergencyLock() destroys it.
 *  - Every lock increments a GENERATION token; async private operations
 *    capture the generation at start and are discarded if it changed before
 *    applying results (I-LOCK / I-FAIL).
 *  - Auto-lock expiry is re-checked from timestamps before every sensitive
 *    operation, not merely by a timer (I-AUTH).
 *  - Persisted state (config, rate-limit counters, prefs) holds NO secrets.
 */
import {
  VaultCryptoError,
  attemptDelayMs,
  changePassword,
  createVault,
  encryptPayload,
  decryptPayload,
  setRecovery,
  unlockVault,
  unlockWithRecovery,
  validateVaultConfig,
} from './vault-crypto.js';
import { getVault } from '../storage/vault.js';

// Test injection point: production always uses the shared extension vault.
let vaultOverride = null;
function store() {
  return vaultOverride ?? getVault();
}

/** Test-only hook: point the session layer at an isolated vault instance. */
export function __setVaultForTests(vault) {
  vaultOverride = vault;
}

const CONFIG_KEY = 'privateVault';
const LOCK_KEY = 'vaultLock';

export const AUTO_LOCK_OPTIONS = Object.freeze([0, 1, 5, 15, 30, 60]); // 0 = only when the page closes
export const DEFAULT_AUTO_LOCK_MINUTES = 15;

const session = {
  dek: null,
  gen: 0,
  unlockedAt: 0,
  lastActivity: 0,
};

const DEFAULT_PREFS = Object.freeze({
  autoLockMinutes: DEFAULT_AUTO_LOCK_MINUTES,
  ghostConceal: false, // hide /ghost from ordinary palette suggestions
  logoHold: true, // logo-hold gesture as a discovery mechanism
});

function nowMs() {
  return Date.now();
}

// ------------------------------------------------------- persisted config

async function readConfig() {
  try {
    const raw = await store().getMeta(CONFIG_KEY);
    if (!raw) return null;
    const config = JSON.parse(raw);
    validateVaultConfig(config);
    return config;
  } catch {
    return null;
  }
}

async function writeConfig(config) {
  validateVaultConfig(config);
  await store().setMeta(CONFIG_KEY, JSON.stringify(config));
  return config;
}

export async function isVaultEnabled() {
  return (await readConfig()) !== null;
}

export async function getVaultPrefs() {
  const config = await readConfig();
  const stored = config && config.prefs && typeof config.prefs === 'object' ? config.prefs : {};
  const prefs = { ...DEFAULT_PREFS, ...stored };
  if (!AUTO_LOCK_OPTIONS.includes(prefs.autoLockMinutes)) {
    prefs.autoLockMinutes = DEFAULT_AUTO_LOCK_MINUTES;
  }
  prefs.ghostConceal = prefs.ghostConceal === true;
  prefs.logoHold = prefs.logoHold !== false;
  return prefs;
}

/** Merges preference patches into the vault config (crypto fields untouched). */
export async function setVaultPrefs(patch = {}) {
  const config = await readConfig();
  if (!config) throw new VaultCryptoError('NO_VAULT', 'The Private Vault is not set up yet.');
  const prefs = await getVaultPrefs();
  const next = { ...prefs };
  if (AUTO_LOCK_OPTIONS.includes(patch.autoLockMinutes)) next.autoLockMinutes = patch.autoLockMinutes;
  if (typeof patch.ghostConceal === 'boolean') next.ghostConceal = patch.ghostConceal;
  if (typeof patch.logoHold === 'boolean') next.logoHold = patch.logoHold;
  await writeConfig({ ...config, prefs: next });
  return next;
}

// ------------------------------------------------------- rate limiting

async function readLockState() {
  try {
    const raw = await store().getMeta(LOCK_KEY);
    if (!raw) return { failedAttempts: 0, lockedUntil: 0 };
    const parsed = JSON.parse(raw);
    return {
      failedAttempts: Number(parsed.failedAttempts) || 0,
      lockedUntil: Number(parsed.lockedUntil) || 0,
    };
  } catch {
    return { failedAttempts: 0, lockedUntil: 0 };
  }
}

async function writeLockState(state) {
  // Numbers only — never a secret (I-KEY).
  await store().setMeta(LOCK_KEY, JSON.stringify(state));
}

/**
 * Local rate limiting (documented as best-effort only: it does NOT stop
 * offline guessing against a copied database). Never destroys data.
 */
async function registerFailedAttempt() {
  const state = await readLockState();
  const failedAttempts = state.failedAttempts + 1;
  const lockedUntil = nowMs() + attemptDelayMs(failedAttempts);
  await writeLockState({ failedAttempts, lockedUntil });
  return { failedAttempts, retryAfterMs: Math.max(0, lockedUntil - nowMs()) };
}

async function assertNotRateLimited() {
  const state = await readLockState();
  const wait = state.lockedUntil - nowMs();
  if (wait > 0) {
    throw new VaultCryptoError('RATE_LIMITED', 'Too many attempts. Wait a moment and try again.');
  }
  return state;
}

async function clearFailedAttempts() {
  await writeLockState({ failedAttempts: 0, lockedUntil: 0 });
}

// ------------------------------------------------------- session lifecycle

export function isUnlocked() {
  return session.dek !== null;
}

export function currentGen() {
  return session.gen;
}

/** Locks the vault: drops key references and bumps the generation so any
 *  in-flight async private operation is discarded when it resumes. */
export function lockVault(reason = 'manual') {
  const wasUnlocked = session.dek !== null;
  session.dek = null;
  session.gen += 1;
  session.unlockedAt = 0;
  session.lastActivity = 0;
  return { locked: wasUnlocked, reason, gen: session.gen };
}

/** Records trusted-interface activity for the inactivity auto-lock. */
export function touchActivity() {
  if (session.dek) session.lastActivity = nowMs();
}

function autoLockMs(prefs) {
  return prefs.autoLockMinutes > 0 ? prefs.autoLockMinutes * 60_000 : Infinity;
}

/** Timestamp-based expiry check (I-AUTH). Locks when overdue. */
export async function checkAutoLock() {
  if (!session.dek) return { unlocked: false, expired: false };
  const prefs = await getVaultPrefs();
  const idle = nowMs() - session.lastActivity;
  if (idle >= autoLockMs(prefs)) {
    lockVault('auto-timeout');
    return { unlocked: false, expired: true };
  }
  return { unlocked: true, expired: false };
}

/**
 * Gate every sensitive operation (I-AUTH): verifies the session exists AND
 * the auto-lock has not expired by timestamp. Returns the generation to
 * carry through the operation.
 */
export async function assertSession() {
  if (!session.dek) {
    throw new VaultCryptoError('VAULT_LOCKED', 'The Private Vault is locked.');
  }
  const prefs = await getVaultPrefs();
  if (nowMs() - session.lastActivity >= autoLockMs(prefs)) {
    lockVault('auto-timeout');
    throw new VaultCryptoError('VAULT_LOCKED', 'The Private Vault locked due to inactivity.');
  }
  touchActivity();
  return session.gen;
}

/** Throws if the generation moved on (lock happened mid-operation). */
export function assertGen(gen) {
  if (gen !== session.gen || session.dek === null) {
    throw new VaultCryptoError('SESSION_STALE', 'The vault locked while that action was running.');
  }
}

// ------------------------------------------------------- setup / unlock

/** Task 029: voluntary setup. Returns { recoveryKey? } (shown once). */
export async function setupPrivateVault({ password, withRecovery = false } = {}) {
  if (await isVaultEnabled()) {
    throw new VaultCryptoError('VAULT_EXISTS', 'The Private Vault is already set up.');
  }
  const { config, recoveryKey } = await createVault({ password, withRecovery });
  await writeConfig({ ...config, prefs: { ...DEFAULT_PREFS } });
  await clearFailedAttempts();
  session.dek = await unlockVault(config, password);
  session.gen += 1;
  session.unlockedAt = nowMs();
  session.lastActivity = nowMs();
  return { recoveryKey: recoveryKey ?? null, gen: session.gen };
}

/** Task 029: password unlock with local rate limiting. */
export async function unlockWithPassword(password) {
  const config = await readConfig();
  if (!config) throw new VaultCryptoError('NO_VAULT', 'The Private Vault is not set up yet.');
  await assertNotRateLimited();
  try {
    const dek = await unlockVault(config, password);
    session.dek = dek;
    session.gen += 1;
    session.unlockedAt = nowMs();
    session.lastActivity = nowMs();
    await clearFailedAttempts();
    return { gen: session.gen };
  } catch (error) {
    if (error.code === 'BAD_PASSWORD') {
      const { retryAfterMs } = await registerFailedAttempt();
      const wrapped = new VaultCryptoError('BAD_PASSWORD', 'Incorrect password.');
      wrapped.retryAfterMs = retryAfterMs;
      throw wrapped;
    }
    throw error;
  }
}

/** Task 029/040: recovery-key unlock (typo-checked inside the codec). */
export async function unlockWithRecoveryKey(recoveryKey) {
  const config = await readConfig();
  if (!config) throw new VaultCryptoError('NO_VAULT', 'The Private Vault is not set up yet.');
  await assertNotRateLimited();
  try {
    const dek = await unlockWithRecovery(config, recoveryKey);
    session.dek = dek;
    session.gen += 1;
    session.unlockedAt = nowMs();
    session.lastActivity = nowMs();
    await clearFailedAttempts();
    return { gen: session.gen };
  } catch (error) {
    if (error.code === 'BAD_RECOVERY') {
      const { retryAfterMs } = await registerFailedAttempt();
      const wrapped = new VaultCryptoError('BAD_RECOVERY', 'That recovery key is not valid.');
      wrapped.retryAfterMs = retryAfterMs;
      throw wrapped;
    }
    throw error;
  }
}

// ------------------------------------------------------- crypto with session

/** Encrypts a private payload under the session DEK (I-AUTH + I-LOCK). */
export async function encryptPrivate(id, purpose, payload) {
  const gen = await assertSession();
  const record = await encryptPayload(session.dek, { id, purpose, payload });
  assertGen(gen);
  return record;
}

/** Decrypts a private payload; discards the result if a lock happened. */
export async function decryptPrivate(id, purpose, record) {
  const gen = await assertSession();
  const payload = await decryptPayload(session.dek, record, { id, purpose });
  assertGen(gen);
  return payload;
}

// ------------------------------------------------------- password / recovery

/** Task 041: rewrap the DEK under a new password (config replaced atomically
 *  by the caller's single meta write after success). */
export async function changeMasterPassword(currentPassword, newPassword) {
  const gen = await assertSession();
  const config = await readConfig();
  if (!config) throw new VaultCryptoError('NO_VAULT', 'The Private Vault is not set up yet.');
  const next = await changePassword(config, currentPassword, newPassword);
  assertGen(gen);
  await writeConfig(next);
  return true;
}

/** Task 040: generate a NEW recovery key (re-auth: current password). */
export async function regenerateRecoveryKey(password) {
  const gen = await assertSession();
  const config = await readConfig();
  if (!config) throw new VaultCryptoError('NO_VAULT', 'The Private Vault is not set up yet.');
  const { config: next, recoveryKey } = await setRecovery(config, { enable: true, password });
  assertGen(gen);
  await writeConfig(next);
  return recoveryKey;
}

/** Task 040: revoke the recovery wrapper (session authentication is enough). */
export async function disableRecoveryKey() {
  const gen = await assertSession();
  const config = await readConfig();
  if (!config) throw new VaultCryptoError('NO_VAULT', 'The Private Vault is not set up yet.');
  const { config: next } = await setRecovery(config, { enable: false });
  assertGen(gen);
  await writeConfig(next);
  return true;
}

/** Read-only snapshot for the UI — never includes key material. */
export async function getVaultStatus() {
  const config = await readConfig();
  const prefs = await getVaultPrefs();
  const lock = await readLockState();
  return {
    enabled: config !== null,
    unlocked: session.dek !== null,
    gen: session.gen,
    unlockedAt: session.unlockedAt || null,
    autoLockMinutes: prefs.autoLockMinutes,
    prefs,
    hasRecovery: Boolean(config && config.recovery),
    createdAt: config && typeof config.createdAt === 'number' ? config.createdAt : null,
    failedAttempts: lock.failedAttempts,
    lockedUntil: lock.lockedUntil,
    retryAfterMs: Math.max(0, lock.lockedUntil - nowMs()),
  };
}

export { VaultCryptoError };
