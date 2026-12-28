# POORIA Ecosystem Readiness Audit

**Date:** 2026-12-13 · **Branch:** `arena/e7904d41-pooria-language` ·
**Baseline:** `main` at `b4ca5b5` (PR #15 merged) · local `make test`
rc=0 — unit **589/0**, pkg **149/0**, integration **93/93**, package
**69/69**, examples **15/15**, spec **75/75**; `make test-asan` rc=0;
CI 7/7 (Ubuntu GCC/Clang, Windows MSYS2 UCRT64, macOS, ASan/UBSan
+leaks, libFuzzer, VS Code) at `9264361` and at `6ec05ec`.

Every status below was verified against executable code in this
repository, not against documentation claims. Labels:
**Implemented+Tested** / **Partial** / **Missing** / **Blocked**.

## 1. Current implementation status (verified)

| Subsystem | Status | Evidence |
|---|---|---|
| Lexer/parser (records, generics §5.9, modules, closures) | Implemented+Tested | unit parse suites; spec 75/75 |
| Type system: inference, assignability, Result/Error, Any rules | Implemented+Tested | unit sema batteries; spec §5.1–§5.9 |
| Generic types/functions (erased, invariant, §5.9) | Implemented+Tested | unit 589; integration `generics*`; spec §5.9 |
| Generic constraints / traits / interfaces | **Missing** | spec §10; design note only |
| Enums / ADTs / pattern matching | **Missing** (records + rescue cover common cases) | spec §10 |
| Bytecode + verifier + module loader | Implemented+Tested | pkg suite; fuzz 7/7 |
| GC (mark-sweep, single-threaded) | Implemented+Tested | unit; ASan+leaks |
| Async/threads/channels | **Missing** | `docs/ASYNC_RUNTIME.md` |
| Text file I/O (`Files`, atomic write, temp files) | Implemented+Tested | unit `test_fs_io_safety`; spec §12.5 |
| **Binary I/O (seek/read/write/encode)** | Implemented+Tested | spec §12.10; unit `test_binio`; integration `binary-*`; spec §12.10 cases |
| Database foundations (pages/KV/index/tx/WAL/recovery) | Implemented+Tested (readiness example) | `examples/database-readiness/` demo, integration `db-readiness` |
| JSON | Implemented+Tested | spec §12.8 |
| TCP sockets + HTTP client (`Net`, `HTTP`) | Implemented+Tested | spec §12.9; integration HTTP fixtures |
| HTTP server primitives | Partial — `Net.tcp_*` only; no method table, no HEAD/OPTIONS, no limits | PoC `examples/framework-readiness` |
| HTTPS/TLS | **Blocked** (no TLS implementation; `https://` rejected) | `docs/NETWORKING.md` |
| UDP / DNS module | **Missing** | spec §12.9 |
| Stdlib surface | 10 modules / 90 natives; missing Binary, Path, Crypto, Encoding, Testing, Process | `lib/`, `stdlib_gen.c` |
| Package manager (init/install/verify/publish, lockfiles, integrity) | Implemented+Tested | tests/package.sh 69/69 |
| Package signing / publisher authenticity | **Missing** | checksums only — documented |
| CLI (`build/run/check/test/fmt/lint/doc/clean/package`) | Implemented+Tested | integration 93/93 |
| `por lsp` / `por dbg` | Honest stubs (exit 2, message) | integration; `docs/DEVELOPER_TOOLING.md` |
| Fuzzing | Partial — PBC + zip parse; **not** zip extract-to-disk | `fuzz/` |
| CI cross-platform | 7/7 green | `.github/workflows` |

## 2. Verified capabilities (safe to build on)

- **Static typing with real diagnostics** — no `Any` escape hatches in
  library signatures; conversions are explicit (`Conversion.expect_*`).
- **Generics (§5.9)** — parametric records/functions, unification
  inference, invariant arguments, full erasure; bytecode verifier and
  GC unchanged by design.
- **Records + closures + function types** — enough for routing tables,
  middleware stacks, and DI containers.
- **Files** — atomic replace (mkstemp+fsync+rename), temp files
  (0700), copy/move/remove_all (symlink-safe), size/mtime.
- **Networking** — TCP connect/listen/accept/send/recv with timeouts,
  HTTP client with scheme allow-list, response headers/status/body.
- **JSON** — parse/dump with catchable faults, dynamic reads through
  `Any` (spec §12.8).
- **Package integrity** — sha-256 lockfiles, offline replay,
  `por verify`.
- **Testing** — `por test` runner (`*_test.pooria`, `--json`, exit 0/1/2),
  589-check unit suite, 93 integration checks, 75 spec cases, ASan+
  leak CI job.

## 3. Missing capabilities (priority order for this mission)

1. **Binary I/O** (§4) — the single blocker for database work:
   byte arrays, seek/tell/truncate, explicit-endian encode/decode,
   durable flush, checksums.
2. **Database readiness example** — pages, records, KV store, index,
   transactions, WAL, recovery (`examples/database-readiness/`).
3. **HTTP server foundation in-library** — method dispatch
   (GET/POST/PUT/PATCH/DELETE/HEAD/OPTIONS), request parsing with
   size limits, graceful shutdown, connection lifecycle.
4. **API readiness example** — REST CRUD + validation + middleware +
   integration tests (`examples/api-readiness/`).
5. **Framework readiness integration tests** — the PoC runs a server
   but has no automated test harness in-repo.
6. **Concurrency foundation** — if threads cannot be delivered
   safely, document staged foundations; never claim concurrent
   serving without tests.
7. **Stdlib gaps** — Path, Encoding (hex/base64), Testing helpers,
   Process/env; Crypto only via established implementations (none
   available in-tree today → document as blocked, do not invent).
8. **Zip extract-to-disk fuzzing** and boundary fuzzing for binary
   decoders.
9. **Package signing** — distinguish integrity (done) from publisher
   authenticity (not done).
10. **Traits/interfaces, constraints** — only with a coherent model
    and tests; otherwise remain honestly Missing.

## 4. Security and reliability risks (open)

- **Zip extract-to-disk path unfuzzed** (parse-only fuzzing exists);
  path/symlink traversal logic is tested but not fuzzed.
- **No TLS** — any future HTTPS claim requires a real maintained
  library (OpenSSL optional-native) or platform integration.
- **Single-threaded runtime** — no data races possible today, but
  also no concurrency; any thread work must re-audit GC rooting.
- **Handle-style APIs** (sockets, future file handles) rely on
  validation at each call — use-after-close must fault, never crash
  (regression-tested for sockets; to be added for file handles).
- **Resource limits** — read sizes, JSON depth, HTTP sizes are
  bounded; new binary APIs must keep explicit bounds (≤4 MiB per
  read, ≤64 MiB per write) to bound memory.
- `por run` is not a sandbox (documented); package scripts are not
  executed by the toolchain.

## 5. Architectural limitations

- Erased generics: no runtime reification, no constraints, no
  explicit call-site type arguments (spec §5.9/§10).
- Single-threaded GC; no task scheduler.
- Bytecode version 1; changes require a version bump + migration.
- MSVC unsupported (MSYS2 UCRT64 is the Windows target); no32-bit
  targets; Linguist ignores `.pooria` (≤2000 files/yr cap).
- HTTP server must be written in POORIA on top of `Net.tcp_*`
  (no `exec`, single-threaded accept loop is fine for readiness).

## 6. Dependencies and platform requirements

- **Build:** C11 compiler (GCC/Clang), `make`, libm only. No Python/
  JS at runtime; Node only for VS Code extension tests.
- **Platforms verified by CI:** Ubuntu (GCC, Clang), Windows MSYS2
  UCRT64, macOS; ASan/UBSan+leak and libFuzzer jobs on Ubuntu.
- **System SQLite unavailable** (probed) — database example must be
  pure POORIA (which is the requirement anyway).
- **TLS:** no library present; adding one needs owner approval
  (optional native dependency policy).

## 7. Prioritized implementation plan

| # | Work | Proof required |
|---|---|---|
| P1 | ~~Binary I/O module~~ **done** (`Binary.*`, spec §12.10) | unit 625/0 · integration 98/98 · spec 88/88 · ASan green |
| P2 | ~~`examples/database-readiness/`~~ **done** (pages, records, KV, index, tx, WAL, recovery, integrity) | demo prints all 8 proofs + torn-tail + corruption detection; integration `db-readiness` 106/106 |
| P3 | In-library HTTP server foundation (method table, parser limits, lifecycle) | multi-method server tests in integration.sh |
| P4 | `examples/framework-readiness/` automated integration tests | scripted client suite, added to tests/examples or CI |
| P5 | `examples/api-readiness/` REST CRUD + validation + versioning | real HTTP requests against the running server |
| P6 | Concurrency foundation decision + documentation | tested foundations or explicit blockers doc |
| P7 | Stdlib additions (Path, Encoding, Testing) + docs | per-module tests + spec sections |
| P8 | Zip extract-to-disk fuzz + binary-decoder fuzz targets | new seeds run under ASan job |
| P9 | Docs/STATUS/README/ROADMAP sync + three readiness audits | one authoritative status source |
| P10 | Final report with three readiness verdicts | evidence table with exact numbers |

Status labels in `docs/STATUS.md`, `ROADMAP.md`, and this file must be
updated as each item lands. A function declaration without a passing
test never counts as Implemented.
