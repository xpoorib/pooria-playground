# POORIA Playground — security model

This document describes how untrusted POORIA programs are confined, what
enforces each limit, what the residual risks are, and what a deployment
must (and must not) do. It is a description of the shipped static site:
there is **no server-side execution** anywhere in this architecture.

## Trust boundary

```text
┌──────────────────────────── browser main thread (UI, trusted) ────────────────────────────┐
│ CodeMirror editor · project state · diagnostics rendering · timers · share links           │
│ NEVER instantiates or evaluates guest code.                                                │
└───────────────▲───────────────────────────────────────────────┬─────────────────────────────┘
        structured messages only                                │ project files + stdin (validated)
        (output / done / fatal / need-input)                    ▼
┌───────────────┴───────────── disposable module Worker (one per run) ──────────────────────┐
│ src/worker.js ──► src/engine-runner.js ──► WASI Preview 1 shim (@bjorn3/browser_wasi_shim) │
│                     │                    guest env: LANG=C.UTF-8 only                      │
│                     │                    preopen "/": { "workspace/": <project files> }    │
│                     └──────────────► public/por.wasm (real POORIA C11 compiler + VM)       │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

- Untrusted input is POORIA source (typed, imported, or loaded from a
  share link), plus stdin lines. **It only ever executes** as the WASI
  guest inside a dedicated Worker that the UI creates for that run and
  terminates immediately afterwards (`Worker.terminate()`).
- The guest has no DOM, no `window`, no host globals, and no same-origin
  fetch capability. Its only host surface is the WASI import object.
- A compromised or buggy guest can at worst consume its worker's CPU /
  memory until a limit fires; the UI thread and other tabs are not its
  host process.

## Enforcement summary

All numeric limits live in one place, `src/execution-limits.js`, imported
by the UI, the worker, the engine build check, and the tests.

| Resource | Limit | Enforced where | Failure behaviour |
| --- | --- | --- | --- |
| Project files | ≤ 32 files, ≤ 1 MiB source total, `.pooria` only, relative paths ≤ 255 chars / 16 segments / 100 chars per segment, no duplicates, no `.`/`..` | Host validation before instantiation (`normalizeFiles`) | Structured `validation` fatal; guest never starts |
| Binary/NUL source | rejected | Same validation (the C compiler reads NUL-terminated text, which would silently truncate) | `validation` fatal naming the file |
| stdin (pre-supplied) | ≤ 256 KiB | Host validation | `validation` fatal |
| Interactive `input()` line | ≤ 64 KiB/line | UI pre-check + runner check on resume | Toast / `input-limit` status |
| Output (stdout+stderr) | ≤ 512 KiB forwarded | Runner counts raw guest bytes; on excess it throws from the host stdout callback, aborting the guest **immediately** (not at timeout) | `output-limit` status |
| Guest filesystem writes | ≤ 16 MiB cumulative `fd_write`/`fd_pwrite` to guest files; any single file ≤ 16 MiB (write end, seek, set-size all checked); ≤ 2048 file creations, ≤ 1024 directory creations | Runner wraps the WASI imports before instantiation | `fs-limit` status |
| WASM linear memory | module declares a 128 MiB maximum | Linker `--max-memory`, verified again by parsing the built module in `tools/build-engine.mjs` and by tests; runner re-checks initial size | Compiler allocation failure exits 70 (`pooria: out of memory`) inside the guest |
| Active compute | 6.5 s per slice | **Host** (UI) timer → `Worker.terminate()`. A synchronous guest cannot observe timers, so the disposable worker *is* the mechanism | `TIMEOUT` status |
| Waiting for `input()` (JSPI) | 120 s waiting; 6.5 s compute after each line | Host timers | `TIMEOUT` status |
| Whole run | 120 s wall clock including input waits | Host timer started at Run, never reset by input | `TIMEOUT` status |
| Compiler nesting | Browser build: expression ≤ 2000, blocks ≤ 1500, sema chains ≤ 4000 (native defaults 12000/10000/16000) | Upstream compiler guards, lowered via `-D` macros for the WASM build only (a JS host stack counts WASM frames and overflows far earlier) | Real compiler diagnostic with the browser limit in the message |

Statuses are reported honestly and distinctly in the UI: `SUCCESS`,
`COMPILE ERROR`, `RUNTIME ERROR`, `EXITED` (the program called
`exit(N)` itself), `TIMEOUT`, `STOPPED`, `LIMITED` (output/filesystem/
input limits), plus the guest's verbatim stderr in the console. Nothing
is reported as successful unless the guest process actually exited 0.

## Filesystem confinement

- The preopened directory `/` contains exactly one entry: `workspace/`
  with the validated project files. Guest `cwd` is `/`, so guest-relative
  paths resolve at the root; writes anywhere in this tree stay inside the
  throwaway, per-run, in-memory filesystem and are discarded with the
  worker. Files written in one run are **not** visible in the next.
- The shim's path resolver refuses absolute paths and `..` above the
  preopen (`ERRNO_NOTCAPABLE`); quoted POORIA imports resolve relative to
  the importing file inside `workspace/`; installed-package imports are
  disabled in the browser build (`pkg_module_source` returns NULL), so
  the upstream package-containment rules are not load-bearing here.
- Tests assert `Files.list("/") == [workspace]`, that `/etc/passwd`,
  `../por.wasm`, `workspace/../../etc/passwd` etc. are unreadable, and
  that a file written in one run is absent in the next.

## Network and environment

- WASI Preview 1 in the shim has no socket descriptors, and the browser
  C adapters (`browser/net_stubs.c`, `browser/host_stubs.c`) fail closed:
  raw TCP and HTTP/cURL return explicit catchable faults
  ("raw TCP sockets are unavailable…", "network access is unavailable in
  the offline browser runtime"). Package installation/downloads are
  likewise unavailable. A POORIA program cannot make the host fetch,
  connect, or resolve DNS.
- The guest environment is exactly `LANG=C.UTF-8`. No host environment
  variables exist to leak; tests assert `PATH` and arbitrary names read
  as empty.

## Concurrency

- The UI runs at most one guest worker at a time (Run is disabled while
  running; Format refuses during a run; superseded lint workers are
  terminated and their late results ignored by request id).
- The worker itself executes one request at a time: a second request
  arriving while busy gets a structured `busy` fatal instead of racing
  shared input/output state (a previous version overwrote globals).
- Lint, format, and run each use a fresh worker; timers are cleared on
  every finish path, and stale messages are dropped by request id.

## Engine integrity and caching

- The worker only fetches a same-origin URL ending in `/por.wasm` and
  verifies the WebAssembly magic bytes before compiling; an HTML error
  page (e.g. a service-worker fallback) is reported as an engine-load
  error, never executed.
- `public/por.wasm.sha256` is a **build stamp** (hash of compiler
  sources, `lib/*.pooria`, the build script, and the lockfile), not a
  signature. Rebuild with `npm run build:engine` (add
  `FORCE_WASM_BUILD=1` to force) and review the vendored diff before
  deploying a rebuilt engine.
- The service worker is cache-first, so its cache name (`VERSION` in
  `public/sw.js`) **must be bumped whenever `por.wasm` changes**,
  otherwise returning visitors keep the old engine. Non-navigation
  cache misses fail honestly (503) instead of falling back to the
  index page.

## Residual risks and non-goals

- The boundary is only as strong as the browser's WebAssembly sandbox
  and the WASI shim's path handling. A sandbox-escape CVE in either is
  out of scope and unfixable here; keep browsers and the pinned shim
  (`@bjorn3/browser_wasi_shim` in `package-lock.json`) current.
- Time limits bound *wall-clock* slices, not instructions. A fast loop
  can do a large amount of work in 6.5 s — acceptable for a local,
  per-user playground, but do not reuse this design for shared
  multi-tenant execution without per-job isolation (below).
- Guest file writes are host-memory allocations in the shim. Cumulative
  write/creation caps bound them per run, but append-heavy patterns still
  copy quadratically inside the shim; the host timeout bounds the CPU
  cost. A wedged worker is terminated by the UI.
- Interactive `input()` via JSPI (`WebAssembly.promising`) is
  browser-dependent; without it, stdin is supplied up front. The JSPI
  path is less exercised by automated tests than the synchronous path.
- Runtime stack traces carry file+line only for the module-init frame;
  ordinary function frames show name+line (upstream VM behaviour). The
  UI surfaces the located frame as a diagnostic and never invents the
  missing file/column.
- The vendored compiler is exercised within the limits above. This is
  not a native browser package manager, persistent filesystem, or
  network runtime (see `docs/browser-runtime.md`).

## Deployment requirements

Static hosting only — no API, token, or backend is used or needed.

1. **Serve over HTTPS** (or `http://localhost` for development). Module
   workers, WebAssembly compilation, and service workers require a
   secure context in most browsers.
2. Serve `por.wasm` as `application/wasm`. On GitHub Pages this is
   automatic; self-hosted servers must not serve it as HTML/JS.
3. Recommended response headers when self-hosting (GitHub Pages cannot
   set these; they are defence-in-depth, not load-bearing — the worker
   boundary above is):
   - `Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'` (CodeMirror needs inline styles; Firefox needs `wasm-unsafe-eval` for WebAssembly compilation).
   - `X-Content-Type-Options: nosniff`
   - `Referrer-Policy: no-referrer` (share links carry project source in the URL fragment)
   - `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()` — the app requests no device APIs.
   - COOP/COEP/`crossOriginIsolated` are **not** required: the design
     uses worker termination, not `SharedArrayBuffer`/`Atomics`.
4. Bump the service-worker `VERSION` in `public/sw.js` for every engine
   or shell change, and keep `por.wasm` cache behaviour consistent with
   that (long-lived caching is safe only under a versioned URL/cache).

### If you ever add server-side execution (not this codebase)

Never run guest code in the API process. Use a dedicated sandbox per
job — e.g. a micro-VM or hardened container with no network egress, a
read-only root filesystem, seccomp/AppArmor, and OS limits on CPU time,
address space, file size, and processes — terminating the job at its
deadline. The browser design here (disposable worker + WASM memory
ceiling + host-side byte accounting) is the model to mirror, not a
subprocess in a privileged daemon.

## Vendored upstream patches (playground snapshot)

`vendor/pooria-language/` is a snapshot of `xpoorib/pooria-language`
with the browser adapter (`browser/`) plus these fixes, all required
for a clean checkout to build and run correctly:

- `src/stdlib_gen.h` restored (was missing; clean builds failed) and
  the Makefile rule now recreates the real declaration instead of an
  empty header.
- `tools/embed.py`: strip the full `.pooria` suffix (the `.por`-era
  `[:-4]` registered modules as `"Strings.po"`, breaking every bare
  `use Strings.`).
- `src/compile.c`: quoted-import fallback buffer `+5` → `+8`
  (`.pooria` is 7 chars + NUL; ASan heap-buffer-overflow).
- `src/fmt.c`: directory walk suffix offset `ln - 4` → `ln - 7`.
- `tests/integration.sh`, `examples/framework-readiness/app.pooria`:
  naive-rename corruption `c.port`/`cfg.port` → `c.pooriat` restored.
- `src/parser.c`, `src/sema.c`: nesting limits overridable via macros
  so the WASM build can lower them (see table above); native defaults
  unchanged.
- Pre-existing snapshot patch in `src/fs.c` (`__wasi__` guards) stands.
