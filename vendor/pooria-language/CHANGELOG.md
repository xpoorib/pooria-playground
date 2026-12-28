# Changelog

All notable changes to POORIA are recorded here. The project is
pre-1.0 (`por --version` → `pooria 0.1.0`); there are **no published
releases**, and the compatibility policy for the pre-1.0 period is
spec §13. History before this pull request lives in merged PRs
#1–#14 and is summarized in `docs/PHASE_TRACKER.md`.

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Entries are only written once a change is verified by the test suites
(`make test`, `make test-asan`) and by CI on all three platform
families.

## [Unreleased] — open as PR #18

### Added

- **Official package registry** (`registry/` in this repository): static
  tree (`index.json`, package/versions metadata, `.ppkg` artifacts) for
  `por install … --registry https://raw.githubusercontent.com/xpoorib/pooria-language/main/registry`;
  validated with `por validate` and installed end-to-end in a fresh
  project (install → `por verify` → run).
- **Real packages**: `framework` 0.1.0 (pooria-framework),
  `pooriadb` 0.1.0 (pooria-db), `ecosystem` 0.1.0 (pooria-ecosystem),
  packed by `por publish`; release `packages-0.1.0` published with
  honest per-package requirements (stock toolchain vs native-linked
  builds).


- **Web framework** (spec §12.12, `lib/Web.pooria`): routing with
  `:params`, middleware chains, static files, response helpers,
  CORS, request limits (16 KB / 1 MB / 5 s → 431/413/408),
  method-aware dispatch (405 + `Allow`). Live round-trip test in
  `tests/integration.sh` (`web-live-roundtrip`).
- **REST API layer** (spec §12.13, `lib/API.pooria`): success/error
  envelopes, body validation (`body_object/missing_fields/require`),
  path/query helpers, `API.errors()` middleware (kind `json` and
  `API: ` prefixed faults → 400, else 500 without killing the
  server).
- **Database in the stdlib** (spec §12.14, `lib/DB.pooria`): the
  database-readiness engine promoted to `use DB.` — pages, hash
  index, records v1, WAL recovery, transactions, `DB.keys`
  enumeration, and **cross-process safety**: `open` takes an
  exclusive advisory lock on `path + ".lock"` (spec §12.5,
  `Files.lock/unlock`) plus a same-process double-open guard.
- **`examples/api-readiness/`**: complete JSON CRUD API server on
  Web + API + DB, driven end-to-end by a real HTTP client in
  `tests/integration.sh` (`api-crud`, exact 12-line transcript).
- **Advisory file locks** (spec §12.5): `Files.lock(path, timeout_ms)`
  / `Files.unlock(path)` — POSIX `fcntl` + Windows `LockFileEx`,
  unit + cross-process conflict tests.

### Fixed

- **Sema: captured locals boxed as the wrong variable** —
  `Binding.param_idx` was left `0` by `memset`, so a captured local
  set `param_captured[0]`, the prologue boxed parameter 0, and the
  local double-boxed (runtime `Cell` leaks in closures). Regression
  spec case `7 capture param-local box`.
- **DB: update/delete corrupted sibling keys on the same page** —
  `page_delete` rebuilds the page and shifts later records while
  their index entries still pointed at the old slots; `put`/`delete`
  now re-point the moved entries. Regression spec case
  `12.14 siblings survive update and delete`.
- **Web: route matching ignored the HTTP method** — the first path
  match won even when its method differed (GET shadowed POST on the
  same path); exact-method matches now win and path-only matches
  return 405 with `Allow`.

- **Byte buffers** (spec §12.10): `Binary.zeros/append/slice/
  concat/copy/equal/compare` over validated `List[Int]` (16 Mi cap,
  out-of-range slices fault, design trade-off documented in spec).
- **Encoding module** (spec §12.11, 12th stdlib module): strict
  canonical RFC 4648 base64 (`base64_encode/decode`) plus
  `hex_encode/hex_decode`.
- **Cross-process persistence proof**: `persist_write.pooria` →
  `persist_read.pooria` (separate `por run` processes) asserting
  reopen + WAL recovery + record/page validation;
  `examples/database-readiness/` now gated by `tests/examples.sh`.
- **Record format v1 version byte** in the database-readiness
  example (`[ver u8][klen][vlen][key][value][crc32]`; unknown
  versions rejected).
- **`binrec` fuzz target** (8th): CRC-32, strict base64, record
  header bounds math, fixed-width int decode under adversarial
  bytes; six corpus seeds; in smoke + libFuzzer CI.

### Fixed

- `fs_temp_dir` now always returns an **absolute** path (a relative
  `TMPDIR` used to scatter `pooria-tmp-*` directories into the
  working directory); POSIX falls back to `/tmp` before the working
  directory. Regression test sets `TMPDIR=.`.
- `bin_zeros` → `Binary.bytes_list` NULL-deref segfault (caught by
  the new spec case before release).

- **Binary module** (spec §12.10): byte buffers as validated
  `List[Int]`, random-access file handles (`open/read/read_at/
  write/write_at/seek/tell/truncate/flush/sync/size/close`) with
  use-after-close faults, explicit-endian `encode/decode` for
  signed/unsigned 1/2/4/8-byte integers and f32/f64, CRC-32 (IEEE
  vector verified), strict UTF-8 bytes/text conversion, and hex.
  Bounds: 4 MiB/read, 64 MiB/write, 64 handles. New `Binary`
  stdlib module (11th); `src/binio.{h,c}`. ASan caught and fixed a
  `str_new` literal overrun in `to_hex`.
- **Database readiness example** (`examples/database-readiness/`):
  slotted 4 KiB pages with CRC, length-prefixed records, persistent
  key-value store, 64-bucket hash index, transactions with
  commit/rollback (index ops stashed transactionally), append-only
  WAL with redo recovery + torn-tail truncation, integrity scan that
  detects injected corruption. 8 POORIA modules; the demo prints all
  proofs and is asserted byte-exact by integration `db-readiness`
  (integration 98 → 106).
- **Ecosystem readiness audit**:
  `docs/POORIA_ECOSYSTEM_READINESS_AUDIT.md` — verified status,
  risks, and prioritized plan for the framework/database/API
  readiness mission.
- **Filesystem expansion** (`6c00f3b`): `Files.copy/move/rmdir/
  normalize/temp_file/temp_dir/cwd/mtime` (+14 natives, `lib/Files.pooria`,
  spec §12.5 rewritten). Temp dirs are `0700` under `$TMPDIR`/`TEMP`.
- **JSON module** (`3f28f31`): `JSON.parse/stringify/
  stringify_pretty/valid`, `Conversion.expect_list/expect_map`, and
  dynamic reads through `Any` (spec §12.8; unit 506 → 523).
- **TCP + HTTP client** (`496ae73`): `Net.tcp_listen/connect/accept/
  send/recv/close/set_timeout/local_port` and `HTTP.get/post/put/
  delete`/`http_request` (spec §12.9; `src/net.c`, `src/http.c`).
  Blocking sockets with millisecond timeouts; scheme allow-list
  (`http`, `https`, `file`); curl argv never passes through a shell.
- **`Conversion.expect_func`** (`47ea7cf`, spec §12.7) enabling
  typed callback tables.
- **Framework-readiness PoC** (`47ea7cf`):
  `examples/framework-readiness/` — config, router, middleware,
  handlers, and app in pure POORIA; live-verified (200/201/400/404/
  405, middleware header, config precedence, clean exit).
- **Real CLI tools** (`bbcdba4`): `por lint` (diagnostics + CRLF/
  trailing whitespace/tabs + fmt drift, exit 0/1/2), `por doc`
  (signature Markdown, stdout/`-o`), `por clean` (recursive `*.pbc`
  only, symlinks never followed).
- **Generic declarations** (spec §5.9): `type Box[T] { … }` and
  `function f[T](…) …` with unification-based inference for record
  literals and calls, substituted member/field typing, invariant
  type arguments for mutable records, and full runtime erasure
  (bytecode unchanged). Parser rejects reserved/duplicate parameter
  names; formatter round-trips `[T]` lists. Unit 555 → **589**,
  integration 88 → **93**, spec 66 → **75**. Not in 0.1: constraints,
  explicit call-site arguments, generic anonymous functions (§10).
- **Security documentation** (`8b6e85a`): root `SECURITY.md` with a
  threat model, evidence-linked enforced properties, and explicit
  non-claims.
- **Framework evidence set** (`54b8a1f`, `88fa739`):
  `docs/FRAMEWORK_READINESS_AUDIT.md` (32 subsystems classified) and
  `docs/FRAMEWORK_COMPATIBILITY.md` (15 capabilities; every example
  `por check`-verified against this tree).

### Fixed

- **Milestone-2 hardening** (`e139090`): symlink-safe directory
  walks for `fmt`/`test`, atomic `fmt` writes, bounded `.pbc` reads
  (`POR_PBC_MAX_FILE`), safe bytecode loading guards, and
  `test_fs_io_safety`.
- **`por doc` heap-buffer-overflow** (`bbcdba4`): line splitter did
  not NUL-terminate its `por_alloc` buffer (found by ASan).
- **Windows CRT build** (`8b9e934`): `fsync`/`fchmod` shims
  (`_commit` / no-op) — atomic writes never compiled on MSYS2 before.
- **Windows `fs_normalize`** (`ef6601c`): the backslash-folding loop
  omitted the NUL terminator, parsing stack garbage into results
  (10 failing checks on MSYS2; POSIX path unaffected).
- **macOS suite check** (`add088a`): BSD `wc -l` pads with spaces —
  stripped before comparison in `fmt-atomic-readonly`.
- **Unit test cases** (`ec1aaba`): two `sema_ok` cases glued by a
  missing comma split into self-contained cases (unit 554 → 555).
- **VS Code fixtures** (`6b02b96`): regenerated `vscode/lib/` and
  `stdlib.json` after `lib/*.pooria` expansion (10 modules / 172
  symbols).

### Changed

- **CI visibility** (`1e9e107`, `364b4d6`, `5f6ace4`): Windows Build
  and macOS Build/Tests steps now emit `::error::` annotations from
  the **last 8 lines** of each suite log (GitHub caps annotations at
  10 per step), so platform failures are diagnosable from the API.
- **Test instrumentation** (`ec1aaba`, `94da176`): unit stdout is
  unbuffered with a `RUN()` marker per test and sub-case markers in
  the hardening suite — a platform failure names its test.

### Documentation

- Spec updates: §12.5 (Files), §12.7 (`expect_func`), §12.8 (JSON),
  §12.9 (Networking); `docs/STATUS.md` and
  `docs/IMPLEMENTATION_STATUS.md` rows synced with shipped tools;
  `docs/PHASE_TRACKER.md` session log through this batch.

### Test results at this revision (local, `make test` rc=0)

unit **650/0** · pkg **149/0** · integration **113/113** · package
**69/69** · examples **25/25** · spec **99/99** · fuzz **8/8** ·
`make test-asan` rc=0 (leaks on) · VS Code `npm test` 89 passing
(12 modules/234 symbols). (2026-12-16, binary/persistence
milestone; CI history: PRs #15/#16 green 7/7.)

[Unreleased]: https://github.com/xpoorib/pooria-language/compare/main...arena/e7904d41-pooria-language
