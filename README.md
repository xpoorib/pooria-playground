# POORIA Playground

The official browser playground for [POORIA](https://github.com/xpoorib/pooria-language). It compiles and executes the **actual POORIA C11 compiler, bytecode verifier, VM, garbage collector, natives, and embedded standard library** as a WASI WebAssembly program in a dedicated Web Worker. It does not translate POORIA into JavaScript and does not call a backend.

## Run locally

Requirements: Node.js 20+, npm, Python 3, and (for the native comparison tests) a C11 compiler and `make`.

```sh
npm ci
npm run dev                 # http://localhost:5173
npm run build               # build compiler WASM, then static site in dist/
npm test                    # native/WASM semantic comparisons
make -C vendor/pooria-language test  # upstream language suite (optional, longer)
```

`public/por.wasm` is committed so a checkout can run immediately. `npm run build:engine` deterministically regenerates it when a compiler source or the embedded library changes. It invokes the WebAssembly-hosted Clang toolchain from `@live-codes/clang-wasm` during the *build only*; the generated site does not load Clang, use a compiler CDN, or make network requests for execution.

## What is included

- CodeMirror 6 editor with a POORIA tokenizer, completion/snippets, line numbers, bracket handling, diagnostics gutter, and keyboard shortcuts.
- Live diagnostics from POORIA's real compile/type-check path; the **Format** button calls POORIA's own AST formatter.
- Run / Stop, stdout + stderr, source-file tabs and quoted local imports, an examples shelf, stdin, and measured run time / WASM memory.
- Local project persistence, source import/export, compressed shareable project links, light/dark themes, English/Persian UI, and responsive mobile controls.
- A WASI virtual filesystem scoped to each worker invocation. The main program and project sources are the only project files preopened to the VM.
- A service worker caches the static shell and engine for repeat/offline use after the first successful visit.
- GitHub Actions native-vs-WASM semantic tests, full native compiler tests, site build, and GitHub Pages deployment.

## Runtime limits and host boundary

A run is isolated in a disposable Worker. The UI can terminate it at any time; compute is capped to 6.5 seconds per execution slice, an interactive stdin wait expires after two minutes, and every run also has a two-minute overall wall-clock limit. Projects are capped at 32 files / 1 MiB source (relative `.pooria` paths only), pre-supplied stdin at 256 KiB, output at 512 KiB — exceeding it **aborts the run immediately** rather than letting it churn until the timeout — guest-filesystem writes at 16 MiB per run, and the engine's WebAssembly memory has a verified **128 MiB maximum**. WASI confines file access to the per-run virtual project (`/` contains only `workspace/`); each run starts with a fresh filesystem and stdin. Run outcomes are reported distinctly (success, compile error, runtime error, program exit code, timeout, stopped, resource limit) with real compiler diagnostics from the upstream compiler. See [`docs/SECURITY.md`](docs/SECURITY.md) for the full security model and deployment requirements.

When the browser implements WebAssembly JSPI, a program that reaches `input()` can pause and request another line from the UI while its Worker is suspended. Browsers without JSPI still support stdin supplied before Run. This is line-oriented input, not a terminal/TTY.

The web target deliberately disables capabilities that require a host service or process-level sockets: package installation and HTTP/cURL requests are unavailable, and raw TCP networking is not exposed. `Net`/HTTP calls fail explicitly. POSIX advisory file locks cannot be shared across browser processes; in this single-run WASI filesystem the lock adapter is process-local. Filesystem calls operate only on the throwaway guest filesystem. These are host capability limits, not alternate POORIA semantics. All built-in POORIA language semantics exercised by the compiler/VM remain upstream code.

The core language, compiler, runtime, and much of the standard library are implemented. This is not a native browser version of the package manager, persistent host filesystem, or network runtime. Offline use requires the app and `por.wasm` to have been cached once; the first page load still needs a connection.

## Architecture

```text
POORIA sources in CodeMirror
        │ project files + stdin
        ▼
module Worker ── WASI Preview 1 shim ── preopened in-memory FS
        │                                  │
        └──────── public/por.wasm ◀────────┘
                   C11 frontend → AST → semantic analysis → verified bytecode → POORIA VM
```

`vendor/pooria-language/` is a source snapshot of `xpoorib/pooria-language` at commit `b52ee819d0db11346a1edef8ec707cb721896152`. `tools/build-engine.mjs` builds the compiler/VM sources that the upstream Makefile identifies as its core, embeds `lib/*.pooria`, and links a WASI Preview 1 command. The small browser adapter (`browser/web_main.c`) delegates compilation, diagnostics, formatting, and execution to the upstream APIs. `browser/host_stubs.c` and `browser/net_stubs.c` adapt only unavailable host services. The WASI-specific sections in `src/fs.c` account for wasi-libc's missing `mkstemp` and process-shared lock support.

Tests execute the same POORIA programs using the native `por run` binary and the generated browser WASM through the production runner (`src/engine-runner.js`) in disposable worker threads, then compare stdout, stderr, exit status, input handling, imports, and compiler diagnostics. `npm test` runs four suites: native/WASM parity (`tests/browser-engine.test.mjs`), security and resource limits for invalid, infinite, memory/output/filesystem-flooding, and malformed programs (`tests/security-limits.test.mjs`), diagnostics parsing/classification units (`tests/diagnostics.test.mjs`), and the actual browser worker module driven in Node (`tests/browser-worker.test.mjs`). The vendored snapshot carries small documented fixes (see the "Vendored upstream patches" section of `docs/SECURITY.md`), including a restored `stdlib_gen.h`, an embed-suffix fix, and a quoted-import buffer-overflow fix.

## GitHub Pages

The `Deploy Pages` workflow runs native/compiler-vs-WASM tests, builds the static site, and publishes `dist/` to GitHub Pages on pushes to `main`. Enable **Settings → Pages → GitHub Actions** once in the repository settings. No hosted API, token, or paid service is needed for playground execution.

## Upstream status and attribution

- Language/compiler source: <https://github.com/xpoorib/pooria-language>
- Pinned upstream snapshot: `b52ee819d0db11346a1edef8ec707cb721896152`
- Browser WASI support: <https://github.com/bjorn3/browser_wasi_shim>
- Build-time Clang/WASI toolchain: <https://www.npmjs.com/package/@live-codes/clang-wasm>

The upstream snapshot has no root `LICENSE` file. This playground preserves upstream attribution and does not claim ownership or assign a license to the upstream compiler; confirm redistribution terms with the POORIA project owner before publishing the vendored compiler source. The third-party browser shim and build toolchain retain their own license files in npm packages.
