// Authenticated AES-256-GCM encryption for Google OAuth tokens and PKCE verifiers.
// Never uses fallback or hardcoded keys; binds ciphertext to userId + purpose via AAD.

export type TokenPurpose = 'access_token' | 'refresh_token' | 'pkce_verifier' | 'push_endpoint';

const VERSION = 'v1';
const IV_BYTES = 12;
const KEY_BYTES = 32;

export function toBase64Url(bytes: Uint8Array): string {
 let binary = '';
 for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
 const encoded = btoa(binary).replaceAll('+', '-').replaceAll('/', '_');
 let end = encoded.length;
 while (end > 0 && encoded.charCodeAt(end - 1) === 61) end--;
 return end === encoded.length ? encoded : encoded.slice(0, end);
}

export function fromBase64Url(input: string): Uint8Array {
 const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
 const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
 const binary = atob(padded);
 const out = new Uint8Array(binary.length);
 for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
 return out;
}

function decodeRawKey(rawKey: string | undefined): Uint8Array {
 if (!rawKey || typeof rawKey !== 'string' || !rawKey.trim()) {
  throw new Error('GOOGLE_TOKEN_ENCRYPTION_KEY_MISSING');
 }
 const trimmed = rawKey.trim();
 let keyBytes: Uint8Array;
 if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
  keyBytes = new Uint8Array(KEY_BYTES);
  for (let i = 0; i < KEY_BYTES; i++) {
   keyBytes[i] = Number.parseInt(trimmed.slice(i * 2, i * 2 + 2), 16);
  }
 } else {
  try {
   keyBytes = fromBase64Url(trimmed);
  } catch {
   throw new Error('GOOGLE_TOKEN_ENCRYPTION_KEY_INVALID');
  }
 }
 if (keyBytes.byteLength !== KEY_BYTES) {
  throw new Error('GOOGLE_TOKEN_ENCRYPTION_KEY_INVALID');
 }
 let nonZero = 0;
 for (let i = 0; i < keyBytes.length; i++) nonZero |= keyBytes[i];
 if (nonZero === 0) {
  throw new Error('GOOGLE_TOKEN_ENCRYPTION_KEY_WEAK');
 }
 return keyBytes;
}

async function importAesKey(rawKey: string | undefined, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
 const bytes = decodeRawKey(rawKey);
 return crypto.subtle.importKey('raw', bytes as BufferSource, { name: 'AES-GCM', length: 256 }, false, [usage]);
}

function buildAad(userId: string, purpose: TokenPurpose): Uint8Array {
 if (!userId) throw new Error('GOOGLE_TOKEN_AAD_USER_REQUIRED');
 const domain=purpose==='push_endpoint'?'roozama-push':'roozama-gcal';
 return new TextEncoder().encode(`${domain}:${VERSION}:${userId}:${purpose}`);
}

export function hasValidEncryptionKey(rawKey: string | undefined): boolean {
 try {
  decodeRawKey(rawKey);
  return true;
 } catch {
  return false;
 }
}

export async function encryptSecret(
 plaintext: string,
 rawKey: string | undefined,
 userId: string,
 purpose: TokenPurpose
): Promise<string> {
 if (!plaintext) throw new Error('GOOGLE_TOKEN_EMPTY');
 const key = await importAesKey(rawKey, 'encrypt');
 const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
 const additionalData = buildAad(userId, purpose);
 const encoded = new TextEncoder().encode(plaintext);
 const encrypted = await crypto.subtle.encrypt(
  { name: 'AES-GCM', iv: iv as BufferSource, additionalData: additionalData as BufferSource, tagLength: 128 },
  key,
  encoded as BufferSource
 );
 return `${VERSION}.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(encrypted))}`;
}

export async function decryptSecret(
 ciphertext: string,
 rawKey: string | undefined,
 userId: string,
 purpose: TokenPurpose
): Promise<string> {
 if (!ciphertext || typeof ciphertext !== 'string') {
  throw new Error('GOOGLE_TOKEN_CIPHERTEXT_INVALID');
 }
 const parts = ciphertext.split('.');
 if (parts.length !== 3 || parts[0] !== VERSION || !parts[1] || !parts[2]) {
  throw new Error('GOOGLE_TOKEN_CIPHERTEXT_INVALID');
 }
 let iv: Uint8Array;
 let data: Uint8Array;
 try {
  iv = fromBase64Url(parts[1]);
  data = fromBase64Url(parts[2]);
 } catch {
  throw new Error('GOOGLE_TOKEN_CIPHERTEXT_INVALID');
 }
 if (iv.byteLength !== IV_BYTES || data.byteLength <= 16) {
  throw new Error('GOOGLE_TOKEN_CIPHERTEXT_INVALID');
 }
 const key = await importAesKey(rawKey, 'decrypt');
 const additionalData = buildAad(userId, purpose);
 try {
  const decrypted = await crypto.subtle.decrypt(
   { name: 'AES-GCM', iv: iv as BufferSource, additionalData: additionalData as BufferSource, tagLength: 128 },
   key,
   data as BufferSource
  );
  return new TextDecoder().decode(decrypted);
 } catch {
  throw new Error('GOOGLE_TOKEN_DECRYPT_FAILED');
 }
}

export async function generatePkcePair(): Promise<{ codeVerifier: string; codeChallenge: string }> {
 const verifierBytes = crypto.getRandomValues(new Uint8Array(48));
 const codeVerifier = toBase64Url(verifierBytes);
 const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
 const codeChallenge = toBase64Url(new Uint8Array(digest));
 return { codeVerifier, codeChallenge };
}

export function constantTimeEqual(a: string, b: string): boolean {
 const enc = new TextEncoder();
 const bufA = enc.encode(a);
 const bufB = enc.encode(b);
 if (bufA.length !== bufB.length) return false;
 let diff = 0;
 for (let i = 0; i < bufA.length; i++) diff |= bufA[i] ^ bufB[i];
 return diff === 0;
}
