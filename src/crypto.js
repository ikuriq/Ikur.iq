// End-to-end encryption with the browser's Web Crypto API.
// Each device holds an ECDH P-256 key pair; the private key is stored in
// IndexedDB as a non-extractable CryptoKey and is never sent anywhere.
// Two users derive the same AES-256-GCM key per conversation via ECDH + HKDF.

const subtle = crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const b64 = {
  from(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  },
  to(str) {
    const s = atob(str);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  },
};

// ---------- IndexedDB key store ----------
function db() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('ikur-vault', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('keys');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('keys', mode);
    const r = fn(tx.objectStore('keys'));
    tx.oncomplete = () => resolve(r?.result);
    tx.onerror = () => reject(tx.error);
  });
}
const idbGet = (k) => idb('readonly', (s) => s.get(k));
const idbSet = (k, v) => idb('readwrite', (s) => s.put(v, k));
export const idbClear = () => idb('readwrite', (s) => s.clear());

// ---------- Identity keys ----------
export async function getIdentity(userId) {
  const saved = await idbGet('id:' + userId);
  if (saved) return saved;
  const pair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey', 'deriveBits']);
  const publicJwk = await subtle.exportKey('jwk', pair.publicKey);
  const identity = { privateKey: pair.privateKey, publicJwk };
  await idbSet('id:' + userId, identity);
  return identity;
}

export async function fingerprint(jwk) {
  const h = await subtle.digest('SHA-256', enc.encode(jwk.x + '.' + jwk.y));
  return [...new Uint8Array(h).slice(0, 10)].map((b) => b.toString(16).padStart(2, '0')).join('').match(/.{4}/g).join(' ');
}

const convKeys = new Map();
export async function conversationKey(privateKey, theirJwk, conversationId) {
  const cacheKey = conversationId + theirJwk.x;
  if (convKeys.has(cacheKey)) return convKeys.get(cacheKey);
  const theirs = await subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: theirJwk.x, y: theirJwk.y }, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const bits = await subtle.deriveBits({ name: 'ECDH', public: theirs }, privateKey, 256);
  const hkdf = await subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  const key = await subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('ikur/v1/' + conversationId), info: enc.encode('messages') },
    hkdf, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
  convKeys.set(cacheKey, key);
  return key;
}
export const forgetKeys = () => convKeys.clear();

// ---------- Messages ----------
export async function seal(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
  return { ciphertext: b64.from(ct), iv: b64.from(iv) };
}
export async function open(key, ciphertext, iv) {
  const pt = await subtle.decrypt({ name: 'AES-GCM', iv: b64.to(iv) }, key, b64.to(ciphertext));
  return JSON.parse(dec.decode(pt));
}

// ---------- Files: a fresh random key per file, sent inside the encrypted message ----------
export async function sealFile(blob) {
  const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, key, await blob.arrayBuffer());
  return { data: new Blob([ct]), key: b64.from(await subtle.exportKey('raw', key)), iv: b64.from(iv) };
}
export async function openFile(buf, keyB64, ivB64, type) {
  const key = await subtle.importKey('raw', b64.to(keyB64), 'AES-GCM', false, ['decrypt']);
  const pt = await subtle.decrypt({ name: 'AES-GCM', iv: b64.to(ivB64) }, key, buf);
  return new Blob([pt], { type });
}

// ---------- Secret code: salted PBKDF2 hash kept locally ----------
export async function hashCode(code, saltB64) {
  const salt = saltB64 ? b64.to(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const base = await subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' }, base, 256);
  return { hash: b64.from(bits), salt: b64.from(salt) };
}
