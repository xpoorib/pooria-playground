# Developer tooling

**Status: Implemented** (lint/doc/clean are real; `dbg`/`lsp` are
honest stubs). Implementation: `src/cli.c`, `src/fmt.c`,
`src/cmd_test.c`, `src/cmd_pkg.c`, VS Code extension under
`vscode/`.

## Commands

| Command | What it does | Exit codes |
|---------|--------------|------------|
| `por run <file.pooria>` (or `por <file.pooria>`) | compile + execute | 0 ok, 1 runtime error, 2 usage/IO |
| `por run <file.pbc>` | execute verified bytecode (`POBC` v1) | same |
| `por build <file.pooria> [-o out.pbc]` | compile to bytecode (atomic replace) | 0/1/2 |
| `por check <file.pooria>…` | multi-module typecheck, no execution | 0 ok, 1 diagnostics |
| `por fmt [path]… [--check]` | canonical formatting (idempotent, comment-preserving); `--check` diffs | 0 clean/diff-free, 1 would reformat, 2 syntax error |
| `por lint [path]…` | compiler diagnostics **+** CRLF / trailing whitespace / tab-indent **+** `por fmt` drift | 0 clean, 1 findings, 2 usage/IO |
| `por doc [path]… [-o out.md]` | signature-level Markdown (module comments, imports, functions/natives/types with attached comments) | 0 ok, 1 findings, 2 usage/IO |
| `por clean [directory]` | removes `*.pbc` only, recursively; symlinks never followed; sources and lock files untouched | 0 ok, 2 usage/IO |
| `por test [path]… [-v] [--json]` | discovers `*_test.pooria`, runs each, aggregates | 0 all pass, 1 failures, 2 usage/IO |
| `por pkg <cmd>` | redirect: package commands are **top-level** (`por install …`) | — |
| `por init [dir]` / `por install` / `por remove` / `por update` / `por list` / `por search` / `por info` / `por verify` / `por publish` / `por validate` | package manager flow (manifest → resolve → SHA-256 verify → lockfile) | per subcommand |
| `por dis <file>` | disassemble `.pooria` or `.pbc` | 0/1/2 |
| `por repl` | interactive REPL | 0/1/2 |

`por fmt` guarantees: `fmt(fmt(x)) == fmt(x)` (property-tested);
syntax errors exit 2 with diagnostics and leave the file untouched.
`por lint` and `por doc` operate file-by-file and report per file.

## Honest stubs

- `por dbg` and `por lsp` print what they are and **exit 2** — no
  fake debugging or language-server behavior. The LSP is the VS Code
  extension's TypeScript server (single-LSP rule).

## Editor

`vscode/` — syntax highlighting, language configuration, prelude
completion (exact 8 names), stdlib autocomplete generated from
`lib/*.pooria` via `npm run gen:stdlib` (10 modules / 172 symbols at
this revision), formatter integration with `por fmt`. `npm test`:
89 passing. CI job `VS Code extension` runs it on every push.

**Invariant**: any change to `lib/*.pooria` must regenerate the
fixtures (`npm run gen:stdlib`) and commit `vscode/lib/` +
`vscode/src/shared/stdlib.json` — CI enforces sync (this is what
failed before `6b02b96`).

## Package flow

Package commands are top-level (bare `por pkg` says so and points
here):

```sh
por init              # scaffold manifest (pooria.json) [+ directory]
por install           # resolve + fetch + verify SHA-256 → lockfile
por verify            # re-check lockfile hashes
por publish           # build .ppkg + publish (registry configured)
por validate          # archive/manifest validation
por list / search / info / remove / update
```

Details: `docs/package-manager.md`, `docs/package-format.md`,
`docs/registry.md`, `docs/package-security.md`.

## Tests & benchmarks

- `make test` — six suites: unit (C, 555 checks), pkg (149),
  integration (88, **bash**), package (69), examples (15),
  spec (66), plus fuzz smoke (7 seeds).
- `make test-asan` — ASan + UBSan + leak detection.
- `make bench` — reproducible micro-benchmark harness (`bench/`).
- `fuzz/` — bounded libFuzzer targets; CI job runs the smoke pass.

## Limitations

- No coverage tooling (no percentages are claimed anywhere).
- No standalone LSP binary, no DAP debugging (deferred by decision).
- `por fmt`/`lint`/`doc` take files or directories, not stdin.
- Integration suite must be run with **bash** (dash's `printf`
  lacks `\xHH`, which two expectations rely on).

See `docs/FRAMEWORK_COMPATIBILITY.md` (capability 14) for the
testing example and `docs/STATUS.md` for per-feature status rows.
