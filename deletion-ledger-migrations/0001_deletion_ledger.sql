CREATE TABLE ledger_objects (
 object_key TEXT PRIMARY KEY,
 content TEXT NOT NULL,
 digest TEXT NOT NULL CHECK(length(digest)=64)
) STRICT;

CREATE TABLE ledger_checkpoints (
 sequence INTEGER PRIMARY KEY CHECK(sequence>=0),
 digest TEXT NOT NULL UNIQUE CHECK(length(digest)=64),
 content TEXT NOT NULL
) STRICT;

CREATE TRIGGER ledger_objects_immutable_update BEFORE UPDATE ON ledger_objects
BEGIN SELECT RAISE(ABORT, 'ledger object is immutable'); END;
CREATE TRIGGER ledger_objects_immutable_delete BEFORE DELETE ON ledger_objects
BEGIN SELECT RAISE(ABORT, 'ledger object is immutable'); END;
CREATE TRIGGER ledger_checkpoints_immutable_update BEFORE UPDATE ON ledger_checkpoints
BEGIN SELECT RAISE(ABORT, 'ledger checkpoint is immutable'); END;
CREATE TRIGGER ledger_checkpoints_immutable_delete BEFORE DELETE ON ledger_checkpoints
BEGIN SELECT RAISE(ABORT, 'ledger checkpoint is immutable'); END;
