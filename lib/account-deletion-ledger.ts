// Independent encrypted deletion ledger for Roozama account deletion & D1 backup restore protection.
// Stores AES-256-GCM encrypted tombstones outside D1 (e.g. Cloudflare R2) with HKDF-SHA256 subkey
// separation, non-reversible HMAC-SHA256 account tokens, AAD binding, and HMAC-authenticated manifests.
// Never stores passwords, OAuth tokens, emails, raw user IDs, or personal user data.

import { constantTimeEqual, fromBase64Url, toBase64Url } from './google-calendar-crypto';

export type DeletionLifecycleState =
 | 'requested'
 | 'awaiting_confirmation'
 | 'deletion_pending'
 | 'tombstone_committed'
 | 'data_cleanup_completed'
 | 'deletion_completed';

export type CommittedLifecycleState =
 | 'tombstone_committed'
 | 'data_cleanup_completed'
 | 'deletion_completed';

export type D1DeletionState = 'pending' | 'complete' | 'manual_revoke';

export type ExternalCleanupStatus = {
 googleCalendar: 'not_connected' | 'pending' | 'revoked' | 'manual_revoke';
 telegram: 'not_connected' | 'disconnected';
};

export type RecoveryMetadata = {
 schemaVersion: '0011';
 purgeVersion: 'v1';
 hadCoupleSpace: boolean;
 hadGoogleCalendar: boolean;
 hadTelegram: boolean;
};

export type DeletionTombstoneRecord = {
 version: 1;
 accountToken: string;
 receiptHash: string;
 lifecycleState: CommittedLifecycleState;
 d1State: D1DeletionState;
 requestedAt: number;
 committedAt: number;
 updatedAt: number;
 completedAt: number | null;
 externalCleanup: ExternalCleanupStatus;
 recoveryMetadata: RecoveryMetadata;
};

export type DeletionLedgerErrorCode =
 | 'LEDGER_STORAGE_UNAVAILABLE'
 | 'LEDGER_KEY_MISSING'
 | 'LEDGER_KEY_INVALID'
 | 'LEDGER_KEY_WEAK'
 | 'LEDGER_KEY_REUSED'
 | 'LEDGER_ENCRYPT_FAILED'
 | 'LEDGER_DECRYPT_FAILED'
 | 'LEDGER_MANIFEST_MISSING'
 | 'LEDGER_MANIFEST_TAMPERED'
 | 'LEDGER_RECORD_MISSING'
 | 'LEDGER_RECORD_TAMPERED'
 | 'LEDGER_RECORD_CORRUPTED'
 | 'LEDGER_STATE_REGRESSION';

export class DeletionLedgerError extends Error {
 readonly code: DeletionLedgerErrorCode;
 constructor(code: DeletionLedgerErrorCode, message: string) {
  super(message);
  this.name = 'DeletionLedgerError';
  this.code = code;
 }
}

// Intentionally omits delete(): normal application and restore operations cannot remove tombstones.
export interface DeletionLedgerStore {
 get(key: string): Promise<string | null>;
 put(key: string, value: string): Promise<void>;
 list(prefix: string): Promise<string[]>;
}

type TombstoneEnvelope = {
 v: 1;
 kid: string;
 accountToken: string;
 iv: string;
 ct: string;
};

type ManifestEntry = {
 key: string;
 sha256: string;
 state: CommittedLifecycleState;
 committedAt: number;
};

type ManifestDocument = {
 v: 1;
 kid: string;
 sequence: number;
 updatedAt: number;
 entries: Record<string, ManifestEntry>;
 mac: string;
};

export type DerivedLedgerKeys = {
 encKey: CryptoKey;
 idKey: CryptoKey;
 macKey: CryptoKey;
 keyId: string;
};

export type VerifiedLedger = {
 sequence: number;
 updatedAt: number;
 keyId: string;
 tombstones: Map<string, DeletionTombstoneRecord>;
 unindexedValidTombstones: number;
};

export type CommitTombstoneInput = {
 userId: string;
 receiptHash: string;
 requestedAt: number;
 committedAt: number;
 d1State: D1DeletionState;
 externalCleanup: ExternalCleanupStatus;
 recoveryMetadata: RecoveryMetadata;
};

export type AdvanceTombstoneInput = {
 lifecycleState: CommittedLifecycleState;
 d1State: D1DeletionState;
 updatedAt: number;
 completedAt?: number | null;
 externalCleanup?: Partial<ExternalCleanupStatus>;
};

export const LIFECYCLE_ORDER: readonly DeletionLifecycleState[] = [
 'requested',
 'awaiting_confirmation',
 'deletion_pending',
 'tombstone_committed',
 'data_cleanup_completed',
 'deletion_completed',
] as const;

const COMMITTED_STATES = new Set<string>([
 'tombstone_committed',
 'data_cleanup_completed',
 'deletion_completed',
]);

const D1_STATES = new Set<string>(['pending', 'complete', 'manual_revoke']);

const MANIFEST_KEY = 'manifest.json';
const TOMBSTONE_PREFIX = 'tombstones/';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const HEX_64 = /^[0-9a-f]{64}$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toHex(bytes: Uint8Array): string {
 let out = '';
 for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
 return out;
}

async function sha256Hex(value: string): Promise<string> {
 const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
 return toHex(new Uint8Array(digest));
}

export function isCommittedState(state: DeletionLifecycleState): state is CommittedLifecycleState {
 return COMMITTED_STATES.has(state);
}

export function assertValidLifecycleTransition(
 from: DeletionLifecycleState | null,
 to: DeletionLifecycleState
): void {
 const toIndex = LIFECYCLE_ORDER.indexOf(to);
 if (toIndex === -1) {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', `Unknown deletion lifecycle state: ${String(to)}`);
 }
 if (from === null) return;
 const fromIndex = LIFECYCLE_ORDER.indexOf(from);
 if (fromIndex === -1) {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', `Unknown deletion lifecycle state: ${String(from)}`);
 }
 if (toIndex < fromIndex) {
  throw new DeletionLedgerError(
   'LEDGER_STATE_REGRESSION',
   `Committed deletion lifecycle cannot regress from ${from} to ${to}.`
  );
 }
}

function decodeMasterKeyBytes(rawKey: string | undefined): Uint8Array {
 if (!rawKey || typeof rawKey !== 'string' || !rawKey.trim()) {
  throw new DeletionLedgerError('LEDGER_KEY_MISSING', 'Deletion ledger encryption key is not configured.');
 }
 const trimmed = rawKey.trim();
 let bytes: Uint8Array;
 if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
  bytes = new Uint8Array(KEY_BYTES);
  for (let i = 0; i < KEY_BYTES; i++) {
   bytes[i] = Number.parseInt(trimmed.slice(i * 2, i * 2 + 2), 16);
  }
 } else {
  try {
   bytes = fromBase64Url(trimmed);
  } catch {
   throw new DeletionLedgerError('LEDGER_KEY_INVALID', 'Deletion ledger encryption key encoding is invalid.');
  }
 }
 if (bytes.byteLength !== KEY_BYTES) {
  throw new DeletionLedgerError('LEDGER_KEY_INVALID', 'Deletion ledger encryption key must be 32 bytes.');
 }
 let nonZero = 0;
 for (let i = 0; i < bytes.length; i++) nonZero |= bytes[i];
 if (nonZero === 0) {
  throw new DeletionLedgerError('LEDGER_KEY_WEAK', 'Deletion ledger encryption key must not be all zeros.');
 }
 return bytes;
}

export function validateLedgerKey(rawKey: string | undefined, forbiddenKey?: string): Uint8Array {
 const bytes = decodeMasterKeyBytes(rawKey);
 if (forbiddenKey && forbiddenKey.trim()) {
  try {
   const forbiddenBytes = decodeMasterKeyBytes(forbiddenKey);
   if (forbiddenBytes.length === bytes.length) {
    let diff = 0;
    for (let i = 0; i < bytes.length; i++) diff |= bytes[i] ^ forbiddenBytes[i];
    if (diff === 0) {
     throw new DeletionLedgerError(
      'LEDGER_KEY_REUSED',
      'Deletion ledger key must be distinct from other application encryption keys.'
     );
    }
   }
  } catch (error) {
   if (error instanceof DeletionLedgerError && error.code === 'LEDGER_KEY_REUSED') throw error;
  }
 }
 return bytes;
}

export function hasValidLedgerKey(rawKey: string | undefined, forbiddenKey?: string): boolean {
 try {
  validateLedgerKey(rawKey, forbiddenKey);
  return true;
 } catch {
  return false;
 }
}

async function hkdfRaw(hkdfKey: CryptoKey, info: string): Promise<Uint8Array> {
 const bits = await crypto.subtle.deriveBits(
  {
   name: 'HKDF',
   hash: 'SHA-256',
   salt: encoder.encode('roozama-deletion-ledger-salt-v1'),
   info: encoder.encode(info),
  },
  hkdfKey,
  256
 );
 return new Uint8Array(bits);
}

export async function deriveLedgerKeys(
 masterKey: string | undefined,
 forbiddenKey?: string
): Promise<DerivedLedgerKeys> {
 const masterBytes = validateLedgerKey(masterKey, forbiddenKey);
 const hkdfKey = await crypto.subtle.importKey('raw', masterBytes as BufferSource, 'HKDF', false, ['deriveBits']);
 const [encRaw, idRaw, macRaw, kidRaw] = await Promise.all([
  hkdfRaw(hkdfKey, 'roozama-deletion-ledger:v1:aes-256-gcm'),
  hkdfRaw(hkdfKey, 'roozama-deletion-ledger:v1:account-token'),
  hkdfRaw(hkdfKey, 'roozama-deletion-ledger:v1:manifest-mac'),
  hkdfRaw(hkdfKey, 'roozama-deletion-ledger:v1:key-id'),
 ]);
 const [encKey, idKey, macKey] = await Promise.all([
  crypto.subtle.importKey('raw', encRaw as BufferSource, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
  crypto.subtle.importKey('raw', idRaw as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
  crypto.subtle.importKey('raw', macRaw as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
 ]);
 return { encKey, idKey, macKey, keyId: toHex(kidRaw).slice(0, 16) };
}

export async function computeAccountToken(idKey: CryptoKey, userId: string): Promise<string> {
 if (!userId || typeof userId !== 'string') {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', 'Account identifier is required.');
 }
 const sig = await crypto.subtle.sign('HMAC', idKey, encoder.encode(`roozama-account:v1:${userId}`));
 return toHex(new Uint8Array(sig));
}

export function tombstoneObjectKey(accountToken: string): string {
 if (!HEX_64.test(accountToken)) {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', 'Invalid account token format.');
 }
 return `${TOMBSTONE_PREFIX}${accountToken}.json`;
}

function buildTombstoneAad(accountToken: string, objectKey: string): Uint8Array {
 return encoder.encode(`roozama-deletion-ledger:v1:${accountToken}:${objectKey}`);
}

function validateTombstoneRecord(record: unknown, expectedAccountToken: string): DeletionTombstoneRecord {
 if (!record || typeof record !== 'object' || Array.isArray(record)) {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', 'Tombstone payload is not an object.');
 }
 const r = record as Record<string, unknown>;
 if (r.version !== 1) {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', 'Unsupported tombstone payload version.');
 }
 if (typeof r.accountToken !== 'string' || !HEX_64.test(r.accountToken) || r.accountToken !== expectedAccountToken) {
  throw new DeletionLedgerError('LEDGER_RECORD_TAMPERED', 'Tombstone account token mismatch.');
 }
 if (typeof r.receiptHash !== 'string' || !HEX_64.test(r.receiptHash)) {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', 'Invalid tombstone receipt hash.');
 }
 if (typeof r.lifecycleState !== 'string' || !COMMITTED_STATES.has(r.lifecycleState)) {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', 'Invalid tombstone lifecycle state.');
 }
 if (typeof r.d1State !== 'string' || !D1_STATES.has(r.d1State)) {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', 'Invalid tombstone D1 state.');
 }
 if (
  !Number.isSafeInteger(r.requestedAt) ||
  !Number.isSafeInteger(r.committedAt) ||
  !Number.isSafeInteger(r.updatedAt) ||
  (r.completedAt !== null && !Number.isSafeInteger(r.completedAt))
 ) {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', 'Invalid tombstone timestamps.');
 }
 const ext = r.externalCleanup as Record<string, unknown> | undefined;
 if (
  !ext ||
  typeof ext !== 'object' ||
  !['not_connected', 'pending', 'revoked', 'manual_revoke'].includes(String(ext.googleCalendar)) ||
  !['not_connected', 'disconnected'].includes(String(ext.telegram))
 ) {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', 'Invalid tombstone external cleanup metadata.');
 }
 const meta = r.recoveryMetadata as Record<string, unknown> | undefined;
 if (
  !meta ||
  typeof meta !== 'object' ||
  meta.schemaVersion !== '0011' ||
  meta.purgeVersion !== 'v1' ||
  typeof meta.hadCoupleSpace !== 'boolean' ||
  typeof meta.hadGoogleCalendar !== 'boolean' ||
  typeof meta.hadTelegram !== 'boolean'
 ) {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', 'Invalid tombstone recovery metadata.');
 }
 return r as unknown as DeletionTombstoneRecord;
}

export async function encryptTombstone(
 keys: DerivedLedgerKeys,
 record: DeletionTombstoneRecord
): Promise<string> {
 validateTombstoneRecord(record, record.accountToken);
 const objectKey = tombstoneObjectKey(record.accountToken);
 const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
 const aad = buildTombstoneAad(record.accountToken, objectKey);
 try {
  const plaintext = encoder.encode(JSON.stringify(record));
  const encrypted = await crypto.subtle.encrypt(
   { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
   keys.encKey,
   plaintext as BufferSource
  );
  const envelope: TombstoneEnvelope = {
   v: 1,
   kid: keys.keyId,
   accountToken: record.accountToken,
   iv: toBase64Url(iv),
   ct: toBase64Url(new Uint8Array(encrypted)),
  };
  return JSON.stringify(envelope);
 } catch (error) {
  if (error instanceof DeletionLedgerError) throw error;
  throw new DeletionLedgerError('LEDGER_ENCRYPT_FAILED', 'Failed to encrypt deletion tombstone.');
 }
}

export async function decryptTombstone(
 keys: DerivedLedgerKeys,
 rawJson: string,
 expectedObjectKey: string
): Promise<DeletionTombstoneRecord> {
 let parsed: unknown;
 try {
  parsed = JSON.parse(rawJson);
 } catch {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', 'Tombstone envelope is not valid JSON.');
 }
 if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', 'Tombstone envelope is malformed.');
 }
 const env = parsed as Record<string, unknown>;
 if (
  env.v !== 1 ||
  typeof env.kid !== 'string' ||
  typeof env.accountToken !== 'string' ||
  !HEX_64.test(env.accountToken) ||
  typeof env.iv !== 'string' ||
  typeof env.ct !== 'string'
 ) {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', 'Tombstone envelope fields are invalid.');
 }
 const expectedKey = tombstoneObjectKey(env.accountToken);
 if (expectedKey !== expectedObjectKey) {
  throw new DeletionLedgerError('LEDGER_RECORD_TAMPERED', 'Tombstone object key does not match account token.');
 }
 let iv: Uint8Array;
 let ct: Uint8Array;
 try {
  iv = fromBase64Url(env.iv);
  ct = fromBase64Url(env.ct);
 } catch {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', 'Tombstone ciphertext encoding is invalid.');
 }
 if (iv.byteLength !== IV_BYTES || ct.byteLength <= 16) {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', 'Tombstone IV or ciphertext length is invalid.');
 }
 const aad = buildTombstoneAad(env.accountToken, expectedObjectKey);
 let plaintextBytes: ArrayBuffer;
 try {
  plaintextBytes = await crypto.subtle.decrypt(
   { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: 128 },
   keys.encKey,
   ct as BufferSource
  );
 } catch {
  throw new DeletionLedgerError('LEDGER_DECRYPT_FAILED', 'Tombstone decryption or authentication failed.');
 }
 let record: unknown;
 try {
  record = JSON.parse(decoder.decode(plaintextBytes));
 } catch {
  throw new DeletionLedgerError('LEDGER_RECORD_CORRUPTED', 'Decrypted tombstone payload is not valid JSON.');
 }
 return validateTombstoneRecord(record, env.accountToken);
}

function canonicalManifestBody(manifest: Omit<ManifestDocument, 'mac'>): string {
 const sortedTokens = Object.keys(manifest.entries).sort((a, b) => a.localeCompare(b, 'en'));
 const entries: Record<string, ManifestEntry> = {};
 for (const token of sortedTokens) {
  const e = manifest.entries[token];
  entries[token] = {
   key: e.key,
   sha256: e.sha256,
   state: e.state,
   committedAt: e.committedAt,
  };
 }
 return JSON.stringify({
  v: manifest.v,
  kid: manifest.kid,
  sequence: manifest.sequence,
  updatedAt: manifest.updatedAt,
  entries,
 });
}

async function signManifest(macKey: CryptoKey, manifest: Omit<ManifestDocument, 'mac'>): Promise<string> {
 const sig = await crypto.subtle.sign('HMAC', macKey, encoder.encode(canonicalManifestBody(manifest)));
 return toHex(new Uint8Array(sig));
}

async function parseAndVerifyManifest(
 keys: DerivedLedgerKeys,
 rawManifest: string
): Promise<ManifestDocument> {
 let parsed: unknown;
 try {
  parsed = JSON.parse(rawManifest);
 } catch {
  throw new DeletionLedgerError('LEDGER_MANIFEST_TAMPERED', 'Ledger manifest is not valid JSON.');
 }
 if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
  throw new DeletionLedgerError('LEDGER_MANIFEST_TAMPERED', 'Ledger manifest is malformed.');
 }
 const doc = parsed as Record<string, unknown>;
 if (
  doc.v !== 1 ||
  typeof doc.kid !== 'string' ||
  !Number.isSafeInteger(doc.sequence) ||
  (doc.sequence as number) < 0 ||
  !Number.isSafeInteger(doc.updatedAt) ||
  !doc.entries ||
  typeof doc.entries !== 'object' ||
  Array.isArray(doc.entries) ||
  typeof doc.mac !== 'string' ||
  !HEX_64.test(doc.mac)
 ) {
  throw new DeletionLedgerError('LEDGER_MANIFEST_TAMPERED', 'Ledger manifest schema is invalid.');
 }
 const entries: Record<string, ManifestEntry> = {};
 for (const [token, value] of Object.entries(doc.entries as Record<string, unknown>)) {
  if (!HEX_64.test(token) || !value || typeof value !== 'object' || Array.isArray(value)) {
   throw new DeletionLedgerError('LEDGER_MANIFEST_TAMPERED', 'Ledger manifest entry is malformed.');
  }
  const entry = value as Record<string, unknown>;
  if (
   entry.key !== tombstoneObjectKey(token) ||
   typeof entry.sha256 !== 'string' ||
   !HEX_64.test(entry.sha256) ||
   typeof entry.state !== 'string' ||
   !COMMITTED_STATES.has(entry.state) ||
   !Number.isSafeInteger(entry.committedAt)
  ) {
   throw new DeletionLedgerError('LEDGER_MANIFEST_TAMPERED', 'Ledger manifest entry fields are invalid.');
  }
  entries[token] = {
   key: entry.key,
   sha256: entry.sha256,
   state: entry.state as CommittedLifecycleState,
   committedAt: entry.committedAt as number,
  };
 }
 const body: Omit<ManifestDocument, 'mac'> = {
  v: 1,
  kid: doc.kid,
  sequence: doc.sequence as number,
  updatedAt: doc.updatedAt as number,
  entries,
 };
 const expectedMac = await signManifest(keys.macKey, body);
 if (!constantTimeEqual(expectedMac, doc.mac)) {
  throw new DeletionLedgerError('LEDGER_MANIFEST_TAMPERED', 'Ledger manifest authentication tag failed.');
 }
 return { ...body, mac: doc.mac };
}

async function storeGet(store: DeletionLedgerStore, key: string): Promise<string | null> {
 try {
  return await store.get(key);
 } catch {
  throw new DeletionLedgerError('LEDGER_STORAGE_UNAVAILABLE', 'Independent deletion ledger storage read failed.');
 }
}

async function storePut(store: DeletionLedgerStore, key: string, value: string): Promise<void> {
 try {
  await store.put(key, value);
 } catch {
  throw new DeletionLedgerError('LEDGER_STORAGE_UNAVAILABLE', 'Independent deletion ledger storage write failed.');
 }
}

async function storeList(store: DeletionLedgerStore, prefix: string): Promise<string[]> {
 try {
  return await store.list(prefix);
 } catch {
  throw new DeletionLedgerError('LEDGER_STORAGE_UNAVAILABLE', 'Independent deletion ledger storage list failed.');
 }
}

async function readOrInitManifest(
 store: DeletionLedgerStore,
 keys: DerivedLedgerKeys
): Promise<ManifestDocument> {
 const raw = await storeGet(store, MANIFEST_KEY);
 if (raw === null) {
  const existing = await storeList(store, TOMBSTONE_PREFIX);
  if (existing.length > 0) {
   throw new DeletionLedgerError(
    'LEDGER_MANIFEST_MISSING',
    'Ledger tombstones exist without an authenticated manifest.'
   );
  }
  return { v: 1, kid: keys.keyId, sequence: 0, updatedAt: 0, entries: {}, mac: '' };
 }
 return parseAndVerifyManifest(keys, raw);
}

export async function commitTombstone(
 store: DeletionLedgerStore,
 masterKey: string | undefined,
 input: CommitTombstoneInput,
 options?: { forbiddenKey?: string }
): Promise<{ record: DeletionTombstoneRecord; created: boolean; sequence: number }> {
 const keys = await deriveLedgerKeys(masterKey, options?.forbiddenKey);
 const accountToken = await computeAccountToken(keys.idKey, input.userId);
 const objectKey = tombstoneObjectKey(accountToken);
 const manifest = await readOrInitManifest(store, keys);

 const existingRaw = await storeGet(store, objectKey);
 if (existingRaw !== null) {
  const existing = await decryptTombstone(keys, existingRaw, objectKey);
  if (!manifest.entries[accountToken]) {
   const nextEntries = {
    ...manifest.entries,
    [accountToken]: {
     key: objectKey,
     sha256: await sha256Hex(existingRaw),
     state: existing.lifecycleState,
     committedAt: existing.committedAt,
    },
   };
   const nextBody: Omit<ManifestDocument, 'mac'> = {
    v: 1,
    kid: keys.keyId,
    sequence: manifest.sequence + 1,
    updatedAt: Math.max(manifest.updatedAt, input.committedAt),
    entries: nextEntries,
   };
   const nextManifest: ManifestDocument = { ...nextBody, mac: await signManifest(keys.macKey, nextBody) };
   await storePut(store, MANIFEST_KEY, JSON.stringify(nextManifest));
   return { record: existing, created: false, sequence: nextManifest.sequence };
  }
  return { record: existing, created: false, sequence: manifest.sequence };
 }

 if (manifest.entries[accountToken]) {
  throw new DeletionLedgerError('LEDGER_RECORD_MISSING', 'Manifest references a tombstone missing from storage.');
 }

 const record: DeletionTombstoneRecord = {
  version: 1,
  accountToken,
  receiptHash: input.receiptHash,
  lifecycleState: 'tombstone_committed',
  d1State: input.d1State,
  requestedAt: input.requestedAt,
  committedAt: input.committedAt,
  updatedAt: input.committedAt,
  completedAt: null,
  externalCleanup: input.externalCleanup,
  recoveryMetadata: input.recoveryMetadata,
 };
 const ciphertext = await encryptTombstone(keys, record);
 // Write tombstone first so a crash before manifest update still preserves the committed tombstone.
 await storePut(store, objectKey, ciphertext);

 const nextEntries: Record<string, ManifestEntry> = {
  ...manifest.entries,
  [accountToken]: {
   key: objectKey,
   sha256: await sha256Hex(ciphertext),
   state: record.lifecycleState,
   committedAt: record.committedAt,
  },
 };
 const nextBody: Omit<ManifestDocument, 'mac'> = {
  v: 1,
  kid: keys.keyId,
  sequence: manifest.sequence + 1,
  updatedAt: Math.max(manifest.updatedAt, input.committedAt),
  entries: nextEntries,
 };
 const nextManifest: ManifestDocument = { ...nextBody, mac: await signManifest(keys.macKey, nextBody) };
 await storePut(store, MANIFEST_KEY, JSON.stringify(nextManifest));
 return { record, created: true, sequence: nextManifest.sequence };
}

export async function advanceTombstoneState(
 store: DeletionLedgerStore,
 masterKey: string | undefined,
 accountToken: string,
 update: AdvanceTombstoneInput,
 options?: { forbiddenKey?: string }
): Promise<DeletionTombstoneRecord> {
 const keys = await deriveLedgerKeys(masterKey, options?.forbiddenKey);
 const objectKey = tombstoneObjectKey(accountToken);
 const manifest = await readOrInitManifest(store, keys);
 const existingRaw = await storeGet(store, objectKey);
 if (existingRaw === null) {
  throw new DeletionLedgerError('LEDGER_RECORD_MISSING', 'Cannot advance a missing tombstone.');
 }
 const existing = await decryptTombstone(keys, existingRaw, objectKey);
 assertValidLifecycleTransition(existing.lifecycleState, update.lifecycleState);

 const nextRecord: DeletionTombstoneRecord = {
  ...existing,
  lifecycleState: update.lifecycleState,
  d1State: update.d1State,
  updatedAt: Math.max(existing.updatedAt, update.updatedAt),
  completedAt:
   update.completedAt !== undefined
    ? update.completedAt
    : update.lifecycleState === 'deletion_completed'
      ? Math.max(existing.updatedAt, update.updatedAt)
      : existing.completedAt,
  externalCleanup: {
   ...existing.externalCleanup,
   ...update.externalCleanup,
  },
 };
 const ciphertext = await encryptTombstone(keys, nextRecord);
 await storePut(store, objectKey, ciphertext);

 const nextEntries: Record<string, ManifestEntry> = {
  ...manifest.entries,
  [accountToken]: {
   key: objectKey,
   sha256: await sha256Hex(ciphertext),
   state: nextRecord.lifecycleState,
   committedAt: nextRecord.committedAt,
  },
 };
 const nextBody: Omit<ManifestDocument, 'mac'> = {
  v: 1,
  kid: keys.keyId,
  sequence: manifest.sequence + 1,
  updatedAt: Math.max(manifest.updatedAt, nextRecord.updatedAt),
  entries: nextEntries,
 };
 const nextManifest: ManifestDocument = { ...nextBody, mac: await signManifest(keys.macKey, nextBody) };
 await storePut(store, MANIFEST_KEY, JSON.stringify(nextManifest));
 return nextRecord;
}

export async function readTombstoneForUser(
 store: DeletionLedgerStore,
 masterKey: string | undefined,
 userId: string,
 options?: { forbiddenKey?: string }
): Promise<DeletionTombstoneRecord | null> {
 const keys = await deriveLedgerKeys(masterKey, options?.forbiddenKey);
 const accountToken = await computeAccountToken(keys.idKey, userId);
 const objectKey = tombstoneObjectKey(accountToken);
 const raw = await storeGet(store, objectKey);
 if (raw === null) return null;
 return decryptTombstone(keys, raw, objectKey);
}

export async function loadAndVerifyLedger(
 store: DeletionLedgerStore,
 masterKey: string | undefined,
 options?: { forbiddenKey?: string; allowUninitialized?: boolean }
): Promise<VerifiedLedger> {
 const keys = await deriveLedgerKeys(masterKey, options?.forbiddenKey);
 const [rawManifest, listedKeys] = await Promise.all([
  storeGet(store, MANIFEST_KEY),
  storeList(store, TOMBSTONE_PREFIX),
 ]);

 if (rawManifest === null) {
  if (listedKeys.length > 0 || !options?.allowUninitialized) {
   throw new DeletionLedgerError(
    'LEDGER_MANIFEST_MISSING',
    'Authenticated deletion ledger manifest is missing.'
   );
  }
  return {
   sequence: 0,
   updatedAt: 0,
   keyId: keys.keyId,
   tombstones: new Map(),
   unindexedValidTombstones: 0,
  };
 }

 const manifest = await parseAndVerifyManifest(keys, rawManifest);
 const tombstones = new Map<string, DeletionTombstoneRecord>();
 const indexedKeys = new Set<string>();

 for (const [accountToken, entry] of Object.entries(manifest.entries)) {
  indexedKeys.add(entry.key);
  const raw = await storeGet(store, entry.key);
  if (raw === null) {
   throw new DeletionLedgerError(
    'LEDGER_RECORD_MISSING',
    `Deletion tombstone missing for indexed entry ${accountToken.slice(0, 12)}.`
   );
  }
  const actualHash = await sha256Hex(raw);
  if (!constantTimeEqual(actualHash, entry.sha256)) {
   throw new DeletionLedgerError(
    'LEDGER_RECORD_TAMPERED',
    `Deletion tombstone digest mismatch for ${accountToken.slice(0, 12)}.`
   );
  }
  const decrypted = await decryptTombstone(keys, raw, entry.key);
  if (decrypted.lifecycleState !== entry.state || decrypted.committedAt !== entry.committedAt) {
   throw new DeletionLedgerError(
    'LEDGER_RECORD_TAMPERED',
    `Deletion tombstone metadata diverged from manifest for ${accountToken.slice(0, 12)}.`
   );
  }
  tombstones.set(accountToken, decrypted);
 }

 let unindexedValidTombstones = 0;
 for (const key of listedKeys) {
  if (indexedKeys.has(key)) continue;
  const raw = await storeGet(store, key);
  if (raw === null) {
   throw new DeletionLedgerError('LEDGER_RECORD_MISSING', `Listed tombstone disappeared during verification.`);
  }
  // Crash-recovery: accept only validly encrypted + AAD-bound tombstones committed right before a crash.
  // Any corrupt or forged file fails closed.
  const decrypted = await decryptTombstone(keys, raw, key);
  tombstones.set(decrypted.accountToken, decrypted);
  unindexedValidTombstones++;
 }

 return {
  sequence: manifest.sequence,
  updatedAt: manifest.updatedAt,
  keyId: manifest.kid,
  tombstones,
  unindexedValidTombstones,
 };
}

export function createR2LedgerStore(bucket: R2Bucket): DeletionLedgerStore {
 return {
  async get(key: string): Promise<string | null> {
   const object = await bucket.get(key);
   if (!object) return null;
   return object.text();
  },
  async put(key: string, value: string): Promise<void> {
   await bucket.put(key, value, {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
   });
  },
  async list(prefix: string): Promise<string[]> {
   const keys: string[] = [];
   let cursor: string | undefined;
   do {
    const page = await bucket.list({ prefix, cursor });
    for (const item of page.objects) keys.push(item.key);
    cursor = page.truncated ? page.cursor : undefined;
   } while (cursor);
   return keys;
  },
 };
}

export function createMemoryLedgerStore(
 initial: Record<string, string> = {}
): DeletionLedgerStore & { rawMap: Map<string, string>; dump(): Record<string, string> } {
 const rawMap = new Map<string, string>(Object.entries(initial));
 return {
  rawMap,
  async get(key: string): Promise<string | null> {
   return rawMap.has(key) ? rawMap.get(key)! : null;
  },
  async put(key: string, value: string): Promise<void> {
   rawMap.set(key, value);
  },
  async list(prefix: string): Promise<string[]> {
   return Array.from(rawMap.keys())
    .filter(k => k.startsWith(prefix))
    .sort((a, b) => a.localeCompare(b, 'en'));
  },
  dump(): Record<string, string> {
   return Object.fromEntries(Array.from(rawMap.entries()).sort(([a], [b]) => a.localeCompare(b, 'en')));
  },
 };
}
