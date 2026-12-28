# POORIA database (`lib/DB.pooria`, spec §12.14)

A persistent key-value store written in POORIA itself: 4096-byte
slotted pages, a 64-bucket hash index, CRC-protected records, a
write-ahead log, and single-transaction buffering. **Storage
readiness — not a DBMS** (no queries, no cursors, no concurrency
inside one process).

```pooria
use DB.

let db be DB.open("/tmp/my.db").       # creates or recovers; takes the lock
DB.put(db, "greeting", Binary.str_bytes("hi")).
let hit be DB.get(db, "greeting").     # [1, bytes] | [0, []] | [-1, []]
print(to_text(Conversion.expect_int(hit[0]))).
DB.close(db).                          # flush + release the lock
```

## API

| call | result |
|---|---|
| `DB.open(path)` | open/create + recover; raises if locked elsewhere or already open here |
| `DB.close(db)` | flush, release lock and registry entry |
| `DB.put(db, key, val_bytes)` | `Bool` (false = record doesn't fit a page) |
| `DB.get(db, key)` | `[1, value]`, `[0, []]`, or `[-1, []]` (corrupt) |
| `DB.delete(db, key)` | `Bool` |
| `DB.keys(db)` | every key, sorted — reads the **committed** index |
| `DB.begin/commit/rollback(db)` | one transaction at a time; calls outside raise |
| `DB.integrity(db)` | `[ok_pages, bad_pages]` |
| `DB.last_recovery` | page images replayed by the last `open` |

Values are byte lists: `Binary.str_bytes(s)` / `Binary.bytes_str(b)`
convert text; `JSON.stringify` + `Binary.str_bytes` stores JSON.

## Process safety (spec §12.5 + §12.14)

- `open` takes an **exclusive advisory lock** on `path + ".lock"`
  (`Files.lock`, 2 s timeout) and raises
  `"DB: database is locked by another process: …"` on conflict.
- A second `open` of the same path **in this process** raises
  `"DB: already open in this process: …"` — no shared handles.
- `close` releases both. Concurrent writers are rejected, never
  queued. Lock files are never deleted.

## Transactions and durability

`begin` buffers page images in memory and stashes index ops;
`commit` writes the WAL **first** (durable), then applies the index,
then the pages — redo order; `rollback` discards everything.
`open` replays committed WAL images, truncates a torn tail, and
reports the count via `last_recovery`.

Update/delete rebuild the affected page and re-point the index
entries of every record the rebuild moves, so sibling keys on the
same page stay reachable.

## What is NOT here (read before relying on it)

- **No queries, scans-by-condition, or secondary indexes** —
  `DB.keys` + `DB.get` is the read model.
- No in-process concurrency (single-threaded engine, one tx at a
  time); cross-process access is rejected by the lock.
- One writer per database file, ever, across processes.
- No SQL, no SQLite (vendoring SQLite would need explicit owner
  approval — see `docs/DATABASE_CONNECTIVITY.md`).
- Durability assumes the OS honors `fsync` (`Binary.sync`);
  crash-safety is WAL-based but untested against power loss.

## Formats (documented in `lib/DB.pooria` and the example README)

- **Page**: 4096 B — header (magic, page no, slot count, record
  area end), slot directory up, records packed from the end,
  CRC-32 over the page.
- **Record v1**: `[ver u8=1][klen u16][vlen u16][key][value][crc32]`.
- **WAL**: `[lsn][type][page][len][payload][crc]`; commit = WAL
  entry + fsync before any page write.

## Evidence

- spec §12.14 cases: round trip + reopen, tx rollback, corrupt
  record rejected, double-open fault, tx guards, sibling
  update/delete integrity (`tests/spec.sh`)
- cross-process proof: `db-persist-write` → `db-persist-read` and
  the lock conflict test (`tests/integration.sh`)
- `examples/database-readiness/` — the full proof transcript
