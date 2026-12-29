"""Owner-only, network-isolated test restore of THREE reread immutable ciphertexts.
No plaintext files, no online restore, no cloud credentials, no receipt signing.
"""
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import stat
import subprocess
import sys
import time

TARGETS = (
    ('DB', 'rooz-staging', '025e94e3-8371-4dd3-8d61-b5f32070f355'),
    ('DELETION_LEDGER_DB', 'rooz-staging-deletion-ledger', '535acfcb-8760-420b-9461-694961d5d39d'),
    ('DELETION_CHECKPOINT_DB', 'rooz-staging-deletion-checkpoint', '76a6e43e-be4f-4aed-944b-9221cad91c4e'),
)
SCHEMA = """SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' AND tbl_name NOT GLOB '_cf_*' AND sql IS NOT NULL ORDER BY type COLLATE BINARY,name COLLATE BINARY"""
MAX = 128 * 1024 * 1024
def check(ok):
    if not ok:
        raise ValueError("offline verification failed")

def sha(data):
    return hashlib.sha256(data).hexdigest()

def verify_sql(data):
    check(0 < len(data) <= MAX)
    conn = sqlite3.connect(':memory:')
    try:
        conn.execute('PRAGMA temp_store=MEMORY')
        conn.execute('PRAGMA trusted_schema=OFF')
        def allow(op, a, b, db, source):
            if op in (sqlite3.SQLITE_ATTACH, sqlite3.SQLITE_DETACH,
                      sqlite3.SQLITE_CREATE_VTABLE, sqlite3.SQLITE_DROP_VTABLE):
                return sqlite3.SQLITE_DENY
            if op == sqlite3.SQLITE_FUNCTION and (b or '').lower() in ('load_extension','readfile','writefile'):
                return sqlite3.SQLITE_DENY
            if op == sqlite3.SQLITE_PRAGMA and (a or '').lower() not in ('foreign_keys','defer_foreign_keys'):
                return sqlite3.SQLITE_DENY
            return sqlite3.SQLITE_OK
        until = time.monotonic() + 90
        conn.set_progress_handler(lambda: int(time.monotonic() >= until), 20000)
        conn.set_authorizer(allow)
        conn.executescript(data.decode('utf-8'))
        conn.commit()
        conn.set_authorizer(None)
        conn.execute('PRAGMA query_only=ON')
        check(conn.execute('PRAGMA integrity_check').fetchall() == [('ok',)])
        check(conn.execute('PRAGMA foreign_key_check').fetchone() is None)
        schema = conn.execute(SCHEMA).fetchall()
        tables = [r[1] for r in schema if r[0] == 'table']
        check(0 < len(tables) <= 100 and 'd1_migrations' in tables)
        check(all(re.fullmatch('[A-Za-z_][A-Za-z0-9_]{0,127}', n) for n in tables))
        counts = [conn.execute('SELECT COUNT(*) FROM "' + n + '"').fetchone()[0] for n in tables]
        applied = [r[0] for r in conn.execute('SELECT name FROM d1_migrations ORDER BY id')]
        check(all(re.fullmatch(r'\d{4}_[a-z0-9_]+\.sql', n, re.ASCII) for n in applied))
        return sha(json.dumps([schema,counts], ensure_ascii=False, separators=(',',':')).encode('utf-8')), applied
    finally:
        conn.close()

def read_private(file, limit):
    with os.fdopen(os.open(file, os.O_RDONLY | os.O_NOFOLLOW), 'rb') as f:
        st = os.fstat(f.fileno())
        check(stat.S_ISREG(st.st_mode) and st.st_size <= limit and not st.st_mode & 0o077)
        return f.read(limit + 1)

def main():
    check(sys.argv[1:] == ['--verify-immutable-reread'])
    directory = Path(os.environ['ROOZ_OFFLINE_RESTORED_PARENT']).resolve(strict=True)
    here = Path(__file__).resolve().parents[2]
    check(directory != here and here not in directory.parents and directory.is_dir() and not directory.stat().st_mode & 0o077)
    raw = read_private(directory/'capture.json', 32768)
    check(sha(raw) == os.environ['ROOZ_EXPECTED_CAPTURE_SHA256'])
    data = json.loads(raw)
    check(data['kind'] == 'rooz.d1.capture.v1' and data['account'] == 'ab5fe0581d2bc199e6550ddaaef27565'
          and data['worker'] == 'rooz-staging' and len(data['databases']) == len(TARGETS))
    evidence = []
    for (binding,name,dbid), d in zip(TARGETS, data['databases']):
        check((d['binding'],d['name'],d['id']) == (binding,name,dbid))
        encrypted = read_private(directory/(binding+'.sql.age'), MAX + 512*1024)
        check(sha(encrypted) == d['cipherSha256'])
        # Verify age's exit status BEFORE SQLite sees any plaintext. Never use a shell or a sqlite CLI.
        p = subprocess.run(['age','-d','-i',os.environ['ROOZ_OFFLINE_AGE_IDENTITY']],
                           input=encrypted,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                           env={'PATH':os.environ['PATH'],'LANG':'C'},timeout=75,check=True)
        check(sha(p.stdout) == d['sourceSqlSha256'])
        restored, applied = verify_sql(p.stdout)
        check(restored == d['sourceInventorySha256'] and applied == d['applied'])
        evidence.append({'binding': binding, 'id': dbid, 'applied':applied,
            'restore': {'method':'off-provider-immutable-reread-age-decrypt-offline-sqlite',
            'recoveredCipherSha256':sha(encrypted),'integrity':'ok','foreignKeys':0,
            'sourceInventorySha256':d['sourceInventorySha256'],'restoredInventorySha256':restored}})
    now = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
    out = {'kind':'rooz.d1.offline-drill.v1','captureSha256':sha(raw),'verifiedAt':now,'databases':evidence}
    with os.fdopen(os.open(directory/'restore.json', os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW, 0o600), 'w') as f:
        json.dump(out, f)
    print('Verified three local decrypts, SQL bytes, inventories, migration ledgers, integrity and foreign keys. No cloud restore.')

if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('Offline restore refused; no receipt or migration authorization.', file=sys.stderr)
        sys.exit(1)
