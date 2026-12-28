# POORIA Framework Readiness Audit

**Baseline**: branch `arena/e7904d41-pooria-language`, commit `8b6e85a`
(all prior commits through `add088a` verified green on CI: Ubuntu GCC,
Ubuntu Clang, Windows MSYS2 UCRT64, macOS, ASan/UBSan+leaks,
libFuzzer, VS Code — 7/7). Local gates at the same tree: `make test`
rc=0 — unit **555/0**, pkg **149/0**, integration **88/88**, package
**69/69**, examples **15/15**, spec **66/66**, fuzz 7/7;
`make test-asan` rc=0. **Re-verified at the generics milestone (same
day):** unit **589/0**, integration **93/93**, spec **75/75**,
`make test-asan` rc=0.

Every classification below was verified against the source file named
and, where the row says so, against an executable test. Status
vocabulary:

- **Implemented** — works as described, covered by tests in this repo.
- **Partial** — usable but with named gaps or limitations.
- **Missing** — not present; no stub pretends otherwise.
- **Broken** — present but failing (none at this baseline).
- **Experimental** — present, best-effort, not held to full coverage.
- **Requires-external-deps** — needs a system dependency this
  environment does not provide.

Historical audits (`docs/ENGINEERING_AUDIT.md`,
`docs/FINAL_ENGINEERING_AUDIT.md`, `docs/UPGRADE_AUDIT.md`) are
historical: where they disagree with this file, this file reflects
`8b6e85a`.

## Summary table

| # | Subsystem | Status | Primary evidence |
|---|-----------|--------|------------------|
| 1 | Lexer / parser | Implemented | `tests/spec.sh` 75/75; unit parse suites |
| 2 | Type system / sema | Partial (generics shipped; residual limits named) | unit 589/0; spec §5.1–§5.9; write-view residual in `docs/UPGRADE_AUDIT.md` |
| 3 | Bytecode + verifier | Implemented | `POBC` v1 checks (`src/bc.c`, `src/verify.c`); `test_pbc_negative` |
| 4 | VM execution | Implemented | unit runtime suites; spec §7 |
| 5 | GC + memory accounting | Implemented | `test_runtime_hardening` (d)(e); ASan/leaks CI |
| 6 | Errors (`attempt`/`rescue`) | Implemented | spec §8; integration fault checks |
| 7 | Closures / upvalues | Implemented | unit closure suites; hardening (a)(b) |
| 8 | Records | Implemented | spec §5.4; PoC `examples/framework-readiness/` |
| 9 | Modules / imports | Partial (F-9 bare-name) | multi-file PoC; `docs/UPGRADE_AUDIT.md` F-9 |
| 10 | Generics | Implemented | spec §5.9 (erased, invariant); unit sema battery + integration `generics*` + spec §5.9 cases |
| 11 | Stdlib: IO/Strings/Collections/Math/Time | Implemented | `lib/*.pooria` + unit/integration coverage |
| 12 | Stdlib: Files (+env) | Implemented | `6c00f3b`, spec §12.5, integration files-expansion |
| 13 | Stdlib: Conversion | Implemented | `expect_*` ×7, spec §12.7 |
| 14 | Stdlib: JSON | Implemented | `3f28f31`, spec §12.8, integration json-core |
| 15 | Stdlib: Net (TCP) | Implemented | `496ae73`, spec §12.9, unit test_net_tcp |
| 16 | Stdlib: HTTP client | Implemented (limits noted) | `496ae73`, unit test_http_client, scheme allow-list |
| 17 | Stdlib: Crypto/Encoding/Path/Testing | Missing | no `lib/` module; no natives (sha256 internal only) |
| 18 | Async / concurrency | Missing (staged) | no keywords/natives; `docs/` async doc planned |
| 19 | Database connectivity | Missing (blocked) | no DB natives; system SQLite absent (no headers/binary/pkg-config) |
| 20 | Package manager | Implemented | `tests/package.sh` 69/69; mock-registry e2e |
| 21 | Registry / semver / lockfile | Implemented | `src/{registry,semver,lockfile}.c`; SHA-256 pins |
| 22 | Package signing | Missing | hashes only; see `SECURITY.md` |
| 23 | CLI: run/build/check/test/fmt | Implemented | integration suite |
| 24 | CLI: lint/doc/clean | Implemented | `bbcdba4`, integration +8 |
| 25 | CLI: dbg/lsp | Partial (honest stubs) | exit 2 with explanation, no fake behavior |
| 26 | VS Code extension | Implemented | `vscode/` 89 tests; stdlib fixtures synced `6b02b96` |
| 27 | Standalone LSP / DAP | Deferred | reuse TS server decision; documented |
| 28 | Test framework (`por test`) | Implemented | `*_test.pooria`, `--json`, exit codes; spec tests |
| 29 | Fuzzing | Experimental (bounded) | `fuzz/` smoke + CI libFuzzer job |
| 30 | Coverage tooling | Missing | none in repo |
| 31 | Docs suite | Partial | spec canonical; `SECURITY.md` `8b6e85a`; compatibility/CHANGELOG pending |
| 32 | CI gates | Implemented | 7 checks, three platform families, no waived failures |

## Subsystem detail

### 1–4. Language front end, types, bytecode, VM — **Implemented / Partial**

The pipeline (`lexer.c` → `parser.c` → `sema.c` + `type.c` →
`codegen.c`/`lower.c` → `bc.c`/`verify.c` → `vm.c`) is complete for
the documented language: statements are `.`-terminated, `attempt`/
`rescue` raises catchable errors, closures capture by reference,
records are structural with exported types across files.

Type system: `type_assignable` implements poison/eq, `Any` top,
`Num ⊇ Int`, invariant `List`/`Map`, and permissive `Func`/`Error`
(spec §5.3). **Gap**: a `List[Any]` parameter view retains residual
poisoning on writes — documented, pinned by tests, not weakened.
**Generics ship** (spec §5.9): `type Box[T]`, `function f[T]`,
unification-based inference, invariant type arguments, erasure at
runtime; no constraints, no explicit call-site arguments, no generic
anonymous functions (spec §10).

Bytecode: `POBC` magic + version 1, structural verification before
run; `por run`/`por build` reject malformed images
(`test_pbc_negative`, pbc guards in `cli.c`).

### 5–8. Runtime services — **Implemented**

`test_runtime_hardening` proves: closure-capture mismatches and
illegal init upvalues are rejected at image level; hostile deep
recursion faults gracefully (`operand stack overflow`, never OOM or
segfault); the collector frees unrooted objects and preserves rooted
ones (byte-accounted); tombstone-only maps terminate on
get/set/delete. ASan + UBSan + leak detection run in CI on every
push, and the suite passes with leaks on (`make test-asan` rc=0).

### 9. Modules / imports — **Partial**

Multi-file `use "relative/path".` (`.pooria` optional, top-level runs
once, cycles rejected, record types export) is implemented and
exercised by the framework PoC (11 modules, `por check` OK).
**Gap F-9**: bare-name imports are not confined to the project tree
(deferred by design, recorded in `docs/UPGRADE_AUDIT.md` and
`SECURITY.md`) — import resolution is not a trust boundary.

### 10. Generics — **Implemented**

`type Name[T, …]` and `function name[T, …]` with parametric checking
(spec §5.9): arity-checked type references, record-literal and
call-site inference by unification, invariant type arguments for
mutable records, and full erasure (one record shape, one function
body, dynamically tagged values — bytecode and verifier unchanged).
Verified by unit sema batteries (accept and reject), integration
`generics`/`generics-pair`/`generics-invariance-reject`/
`generics-conflict-reject`, and nine spec §5.9 cases. **Not in 0.1**:
constraints/traits, explicit call-site type arguments, generic
anonymous functions, expected-type inference for return-only
parameters (spec §10).

### 11–17. Standard library — **Implemented / Missing**

Ten modules ship in `lib/` (90 native declarations), regenerated
into `src/stdlib_gen.c` by `make` and mirrored into the VS Code
fixtures (`vscode/lib`, `vscode/src/shared/stdlib.json`):

| Module | Coverage |
|--------|----------|
| `IO` | `line`, `die` (exit) |
| `Strings` | 14 natives: slicing, find/count, split/join, case, trim, repeat (bounded) |
| `Collections` | 11: list ops incl. sort/map/filter/fold, map iteration |
| `Math` | 16: numeric edge semantics per spec §5.7 |
| `Time` | `now`, `clock`, `sleep`, `date`, `elapsed` |
| `Files` | 23: read/write/append, stat, list, copy/move, rmdir/remove_all, join/normalize, temp file/dir, cwd, symlink test, `env_get`/`env_set` |
| `Conversion` | 7 `expect_*` narrowing casts (spec §12.7) |
| `JSON` | parse/dump with pretty printing (spec §12.8) |
| `Net` | 8 TCP natives: listen/connect/accept/send/recv/close/set_timeout/local_port |
| `HTTP` | `http_request` → `{status, body, headers}` map |

**HTTP limitations (honest)**: timeout granularity is seconds (0 →
30s default); `Content-Length` is computed from `len()` (code points,
byte-accurate for ASCII only); redirects are followed; only
`http`/`https`/`file` schemes are accepted.

**Missing**: `Crypto` (sha256 exists in `src/sha256.c` but only for
lockfile integrity — not exposed to POORIA), `Encoding`
(base64/hex), `Path` (join/normalize live in `Files`),
`Testing` (the `por test` harness is CLI-level), `Process` (there is
deliberately **no exec native** — see `SECURITY.md`).

### 18. Async / concurrency — **Missing (staged)**

No `async`/`await`/`spawn` keywords, no scheduler, no POORIA-level
thread native. Blocking TCP with millisecond timeouts is the current
concurrency primitive (the framework PoC runs a sequential HTTP
server on raw `Net.tcp_*`). A staged plan exists in the roadmap; no
fake async surface is shipped.

### 19. Database connectivity — **Missing (blocked)**

No DB natives, no SQL string API, no driver interface. The blocker
is environmental: this machine has no `sqlite3.h`, no `sqlite3`
binary, no `pkg-config` — system SQLite is unavailable, and the
vendored-amalgamation vs documented-blocked decision is still open
(tracked in `docs/PHASE_TRACKER.md`). String-concatenated SQL will
never be the API shape when a driver lands (parameter binding only).

### 20–22. Package ecosystem — **Implemented / Missing**

Manifest (`manifest.c`), semver ranges (`semver.c`), resolver with
shallowest-failure reporting (`resolver.c`), lockfile with per-package
SHA-256 (`lockfile.c`), ZIP validation (`zip.c`: traversal, absolute,
drive/UNC, symlink, duplicate, overflow, CRC, bomb rules), registry
client (`registry.c`, mock-registry e2e — no network in tests),
publish (`publish.c`). `tests/package.sh` 69/69.

**Missing**: publisher signing (hashes pin after first trust only —
`SECURITY.md`). **Not fuzzed end-to-end**: `zip_extract` to disk
(deterministic tests only).

### 23–25. CLI — **Implemented / Partial**

`run`, `build`, `check`, `test` (`*_test.pooria`, `-v`, `--json`,
exit 0/1/2), `fmt` (`--check`, fmt∘fmt==fmt), `lint` (compiler
diagnostics + CRLF/trailing-ws/tabs + fmt drift, exit 0/1/2), `doc`
(signatures Markdown, stdout/`-o`), `clean` (recursive `*.pbc` only,
symlinks not followed) — all real, all tested
(`bbcdba4`, integration 88/88). `dbg` and `lsp` are **honest stubs**:
they print what they are and exit 2 — no fake behavior (single-LSP
rule: the VS Code TypeScript server is the LSP).

### 26–27. Editor tooling — **Implemented / Deferred**

VS Code extension: syntax, language configuration, prelude (exact
8 names), stdlib autocomplete fixtures regenerated from `lib/*.pooria`
(`npm test` 89 passing; CI job green at `6b02b96`). Standalone LSP
and DAP are deferred by decision, not by neglect.

### 28–30. Testing & quality infrastructure — **Implemented / Experimental / Missing**

Six suites under `make test` (unit, pkg, integration, package,
examples, spec) plus `make test-asan`; all green at this baseline
and enforced in CI on three platform families. Fuzzing is a bounded
smoke (7 seeds + libFuzzer job), not continuous coverage-guided
fuzzing. **No coverage tooling** — no percentages are claimed
anywhere.

### 31–32. Docs & CI — **Partial / Implemented**

`docs/language-spec.md` is canonical (§5.1–§5.7, §7, §9, §12.1–§12.9,
§13). Root `SECURITY.md` shipped at `8b6e85a`. This audit and
`docs/FRAMEWORK_COMPATIBILITY.md` complete the framework evidence
set; `CHANGELOG.md` and the per-subsystem docs refresh are tracked
next in `docs/PHASE_TRACKER.md`. CI has seven required checks, no
waived or skipped failures, annotation-wrapped steps so platform
failures are visible (`1e9e107`…`5f6ace4`).

## Verdict for framework readiness

A framework can be built on POORIA **today** for: config parsing
(JSON), routing/middleware/handlers (closures, records, maps), HTTP
client calls, TCP servers (sequential), filesystem work, and the
package/format tooling — demonstrated end-to-end by
`examples/framework-readiness/` (live-verified 200/201/400/404/405,
middleware header, config precedence, clean exit).

The structural blockers for larger frameworks are **async
concurrency** and **database connectivity** (generics now ship per
spec §5.9), with **package signing** and **import confinement (F-9)**
as the security follow-ups. Nothing in this file is marked Implemented without a test
that runs in `make test` or CI.
