# POORIA roadmap

Rules this file follows: stages are only marked done when their artifacts
exist and tests pass; **self-hosting is never claimed until it is
demonstrated**; tooling not shipped is listed as planned, not present.

## Self-hosting stages

### Stage 1 — C implementation (current: DONE)
The language, compiler and VM exist, written in C11:
front end → IR → bytecode → verifier → `.pbc` → VM, plus standard library,
CLI and REPL. `make test` runs 453 language unit checks, 149 package unit
checks, 41 integration tests, 69 package-manager E2E tests, 10 examples
tests and a 7-target fuzz smoke (see `docs/STATUS.md` for the current
authoritative numbers).
`make bench` runs the reproducible micro-benchmark harness
(`bench/README.md`) — the measurement base for any future performance work.
This is the bootstrap seed: everything later stages need is expressible
against this reference implementation.

### Stage 2 — Language & library readiness (NOT STARTED)
Before the compiler can be rewritten in POORIA itself, POORIA needs:
- richer standard library coverage (better text handling,
  environment access, argv — binary I/O now ships as `Binary`
  and codecs as `Encoding`, specs §12.10/§12.11) so a compiler can be expressed without
  falling back to natives;
- performance work in the VM (dispatch, allocation) so bootstrap compiles
  finish in reasonable time;
- a stable language freeze (v0.2) so the self-hosted compiler can target a
  fixed spec.
Exit criterion: nontrivial POORIA programs (several thousand lines) are
routine.

### Stage 3 — Front end in POORIA (NOT STARTED)
Write lexer + parser + AST in POORIA (`bootstrap/lexer.pooria`,
`bootstrap/parser.pooria`). Cross-validate against Stage 1: golden files of
tokens and AST dumps must match byte-for-byte with the C front end.
Exit criterion: the POORIA front end parses the full test corpus
identically.

### Stage 4 — Middle/back end in POORIA (NOT STARTED)
Write sema, IR lowering, codegen and the `.pbc` writer in POORIA.
Cross-validate: for every test program, bytecode produced by the POORIA
compiler must execute identically under the Stage 1 VM (golden outputs),
and pass the same verifier.
Exit criterion: the POORIA-written compiler compiles the whole corpus to
passing `.pbc`.

### Stage 5 — Bootstrap / self-hosting (NOT STARTED)
Run the POORIA-written compiler *under the Stage 1 VM* to compile its own
source. Demonstrate a fixed point: compiling the compiler twice yields
identical bytecode, and the full test suite passes with the self-compiled
binary. Only at that point does this repository claim "self-hosting".
(Stage 5 may legitimately be reached with a mixed bootstrap: Stage 1
compiler builds the POORIA compiler, which then rebuilds itself.)

## Tooling roadmap

| Tool | Status |
|---|---|
| `por run/build/check/dis/repl/version` | ✅ shipped |
| `por fmt` (formatter) | ✅ shipped — AST printer with `#`-comments kept, idempotent (`--check`), syntax errors refuse (exit 2); unit + integration suites |
| `por test` (test runner) | ✅ shipped — `*_test.pooria` discovery, `--verbose`/`--json`, exit 0/1/2; integration suite |
| package manager | ✅ shipped — `por init/install/remove/update/list/search/info/verify/publish/validate`, `pooria.lock`, SHA-256 integrity, offline cache, configurable/local registry (docs/package-manager.md) |
| cross-platform CI | ✅ shipped — Ubuntu (gcc + Clang, incl. ASan/UBSan), Windows (MSYS2 UCRT64), macOS, libFuzzer smoke and VS Code jobs on every push/PR (macOS claims valid only while its job is green) |
| debugger | planned — needs DWARF-like line tables in `.pbc` (line tables already exist) |
| language server | partial — the VS Code extension ships its own tested TS LSP server; a standalone `por lsp` binary (reusing the C compiler) is planned |
| VS Code extension | ✅ shipped — grammar, diagnostics (via `por check`), completion, hover, definition/references, snippets; 89 tests in CI (debugger integration pending) |
| networking stdlib module (`Net`/`HTTP`) | ✅ shipped — blocking TCP + HTTP client (scheme allow-list, shell-free curl), spec §12.9; unit + integration; exercised on Ubuntu/Windows/macOS CI |
| JSON / filesystem stdlib (`JSON`/`Files`/`Conversion`) | ✅ shipped — parse/stringify, 23 file ops incl. atomic writes + temp dirs, checked `expect_*` casts; spec §12.5/§12.7/§12.8 |
| `por lint` / `por doc` / `por clean` | ✅ shipped — diagnostics+hygiene+fmt-drift (0/1/2), signature Markdown, `*.pbc`-only cleanup; integration suite |

## Versioning

- **v0.1 (current)** — the language as specified in `docs/language-spec.md`,
  compiler + VM in C, standard library modules listed there.
- v0.2 — Stage 2 exit: library + performance + freeze.
- v1.0 — Stage 5 demonstrated: self-hosting bootstrap, stable spec.
