# POORIA — Phase Tracker (12-phase execution plan)

Living progress ledger. Update this file at the end of every work session
so the next session can resume without context loss. Status values:
`NOT STARTED` / `IN PROGRESS` / `BLOCKED` / `COMPLETED`.
A phase is COMPLETED only when its acceptance criteria in
`docs/IMPLEMENTATION_STATUS.md` §5 are met with evidence.

Baseline for all entries: commit `b6845b7` (main after PR #13).
Current suites: unit 496/0 · pkg 149/0 · integration 49/49 ·
package 69/69 · examples 10/10 · fuzz-smoke 7/7 · VS Code 89 ·
CI 7/7 (run 49503495775) · `make` 0 warnings.

---

## Phase 0 — Repository audit and planning
**Status: COMPLETED** (2026-12-13)

- **Implemented**: full audit of source, spec, docs, CI and tests at
  `b6845b7`; deliverables `docs/IMPLEMENTATION_STATUS.md` (capabilities,
  missing capabilities, known bugs, technical debt, per-phase completion
  criteria, test evidence) and this tracker.
- **Files changed**: `docs/IMPLEMENTATION_STATUS.md`, `docs/PHASE_TRACKER.md`.
- **Tests executed**: `make` (0 warnings); `make test` — unit 496/0,
  pkg 149/0, integration 49/49, package 69/69, examples 10/10,
  fuzz-smoke 7/7; CI PR #13 7/7 (incl. ASan and VS Code 89).
- **Known limitations**: audit is a snapshot; must be refreshed when
  phases land (update §1/§2/§6 of IMPLEMENTATION_STATUS).
- **Remaining**: none for Phase 0.
- **Evidence**: this file + IMPLEMENTATION_STATUS §6 table.

## Phase 1 — Language specification
**Status: COMPLETED** (2026-12-13)

- **Implemented**:
  1. Canonical spec migrated to `docs/language-spec.md` (git history
     preserved); `spec/POORIA.md` is a pointer stub so old links resolve.
     All live references updated (README ×3, ROADMAP, CONTRIBUTING,
     STATUS).
  2. Audit against the implementation fixed real drift:
     - §9 falsely claimed bytecode verification includes a **CRC** — no
       CRC exists; now documents magic + format version + structural
       checks (and where integrity actually comes from: SHA-256 in the
       package layer).
     - Added **§5.7 Numeric behavior and overflow** (verified in
       `src/vm.c`): checked `+ - *` and unary `-` raising catchable
       `fault`, truncation toward zero for `/`, dividend-sign `%`,
       `INT64_MIN % -1 == 0`, zero-division faults, IEEE-754 `Num`.
     - Added **§7.5 Evaluation order** (verified in `src/codegen.c`):
       left-to-right operands/args/indices, record literals in
       **declaration order** (previously undocumented).
     - §5.5: Text indexing is code-point based with bounds `fault`
       (verified: `str_char_count`/`str_byte_index`).
     - §7.1: `len` counts code points.
  3. **§13 Compatibility policy**: pre-1.0 change rules, 1.0 freeze set,
     bytecode versioning contract (`POBC` v1, reject-unknown-version),
     deprecation rules, platform = CI-proven only.
  4. **Spec-conformance suite** `tests/spec.sh` — 45 cases citing their
     normative sections (positive run-exact, compile-reject, runtime-fault
     families), wired into `make test`.
  5. VS Code extension prelude synced to the 8-name prelude (assert was
     missing since PR #13): `prelude.ts`, `lexer.ts` + two tests (one
     strengthened from length-only to exact-name equality).
- **Files changed**: `docs/language-spec.md` (moved+edited),
  `spec/POORIA.md` (stub), `README.md`, `ROADMAP.md`,
  `docs/CONTRIBUTING.md`, `docs/STATUS.md`, `tests/spec.sh` (new),
  `Makefile`, `vscode/src/shared/{prelude,lexer}.ts`,
  `vscode/src/test/{lexer,stdlib}.test.ts`.
- **Tests executed**: `make test` (unit 496, pkg 149, integration 49,
  package 69, examples 10, fuzz 7, **spec 45**), `cd vscode && npm test`
  (89). Full results in session log.
- **Known limitations**: spec still documents 0.1 only; sections cited
  by historical audit docs (`§5.7` = scope in old numbering) may point at
  renumbered sections — historical docs are archives, not updated.
- **Remaining work**: none for Phase 1.
- **Evidence**: `tests/spec.sh` → `spec: 45 passed, 0 failed`; all other
  suites green; vscode 89 passing.

## Phase 2 — Compiler architecture
**Status: IN PROGRESS**

- **Implemented so far**: diagnostics with `file:line:col` (lexer, parse,
  sema, verify); parse error recovery (≤10 errors, panic-sync); sema
  poison-type cascade suppression; bytecode verifier + load-time
  validation; deterministic compilation; parser depth limits
  (expr 12000 / block 10000) with ASan-validated margins; stable public
  entry points (`compile.h`, `parse_program`, `vm_run_program`).
- **Files changed**: historical — `src/lexer.c`, `src/parser.c`,
  `src/sema.c`, `src/verify.c`, `src/compile.c` (PRs #1–#13).
- **Tests executed**: unit 496 (parser/sema/verify sections), fuzz
  smoke 7 targets, ASan CI green.
- **Known limitations**: optimization passes minimal; constant evaluation
  coverage incomplete; internal interfaces lack a written stability
  contract.
- **Remaining**: inventory optimization/const-eval gaps; add missing
  passes or document deliberately-unoptimized status; error-message
  quality tests; document internal interfaces (`docs/compiler-internals.md`
  is Phase 12's file — draft earlier if needed).
- **Evidence**: (pending audit during execution).

## Phase 3 — Language completeness
**Status: IN PROGRESS**

- **Implemented so far**: full control flow; closures and first-class
  functions; records; `List`/`Map`; module system (`use`); error handling
  (`attempt/rescue/raise`, prelude `assert`); recursion; `for ... in`
  iteration; numeric ops; string ops via `Strings`.
- **Files changed**: historical (language work across PRs #1–#13).
- **Tests executed**: unit/integration/examples green (see baseline).
- **Known limitations**: no string interpolation; no visibility/access
  control; no pattern matching; generics limited to `List`/`Map`
  (`docs/DESIGN-generics.md` design-only); no iterator protocol.
- **Remaining**: evaluate each missing feature → implement with
  spec+tests+examples OR record an explicit written decision not to
  (per mission: no silent skips, no unnecessary complexity).
- **Evidence**: (pending).

## Phase 4 — Runtime and virtual machine
**Status: IN PROGRESS**

- **Implemented so far**: iterative mark GC with exact roots (Phase-3
  fixes R-1..R-12 incl. broken GC); `POR_GC_STRESS` + GC stress test;
  temp-root rooting fixes; safe frames; reliable unwinding; runtime
  bounds checks; stack-depth limits; bytecode validation hardened by
  fuzz target `pbc`; frame-bomb and malformed-bytecode regression tests;
  `no_trace` diagnostics path; ASan/UBSan CI job.
- **Files changed**: historical — `src/gc.c`, `src/vm.c`, `src/verify.c`,
  `src/bc.c` (PR #12 etc.).
- **Tests executed**: unit 496, fuzz-smoke 7/7, ASan CI pass, GC stress
  integration test green.
- **Known limitations**: resource limits not exhaustively documented;
  closure-lifetime dedicated stress only partially covered by GC stress;
  no coverage measurement.
- **Remaining**: run the Phase 4 stress checklist (deep recursion, large
  collections, memory pressure, repeated allocation, closure lifetime,
  invalid bytecode, stack overflow, runtime errors) as explicit named
  tests where not already present; document resource limits with tests.
- **Evidence**: (pending checklist audit).

## Phase 5 — Standard library
**Status: IN PROGRESS**

- **Implemented so far**: Core prelude (`print`, `to_text`, `assert`,
  …), Math, Strings, Collections, IO, Files, Time — spec §12 contracts,
  unit + spec tests, examples.
- **Files changed**: `lib/*.pooria`, `src/natives.c`, spec §12.
- **Tests executed**: baseline suites (green).
- **Known limitations**: JSON, regex, random, env, paths, encoding,
  process, networking, crypto all absent; no per-module doc pages
  (`docs/standard-library.md` missing).
- **Remaining**: prioritize modules by usefulness (JSON and random/paths
  likely first); each with API + errors + docs + tests + examples; or
  explicit deferral notes.
- **Evidence**: (pending).

## Phase 6 — Package manager and ecosystem
**Status: IN PROGRESS**

- **Implemented so far**: `init/install/remove/update/list/search/info/
  verify/publish/validate`; manifest + semver + lockfile; SHA-256
  integrity; offline cache; local + remote registries; safe zip
  (traversal prevention, no install scripts); metadata validation;
  docs `package-manager.md`, `registry.md`, `package-format.md`,
  `package-security.md`; tests pkg 149 + package 69; dedicated CI
  `package-validation.yml`.
- **Files changed**: historical — `src/pkg*.c`, `tests/pkg.c`,
  `tests/package.sh`, `docs/*`.
- **Tests executed**: pkg 149/0, package 69/69 (baseline).
- **Known limitations**: bare `por pkg` stub inconsistency (bug #1);
  malicious-metadata fuzz corpus depth to re-verify; registry sync
  workflow behavior only partially exercised without a live registry
  (tests must not need live network — by design).
- **Remaining**: per-criterion audit against Phase 6 acceptance list;
  fix `por pkg` surface; re-verify each security requirement maps to a
  named test.
- **Evidence**: (pending audit).

## Phase 7 — Developer experience
**Status: IN PROGRESS**

- **Implemented so far**: `build/run/check/test/fmt/dis/repl/version`
  + package commands; formatter (comments preserved, idempotent,
  `--check`); test runner (JSON, verbose, exit codes); CLI usage text
  honest about stubs; VS Code extension 89 tests (own TS server —
  interim single-LS).
- **Files changed**: `src/fmt.c`, `src/cmd_test.c`, `src/cli.c`,
  `vscode/` (PR #13).
- **Tests executed**: unit 496 (incl. 38 fmt), integration 49 (incl.
  runner + fmt blocks), VS Code 89, CI 7/7.
- **Known limitations**: `por doc`, `por clean`, `por lint`, `por lsp`,
  `por dbg` are exit-2 stubs; no completions/hover/definition/references/
  rename yet; extension server must migrate to `por lsp` (no fork).
- **Remaining**: implement lint/doc/clean; standalone LSP with full
  feature set; extension migration; CLI reference doc.
- **Evidence**: PR #13 (fmt/test), baseline suites.

## Phase 8 — Debugging and diagnostics
**Status: NOT STARTED**

- **Implemented**: nothing (honest stub `por dbg`, no DAP).
- **Remaining**: everything in Phase 8 criteria — source breakpoints,
  step into/over/out, variable/stack inspection bound to real execution
  state, runtime error locations, debug symbols, stack traces,
  integration tests.
- **Evidence**: (none — no claims made anywhere in docs).

## Phase 9 — Security, reliability, performance
**Status: IN PROGRESS**

- **Implemented so far**: 7 fuzz smoke targets + corpora + seeds;
  ASan/UBSan CI; malformed-bytecode and frame-bomb regressions; package
  threat model (`package-security.md`); real benchmarks (`bench/`, 8
  programs, methodology README); resource-limit checks in parser/VM.
- **Files changed**: historical — `fuzz/`, `src/verify.c`, CI jobs.
- **Tests executed**: fuzz 7/7, ASan CI pass, bench numbers recorded
  (startup 2524 µs, fib(26) 42499 µs, … — see bench/README).
- **Known limitations**: no static-analysis pass; no coverage
  measurement (none claimed); `zip_extract`-to-disk not fuzzed;
  benchmarks not CI-tracked.
- **Remaining**: static analysis (e.g. compiler warnings config +
  clang-tidy in CI where available); zip-to-disk fuzzing or written
  deferral; memory benchmark documentation; keep correctness first.
- **Evidence**: (pending).

## Phase 10 — Cross-platform and release engineering
**Status: IN PROGRESS**

- **Implemented so far**: CI covering Ubuntu gcc/Clang, ASan, Windows
  MSYS2 UCRT64, macOS, libFuzzer, VS Code (7 jobs); `release.yml`
  exists; platform claims restricted to CI-proven ones; MSVC documented
  unsupported.
- **Files changed**: `.github/workflows/*`.
- **Tests executed**: CI 7/7 (run 49503495775).
- **Known limitations**: no `CHANGELOG.md`, no versioning policy doc,
  no installation doc, no checksums flow verified, no upgrade notes,
  **no LICENSE file**, no root `SECURITY.md`; release never published
  (authorization required).
- **Remaining**: the whole Phase 10 release-engineering checklist;
  verify `release.yml` end-to-end in a dry run (no actual publish
  without approval).
- **Evidence**: (pending).

## Phase 11 — Self-hosting and bootstrap
**Status: NOT STARTED**

- **Implemented**: nothing (assessment-only to date).
- **Remaining**: full Phase 11 chain — language/library readiness audit
  first (must not skip foundations), then frontend in POORIA, IR/backend,
  compile-with-C-compiler, compile-the-POORIA-compiler, verify output,
  reproducible bootstrap, output comparison, regression tests,
  `docs/self-hosting.md`. **Not complete until the POORIA compiler
  compiles its own implementation**; C compiler remains the fallback.
- **Evidence**: (none — no self-hosting claims are made in any doc).

## Phase 12 — Final stabilization and 1.0
**Status: NOT STARTED**

- **Implemented**: nothing (correctly — no release activity without
  explicit authorization).
- **Remaining**: everything in the Final Acceptance Criteria: stable
  spec + compatibility guarantees, zero critical defects, full doc set
  (README, CHANGELOG, CONTRIBUTING, LICENSE, SECURITY, ROADMAP,
  language-spec, architecture, installation, tutorial, standard-library,
  package-manager, compiler-internals, self-hosting, release-process),
  full regression + cross-platform + security review + benchmark report +
  installation tests, bootstrap validation, changelog, and **authorized**
  `1.0.0` publish.
- **Evidence**: (none).

---

## Session log (append-only)

- **2026-12-13 (Phase 0)**: adopted main `b6845b7` (PR #13 merged by
  owner); rebuilt (0 warnings); full suite green (496/49/149/69/10/7);
  audited source/spec/docs/CI; wrote `docs/IMPLEMENTATION_STATUS.md`
  and this tracker; committed as the Phase 0 unit.
- **2026-12-13 (Phase 1)**: canonical spec at `docs/language-spec.md`
  (pointer stub left at `spec/POORIA.md`); audit fixed the false CRC
  claim and added §5.7 numeric behavior, §7.5 evaluation order,
  code-point indexing, §13 compatibility policy; new `tests/spec.sh`
  (45 cases) wired into `make test`; VS Code prelude synced to 8 names
  (assert) — 89 passing; references updated across README/ROADMAP/
  CONTRIBUTING/STATUS; trackers refreshed.
- **Next actions**: Phase 2 audit (optimization/const-eval inventory,
  error-message quality tests, internal-interface documentation), then
  Phase 3 feature decisions (interpolation, visibility, pattern
  matching, generics); after each unit: full `make test`, commit, push,
  keep the single open PR current, update this tracker.

---

## Session log — 2026-12-13 (Full Engineering Upgrade, Phase 1 + first fixes)

- Restored workspace after snapshot reset (`git reset --hard 9d9013b`),
  re-verified baseline: make 0 warnings; unit 496/0 · pkg 149/0 ·
  integration 49/49 · package 69/69 · examples 10/10 · spec 45/45 ·
  fuzz 7/7.
- Phase-1 audit (source + probes): confirmed B1 mutable covariance,
  B2 unchecked `push`, B3 `Any`→concrete flows, B4 runtime-rejected
  `Num` map keys, B5 literal-widening gap, B6 `por pkg` stub. Full
  write-up: `docs/UPGRADE_AUDIT.md`.
- Implemented: `type_assignable` (invariant List/Map, no Any downflow),
  literal adaptation (list+map), element-checked `push`/`insert`,
  `Conversion.expect_*` natives + `lib/Conversion.pooria`, hashable map
  key checks, `por pkg` usage. Spec §5.1/§5.3/§12.3/§12.7 updated.
- Tests: spec.sh 45 → **66/66**; unit 496 → **506/0**; full `make test`
  green (49/49 · 69/69 · 10/10 · fuzz 7/7); 0 build warnings.
- Fixed own prior defect: `9d9013b` had truncated
  `docs/IMPLEMENTATION_STATUS.md` to 0 bytes — restored from `0516fd6`
  and updated (fix list + evidence table).
- Next: native `.i` tag audit → generics/traits (plan Phase 3) →
  stdlib exposure (JSON/hashing) → networking/DB foundations.

---

## Session log — 2026-12-13 (audit milestones 2–3 + framework readiness)

Two stacked prompts active: (A) autonomous repo-wide audit & hardening
(milestones 1–9), (B) POORIA Framework Readiness Upgrade. Baseline
(recorded earlier this session) @`5d27250`: unit 506/0 · integration
49/49 · spec 66/66 · 0 warnings. PR #14 (Phase 0–1 + type-safety) was
owner-merged; `origin/main` = `7b1434a` (root-commit rewrite, tree
identical to `5d27250`). Work continues on
`arena/e7904d41-pooria-language` only; I never merge.

Milestones completed this session (each: full `make test` + `make
test-asan` green before commit/push):

1. **M2 security fixes — `e139090`** (audit findings A–D):
   symlink-safe fs traversal (`fs_is_symlink`/lstat, regular-file
   bounded reads, atomic fmt writes, bounded pbc reads with
   `POR_PBC_MAX_FILE`, hardened `por test` discovery/dedup).
   unit 506 → 520; integration 49 → 64.

2. **JSON module — `3f28f31`** (framework readiness): `lib/JSON.pooria`
   (parse/stringify/stringify_pretty/valid) over fuzz-tested `json.c`;
   spec §5.5 dynamic index-read on `Any` (index-ASSIGN through `Any`
   still a compile error) + §12.7 `expect_list`/`expect_map` + §12.8.
   unit → 523; integration → 67.

3. **Networking — `496ae73`**: `src/net.c` blocking TCP (POSIX +
   winsock, select-based timeouts, OS-validated handles — fixed an
   fd_set overflow crash found by the new loopback test) exposed as
   `Net.`; HTTP client `http_request_mem` (curl argv transport,
   scheme allow-list http/https/file — audit §6 path-treatment fix)
   exposed as `HTTP.`; spec §12.9. unit → 542 (pthread echo loopback);
   integration → 70.

4. **Files expansion — `6c00f3b`** (spec §12.5): size, mtime, copy
   (streamed+atomic), move, rmdir, remove_all, join, normalize
   (lexical, unit-tested edges), temp_file/temp_dir, cwd, is_symlink,
   env/set_env/env_or. unit → 554; integration → 71.

5. **Framework-readiness PoC — `47ea7cf`**:
   `examples/framework-readiness/` — config (file+env precedence),
   router (`:param` + query), middleware onion (logging + headers),
   JSON handlers, sequential HTTP server in pure POORIA; plus
   `Conversion.expect_func` (spec §12.7). Live-verified: 200/201/400/
   404/405, middleware header, module state across requests.
   integration → 80 (poc-* curl cases); examples → 15 (type-checks
   all five files).

Language findings recorded (not yet filed as issues): multi-line
function parameter lists do not parse (single-line signatures);
`else` + newline + `if` parses as an else-if chain (one `end`).

- **Next actions**: `por lint`/`por doc`/`por clean` real
  implementations (audit §5 CLI truthfulness) → root `SECURITY.md`
  threat model → docs suite (`FRAMEWORK_READINESS_AUDIT`,
  `FRAMEWORK_COMPATIBILITY`, CHANGELOG, STATUS, NETWORKING,
  ASYNC_RUNTIME, FILESYSTEM, JSON, DATABASE_CONNECTIVITY,
  DEVELOPER_TOOLING) → DB foundation decision (no system SQLite in
  this sandbox; vendored amalgamation vs documented-blocked) → audit
  milestones 4–9 (pkg zip e2e, registry/semver, Win/macOS HTTP, CI
  gates) → open a new PR (never merge it).

### Addendum — CLI milestone (`bbcdba4`)

- **`por lint`/`por doc`/`por clean` are now real** (audit O-2): lint =
  compiler diagnostics + CRLF/trailing-ws/tabs + `por fmt` drift
  (exit 0/1/2); doc = signature-level Markdown (module comments,
  imports, function/native/type + attached comments, stdout or `-o`);
  clean = recursive `*.pbc` removal only (symlinks not followed).
  `dbg`/`lsp` remain honest stubs (single-LS rule).
- ASan caught a heap-buffer-overflow in `por doc`'s line splitter
  (missing NUL terminator after `por_alloc`/malloc) — fixed in the
  same commit; re-verified green.
- Integration 80 → **88**; STATUS.md + IMPLEMENTATION_STATUS.md rows
  synced (JSON/env/paths/networking/lint/doc/clean no longer listed
  as gaps).
- **Suite @`bbcdba4`**: make test rc=0 — unit 554/0 · pkg 149/0 ·
  integration 88/88 · package 69/69 · examples 15/15 · spec 66/66 ·
  fuzz 7/7; make test-asan rc=0 (leaks on); 0 build warnings.
- **Next**: root `SECURITY.md` (threat model from audit evidence) →
  docs suite (FRAMEWORK_READINESS_AUDIT, FRAMEWORK_COMPATIBILITY,
  CHANGELOG, STATUS polish, NETWORKING/ASYNC_RUNTIME/FILESYSTEM/
  JSON/DATABASE_CONNECTIVITY/DEVELOPER_TOOLING) → DB decision (no
  system SQLite here; vendored amalgamation vs documented-blocked) →
  audit M4 package/zip e2e + registry/semver → M5 remaining CLI
  (`por lsp` reuse, `por dbg` minimal) → M6 VS Code → M7 docs sync →
  M8 platform/fuzz/CI gates → M9 final report. Open a PR for this
  batch; owner merges.

### Addendum — PR #15 CI green on all seven platforms (`add088a`)

CI on PR #15 was red on Windows/macOS across several commits. Raw job
logs redirect to an unreachable blob host, so the debugging channel
was **check-run annotations**
(`gh api repos/xpoorib/pooria-language/commits/<sha>/check-runs`,
then `.../check-runs/<id>/annotations`; failing step names from
`.../actions/jobs/<jobId>`). GitHub caps annotations at **10 per
step**, so `ci.yml` suite wrappers now emit only `tail -n 8` of each
`suite.out` — the head of the log was all build noise. Fixes pushed
along the way:

- `1e9e107` — wrapped Windows Build + macOS Build/Tests steps with the
  established `::error::` pattern; previously their failures were
  invisible.
- `8b9e934` — Windows build: `fsync`/`fchmod` (M2 atomic write in
  `fs.c`) do not exist on MSYS2 UCRT; `portable.h` `_WIN32` maps
  `fsync → _commit`, `fchmod → no-op`.
- `ec1aaba` — macOS `-Wstring-concatenation` at `tests/unit.c:362`:
  two `sema_ok` cases glued by a missing comma (load-bearing — the
  second referenced the first's `a`); split into two self-contained
  cases (unit 554 → **555**). Same commit: unbuffered stdout and a
  `RUN()` marker per test so a platform failure names its test in the
  annotations.
- `ef6601c` — **real Windows bug**: `fs_normalize`'s `_WIN32`
  backslash-folding loop copied `len` bytes but no NUL (`por_alloc`
  is malloc), so results carried stack garbage (`'/' → '/uter'`,
  `'a/./b' → 'a/bt'`) — 10 failing checks. The POSIX `memcpy(path,
  len + 1)` branch was fine, which is why Linux never saw it.
- `add088a` — **macOS false failure**: BSD `wc -l` pads with spaces,
  so `[ "$nleft" = "1" ]` compared `'       1'` against `'1'` and
  reported `fmt-atomic-readonly: leftover files (1)` while the
  directory was correct. Stripped with `tr -d " "` (the suite's only
  unstripped `wc -l`).
- Two further macOS attempts failed with GitHub infrastructure errors
  (`The job was not acquired by Runner of type hosted even after
  multiple attempts`), resolved by `gh run rerun --failed`.

**Suite-runner note**: `sh tests/integration.sh` runs under **dash**
here, whose `printf` lacks `\xHH`, so the two `Ã©`
expectations mismatch. The Makefile and CI both use **bash** — always
run the integration suite with `bash`.

- **CI @`add088a`: all 7 checks pass** — Ubuntu gcc, Ubuntu Clang,
  Windows MSYS2 UCRT64, macOS, ASan/UBSan+leaks, libFuzzer, VS Code
  (run `49644799718`).
- **Local gates @`add088a`**: `make test` rc=0 — unit **555/0** ·
  pkg **149/0** · integration **88/88** (bash) · package **69/69** ·
  examples **15/15** · spec **66/66** · fuzz 7/7; `make test-asan`
  rc=0 (leaks on); 0 build warnings.
- **Next**: root `SECURITY.md` → docs suite (FRAMEWORK_READINESS_AUDIT,
  FRAMEWORK_COMPATIBILITY, CHANGELOG, STATUS, JSON/NETWORKING/
  FILESYSTEM/ASYNC_RUNTIME/DATABASE_CONNECTIVITY/DEVELOPER_TOOLING)
  → DB decision (no system SQLite here; vendored amalgamation vs
  documented-blocked) → audit M4 remainder (pkg zip e2e,
  registry/semver, Win/macOS HTTP) → M3 type/VM/GC audit → final
  reports. PR #15 stays open; owner merges.

### Addendum — docs suite shipped (`8b6e85a`…`5ce21d6`)

- **`SECURITY.md`** (`8b6e85a`): threat model, evidence-linked
  enforced properties (bytecode validation, hardening tests, atomic
  writes, zip rules, scheme-allowlisted shell-free curl, lockfile
  SHA-256, no exec native), explicit non-claims (`por run` not a
  sandbox, F-9, no signing, fuzz gaps, ASCII Content-Length),
  platform policy, verification commands.
- **`docs/FRAMEWORK_READINESS_AUDIT.md`** (`54b8a1f`): 32
  subsystems classified (Implemented/Partial/Missing/Experimental)
  with named sources and tests; historical audits labeled.
- **`docs/FRAMEWORK_COMPATIBILITY.md`** (`88fa739`): 15
  capabilities — API, location, status, coverage, limits, example.
  **All 15 examples `por check`-verified against the built binary;
  14 executed** (outputs recorded in the doc).
- **`CHANGELOG.md`** (`4c9ec49`): Keep-a-Changelog Unreleased section
  scoped to PR #15 with commit hashes and exact suite counts; no
  releases, pre-1.0 policy stated.
- **Subsystem guides** (`5ce21d6`): `docs/JSON.md`,
  `FILESYSTEM.md`, `NETWORKING.md`, `DEVELOPER_TOOLING.md` (claims
  probed against the binary: JSON error text/pretty shape, package
  commands are TOP-LEVEL `por init/install/…`, `dis`/`repl` rows),
  honest `ASYNC_RUNTIME.md` (staged) and `DATABASE_CONNECTIVITY.md`.
  README Documentation section links all of the above.
- **DB decision recorded**: **documented-blocked** — no driver, no
  support claim; vendored amalgamation is the recorded reopen path
  (`docs/DATABASE_CONNECTIVITY.md`).
- **Stale-claim sweep**: ROADMAP tool table had `por fmt`/`por test`
  as planned and networking as planned — now shipped rows with
  evidence; new rows for JSON/Files/Conversion and lint/doc/clean.
  STATUS: stdlib row covers 10 modules, front-end evidence updated
  to the 555-check suite, limitation bullet no longer calls the
  real lint/doc/clean stubs, release-engineering row acknowledges
  CHANGELOG.
- **Next**: audit M4 remainder (pkg zip e2e, registry/semver,
  Win/macOS HTTP), M3 type/VM/GC audit, final reports; then the
  mission's closing summary. PR #15 stays open; owner merges.
- **New master mission (2026-12-13): Framework/Database/API
  Ecosystem Readiness** — three proof projects (pooria-framework,
  pooria-db, pooria-api) to be built later in their own repos; this
  repo owns the language/compiler/runtime/stdlib/package/tooling
  preparation. 16-section master prompt with 12 ordered phases.
- **Mission Phase 1 (audit/baseline)**: re-ran the full gate at the
  branch head (`9264361`) — unit 555/0 · pkg 149/0 · integration
  88/88 · package 69/69 · examples 15/15 · spec 66/66, rc=0.
  Type-system recon confirmed erasure feasibility (codegen keys on
  the static record shape, not type arguments).
- **Mission Phase 2 — generics implemented (spec §5.9)**: parametric
  `type Box[T]` / `function f[T]` with unification-based inference
  for record literals and calls, substituted member/field typing,
  invariant type arguments, arity checks, parametric body checking,
  formatter support, EBNF + reserved-name updates. Tests: unit
  555 → **589** (fmt round-trip, sema accept/reject batteries),
  integration 88 → **93** (`generics`, `generics-pair`, invariance
  and conflict rejections + message check), spec 66 → **75** (nine
  §5.9 cases). Full suite rc=0; `make test-asan` rc=0.
- **ASan stack-overflow fix (same milestone)**: the new record-
  literal inference arrays initially lived in `sema_expr_inner`'s
  frame; on the 16000-deep operator-chain regression test that grew
  the frame past ASan's stack and replaced the graceful
  "expression too deeply nested" diagnostic with DEADLYSIGNAL.
  Arrays moved to the arena (`sema.c` N_RECLIT + `sig_check_call`);
  diagnostic restored, ASan suite green. Lesson: `sema_expr_inner`
  recurses with the source depth limit (16000) — never add stack
  arrays to that frame.
- **Not in 0.1 generics** (spec §10): constraints/traits, explicit
  call-site type arguments, generic anonymous functions,
  expected-type inference for return-only parameters.
- **Next**: mission Phase 3 (runtime/memory) → Phase 4 (binary
  I/O + filesystem) → Phase 5 (data structures/serialization),
  then networking, concurrency, and the three readiness examples
  (`examples/framework-readiness` integration tests,
  `examples/database-readiness`, `examples/api-readiness`).
  PR #15 stays open; owner merges.
- **Generics milestone CI**: PR #15 run `49736071209` **7/7 PASS
  @`6ec05ec`** (Ubuntu GCC, Ubuntu Clang, Windows MSYS2 UCRT64,
  macOS, ASan/UBSan+leaks, libFuzzer smoke, VS Code extension).
- **Mission P1 — Binary I/O implemented (spec §12.10)**:
  `src/binio.{h,c}` (64-handle stdio registry, 64-bit seek,
  truncate, flush/sync, CRC-32) + 21 natives in `src/natives.c`
  (handles, explicit-endian int/float encode/decode, UTF-8, hex) +
  `lib/Binary.pooria` (11th stdlib module) + spec §12.10 + ecosystem
  readiness audit (`docs/POORIA_ECOSYSTEM_READINESS_AUDIT.md`).
  Tests: unit 589 → **625** (C-level handle lifecycle, position
  preservation, use-after-close, CRC vector), integration 93 →
  **98** (256-byte pattern persistence across two processes,
  catchable faults), spec 75 → **88**. ASan found and fixed a real
  `str_new` literal overrun in `to_hex` (global-buffer-overflow).
  VS Code fixtures regenerated: **11 modules / 214 symbols**, 89
  passing. Full suite + `make test-asan` rc=0.
  Workspace HEAD reset recurred (stranded at `efef743`, tip object
  missing locally): recovered via `git add -A` → fetch tip →
  `git reset --soft <tip>` → verified staged diff = only new work.
- **Mission P2 — database readiness example**:
  `examples/database-readiness/` (8 modules: dbutil, page, store,
  index, wal, db, demo + README). Slotted 4096-byte pages with
  CRC-32, length-prefixed records, first-fit allocation, persistent
  64-bucket hash index (bucket = slotted page), transactions with
  WAL-backed commit/rollback and transactional index stashing,
  redo recovery with checkpoint, torn-tail truncation, integrity
  scan. Commit ordering: WAL durable → index → pages → durable (all
  crash windows redo-consistent). Demo output asserted byte-exact in
  integration (`db-readiness` + per-file `por check`); integration
  98 → **106**. Full suite 625/149/106/69/15/88 rc=0; ASan rc=0.
  Syntax lessons re-confirmed: bare `end` after `while/if/rescue`,
  `else`+newline+`if` parses as an else-if chain (ONE `end`), `fix`
  is immutable (`let` is mutable), `from` is reserved, member access
  on `Any` is rejected (use typed `List[Dirty]` / `expect_*`).
- **Binary I/O & persistent storage milestone (2026-12-16)** —
  branch realigned onto `main` `951820c` (owner merged PR #16 at
  `0cf6271` — generics only; Binary/DB work re-based via merge
  `d2a67ac`; workspace HEAD reset #3 + shallow-clone "unrelated
  histories" both recovered with fetch --unshallow). Shipped on top
  of the merged Binary module: (a) byte buffers
  `zeros/append/slice/concat/copy/equal/compare` + `Encoding`
  module (strict RFC 4648 base64 + hex), spec §12.10 buffers table
  with the documented Bytes-vs-List trade-off and new §12.11;
  (b) record format **v1 version byte**, two-process persistence
  proof (`db-persist-write`/`db-persist-read`), examples.sh gate
  for `examples/database-readiness/` (15→25 examples), and the
  `fs_temp_dir` absolutization fix (relative TMPDIR scattered temp
  dirs into the tree — regression test sets TMPDIR=.); (c) `binrec`
  fuzz target (8th) with 6 corpus seeds — smoke 8/8; (d) docs sync:
  STATUS (650/149/113/69/25/99, 12 modules), FINAL_ROADMAP phase
  4/5/9 rows, CHANGELOG → PR #17, SQLite feasibility evaluation
  (vendored amalgamation = the path, public-domain/MIT-0, owner
  approval required to vendor).
- **Defects caught before release**: `bin_zeros` NULL-deref
  segfault (spec case rc=139 → fixed NULL-safe `bin_bytes_list`);
  base64 strictness ordering (test inputs adjusted to hit the
  intended checks).

---

## Session log — 2026-12-13 (application stack: Web + API + DB + api-readiness + DX)

**Status: IN PROGRESS → PR #18 refreshed pending; owner merges.**

- **Shipped this session (branch `arena/e7904d41-pooria-language`,
  commits `dd0d1a8` → HEAD):**
  - **`fix(sema) dd0d1a8`** — closure cell-capture order: matched
    routes 500'd (cell loaded before capture marked it); Binding
    use tracking + retroactive boxing.
  - **`lib/Web.pooria 407b14c`** (spec §12.12) — routing `:params`,
    middleware, static, response helpers, CORS, limits
    16KB/1MB/5s → 431/413/408; live `web-live-roundtrip` test.
  - **`lib/API.pooria 3cf4825`** (spec §12.13) — envelopes, body
    validation, `API.errors()` middleware (kind `json`/`API: ` →
    400, else 500), path/query helpers.
  - **`fix(sema,db,web) e3252ad`** — three defects found by building
    the API example: (1) `Binding.param_idx` left 0 by memset →
    captured locals double-boxed (Cell leaks; CORS pattern);
    (2) `page_delete` page rebuild shifted records without
    re-pointing index entries → update/delete corrupted sibling
    keys; (3) `match_route` ignored the HTTP method → GET shadowed
    POST (405+Allow now correct). Plus **`DB.keys()`** enumeration.
  - **`feat(db) 6f9a751`** (spec §12.14) — `lib/DB.pooria` promoted
    from examples/database-readiness (engine files deleted; proofs
    remain, all `use DB.`); `open` = same-process registry guard +
    exclusive `Files.lock(path+".lock", 2000)` (D1 `d7fdf6d`).
  - **`feat(examples) df06fa8`** — `examples/api-readiness/` full
    CRUD JSON API (health/list/create/read/replace/delete) on
    Web+API+DB; `api-crud` integration asserts the exact 12-line
    transcript against a background server + real HTTP client.
  - **DX docs (this commit)** — `docs/GETTING_STARTED.md`,
    `FRAMEWORK.md`, `API.md`, `DATABASE.md`; README stack section +
    refreshed rows; CHANGELOG → Unreleased/PR #18 with the three
    fixes; STATUS/FINAL_ROADMAP synced (15 modules, 366 symbols).
- **Tests at HEAD**: unit 659/0 · pkg 149/0 · integration 112/112 ·
  package 69/69 · examples 21/21 · spec 124/124 (§7 capture ×2 new,
  §12.12 Web ×8, §12.13 API ×8, §12.14 DB ×6) · ASan 0 ·
  fuzz-smoke 8/8 · VS Code 89 (15 modules/366 symbols).
- **Known limitations (documented, not blockers)**: Web = HTTP/1.1
  loopback-grade (no TLS/keep-alive/chunked, single-threaded); API =
  envelopes only (no auth); DB = single-writer KV (no queries, no
  in-process concurrency); api-readiness = dev-grade demo.
- **Remaining next session**: refresh PR #18 body from measured
  diff (`git diff --shortstat origin/main...HEAD`); owner merges;
  optional follow-ups — `por doc` output for new modules, CLI
  reference doc, macOS CI green check, bench the stack.
- **Evidence**: this file; `docs/STATUS.md` test table; spec.sh,
  integration.sh (`web-live-roundtrip`, `api-crud`, `db-persist-*`,
  cross-process lock), examples.sh.

### Continuation note (same session, CI follow-up)

- **`1339e50` fix(fs,http,tests)** pushed: `LOCKFILE_FAIL_IMMEDIATELY`
  in `fs_lock_try` (Windows timeout-0 bug — fs-lock cases now GREEN on
  MSYS2), CR-safe port extraction (web-live + api-crud), curl
  `--globoff`, api-crud failure diagnostics (client DBG line + server
  log dump in the suite). Local `make test` 659/149/112/69/21/124.
- **OPEN: Windows MSYS2 CI still fails 2/105 integration cases.**
  Known facts (from annotations of run 49903878354, commit `1339e50`):
  api-crud logs `POST /api/items -> 400` on the first create and the
  client then `JSON.parse: unexpected end of input (byte 0)` at
  client.pooria line 20 (empty response body); the second failing case's
  name was not in the annotations (likely web-live or
  fs-lock-after-release). Linux/macOS/Clang/ASan/fuzz/VS Code all
  green; macOS was `cancelled` (infra, rerun with `gh run rerun
  <id> --failed`).
- **Next actions**: fetch full Windows job log (log zip endpoint
  EOFs from the sandbox — retry or use the Actions UI) to read the
  client `DBG c1 status=… body=[…]` line and the second FAIL name;
  likely suspects: request-body read path or response write on
  MSYS2 sockets, or CRLF in server-generated port/log text
  elsewhere. Do NOT weaken the transcript assertions to get green.
