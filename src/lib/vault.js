// Local persistence. Everything stays on the device.
//
// v2 (accounts): a random 256-bit data key (DEK) encrypts the state with AES-GCM.
//   The DEK is stored wrapped twice:
//     - by a key derived from the password (PBKDF2-SHA256, 600k)          -> blob.wk
//     - optionally by a biometric-gated Android Keystore key (native side) -> localStorage BIO
// v1 (legacy passcode) blobs can still be opened once, then get upgraded to an account.
import { cleanState } from './core.js';

const KEY = 'budget.v1';
const LOCK = 'budget.lock';
const BIO = 'vaultly.bio';
const ITER = 600_000; // OWASP 2023 recommendation for PBKDF2-HMAC-SHA256
const AAD_V1 = new TextEncoder().encode('budget.v1');
const AAD_DATA = new TextEncoder().encode('vaultly.v2');
const aadWrap = (user) => new TextEncoder().encode('vaultly.wk|' + user);

export const USER_RE = /^[a-z0-9._-]{3,32}$/;
export const PW_MIN = 8;
export const normUser = (u) => String(u ?? '').trim().toLowerCase();

const subtle = globalThis.crypto.subtle;
// Every save base64-encodes the whole encrypted vault, so this sits on the path of every tap that
// changes data. Native toBase64/fromBase64 (current Chrome/WebView) is several times faster than the
// string loop. The loop is chunked: spreading a whole buffer into fromCharCode overflows the call
// stack once the vault passes a few hundred KB (~2,000 transactions), which made every save fail.
const b64 = (buf) => {
  const bytes = new Uint8Array(buf);
  if (bytes.toBase64) return bytes.toBase64();
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s) => (Uint8Array.fromBase64 ? Uint8Array.fromBase64(s) : Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => localStorage.setItem(k, v), // let quota errors surface: losing a save silently is worse
  del: (k) => { try { localStorage.removeItem(k); } catch {} },
};

async function deriveKey(secret, salt, iter) {
  const base = await subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false, // non-extractable
    ['encrypt', 'decrypt']
  );
}
const importDek = (raw) => subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
const safeIter = (n) => (Number.isSafeInteger(n) && n >= 100_000 && n <= 10_000_000 ? n : ITER);

/** Password rules, shared by setup and change-password. Returns an error string or ''. */
export function passwordProblem(password, username) {
  if (password.length < PW_MIN) return `Use at least ${PW_MIN} characters`;
  if (password.length > 128) return 'That password is too long';
  if (normUser(password) === normUser(username)) return 'Password must be different from your username';
  return '';
}

/** { kind: 'empty' } | { kind: 'plain', state } | { kind: 'locked', blob } (blob.enc 1 = legacy, 2 = account) */
export function load() {
  const raw = store.get(KEY);
  if (!raw) return { kind: 'empty' };
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.enc === 1 || parsed?.enc === 2) return { kind: 'locked', blob: parsed };
    return { kind: 'plain', state: cleanState(parsed) };
  } catch {
    return { kind: 'empty' };
  }
}

/** session = { dek: CryptoKey, header: { enc, user, iter, salt, wk } } */
export async function save(state, session) {
  if (!session) throw new Error('no session'); // accounts are mandatory: never write plaintext
  const iv = rand(12); // fresh IV every write
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: AAD_DATA }, session.dek, new TextEncoder().encode(JSON.stringify(state)));
  store.set(KEY, JSON.stringify({ ...session.header, data: { iv: b64(iv), ct: b64(ct) } }));
}

async function wrap(raw, user, password) {
  const salt = rand(16), iv = rand(12);
  const k = await deriveKey(password, salt, ITER);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aadWrap(user) }, k, raw);
  return { enc: 2, user, iter: ITER, salt: b64(salt), wk: { iv: b64(iv), ct: b64(ct) } };
}

export async function createAccount(username, password, state) {
  const user = normUser(username);
  if (!USER_RE.test(user)) throw new Error('username');
  if (passwordProblem(password, user)) throw new Error('password');
  const raw = rand(32);
  try {
    const session = { dek: await importDek(raw), header: await wrap(raw, user, password) };
    clearBio(); // a biometric key from a previous account must never unlock this one
    store.del(LOCK);
    await save(state, session);
    return session;
  } finally {
    raw.fill(0);
  }
}

// ---- brute-force throttle (defence in depth; the real protection is the KDF + encryption) ----
function lockInfo() {
  try { return JSON.parse(store.get(LOCK)) ?? { fails: 0, until: 0 }; } catch { return { fails: 0, until: 0 }; }
}
export function lockedForMs() {
  const info = lockInfo();
  const now = Date.now();
  // Clock moved backwards since the failure (e.g. device time changed): re-anchor so the full wait restarts now.
  if (now < (info.at ?? 0)) {
    info.until = now + Math.max(0, info.until - info.at);
    info.at = now;
    store.set(LOCK, JSON.stringify(info));
  }
  return Math.max(0, (info.until ?? 0) - now);
}
function recordFailure() {
  const info = lockInfo();
  info.fails = (info.fails ?? 0) + 1;
  info.at = Date.now();
  // 3 free tries, then 30s, 60s, 120s ... capped at 1h
  if (info.fails >= 3) info.until = Date.now() + Math.min(3600e3, 30e3 * 2 ** (info.fails - 3));
  store.set(LOCK, JSON.stringify(info));
}

/** Password -> raw DEK bytes (caller must zero them). Throws 'wait' | 'wrong'; failures count toward lockout. */
async function unwrapRaw(username, password, header) {
  if (lockedForMs() > 0) throw new Error('wait');
  // Always run the KDF so a wrong username takes as long as a wrong password.
  const k = await deriveKey(String(password), unb64(header.salt), safeIter(header.iter));
  try {
    if (normUser(username) !== header.user) throw 0;
    const raw = await subtle.decrypt({ name: 'AES-GCM', iv: unb64(header.wk.iv), additionalData: aadWrap(header.user) }, k, unb64(header.wk.ct));
    return new Uint8Array(raw);
  } catch {
    recordFailure();
    throw new Error('wrong');
  }
}

async function openWithRaw(raw, blob) {
  const dek = await importDek(raw);
  const pt = await subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.data.iv), additionalData: AAD_DATA }, dek, unb64(blob.data.ct));
  const { data, ...header } = blob;
  store.del(LOCK);
  return { state: cleanState(JSON.parse(new TextDecoder().decode(pt))), session: { dek, header } };
}

/** Username + password login. Returns { state, session } or throws Error('wrong' | 'wait' | 'corrupt'). */
export async function login(username, password, blob) {
  const raw = await unwrapRaw(username, password, blob);
  try { return await openWithRaw(raw, blob); }
  catch { throw new Error('corrupt'); } // right password, but the stored data no longer decrypts
  finally { raw.fill(0); }
}

/** Re-check the password for a sensitive action (enable biometrics). Returns the DEK as base64 for the Keystore. */
export async function exportKeyForBiometric(session, password) {
  const raw = await unwrapRaw(session.header.user, password, session.header);
  try { return b64(raw); } finally { raw.fill(0); }
}

/** Unlock with the DEK released by the native biometric Keystore. Throws 'wrong' if it doesn't decrypt. */
export async function unlockWithSecret(secret, blob) {
  let raw;
  try { raw = unb64(secret); } catch { throw new Error('wrong'); }
  try {
    if (raw.length !== 32) throw new Error('wrong');
    return await openWithRaw(raw, blob);
  } catch {
    throw new Error('wrong');
  } finally {
    raw.fill(0);
  }
}

/**
 * Verify the current password, then rotate to a brand-new DEK wrapped by the new password.
 * Rotation matters: anyone holding the old password + an old copy of storage must not be able to
 * read data written after the change. The caller saves state with the returned session (re-encrypting
 * everything under the new DEK) and must drop the biometric wrap, which sealed the old DEK.
 */
export async function changePassword(session, current, next) {
  const problem = passwordProblem(next, session.header.user);
  if (problem) throw new Error(problem);
  (await unwrapRaw(session.header.user, current, session.header)).fill(0); // proves the current password
  const raw = rand(32);
  try {
    clearBio();
    return { dek: await importDek(raw), header: await wrap(raw, session.header.user, next) };
  } finally {
    raw.fill(0);
  }
}

// ---- biometric wrap storage (ciphertext from the Keystore; useless without the fingerprint) ----
export function getBio() {
  try {
    const b = JSON.parse(store.get(BIO));
    return b && typeof b.ct === 'string' && typeof b.iv === 'string' ? { ct: b.ct, iv: b.iv } : null;
  } catch { return null; }
}
export const setBio = (b) => store.set(BIO, JSON.stringify({ ct: String(b.ct), iv: String(b.iv) }));
export const clearBio = () => store.del(BIO);

// ---- legacy v1 (numeric passcode) ----
export async function unlockLegacy(pin, blob) {
  if (lockedForMs() > 0) throw new Error('wait');
  const key = await deriveKey(String(pin), unb64(blob.salt), safeIter(blob.iter));
  try {
    const pt = await subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.iv), additionalData: AAD_V1 }, key, unb64(blob.ct));
    store.del(LOCK);
    return { state: cleanState(JSON.parse(new TextDecoder().decode(pt))) };
  } catch {
    recordFailure();
    throw new Error('wrong');
  }
}

export function wipe() {
  store.del(KEY);
  store.del(LOCK);
  store.del(BIO);
}
