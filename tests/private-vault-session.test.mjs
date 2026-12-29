import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';

import { Vault } from '../src/storage/vault.js';
import {
  __setVaultForTests,
  assertSession,
  changeMasterPassword,
  checkAutoLock,
  currentGen,
  decryptPrivate,
  disableRecoveryKey,
  encryptPrivate,
  getVaultPrefs,
  getVaultStatus,
  isUnlocked,
  isVaultEnabled,
  lockVault,
  regenerateRecoveryKey,
  setVaultPrefs,
  setupPrivateVault,
  touchActivity,
  unlockWithPassword,
  unlockWithRecoveryKey,
} from '../src/lib/private-vault.js';

const PW = 'correct horse battery staple';
const PW2 = 'a different strong passphrase';
let counter = 0;

async function fresh() {
  counter += 1;
  const vault = new Vault({
    indexedDB: new IDBFactory(),
    dbName: `cofretabs-session-${counter}-${Date.now()}`,
  });
  await vault.init();
  __setVaultForTests(vault);
  lockVault('test-reset'); // every test starts locked
  return vault;
}

test('voluntary setup, unlock, lock — fail-closed session lifecycle', async () => {
  const vault = await fresh();
  assert.equal(await isVaultEnabled(), false);
  assert.equal(isUnlocked(), false);
  await assert.rejects(() => assertSession(), (e) => e.code === 'VAULT_LOCKED');

  const { recoveryKey } = await setupPrivateVault({ password: PW, withRecovery: true });
  assert.ok(recoveryKey && recoveryKey.includes('-'));
  assert.equal(await isVaultEnabled(), true);
  assert.equal(isUnlocked(), true);
  assert.ok((await assertSession()) > 0);

  const status = await getVaultStatus();
  assert.equal(status.enabled, true);
  assert.equal(status.unlocked, true);
  assert.equal(status.hasRecovery, true);
  // No key material in the status snapshot (I-KEY).
  const serialized = JSON.stringify(status);
  assert.ok(!serialized.includes(PW));
  assert.ok(!/dek|wrap|salt|iv|ct"/.test(serialized.replace(/"createdAt"|"unlockedAt"|"gen"/g, '')));

  await assert.rejects(() => setupPrivateVault({ password: PW2 }), (e) => e.code === 'VAULT_EXISTS');

  const genBefore = currentGen();
  const result = lockVault('manual');
  assert.equal(result.locked, true);
  assert.ok(currentGen() > genBefore, 'generation moves so stale async work is discarded');
  assert.equal(isUnlocked(), false);
  await assert.rejects(() => assertSession(), (e) => e.code === 'VAULT_LOCKED');
  await assert.rejects(
    () => encryptPrivate('id1', 'tab', { title: 'x' }),
    (e) => e.code === 'VAULT_LOCKED',
    'private ops refuse while locked',
  );
  await vault.close();
});

test('wrong passwords fail cleanly with local rate limiting; success resets', async () => {
  const vault = await fresh();
  await setupPrivateVault({ password: PW });
  lockVault('t');

  await assert.rejects(() => unlockWithPassword('wrong password here'), (e) => e.code === 'BAD_PASSWORD');
  await assert.rejects(() => unlockWithPassword('wrong password here'), (e) => e.code === 'BAD_PASSWORD');
  await assert.rejects(
    () => unlockWithPassword('wrong password here'),
    (e) => e.code === 'BAD_PASSWORD' && e.retryAfterMs > 0,
    'third failure starts the increasing delay',
  );
  let status = await getVaultStatus();
  assert.ok(status.retryAfterMs > 0, 'delay is visible to the UI');
  await assert.rejects(
    () => unlockWithPassword(PW),
    (e) => e.code === 'RATE_LIMITED',
    'attempts are throttled — but data is never destroyed',
  );

  // Wait out the delay (1s) and unlock with the right password.
  await new Promise((r) => setTimeout(r, 1100));
  await unlockWithPassword(PW);
  assert.equal(isUnlocked(), true);
  status = await getVaultStatus();
  assert.equal(status.failedAttempts, 0, 'success clears the counter');
  await vault.close();
});

test('auto-lock uses timestamps and fails closed (I-AUTH)', async () => {
  const vault = await fresh();
  await setupPrivateVault({ password: PW });
  await setVaultPrefs({ autoLockMinutes: 1 });
  touchActivity();

  const realNow = Date.now;
  try {
    // Simulate 61 minutes of inactivity without waiting.
    Date.now = () => realNow() + 61 * 60_000;
    const check = await checkAutoLock();
    assert.equal(check.expired, true);
    assert.equal(isUnlocked(), false, 'session destroyed on expiry');
    await assert.rejects(() => assertSession(), (e) => e.code === 'VAULT_LOCKED');
  } finally {
    Date.now = realNow;
  }

  // Re-authenticate and verify a fresh activity window keeps it open.
  await unlockWithPassword(PW);
  touchActivity();
  const check = await checkAutoLock();
  assert.equal(check.unlocked, true);
  await vault.close();
});

test('encrypt/decrypt round-trip through the session with generation guards', async () => {
  const vault = await fresh();
  await setupPrivateVault({ password: PW });
  const record = await encryptPrivate('tab_1', 'tab', { title: 'Private canary', url: 'https://p.example/' });
  assert.equal(record.v, 1);
  const back = await decryptPrivate('tab_1', 'tab', record);
  assert.equal(back.title, 'Private canary');

  // Wrong id/purpose fails (AAD binding) even while unlocked.
  await assert.rejects(() => decryptPrivate('tab_2', 'tab', record), (e) => e.code === 'DECRYPT_FAILED');

  // Lock mid-flow: the gate rejects before touching ciphertext.
  lockVault('emergency');
  await assert.rejects(() => decryptPrivate('tab_1', 'tab', record), (e) => e.code === 'VAULT_LOCKED');
  await vault.close();
});

test('password change rewraps; old password stops working, records still decrypt', async () => {
  const vault = await fresh();
  await setupPrivateVault({ password: PW });
  const record = await encryptPrivate('t', 'tab', { keep: 1 });

  await assert.rejects(() => changeMasterPassword('not it', PW2), (e) => e.code === 'BAD_PASSWORD');
  await changeMasterPassword(PW, PW2);
  lockVault('t');
  await assert.rejects(() => unlockWithPassword(PW), (e) => e.code === 'BAD_PASSWORD');
  await unlockWithPassword(PW2);
  assert.deepEqual(await decryptPrivate('t', 'tab', record), { keep: 1 });
  await vault.close();
});

test('recovery key: regenerate revokes the old one; disable refuses cleanly', async () => {
  const vault = await fresh();
  const { recoveryKey } = await setupPrivateVault({ password: PW, withRecovery: true });
  lockVault('t');
  await unlockWithRecoveryKey(recoveryKey);
  assert.equal(isUnlocked(), true);

  const fresh1 = await regenerateRecoveryKey(PW);
  assert.notEqual(fresh1, recoveryKey);
  lockVault('t');
  await assert.rejects(
    () => unlockWithRecoveryKey(recoveryKey),
    (e) => e.code === 'BAD_PASSWORD' || e.code === 'BAD_RECOVERY',
    'old recovery key no longer unwraps',
  );
  await unlockWithRecoveryKey(fresh1);

  await disableRecoveryKey();
  const status = await getVaultStatus();
  assert.equal(status.hasRecovery, false);
  lockVault('t');
  await assert.rejects(() => unlockWithRecoveryKey(fresh1), (e) => e.code === 'NO_RECOVERY');
  await unlockWithPassword(PW); // password path unaffected by recovery changes
  await vault.close();
});

test('preferences persist and invalid values fall back to safe defaults', async () => {
  const vault = await fresh();
  await setupPrivateVault({ password: PW });
  const prefs = await getVaultPrefs();
  assert.equal(prefs.autoLockMinutes, 15, 'secure default');
  assert.equal(prefs.ghostConceal, false);

  await setVaultPrefs({ autoLockMinutes: 30, ghostConceal: true });
  const next = await getVaultPrefs();
  assert.equal(next.autoLockMinutes, 30);
  assert.equal(next.ghostConceal, true);

  await setVaultPrefs({ autoLockMinutes: 999 }); // invalid option ignored
  assert.equal((await getVaultPrefs()).autoLockMinutes, 30);
  await vault.close();
});

test('persisted vault config contains no plaintext secrets (I-KEY)', async () => {
  const vault = await fresh();
  const { recoveryKey } = await setupPrivateVault({ password: PW, withRecovery: true });
  const raw = await vault.getMeta('privateVault');
  assert.ok(raw);
  assert.ok(!raw.includes(PW), 'no password in storage');
  assert.ok(!raw.includes(recoveryKey.replace(/-/g, '')), 'no recovery secret in storage');
  const lockRaw = await vault.getMeta('vaultLock');
  assert.ok(!lockRaw || !lockRaw.includes(PW));
  const parsed = JSON.parse(raw);
  assert.equal(parsed.kdf.name, 'PBKDF2-HMAC-SHA-256');
  assert.equal(parsed.wrap.alg, 'A256GCM');
  await vault.close();
});
