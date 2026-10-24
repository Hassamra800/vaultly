// Local persistence with optional passcode encryption (AES-GCM, key from PBKDF2-SHA256).
// Nothing ever leaves the device.
import { cleanState } from './core.js';

const KEY = 'budget.v1';
const LOCK = 'budget.lock';
const ITER = 600_000; // OWASP 2023 recommendation for PBKDF2-HMAC-SHA256
const AAD = new TextEncoder().encode('budget.v1');

const subtle = globalThis.crypto.subtle;
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => localStorage.setItem(k, v), // let quota errors surface: losing a save silently is worse
  del: (k) => { try { localStorage.removeItem(k); } catch {} },
};

async function deriveKey(pin, salt, iter = ITER) {
  const base = await subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false, // non-extractable
    ['encrypt', 'decrypt']
  );
}

/** { kind: 'empty' } | { kind: 'plain', state } | { kind: 'locked', blob } */
export function load() {
  const raw = store.get(KEY);
  if (!raw) return { kind: 'empty' };
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.enc === 1) return { kind: 'locked', blob: parsed };
    return { kind: 'plain', state: cleanState(parsed) };
  } catch {
    return { kind: 'empty' };
  }
}

/** key = { key: CryptoKey, salt: Uint8Array } or null for plaintext */
export async function save(state, vaultKey) {
  if (!vaultKey) return store.set(KEY, JSON.stringify(state));
  const iv = crypto.getRandomValues(new Uint8Array(12)); // fresh IV every write
  const ct = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: AAD },
    vaultKey.key,
    new TextEncoder().encode(JSON.stringify(state))
  );
  store.set(KEY, JSON.stringify({ enc: 1, iter: ITER, salt: b64(vaultKey.salt), iv: b64(iv), ct: b64(ct) }));
}

export async function makeKey(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return { key: await deriveKey(pin, salt), salt };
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

/** Returns { state, vaultKey } or throws Error('wrong' | 'wait'). */
export async function unlock(pin, blob) {
  if (lockedForMs() > 0) throw new Error('wait');
  const salt = unb64(blob.salt);
  const iter = Number.isSafeInteger(blob.iter) && blob.iter >= 100_000 ? blob.iter : ITER;
  const key = await deriveKey(pin, salt, iter);
  try {
    const pt = await subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.iv), additionalData: AAD }, key, unb64(blob.ct));
    store.del(LOCK);
    return { state: cleanState(JSON.parse(new TextDecoder().decode(pt))), vaultKey: { key, salt } };
  } catch {
    const info = lockInfo();
    info.fails += 1;
    info.at = Date.now();
    // 3 free tries, then 30s, 60s, 120s ... capped at 1h
    if (info.fails >= 3) info.until = Date.now() + Math.min(3600e3, 30e3 * 2 ** (info.fails - 3));
    store.set(LOCK, JSON.stringify(info));
    throw new Error('wrong');
  }
}

export function wipe() {
  store.del(KEY);
  store.del(LOCK);
}
