# Database connectivity — blocked, not implemented

**Status: Missing (environment-blocked).** No database driver,
SQL API, or connection type exists in POORIA. This document records
the blocker, the decision still open, and the API contract a future
implementation must meet. Nothing here is a claim of support.

## The blocker (verified in this environment)

A SQLite-first driver needs the SQLite library. Probes on the build
machine found:

- no `/usr/include/sqlite3.h` (no development headers),
- no `sqlite3` binary,
- no `pkg-config`.

So the system-library route is unavailable here, and CI would be
equally unable to rely on a preinstalled SQLite on the three platform
families without adding a dependency the project does not control.

## Decision (recorded 2026-12-13): documented-blocked

After probing this environment (no headers, no binary, no
`pkg-config`), the project chooses **documented-blocked** for now:

- POORIA ships **no** database driver and claims **no** database
  support; this document and the readiness audit (row 19) are the
  authoritative statement.
- When a real workload requires SQL, the implementation path is
  **option 1 (vendor the amalgamation)** — a public-domain
  `sqlite3.c`/`sqlite3.h` drop, built with the existing toolchain —
  executed under the contract below, with tests landing in the same
  change. Until that change exists, option 1 is a plan, not a
  feature.
- Choosing silently (or advertising a stub) is not allowed; this
  section and `docs/PHASE_TRACKER.md` carry the decision.

## Feasibility evaluation (2026-12-16, binary milestone)

Question: can a SQLite driver be added without compromising the
project? Comparison of the three routes:

| Route | Portability | Build complexity | Provenance/licensing | Verdict |
|---|---|---|---|---|
| System SQLite (`-lsqlite3`) | fails here (no headers/pkg-config) and would add an undeclared CI dependency on three platforms | low where present | distro-controlled | **rejected** (unreproducible) |
| **Vendored amalgamation** (`sqlite3.c` + `sqlite3.h`, one TU) | excellent: single C89 file compiles with GCC/Clang/MSYS2 UCRT64/macOS with the existing `make` flags; no configure step | medium: Makefile rule + `src/sqlite_driver.c` + `lib/SQL.pooria`; ~9 MB source committed (or fetched by a pinned, checksum-verified script) | SQLite is dual-licensed **public domain / MIT-0** — compatible with this repo's license situation (currently unlicensed, owner decision pending); canonical source is sqlite.org (amalgamation tarball with published SHA-3 sidecars; provenance = record hash in the commit) | **the path**, needs owner approval to vendor |
| No driver | n/a | n/a | n/a | **current state** (documented-blocked) |

Architecture for the proposed separate phase (not started):

1. `src/sqlite_driver.c` — owns `sqlite3*`/`sqlite3_stmt*` behind an
   Int-handle registry exactly like `bin_open` handles (validated
   every call, use-after-close faults); all `sqlite3_*` return codes
   mapped to catchable faults (`kind "sqlite"`, message includes
   `sqlite3_errmsg`); **memory ownership rule**: anything returned to
   POORIA is copied into a `Str`/`List` before the C call that owns
   the buffer returns (`sqlite3_column_text` is copied immediately;
   `sqlite3_finalize`/`close` never race a live POORIA value).
2. `lib/SQL.pooria` — `SQL.connect(path)`, `SQL.prepare`,
   `SQL.bind_int/text/blob/null`, `SQL.step`, `SQL.column_*`,
   `SQL.exec_script`, `SQL.begin/commit/rollback`, `SQL.close`.
   **Binding only**: no API accepts a formatted SQL string with
   interpolated data; `exec` takes literal SQL plus bound params.
3. Tests in the same change: open/prepare/bind/step/finalize,
   transaction commit+rollback, error propagation (busy/malformed),
   blob round trip with NUL bytes, close/reopen, ASan clean; spec
   section + VS Code fixtures regenerated; example under
   `examples/` gated by `tests/examples.sh`.
4. Trigger: an owner-approved phase with the vendored source (or an
   explicit decision to keep the blocker). Until then this section
   is a plan, not a feature.

## Contract a future implementation must satisfy

- **Driver interface first**: connect/exec/query/close (or the
  equivalent POORIA shape) with a documented error kind, so other
  engines could implement the same interface later.
- **Parameter binding only** — user data never reaches SQL by
  string concatenation (the same rule as
  `docs/package-security.md` applies to queries).
- **Every API implemented + tested** before it appears in any
  capability list; spec section, `lib/` module, natives, unit +
  integration tests, and regenerated VS Code fixtures land together.
- Coverage must include: open/prepare/bind/step/finalize paths,
  error propagation as catchable faults, type mapping (Int/Num/
  Text/nil), and an end-to-end round-trip test on all CI platforms.

## What to use today

- **JSON files + `Files`/`JSON`** for configuration and small
  persistence (the pattern used by the framework PoC and the
  package manager's own manifest/lockfile formats).
- External stores over **HTTP** (`HTTP.*`) or **TCP** (`Net.*`)
  when a real datastore is required — with the limits in
  `docs/NETWORKING.md`.

Related: `docs/FRAMEWORK_READINESS_AUDIT.md` row 19,
`docs/FRAMEWORK_COMPATIBILITY.md` (no DB capability is listed),
root `SECURITY.md`.
