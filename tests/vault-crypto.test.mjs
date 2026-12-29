import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ALG,
  CIPHER_V,
  KDF_ITERATIONS,
  MAX_KDF_ITERATIONS,
  MIN_KDF_ITERATIONS,
  VaultCryptoError,
  attemptDelayMs,
  b64ToBytes,
  bytesToB64,
  changePassword,
  createVault,
  decodeRecoveryKey,
  decryptPayload,
  encodeRecoveryKey,
  encryptPayload,
  generateRecoveryKey,
  passwordStrength,
  setRecovery,
  unlockVault,
  unlockWithRecovery,
  validatePassword,
  validateVaultConfig,
} from '../src/lib/vault-crypto.js';

const PW = 'correct horse battery staple';
const PW2 = 'another strong passphrase here';

async function makeVault(withRecovery = false) {
  // Lower iterations keep the suite fast; bounds tests use the real range.
  const { config, recoveryKey } = await createVault({ password: PW, withRecovery, iterations: MIN_KDF_ITERATIONS });
  const dek = await unlockVault(config, PW);
  return { config, recoveryKey, dek };
}

// ------------------------------------------------------------ encoding

test('base64 helpers round-trip and reject garbage', () => {
  const bytes = crypto.getRandomValues(new Uint8Array(64));
  assert.deepEqual(b64ToBytes(bytesToB64(bytes)), bytes);
  assert.throws(() => b64ToBytes('!!!not base64!!!'), (e) => e.code === 'BAD_ENCODING');
  assert.throws(() => b64ToBytes(42), (e) => e.code === 'BAD_ENCODING');
});

// ------------------------------------------------------- recovery codec

test('recovery keys round-trip with typo detection', () => {
  const key = generateRecoveryKey();
  assert.match(key, /^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/, '8 groups of 4');
  const secret = decodeRecoveryKey(key);
  assert.equal(secret.length, 19);
  assert.equal(decodeRecoveryKey(key.toLowerCase()).length, 19, 'case-insensitive input');
  // Look-alikes normalize (Crockford): O→0, I/L→1.
  assert.ok(decodeRecoveryKey(key.replace(/0/g, 'O').replace(/1/g, 'I')));
  // Single-character corruption → checksum failure.
  const chars = key.split('');
  const idx = chars.findIndex((c) => c !== '-');
  chars[idx] = chars[idx] === 'A' ? 'B' : 'A';
  assert.throws(() => decodeRecoveryKey(chars.join('')), (e) => e.code === 'BAD_RECOVERY');
  assert.throws(() => decodeRecoveryKey('too-short'), (e) => e.code === 'BAD_RECOVERY');
  assert.throws(() => decodeRecoveryKey('UUUU-UUUU-UUUU-UUUU-UUUU-UUUU-UUUU-UUUU'), (e) => e.code === 'BAD_RECOVERY');
});

test('encodeRecoveryKey validates its input', () => {
  assert.throws(() => encodeRecoveryKey(new Uint8Array(18)), (e) => e.code === 'BAD_RECOVERY');
});

// ------------------------------------------------------ password rules

test('password validation is length-based, not composition-based', () => {
  assert.equal(validatePassword('short').ok, false);
  assert.equal(validatePassword('a'.repeat(10)).ok, true, 'no composition rules');
  assert.equal(validatePassword('passphrase with spaces and ñ'.length >= 10 ? 'passphrase con ñ y espacios' : '').ok, true);
  assert.equal(validatePassword('x'.repeat(513)).ok, false);
  const weak = passwordStrength('aaaaaaaaaa');
  const strong = passwordStrength('Tr0ub4dor&correct-horse-battery');
  assert.ok(strong.score > weak.score);
  assert.match(strong.labelKey, /^pw_strength_/);
});

test('failed-attempt delays increase but cap; never destructive', () => {
  assert.equal(attemptDelayMs(0), 0);
  assert.equal(attemptDelayMs(2), 0);
  assert.ok(attemptDelayMs(5) > attemptDelayMs(3));
  assert.equal(attemptDelayMs(999), 30_000);
});

// ----------------------------------------------------- vault lifecycle

test('setup → unlock → wrong password fails closed', async () => {
  const { config, dek } = await makeVault();
  assert.equal(config.v, CIPHER_V);
  assert.equal(config.kdf.name, 'PBKDF2-HMAC-SHA-256');
  assert.ok(config.kdf.iterations >= MIN_KDF_ITERATIONS && config.kdf.iterations <= MAX_KDF_ITERATIONS);
  assert.ok(dek instanceof CryptoKey);
  assert.equal(dek.extractable, false, 'session DEK is non-extractable (I-KEY)');
  assert.deepEqual([...dek.usages].sort(), ['decrypt', 'encrypt']);
  await assert.rejects(() => unlockVault(config, 'wrong password entirely'), (e) => e.code === 'BAD_PASSWORD');
});

test('record encryption: round-trip, nonce uniqueness, AAD binding', async () => {
  const { dek } = await makeVault();
  const payload = { title: 'CANARY-TITLE', url: 'https://canary.example/secret-path' };
  const rec1 = await encryptPayload(dek, { id: 'tab-1', purpose: 'tab', payload });
  const rec2 = await encryptPayload(dek, { id: 'tab-1', purpose: 'tab', payload });
  assert.equal(rec1.v, CIPHER_V);
  assert.equal(rec1.alg, ALG);
  assert.notEqual(rec1.iv, rec2.iv, 'fresh 12-byte nonce every encryption');
  assert.notEqual(rec1.ct, rec2.ct);

  const back = await decryptPayload(dek, rec1, { id: 'tab-1', purpose: 'tab' });
  assert.deepEqual(back, payload);

  // AAD binding: wrong id, wrong purpose → hard failure.
  await assert.rejects(() => decryptPayload(dek, rec1, { id: 'tab-2', purpose: 'tab' }), (e) => e.code === 'DECRYPT_FAILED');
  await assert.rejects(() => decryptPayload(dek, rec1, { id: 'tab-1', purpose: 'folder' }), (e) => e.code === 'DECRYPT_FAILED');
});

test('tampered ciphertext / iv / structure never decrypts silently', async () => {
  const { dek } = await makeVault();
  const rec = await encryptPayload(dek, { id: 't', purpose: 'tab', payload: { title: 'x' } });

  const flipped = { ...rec, ct: bytesToB64(b64ToBytes(rec.ct).map((b, i) => (i === 0 ? b ^ 0xff : b))) };
  await assert.rejects(() => decryptPayload(dek, flipped, { id: 't', purpose: 'tab' }), (e) => e.code === 'DECRYPT_FAILED');

  const badIv = { ...rec, iv: bytesToB64(crypto.getRandomValues(new Uint8Array(12))) };
  await assert.rejects(() => decryptPayload(dek, badIv, { id: 't', purpose: 'tab' }), (e) => e.code === 'DECRYPT_FAILED');

  await assert.rejects(() => decryptPayload(dek, { ...rec, v: 99 }, { id: 't', purpose: 'tab' }), (e) => e.code === 'UNSUPPORTED_VERSION');
  await assert.rejects(() => decryptPayload(dek, { ...rec, alg: 'ROT13' }, { id: 't', purpose: 'tab' }), (e) => e.code === 'UNSUPPORTED_VERSION');
  await assert.rejects(() => decryptPayload(dek, { ...rec, iv: '%%%' }, { id: 't', purpose: 'tab' }), (e) => e.code === 'DECRYPT_FAILED');
  await assert.rejects(() => decryptPayload(dek, null, { id: 't', purpose: 'tab' }), (e) => e.code === 'DECRYPT_FAILED');
  await assert.rejects(() => decryptPayload(dek, rec, { id: '', purpose: 'tab' }), (e) => e.code === 'BAD_RECORD');
});

test('a different key cannot decrypt (wrong DEK)', async () => {
  const { dek } = await makeVault();
  const other = await unlockVault((await createVault({ password: PW2, iterations: MIN_KDF_ITERATIONS })).config, PW2);
  const rec = await encryptPayload(dek, { id: 't', purpose: 'tab', payload: { a: 1 } });
  await assert.rejects(() => decryptPayload(other, rec, { id: 't', purpose: 'tab' }), (e) => e.code === 'DECRYPT_FAILED');
});

test('vault config validation bounds untrusted KDF parameters (I-BOUND)', async () => {
  const { config } = await makeVault();
  assert.equal(validateVaultConfig(config), true);
  assert.throws(() => validateVaultConfig(null), (e) => e.code === 'BAD_CONFIG');
  assert.throws(() => validateVaultConfig({ ...config, v: 2 }), (e) => e.code === 'UNSUPPORTED_VERSION');
  assert.throws(
    () => validateVaultConfig({ ...config, kdf: { ...config.kdf, iterations: 1_000_000_000 } }),
    (e) => e.code === 'BAD_KDF_PARAMS',
    'derivation DoS from a malicious backup is refused',
  );
  assert.throws(
    () => validateVaultConfig({ ...config, kdf: { ...config.kdf, iterations: 10 } }),
    (e) => e.code === 'BAD_KDF_PARAMS',
  );
  assert.throws(() => validateVaultConfig({ ...config, kdf: { ...config.kdf, name: 'MD5' } }), (e) => e.code === 'BAD_CONFIG');
  assert.throws(() => validateVaultConfig({ ...config, wrap: { ...config.wrap, iv: 'AAAA' } }), (e) => e.code === 'BAD_CONFIG');
});

test('password change rewraps the DEK; old password stops working', async () => {
  const { config, dek } = await makeVault();
  const rec = await encryptPayload(dek, { id: 't', purpose: 'tab', payload: { keep: 'me' } });

  const next = await changePassword(config, PW, PW2);
  assert.notEqual(next.kdf.salt, config.kdf.salt, 'fresh salt');
  assert.notEqual(next.wrap.ct, config.wrap.ct, 'fresh wrapper');
  assert.equal(next.createdAt, config.createdAt, 'metadata preserved');

  // New password unlocks to the SAME key material → old records decrypt.
  const dek2 = await unlockVault(next, PW2);
  assert.deepEqual(await decryptPayload(dek2, rec, { id: 't', purpose: 'tab' }), { keep: 'me' });
  await assert.rejects(() => unlockVault(next, PW), (e) => e.code === 'BAD_PASSWORD');
  await assert.rejects(() => changePassword(next, 'not the password', PW), (e) => e.code === 'BAD_PASSWORD');
  // Old config untouched (caller replaces only after success).
  assert.deepEqual(await decryptPayload(await unlockVault(config, PW), rec, { id: 't', purpose: 'tab' }), { keep: 'me' });
});

test('recovery key unlocks the same vault; disable and regenerate work', async () => {
  const { config, recoveryKey, dek } = await makeVault(true);
  const rec = await encryptPayload(dek, { id: 't', purpose: 'tab', payload: { secret: 42 } });

  const recDek = await unlockWithRecovery(config, recoveryKey);
  assert.deepEqual(await decryptPayload(recDek, rec, { id: 't', purpose: 'tab' }), { secret: 42 });
  const back = await unlockWithRecovery(config, recoveryKey);
  assert.ok(back);
  const lastIsZ = recoveryKey.slice(-1) === 'Z';
  const corrupted = recoveryKey.slice(0, -1) + (lastIsZ ? 'Y' : 'Z');
  await assert.rejects(() => unlockWithRecovery(config, corrupted), (e) => e.code === 'BAD_RECOVERY');

  // Regenerate: fresh key works, old key stops working.
  const regen = await setRecovery(config, { enable: true, password: PW });
  assert.notEqual(regen.recoveryKey, recoveryKey);
  await assert.rejects(() => unlockWithRecovery(regen.config, recoveryKey), (e) => ['BAD_RECOVERY', 'BAD_PASSWORD'].includes(e.code));
  const again = await unlockWithRecovery(regen.config, regen.recoveryKey);
  assert.deepEqual(await decryptPayload(again, rec, { id: 't', purpose: 'tab' }), { secret: 42 });

  // Disable: recovery path refuses cleanly, password still works.
  const disabled = await setRecovery(regen.config, { enable: false });
  assert.equal(disabled.config.recovery, null);
  await assert.rejects(() => unlockWithRecovery(disabled.config, regen.recoveryKey), (e) => e.code === 'NO_RECOVERY');
  await unlockVault(disabled.config, PW);
  assert.throws(() => validateVaultConfig({ ...disabled.config, recovery: { alg: ALG, kdf: 'HKDF-SHA-256' } }), (e) => e.code === 'BAD_CONFIG');
});

test('no plaintext secrets appear in the persisted config', async () => {
  const { config, recoveryKey } = await makeVault(true);
  const serialized = JSON.stringify(config);
  assert.ok(!serialized.includes(PW));
  assert.ok(!serialized.includes(recoveryKey.replace(/-/g, '')));
  assert.ok(!serialized.includes('correct horse'), 'password never serialized');
});
