import { DeletionLedgerError, type DeletionLedgerReader, type DeletionLedgerStore, type LedgerObject } from './account-deletion-ledger';

const manifestKey = 'manifest.json';
const manifestMaxBytes = 512 * 1024;
const encoder = new TextEncoder();

type Checkpoint = { sequence: number; digest: string; content: string };

async function digest(content: string) {
 const hash = await crypto.subtle.digest('SHA-256', encoder.encode(content));
 return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

function checkpointError() {
 return new DeletionLedgerError('LEDGER_CHECKPOINT_MISMATCH', 'The independent D1 ledger checkpoints disagree.');
}

function latestStatement(db: D1Database) {
 return db.prepare('SELECT sequence,digest,content FROM ledger_checkpoints ORDER BY sequence DESC LIMIT 1');
}

function latest(db: D1Database) {
 return latestStatement(db).first<Checkpoint>();
}

function readObjectStatement(db: D1Database, key: string) {
 return db.prepare('SELECT content AS value,digest AS etag FROM ledger_objects WHERE object_key=?').bind(key);
}

function readObject(db: D1Database, key: string) {
 return readObjectStatement(db, key).first<LedgerObject>();
}

function checkedBatch<T>(results: D1Result<unknown>[], size: number, entry: number): T | null {
 if (!Array.isArray(results) || results.length !== size ||
     results.some(result => result?.success !== true || !Array.isArray(result.results)) ||
     results[entry].results.length > 1) throw checkpointError();
 const row = results[entry].results[0];
 if (results[entry].results.length && (!row || typeof row !== 'object' || Array.isArray(row))) throw checkpointError();
 return (row as T | undefined) ?? null;
}

function validCheckpoint(head: Checkpoint) {
 return Number.isSafeInteger(head.sequence) && head.sequence >= 0 &&
  typeof head.digest === 'string' && /^[a-f0-9]{64}$/.test(head.digest) && typeof head.content === 'string';
}

async function verifySnapshot(head: Checkpoint, staged: LedgerObject | null) {
 if (!validCheckpoint(head) || staged?.value !== head.content || staged.etag !== head.digest ||
   await digest(head.content) !== head.digest) throw checkpointError();
}

async function putImmutable(db: D1Database, key: string, content: string, checksum: string) {
 const inserted = await db.prepare('INSERT INTO ledger_objects(object_key,content,digest) VALUES(?,?,?) ON CONFLICT(object_key) DO NOTHING RETURNING digest')
  .bind(key, content, checksum).first<{ digest: string }>();
 if (inserted) return;
 const existing = await readObject(db, key);
 if (existing?.etag !== checksum || existing.value !== content) throw checkpointError();
}

async function listObjects(db: D1Database, prefix: string) {
 const result: string[] = [];
 let cursor = '';
 for (;;) {
  const page = await db.prepare(
   'SELECT object_key FROM ledger_objects WHERE object_key>? AND object_key LIKE ? ORDER BY object_key LIMIT 200'
  ).bind(cursor, prefix + '%').all<{ object_key: string }>();
  const keys = page.results.map(row => row.object_key);
  result.push(...keys);
  if (keys.length < 200) return result;
  cursor = keys[keys.length - 1];
 }
}

async function verifyWitness(records: D1Database, backup: D1Database, head: Checkpoint) {
 // The snapshot and witnessed tip must come from the same record-side observation.
 const observed = await records.batch([
  readObjectStatement(records, 'snapshots/' + head.digest),
  latestStatement(records),
 ]);
 const staged = checkedBatch<LedgerObject>(observed, 2, 0);
 const witness = checkedBatch<Checkpoint>(observed, 2, 1);
 await verifySnapshot(head, staged);
 if (witness && !validCheckpoint(witness)) throw checkpointError();
 if (witness && witness.sequence > head.sequence) return false;
 if (witness?.sequence === head.sequence) {
  if (witness.digest !== head.digest) throw checkpointError();
  return true;
 }
 if (witness) {
  const prior = await backup.prepare('SELECT digest FROM ledger_checkpoints WHERE sequence=?')
   .bind(witness.sequence).first<{ digest: string }>();
  if (prior?.digest !== witness.digest) throw checkpointError();
 }
 const mirrored = await records.batch([
  records.prepare('INSERT INTO ledger_checkpoints(sequence,digest,content) VALUES(?,?,?) ON CONFLICT(sequence) DO NOTHING')
   .bind(head.sequence, head.digest, head.content),
  records.prepare('SELECT digest FROM ledger_checkpoints WHERE sequence=?').bind(head.sequence),
 ]);
 if (checkedBatch(mirrored, 2, 0) !== null) throw checkpointError();
 const accepted = checkedBatch<{ digest: string }>(mirrored, 2, 1);
 if (accepted?.digest !== head.digest) throw checkpointError();
 return true;
}

async function readHead(records: D1Database, backup: D1Database): Promise<Checkpoint | null> {
 for (let attempt = 0; attempt < 3; attempt++) {
  const head = await latest(backup);
  if (!head) {
   if (await latest(records)) throw checkpointError();
   return null;
  }
  if (await verifyWitness(records, backup, head)) return head;
 }
 throw checkpointError();
}

async function publish(records: D1Database, backup: D1Database, value: string, expected: string | null) {
 if (encoder.encode(value).length > manifestMaxBytes) {
  throw new DeletionLedgerError('LEDGER_WRITE_CONFLICT', 'Deletion manifest is at its configured storage limit.');
 }
 const { sequence } = JSON.parse(value) as { sequence?: number };
 if (sequence === undefined || !Number.isSafeInteger(sequence) || sequence < 0) throw checkpointError();
 const checksum = await digest(value);
 await putImmutable(records, 'snapshots/' + checksum, value, checksum);
 const published = await backup.prepare(
  'INSERT INTO ledger_checkpoints(sequence,digest,content) ' +
  'SELECT ?,?,? WHERE COALESCE((SELECT digest FROM ledger_checkpoints ORDER BY sequence DESC LIMIT 1),\'\')=? ' +
  'AND COALESCE((SELECT MAX(sequence) FROM ledger_checkpoints),-1)+1=? ON CONFLICT DO NOTHING RETURNING sequence'
 ).bind(sequence, checksum, value, expected ?? '', sequence).first<{ sequence: number }>();
 // A missing RETURNING row is not itself proof that this CAS lost. A request
 // may have committed but lost its acknowledgement. Independently confirm
 // the candidate sequence, including a newer head winning the read race.
 const head = await readHead(records, backup);
 if (!head || head.sequence < sequence) throw checkpointError();
 let atSequence = head;
 if (head.sequence !== sequence) {
  const historical = await backup.prepare('SELECT sequence,digest,content FROM ledger_checkpoints WHERE sequence=?')
   .bind(sequence).first<Checkpoint>();
  if (!historical || historical.sequence !== sequence) throw checkpointError();
  await verifySnapshot(historical, await readObject(records, 'snapshots/' + historical.digest));
  atSequence = historical;
 }
 if (published) {
  if (published.sequence !== sequence || atSequence.digest !== checksum) throw checkpointError();
  return true;
 }
 // Sequence zero can only be published with a null expected head. A
 // same-content stale update supplying an ETag therefore did not commit.
 if (sequence === 0 && expected !== null) return false;
 if (atSequence.digest === checksum) throw checkpointError();
 return false;
}

export function createD1LedgerStore(records: D1Database, backup: D1Database): DeletionLedgerStore {
 return {
  async get(key) {
   if (key === manifestKey) {
    const head = await readHead(records, backup);
    return head && { value: head.content, etag: head.digest };
   }
   const [record, copy] = await Promise.all([readObject(records, key), readObject(backup, key)]);
   if (!record && !copy) return null;
   if (!record || !copy || record.etag !== copy.etag || record.value !== copy.value) throw checkpointError();
   return record;
  },
  async put(key, value, expected) {
   if (key === manifestKey) return publish(records, backup, value, expected);
   if (expected !== null) return false;
   const checksum = await digest(value);
   await Promise.all([putImmutable(records, key, value, checksum), putImmutable(backup, key, value, checksum)]);
   return true;
  },
  async list(prefix) {
   const [keys, copies] = await Promise.all([listObjects(records, prefix), listObjects(backup, prefix)]);
   return [...new Set([...keys, ...copies])].sort((left, right) => left.localeCompare(right, 'en'));
  },
 };
}

export function createD1LedgerBackupReader(backup: D1Database): DeletionLedgerReader {
 return {
  async get(key) {
   if (key !== manifestKey) return readObject(backup, key);
   const head = await latest(backup);
   return head && { value: head.content, etag: head.digest };
  },
  list: prefix => listObjects(backup, prefix),
 };
}
