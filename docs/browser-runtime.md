# Browser/WASI runtime boundary

## What executes

The delivered `public/por.wasm` is a WASI Preview 1 executable linked from the official POORIA compiler and VM. The browser Worker invokes the compiler's `cs_compile_file`, which enters the normal upstream lexer, parser, semantic analysis, IR/bytecode generator, and verifier; then the upstream VM runs the verified image. `--check` and `--format` use the same compiler and the upstream `por_fmt` formatter. No POORIA source is evaluated as JavaScript.

The WASI process receives an in-memory project filesystem and standard input/output. Every request starts with a fresh WASI instance and filesystem. The main file is `workspace/<main-file>`; quoted imports resolve within the project's preopened tree. Bare module names resolve through the compiler's embedded `lib/*.pooria` standard library.

## Build

`tools/build-engine.mjs` uses a pinned npm dependency (`@live-codes/clang-wasm`) whose Clang/LLD and WASI sysroot are present only at build time. It compiles each selected upstream C translation unit into an object, links against wasi-libc, verifies the WebAssembly module — including parsing its declared memory limits and refusing anything above the 128 MiB ceiling — and writes `public/por.wasm`. This avoids requiring a native WASI SDK or a backend. The produced engine is 128 MiB max-memory bounded and uses an 8 MiB C stack (matching the stack the upstream nesting guards are tuned for). The browser site downloads only the generated engine, not Clang or its sysroot. The WASM build also lowers the compiler's nesting limits via `-DPOR_MAX_EXPR_DEPTH=2000 -DPOR_MAX_BLOCK_DEPTH=1500 -DPOR_MAX_SEMA_DEPTH=4000`: a JS host stack counts WASM frames and overflows at roughly 7000 expression levels in V8, long before the native 12000 guard, so the browser compiler emits its (real) diagnostic earlier. See `docs/SECURITY.md` for the vendored-patch list.

The C command entrypoint and host adapters are in `vendor/pooria-language/browser/`. The source patch in `vendor/pooria-language/src/fs.c` is guarded by `__wasi__`; the POSIX native implementation is otherwise retained. `browser/host_stubs.c` provides a confined temporary-file adapter, disables package-source lookup, and returns explicit errors for HTTP calls. `browser/net_stubs.c` returns explicit errors for raw TCP primitives.

## Deliberately unavailable host capabilities

These are boundaries of a static WASI browser target, not a replacement language runtime:

| Upstream subsystem | Technical blocker / browser behavior |
| --- | --- |
| HTTP and package download | Upstream `http.c` shells out to cURL and uses process/temp-file APIs. A browser WASI guest has neither `fork`/`exec` nor arbitrary sockets. The browser adapter returns an explicit unsupported-host error. |
| `Net` raw TCP | WASI Preview 1 does not standardize sockets; the browser shim also has no TCP descriptors. POORIA Net natives are linked to fail-closed stubs. |
| Installed packages | Package resolution/installation depends on host filesystem, lock/registry state, and HTTP downloads. Bare standard-library imports still use the compiler's embedded sources; quoted project imports work from the virtual project tree. |
| Cross-process file locks | WASI guests cannot coordinate POSIX advisory locks with browser processes. The browser's FS is private and discarded per run; the WASI lock adapter is process-local and must not be used as a shared lock guarantee. |
| `mkstemp` and `tmpfile` | wasi-libc does not provide all POSIX temporary-file APIs used by the upstream code. A worker-private temporary-name implementation and `tmpfile` macro adapter cover compiler/runtime helper paths within the throwaway guest FS. |
| Interactive `input()` | JSPI support is still browser-dependent. When available, `fd_read` suspends the WASM call while the user supplies a line. Otherwise, input is supplied up front as stdin; it remains a real POORIA input stream. |
| Deep nesting limits | The browser build lowers the upstream expression/block/sema nesting limits (2000/1500/4000 vs native 12000/10000/16000) because JS host stacks count WASM frames. The compiler diagnostic is real and states the browser limit. |

Execution is bounded by host timers in the UI (6.5 seconds of active execution per slice; 2 minutes awaiting interactive input; 2 minutes overall wall clock), worker termination, the limits in `src/execution-limits.js` (1 MiB source, 32 files, 256 KiB stdin, 64 KiB per interactive line, 512 KiB output with immediate abort, 16 MiB cumulative guest-filesystem writes and per-file size, bounded guest file/directory creation), and WASM maximum memory of 128 MiB. The memory measurement shown in the UI is the WebAssembly linear-memory size, not total browser process memory. See `docs/SECURITY.md` for the enforcement table.

## Parity tests

`tests/browser-engine.test.mjs` runs programs through native `por run` and the generated WASM with the same source and stdin, then checks exit code and streams (path-prefix normalized). Cases cover loops/functions, standard library loading, `input()`, quoted multi-file imports, compiler diagnostics (line/column/message parity), and the linked memory ceiling. `tests/security-limits.test.mjs` adds invalid, infinite (host-terminated), memory/output/filesystem-flooding, malformed (NUL, deep nesting), traversal, network, environment, and concurrency cases; `tests/diagnostics.test.mjs` covers diagnostic parsing/classification; `tests/browser-worker.test.mjs` drives the actual browser worker module. All WASM tests go through the production `src/engine-runner.js` in disposable worker threads with host timeouts. The CI workflow also runs the upstream unit, integration, examples, spec, package, and fuzz-smoke test suites.
