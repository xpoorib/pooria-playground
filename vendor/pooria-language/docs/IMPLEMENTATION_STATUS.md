# POORIA — Implementation Status (Phase 0 Audit)

> **Restoration note (2026-12-13):** commit `9d9013b` accidentally
> truncated this file to 0 bytes; it was restored from `0516fd6` and
> updated below. The 12-phase plan referenced here has been superseded
> by the 11-phase "Full Engineering Upgrade" plan; the per-phase ledger
> and session log in `docs/PHASE_TRACKER.md` remain authoritative.

Audited commit: `b6845b7` (main, after PR #13). Date: 2026-12-13.
Method: full rebuild from documented instructions (`make`), complete test
suite (`make test`), VS Code suite and CI evidence, plus direct inspection
of source, spec, docs and workflows. Every claim below was checked against
the repository; nothing is taken from the README alone.

This file is the **phase-level audit deliverable** required by the
12-phase execution plan. Feature-level status lives in `docs/STATUS.md`;
per-phase progress and next actions live in `docs/PHASE_TRACKER.md`.

---

## 1. Current capabilities (verified at this commit)

**Language (spec `spec/POORIA.md`, 12 sections incl. EBNF)**
- Static typing: `Int`, `Num`, `Bool`, `Text`, `Nil`, `Any`, `Error`,
  `List[T]`, `Map[K,V]`, records (`type Name { ... }`), function types.
- Inference for locals/returns; explicit `as` annotations where needed.
- Declarations `let` / `fix`, assignment `set ... to`, closures, first-class
  and recursive functions, anonymous `function() ... end` expressions.
- Control flow: `if / else if / else / end`, `while`, `for ... in`,
  `for ... from ... to [by] ...`, `break`, `continue`, `return`.
- Errors: `raise`, `attempt / rescue e as Error / end`; prelude
  `assert(cond, msg)` (slot 7, kind `assertion`).
- Modules: `use Name.` / `use "path".`, module-qualified access.
- Comments: `#` to end of line (spec §2.2). No block comments in 0.1.

**Compiler pipeline**
- Lexer → parser (with error recovery, depth limits) → AST → sema
  (resolution + type checking, prelude signature checks) → codegen →
  bytecode → verifier → VM.
- Diagnostics carry `file:line:col`; parse recovery reports up to 10
  errors per file; sema uses a poison type to suppress cascades.
- Deterministic compilation; bytecode images verified on load
  (`por build` output re-verifies on `por run`).

**Runtime / VM**
- Iterative mark-sweep GC with exact roots; `POR_GC_STRESS` mode
  (collect on every allocation) kept green by a dedicated stress test.
- Safe frames, reliable unwinding, runtime bounds checks, stack-depth
  limits, `no_trace` reporting path used by `por test`.
- Bytecode versioning + robust validation (fuzz target `pbc`).

**CLI (only working commands are exposed as working)**
- Real: `run`, `build`, `check`, `test`, `fmt`, `dis`, `repl`, `version`,
  `init`, `install`, `remove`, `update`, `list`, `search`, `info`,
  `verify`, `publish`, `validate`, plus file shorthand.
- Honest exit-2 stubs (labeled in usage and STATUS): bare `pkg`, `dbg`,
  `lsp`, `lint`, `doc`, `clean`.
- `por test`: recursive `*_test.pooria` discovery, PASS/FAIL with stage and
  timing, `--json`, exit 0/1/2. `por fmt`: AST formatter, `#` comments
  preserved, idempotent, `--check` (exit 1), refusal on syntax errors
  (exit 2, file untouched).

**Package manager**
- Manifest, semver, lockfile, SHA-256 integrity, offline cache, local and
  remote registries, safe archive extraction (path-traversal prevention,
  no install scripts), metadata validation.
- Docs: `docs/package-manager.md`, `docs/registry.md`,
  `docs/package-format.md`, `docs/package-security.md`.

**Standard library** (`lib/*.pooria`, contracts in spec §12)
- Math, Strings, Collections, IO, Files, Time + Core prelude; each module
  exercised by spec tests and the unit/integration suites.

**Developer tooling**
- VS Code extension with its own TS language server: 89 tests, CI job.
- Formatter and test runner (above).

**Quality infrastructure**
- Suites: unit (496), pkg (149), integration (49), package (69),
  examples (10), fuzz-smoke (7 targets), VS Code (89).
- CI `ci.yml`: Ubuntu gcc, Ubuntu Clang, ASan/UBSan+leaks, Windows MSYS2
  UCRT64, macOS, libFuzzer smoke, VS Code — 7 jobs, none disabled.
  `package-validation.yml`, `registry-sync.yml`, `release.yml` also exist.
- Benchmarks with published methodology: `bench/` (8 programs,
  `run.sh`, README) — real measured numbers, never invented.
- Threat model and security notes: `docs/package-security.md`, SECURITY
  claims restricted to what tests support.

## 2. Missing capabilities (vs. the 12-phase mission)

- **Spec deliverables**: `docs/language-spec.md` (canonical file name
  required by Phase 1), compatibility policy, dedicated spec-conformance
  test suite. Foundation exists: `spec/POORIA.md` + spec-cited unit tests.
- **Language (Phase 3 gaps)**: string interpolation, visibility/access
  control, pattern matching, generics beyond built-in `List`/`Map`
  (`docs/DESIGN-generics.md` is design-only), iterator protocol
  (`for ... in` covers common cases).
- **Compiler (Phase 2 gaps)**: optimization passes beyond the current
  minimal set, constant-evaluation coverage, a formal stability contract
  for internal interfaces.
- **Stdlib (Phase 5 gaps)**: regular expressions, random, encoding,
  process management, crypto. (JSON, networking (`Net`/`HTTP`),
  environment and path APIs shipped this session — spec 12.5/12.8/12.9.)
- **DX (Phase 7 gaps)**: standalone `por lsp` (must become the single
  LS — the extension's TS server is interim; no second implementation
  may fork). `por lint`/`por doc`/`por clean` are now real (see
  `docs/STATUS.md`).
- **Debugger (Phase 8)**: not started — no DAP, no breakpoints, no debug
  symbols.
- **Security/perf (Phase 9 gaps)**: static-analysis pass, coverage
  measurement (none exists; none claimed), `zip_extract`-to-disk fuzzing
  (documented as not fuzzed).
- **Release (Phase 10 gaps)**: `CHANGELOG.md`, versioning policy,
  installation doc, upgrade notes, release checksums flow, **`LICENSE`
  file (absent)**, root `SECURITY.md` (absent).
- **Docs (Phase 12 list)**: `docs/language-spec.md`, `docs/installation.md`,
  `docs/tutorial.md`, `docs/standard-library.md`,
  `docs/compiler-internals.md`, `docs/self-hosting.md`,
  `docs/release-process.md` — all currently absent.
- **Self-hosting (Phase 11)**: not started.

## 3. Known bugs and defects of record

**Fixed in the type-safety milestone (2026-12-13, this branch):**

- Mutable-collection covariance: `List[Int] → List[Num]`,
  `Map[Text, Int] → Map[Text, Num]`, `List[Any] → List[Int]` were all
  accepted, letting writes through one alias violate the other's element
  type. Assignability (spec §5.3) now makes `List`/`Map` invariant.
- `Collections.push`/`insert` never checked their value argument: a
  `Text` could be stored in a `List[Int]` and read back as `Int` with no
  diagnostic (verified end-to-end before the fix). They now type-check
  the value against the caller's element type at compile time.
- `Any` flowed into concrete types in assignment/argument/return
  positions (`let i as Int be any_value.` compiled; the failure only
  appeared at use). Concrete positions now reject it; explicit checked
  conversions live in `Conversion` (spec §12.7).
- `Map[Num, …]` annotations and `Num` literal keys compiled, then
  faulted at runtime (`this value cannot be a map key`). Non-hashable
  key types are now a compile error (spec §5.1).
- An annotated empty collection literal (`{}` to `Map[Text, Int]`) was
  rejected under invariance; literals now adapt to the annotation with
  `Int → Num` element widening (spec §5.3).

No failing tests and no open critical defects at this commit. Items of
record (defects or documented limitations, not silently ignored):

1. **FIXED (2026-12-13):** bare `por pkg` printed the exit-2 stub
   although every package subcommand works — it now prints package
   usage and exits 0; `por pkg <sub>` points at the top-level command.
2. GCC -O1 false-positive `nonnull` warnings on error helpers (CI and
   documented builds use -O2 where they do not appear).
3. `por fmt` v1 does not wrap long lines and may move a comment that sits
   inside a multi-line statement to just after that statement (comments
   are never lost; behavior is tested and idempotent).
4. `zip_extract` end-to-end extraction is not fuzzed (filesystem writes);
   read-only parsing and `zip_path_safe` are fuzzed, extraction is
   covered by package tests.
5. `por run` is not a sandbox — documented; no sandbox claims are made.
6. Platform support = exactly what CI proves: Ubuntu (gcc, Clang),
   Windows MSYS2 UCRT64, macOS. MSVC unsupported (documented).
7. `.pooria` extension collides with Portugol upstream (GitHub Linguist);
   upstream usage bar (≥2000 files/yr) makes a Linguist PR inappropriate —
   documented in `docs/GITHUB_LINGUIST_SUPPORT.md`.

## 4. Technical debt

1. **Doc sprawl risk**: `STATUS.md`, `FINAL_*` archives,
   `ENGINEERING_*` archives plus this file and `PHASE_TRACKER.md`.
   Ownership split: this file = phase audit, `STATUS.md` = feature
   matrix, `PHASE_TRACKER.md` = living per-phase ledger; archived
   `FINAL_*`/`ENGINEERING_*` files are historical and must not be
   edited as if current.
2. **`src/format.c` naming**: it is the bytecode *reader*, not the
   source formatter (`src/fmt.c` is the formatter). Rename deferred to
   avoid churn; noted everywhere it could confuse.
3. **Five CLI stubs + bare `pkg`**: must be implemented or removed
   before 1.0 (Phases 7/8); usage text already labels them honestly.
4. **Spec split**: `spec/POORIA.md` is the real spec today; Phase 1 must
   produce `docs/language-spec.md` as the canonical file without letting
   two full specs drift (migration plan in `PHASE_TRACKER.md`).
5. **Single-LS migration**: the extension's TS server must give way to
   the standalone `por lsp` as the one implementation (spec §9/§10
   constraint) — an architectural migration, not a second feature.
6. **Fuzzing scope**: in-repo fuzzing is bounded smoke + differential
   (no coverage claims); CI libFuzzer job is smoke-only by design.
7. **Benchmarks not CI-tracked**: `bench/run.sh` is manual; no
   regression thresholds (avoided deliberately — no invented numbers).
8. **Legacy bytecode compatibility**: prelude growth must keep old
   `.pbc` loading (handled today via `POR_N_PRELUDE`-derived capacity;
   a standing constraint on future runtime changes).

## 5. Phase completion criteria (evidence required for COMPLETED)

- **Phase 0 (audit)**: this file + `docs/PHASE_TRACKER.md` exist; full
  suite re-run and recorded; gaps and debt listed honestly. ✔ at `b6845b7`.
- **Phase 1 (spec)**: `docs/language-spec.md` canonical and complete
  (lexical, syntax, types, inference, conversions, bindings, functions,
  records, collections, modules, errors, control flow, memory, evaluation
  order, scope, numerics, strings, stdlib contracts); EBNF grammar;
  compatibility policy; spec test suite green; every documented feature
  matches compiler behavior (spot-checked by tests).
- **Phase 2 (compiler)**: diagnostics with locations for all error
  classes; recovery tested; sema coverage for every type rule; constant
  evaluation; IR/bytecode verification tests incl. malformed input;
  deterministic-build test; error-message quality tests; internal
  interfaces documented.
- **Phase 3 (language)**: each accepted feature ships with spec text,
  implementation, tests and examples; rejected items (generics,
  pattern matching, …) explicitly re-evaluated with a written decision;
  no silent syntax/semantics changes.
- **Phase 4 (runtime)**: stress tests green for deep recursion, large
  collections, memory pressure, repeated allocation, closure lifetime,
  invalid bytecode, stack overflow, runtime errors; GC stress mode green;
  ASan clean; resource limits documented with tests.
- **Phase 5 (stdlib)**: module-by-module — stable API, error handling,
  docs, unit tests, usage examples; only platform functionality that CI
  proves is claimed; missing modules either implemented or explicitly
  deferred in the tracker.
- **Phase 6 (package)**: every listed operation implemented and tested;
  security requirements (traversal, archive validation, credentials,
  integrity, no install scripts, malicious metadata) each have a test;
  registry protocol documented (`docs/registry.md`) and kept in sync.
- **Phase 7 (DX)**: all shipped CLI commands work and are documented
  consistently; formatter + test runner + doc + clean shipped; standalone
  `por lsp` with completions, hover, diagnostics, definition, references,
  rename (where feasible), workspace support; extension uses it; no
  simulated tooling.
- **Phase 8 (debugger)**: breakpoints, step into/over/out, variable and
  stack inspection tied to actual execution state; runtime error
  locations; debug symbols; integration tests on real programs.
- **Phase 9 (security/perf)**: fuzz targets maintained; sanitizer builds
  in CI; static analysis pass; malformed-input regression tests; memory
  benchmarks; methodology + reproducible commands published; no
  correctness traded for numbers.
- **Phase 10 (platform/release)**: all three platforms green in CI
  (or explicitly de-claimed); release workflow produces artifacts +
  checksums; installation instructions tested; versioning policy and
  changelog exist; no platform claimed from build config alone.
- **Phase 11 (self-hosting)**: C compiler → POORIA compiler source →
  working POORIA compiler → second-generation build → output comparison;
  bootstrap regression tests; `docs/self-hosting.md`; chain reproducible;
  C compiler retained as fallback; **not complete until the POORIA
  compiler compiles its own implementation**.
- **Phase 12 (1.0)**: all mandatory criteria of the mission's Final
  Acceptance list demonstrated with evidence; full doc set present;
  security review; benchmark report; installation tests; changelog; and
  **explicit authorization** before any `1.0.0` is published.

## 6. Test evidence

Baseline at `b6845b7`/`9d9013b` (Phase 0–1, PR #14): unit 496/0, pkg
149/0, integration 49/49, package 69/69, examples 10/10, spec 45/45,
fuzz 7/7; CI 7/7 on PR #13 (run `49503495775`); VS Code 89 passing.

After the type-safety milestone (this branch, 2026-12-13):

| Suite | Command | Result |
|---|---|---|
| Build | `make` (gcc -O2, C11) | **0 warnings, 0 errors** |
| Unit | `make test` | **506 checks, 0 failures** |
| Package (C) | `make test` | **149 checks, 0 failures** |
| Integration | `make test` | **49 passed, 0 failed** |
| Package (shell) | `make test` | **69 passed, 0 failed** |
| Examples | `make test` | **10 passed, 0 failed** |
| Spec conformance | `make test` (`tests/spec.sh`) | **66 passed, 0 failed** |
| Fuzz smoke (7 targets) | `make test` | **7/7 ok (3000 iters, seeded)** |
| ASan/UBSan + leaks | CI job (PR #13) | pass, 0 findings |
| VS Code extension | CI job (PR #13) | 89 passing |
| Full CI (7 jobs) | run `49503495775` on PR #13 | **7/7 pass** |

Reproduce: `git clone … && make && make test` (VS Code:
`cd vscode && npm install && npm test`).

Source size at audit: 16,558 lines (`src/*.c`, `src/*.h`), 2,802 lines
of tests (`tests/`), 4 workflows under `.github/workflows/`.
